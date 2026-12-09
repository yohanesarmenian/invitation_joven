"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as api from "../src/reports/client";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { Button } from "./ui/button";
import { NativeSelect } from "./ui/native-select";
import { Card, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { Checkbox } from "./ui/checkbox";
import { Field, FieldLabel } from "./ui/field";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";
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
    <div className="flex flex-col gap-6">
      <Card variant="paper" className="flex flex-col gap-4">
        <CardHeader>
          <CardTitle asChild>
            <h2 className="text-lg">Filter laporan RSVP</h2>
          </CardTitle>
          <CardDescription>
            Hanya mengubah laporan RSVP dan unduhan di bawah. Laporan katering
            memakai filternya sendiri.
          </CardDescription>
        </CardHeader>
        <Field orientation="horizontal">
          <Checkbox
            id="report-archived"
            checked={archived}
            disabled={exporting}
            onCheckedChange={(checked) => {
              changed();
              setArchived(checked === true);
            }}
          />
          <FieldLabel htmlFor="report-archived">
            Sertakan undangan yang diarsipkan
          </FieldLabel>
        </Field>
        <Field>
          <FieldLabel htmlFor="report-event">Sesi acara</FieldLabel>
          <NativeSelect
            id="report-event"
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
        </Field>
        <Button
          variant="secondary"
          className="self-start"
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
          <Card variant="paper" className="flex flex-col gap-4">
            <CardHeader>
              <CardTitle asChild>
                <h2 className="text-lg">
                  Perkiraan tamu dan riwayat kehadiran
                </h2>
              </CardTitle>
              <CardDescription>
                Perkiraan jumlah tamu berasal dari RSVP tiap sesi. Tamu yang
                hadir di beberapa sesi dihitung di setiap sesi. Jumlah kehadiran
                hanya mencakup catatan digital. Catatan di buku tamu fisik tidak
                termasuk.
              </CardDescription>
            </CardHeader>
            <Table className="wrap-normal [&_th]:whitespace-normal">
              <TableCaption>Kehadiran per sesi</TableCaption>
              <TableHeader>
                <TableRow>
                  {[
                    "Sesi",
                    "Perkiraan jumlah tamu",
                    "Tamu tercatat hadir",
                    "Perkiraan jumlah undangan hadir",
                    "Undangan tercatat hadir",
                    "Tanpa catatan kehadiran digital",
                  ].map((label) => (
                    <TableHead key={label} scope="col">
                      {label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.events.map((e) => (
                  <TableRow key={e.id}>
                    <TableHead scope="row">{e.name}</TableHead>
                    <TableCell>{e.expectedAttendeeCount}</TableCell>
                    <TableCell>{e.actualAttendeeCount}</TableCell>
                    <TableCell>{e.expectedHouseholds}</TableCell>
                    <TableCell>{e.checkedInHouseholds}</TableCell>
                    <TableCell>{e.notArrivedHouseholds}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {summary.events.length === 0 && (
              <p>Tidak ada sesi yang sesuai dengan filter ini.</p>
            )}
            <Button
              className="self-start"
              disabled={exporting}
              onClick={() => void download("SUMMARY")}
            >
              Unduh ringkasan per sesi (CSV)
            </Button>
          </Card>
          <Card variant="paper" className="flex flex-col gap-4">
            <CardTitle asChild>
              <h2 className="text-lg">Ringkasan per pihak</h2>
            </CardTitle>
            <Table className="wrap-normal [&_th]:whitespace-normal">
              <TableCaption>RSVP per pihak tamu</TableCaption>
              <TableHeader>
                <TableRow>
                  {[
                    "Pihak",
                    "Undangan",
                    "Hadir",
                    "Tidak hadir",
                    "Belum menjawab",
                    "Jumlah tamu hadir",
                  ].map((label) => (
                    <TableHead key={label} scope="col">
                      {label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.sides.map((s) => (
                  <TableRow key={s.side ?? "UNASSIGNED"}>
                    <TableHead scope="row">{sideLabel(s.side)}</TableHead>
                    <TableCell>{s.invitations}</TableCell>
                    <TableCell>{s.accepted}</TableCell>
                    <TableCell>{s.declined}</TableCell>
                    <TableCell>{s.pending}</TableCell>
                    <TableCell>{s.attendingHeadcount}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <Card variant="paper" className="flex flex-col gap-4">
            <CardTitle asChild>
              <h2 className="text-lg">Rincian per undangan</h2>
            </CardTitle>
            <Field>
              <FieldLabel htmlFor="report-kind">Jenis laporan</FieldLabel>
              <NativeSelect
                id="report-kind"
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
            </Field>
            {rows.items.length === 0 ? (
              <p>Tidak ada undangan yang sesuai dengan filter ini.</p>
            ) : (
              <Table className="wrap-normal [&_th]:whitespace-normal">
                <TableCaption>
                  {kind === "RSVP"
                    ? "Satu baris per undangan"
                    : "Satu baris per undangan dan sesi"}
                </TableCaption>
                <TableHeader>
                  <TableRow>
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
                      <TableHead scope="col" key={label}>
                        {label}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.items.map((r) => (
                    <TableRow key={`${r.invitationId}-${r.eventId ?? "rsvp"}`}>
                      <TableHead scope="row">
                        {r.displayName}
                        {r.invitationStatus === "ARCHIVED"
                          ? " (diarsipkan)"
                          : ""}
                      </TableHead>
                      <TableCell>{rsvpStatusLabels[r.rsvpStatus]}</TableCell>
                      <TableCell>{r.rsvpHouseholdSize}</TableCell>
                      <TableCell>{r.dietaryNotes ?? "—"}</TableCell>
                      {kind !== "RSVP" && (
                        <>
                          <TableCell>{r.eventName ?? "—"}</TableCell>
                          <TableCell>
                            {r.expectedAttendeeCount ?? "—"}
                          </TableCell>
                        </>
                      )}
                      {kind === "CHECKIN" && (
                        <>
                          <TableCell>{r.actualAttendeeCount ?? "—"}</TableCell>
                          <TableCell>
                            {r.checkedInAt
                              ? new Intl.DateTimeFormat("id-ID", {
                                  timeZone: "Asia/Jakarta",
                                  dateStyle: "short",
                                  timeStyle: "short",
                                }).format(new Date(r.checkedInAt))
                              : "—"}
                          </TableCell>
                          <TableCell>
                            {r.method === "MANUAL"
                              ? "Manual"
                              : (r.method ?? "—")}{" "}
                            {r.operatorEmail ?? ""}
                          </TableCell>
                        </>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            <p className="text-sm text-muted-foreground">
              Halaman {rows.page.number} dari{" "}
              {Math.max(1, rows.page.totalPages)} · {rows.page.totalItems} baris
            </p>
            <div className="flex flex-wrap gap-2">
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
            </div>
            <div className="flex flex-wrap gap-2">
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
