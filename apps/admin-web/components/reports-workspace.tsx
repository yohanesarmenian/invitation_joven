"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as api from "../src/reports/client";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { Button } from "./ui/button";
import { NativeSelect } from "./ui/native-select";
import { Card } from "./ui/card";
import { Table } from "./ui/table";
import { Label } from "./ui/label";
import { sideLabel } from "../src/invitations/side";
const rsvpStatusLabels = {
  PENDING: "Belum menjawab",
  ACCEPTED: "Hadir",
  DECLINED: "Tidak hadir",
} satisfies Record<api.ReportList["items"][number]["rsvpStatus"], string>;

export function ReportsWorkspace() {
  const router = useRouter(),
    epoch = useRef(0),
    exportLock = useRef(false);
  const [summary, setSummary] = useState<api.Summary | null>(null),
    [rows, setRows] = useState<api.ReportList | null>(null),
    [eventId, setEvent] = useState(""),
    [archived, setArchived] = useState(false),
    [kind, setKind] = useState<api.ReportKind>("RSVP"),
    [page, setPage] = useState(1),
    [reload, setReload] = useState(0),
    [loading, setLoading] = useState(true),
    [message, setMessage] = useState(""),
    [exporting, setExporting] = useState(false);
  const [eventOptions, setEventOptions] = useState<api.Summary["events"]>([]);
  useEffect(() => {
    let live = true;
    const filter: api.Filters = {
      archived: archived ? "include" : "exclude",
      ...(eventId ? { eventId } : {}),
    };
    void Promise.all([api.summary(filter), api.list(filter, kind, page)]).then(
      ([s, r]) => {
        if (!live) return;
        setLoading(false);
        if (s.kind === "ok" && r.kind === "ok") {
          setSummary(s.data);
          if (!eventId) setEventOptions(s.data.events);
          setRows(r.data);
          setMessage("");
          return;
        }
        setSummary(null);
        setRows(null);
        if (
          [s, r].some(
            (result) =>
              result.kind === "error" && result.code === "UNAUTHENTICATED",
          )
        ) {
          router.replace(SESSION_ENDED_PATH);
          return;
        }
        setMessage(
          [s, r].some(
            (result) => result.kind === "error" && result.code === "FORBIDDEN",
          )
            ? "Hanya pemilik yang dapat melihat laporan."
            : "Laporan gagal dimuat. Periksa koneksi, lalu muat ulang laporan.",
        );
      },
    );
    return () => {
      live = false;
    };
  }, [archived, eventId, kind, page, reload, router]);
  function changed() {
    epoch.current++;
    setLoading(true);
    setMessage("");
    setPage(1);
  }
  async function download(selected: api.ReportKind | "SUMMARY" | "RSVP_XLSX") {
    if (exportLock.current) return;
    exportLock.current = true;
    setExporting(true);
    const ticket = epoch.current;
    const filters: api.Filters = {
      archived: archived ? "include" : "exclude",
      ...(eventId ? { eventId } : {}),
    };
    const excel = selected === "RSVP_XLSX";
    const result = excel
      ? await api.exportRsvpWorkbook(filters)
      : await api.exportCsv(filters, selected);
    exportLock.current = false;
    setExporting(false);
    if (ticket !== epoch.current) return;
    if (result.kind === "error") {
      if (result.code === "UNAUTHENTICATED") router.replace(SESSION_ENDED_PATH);
      else
        setMessage(
          result.code === "REPORT_TOO_LARGE"
            ? "Data terlalu banyak untuk diunduh. Pilih satu sesi, lalu coba lagi."
            : excel
              ? "File Excel gagal diunduh. Periksa hak akses dan koneksi Anda."
              : "File CSV gagal diunduh. Periksa hak akses dan koneksi Anda.",
        );
      return;
    }
    const file =
      typeof result.data === "string"
        ? new Blob(
            [
              result.data.startsWith("\ufeff")
                ? result.data
                : "\ufeff" + result.data,
            ],
            { type: "text/csv;charset=utf-8" },
          )
        : result.data;
    const url = URL.createObjectURL(file),
      link = document.createElement("a");
    link.href = url;
    link.download = excel
      ? "wedding-report-rsvp.xlsx"
      : `wedding-report-${selected.toLowerCase().replaceAll("_", "-")}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage(
      excel
        ? "File Excel sesuai filter telah diunduh. Jaga kerahasiaan catatan makanan."
        : "File CSV sesuai filter telah diunduh. Jaga kerahasiaan catatan makanan dan data petugas.",
    );
  }
  return (
    <div className="checkin-workspace">
      <Card variant="paper">
        <h2>Filter laporan RSVP</h2>
        <p>
          Hanya mengubah laporan RSVP dan unduhan di bawah. Laporan katering
          memakai filternya sendiri.
        </p>
        <Label>
          Sertakan undangan yang diarsipkan
          <input
            type="checkbox"
            checked={archived}
            disabled={exporting}
            onChange={(e) => {
              changed();
              setArchived(e.target.checked);
            }}
          />
        </Label>
        <Label>
          Sesi acara
          <NativeSelect
            value={eventId}
            disabled={exporting}
            onChange={(e) => {
              changed();
              setEvent(e.target.value);
            }}
          >
            <option value="">Semua sesi</option>
            {eventOptions.map((event) => (
              <option key={event.id} value={event.id}>
                {event.name}
                {event.isActive ? "" : " (nonaktif)"}
              </option>
            ))}
          </NativeSelect>
        </Label>
        <Button
          variant="secondary"
          disabled={loading || exporting}
          onClick={() => {
            changed();
            setReload((n) => n + 1);
          }}
        >
          Muat ulang laporan
        </Button>
      </Card>
      <p role="status">
        {loading
          ? "Memuat laporan…"
          : exporting
            ? "Menyiapkan unduhan…"
            : message}
      </p>
      {!loading && summary && rows && (
        <>
          <p>
            Ringkasan diperbarui pada{" "}
            {new Intl.DateTimeFormat("id-ID", {
              timeZone: "Asia/Jakarta",
              dateStyle: "medium",
              timeStyle: "medium",
            }).format(new Date(summary.generatedAt))}{" "}
            WIB. File yang diunduh kemudian dapat memuat konfirmasi terbaru.
          </p>
          <Card variant="paper">
            <h2>Perkiraan tamu dan riwayat kehadiran</h2>
            <p>
              Perkiraan jumlah tamu berasal dari RSVP tiap sesi. Tamu yang hadir
              di beberapa sesi dihitung di setiap sesi. Jumlah kehadiran hanya
              mencakup catatan digital. Catatan di buku tamu fisik tidak
              termasuk.
            </p>
            <Table className="report-table">
              <caption>Kehadiran per sesi</caption>
              <thead>
                <tr>
                  {[
                    "Sesi",
                    "Perkiraan jumlah tamu",
                    "Tamu tercatat hadir",
                    "Perkiraan jumlah undangan hadir",
                    "Undangan tercatat hadir",
                    "Tanpa catatan kehadiran digital",
                  ].map((label) => (
                    <th key={label} scope="col">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {summary.events.map((e) => (
                  <tr key={e.id}>
                    <th scope="row">{e.name}</th>
                    <td>{e.expectedAttendeeCount}</td>
                    <td>{e.actualAttendeeCount}</td>
                    <td>{e.expectedHouseholds}</td>
                    <td>{e.checkedInHouseholds}</td>
                    <td>{e.notArrivedHouseholds}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {summary.events.length === 0 && (
              <p>Tidak ada sesi yang sesuai dengan filter ini.</p>
            )}
            <Button
              disabled={exporting}
              onClick={() => void download("SUMMARY")}
            >
              Unduh ringkasan per sesi (CSV)
            </Button>
          </Card>
          <Card variant="paper">
            <h2>Ringkasan per pihak</h2>
            <Table className="report-table">
              <caption>RSVP per pihak tamu</caption>
              <thead>
                <tr>
                  {[
                    "Pihak",
                    "Undangan",
                    "Hadir",
                    "Tidak hadir",
                    "Belum menjawab",
                    "Jumlah tamu hadir",
                  ].map((label) => (
                    <th key={label} scope="col">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {summary.sides.map((s) => (
                  <tr key={s.side ?? "UNASSIGNED"}>
                    <th scope="row">{sideLabel(s.side)}</th>
                    <td>{s.invitations}</td>
                    <td>{s.accepted}</td>
                    <td>{s.declined}</td>
                    <td>{s.pending}</td>
                    <td>{s.attendingHeadcount}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
          <Card variant="paper">
            <h2>Rincian per undangan</h2>
            <Label>
              Jenis laporan
              <NativeSelect
                value={kind}
                disabled={exporting}
                onChange={(e) => {
                  changed();
                  setKind(e.target.value as api.ReportKind);
                }}
              >
                <option value="RSVP">RSVP dan catatan makanan</option>
                <option value="CHECKIN">Riwayat kehadiran</option>
                <option value="NOT_ARRIVED">
                  Tanpa catatan kehadiran digital
                </option>
              </NativeSelect>
            </Label>
            {rows.items.length === 0 ? (
              <p>Tidak ada undangan yang sesuai dengan filter ini.</p>
            ) : (
              <Table className="report-table">
                <caption>
                  {kind === "RSVP"
                    ? "Satu baris per undangan"
                    : "Satu baris per undangan dan sesi"}
                </caption>
                <thead>
                  <tr>
                    {[
                      "Undangan",
                      "RSVP",
                      "Jumlah tamu dalam RSVP",
                      "Catatan makanan",
                      ...(kind === "RSVP"
                        ? []
                        : ["Sesi", "Perkiraan jumlah tamu"]),
                      ...(kind === "CHECKIN"
                        ? [
                            "Jumlah tamu tercatat hadir",
                            "Waktu pencatatan kehadiran (WIB)",
                            "Metode / petugas",
                          ]
                        : []),
                    ].map((label) => (
                      <th scope="col" key={label}>
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.items.map((r) => (
                    <tr key={`${r.invitationId}-${r.eventId ?? "rsvp"}`}>
                      <th scope="row">
                        {r.displayName}
                        {r.invitationStatus === "ARCHIVED"
                          ? " (diarsipkan)"
                          : ""}
                      </th>
                      <td>{rsvpStatusLabels[r.rsvpStatus]}</td>
                      <td>{r.rsvpHouseholdSize}</td>
                      <td>{r.dietaryNotes ?? "—"}</td>
                      {kind !== "RSVP" && (
                        <>
                          <td>{r.eventName ?? "—"}</td>
                          <td>{r.expectedAttendeeCount ?? "—"}</td>
                        </>
                      )}
                      {kind === "CHECKIN" && (
                        <>
                          <td>{r.actualAttendeeCount ?? "—"}</td>
                          <td>
                            {r.checkedInAt
                              ? new Intl.DateTimeFormat("id-ID", {
                                  timeZone: "Asia/Jakarta",
                                  dateStyle: "short",
                                  timeStyle: "short",
                                }).format(new Date(r.checkedInAt))
                              : "—"}
                          </td>
                          <td>
                            {r.method === "MANUAL"
                              ? "Manual"
                              : (r.method ?? "—")}{" "}
                            {r.operatorEmail ?? ""}
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
            <p>
              Halaman {rows.page.number} dari{" "}
              {Math.max(1, rows.page.totalPages)} · {rows.page.totalItems} baris
            </p>
            <Button
              variant="secondary"
              disabled={exporting || page <= 1}
              onClick={() => {
                setLoading(true);
                setPage((n) => n - 1);
              }}
            >
              Halaman sebelumnya
            </Button>
            <Button
              variant="secondary"
              disabled={exporting || page >= rows.page.totalPages}
              onClick={() => {
                setLoading(true);
                setPage((n) => n + 1);
              }}
            >
              Halaman berikutnya
            </Button>
            <div className="invitation-actions">
              <Button
                type="button"
                disabled={exporting}
                onClick={() => void download(kind)}
              >
                Unduh rincian undangan (CSV)
              </Button>
              {kind === "RSVP" && (
                <Button
                  variant="secondary"
                  type="button"
                  lang="id"
                  disabled={exporting}
                  onClick={() => void download("RSVP_XLSX")}
                >
                  Unduh Excel (.xlsx)
                </Button>
              )}
            </div>
          </Card>
        </>
      )}
      {!loading && !summary && (
        <Button
          variant="secondary"
          onClick={() => {
            setLoading(true);
            setReload((n) => n + 1);
          }}
        >
          Coba muat laporan lagi
        </Button>
      )}
    </div>
  );
}
