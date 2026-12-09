"use client";
import { toast } from "sonner";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as api from "../src/reports/client";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { Button } from "./ui/button";
import { FormSelect } from "./form-select";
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
import { RsvpStatusBadge } from "./status-badge";

const reportKindOptions = [
  ["RSVP", "RSVP dan catatan makanan"],
  ["CHECKIN", "Riwayat check-in"],
  ["NOT_ARRIVED", "Belum check-in"],
] as const;

// Column headers stay on one line; row headers (names) may wrap.
const reportTable = "wrap-normal [&_tbody_th]:whitespace-normal";

export function ReportsWorkspace({
  initial,
}: {
  /** Server-read first paint for the default filters; skips the first browser read. */
  initial?: { summary: api.Summary; list: api.ReportList };
} = {}) {
  const router = useRouter(),
    epoch = useRef(0),
    exportLock = useRef(false);
  const [summary, setSummary] = useState(initial?.summary ?? null),
    [rows, setRows] = useState(initial?.list ?? null),
    [eventId, setEvent] = useState(""),
    [archived, setArchived] = useState(false),
    [kind, setKind] = useState<api.ReportKind>("RSVP"),
    [page, setPage] = useState(1),
    [reload, setReload] = useState(0),
    [loading, setLoading] = useState(!initial),
    [message, setMessage] = useState(""),
    [exporting, setExporting] = useState(false);
  const [eventOptions, setEventOptions] = useState<api.Summary["events"]>(
    initial?.summary.events ?? [],
  );
  const readKey = `${archived}|${eventId}|${kind}|${page}|${reload}`;
  // A ref, not a flag: StrictMode re-runs the effect and must skip it again.
  const skip = useRef(initial ? readKey : "");
  useEffect(() => {
    if (readKey === skip.current) return;
    skip.current = "";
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
            : "Belum dapat memuat laporan. Coba lagi.",
        );
      },
    );
    return () => {
      live = false;
    };
  }, [archived, eventId, kind, page, reload, router, readKey]);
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
            ? "Tidak dapat mengunduh karena datanya terlalu banyak. Pilih satu acara, lalu coba lagi."
            : excel
              ? "Belum dapat mengunduh berkas Excel. Coba lagi."
              : "Belum dapat mengunduh berkas CSV. Coba lagi.",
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
    toast.success(
      excel
        ? "Berkas Excel diunduh. Jaga kerahasiaan catatan makanan."
        : "Berkas CSV diunduh. Jaga kerahasiaan catatan makanan dan data staf.",
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <Card variant="paper" className="flex flex-col gap-4">
        <CardHeader>
          <CardTitle asChild>
            <h2 className="text-base">Filter laporan RSVP</h2>
          </CardTitle>
          <CardDescription>
            Hanya mengubah laporan RSVP dan unduhan di bawah. Laporan katering
            memakai filternya sendiri.
          </CardDescription>
        </CardHeader>
        <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
          <Field className="sm:w-64">
            <FieldLabel htmlFor="report-event">Acara</FieldLabel>
            <FormSelect
              id="report-event"
              value={eventId}
              disabled={exporting}
              emptyLabel="Semua acara"
              options={eventOptions.map((event) => [
                event.id,
                event.isActive ? event.name : `${event.name} · Nonaktif`,
              ])}
              onValueChange={(id) => {
                changed();
                setEvent(id);
              }}
            />
          </Field>
          <Field orientation="horizontal" className="min-h-9 w-auto">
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
        </div>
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
            WIB. Berkas yang diunduh kemudian dapat memuat RSVP terbaru.
          </p>
          <Card variant="paper" className="flex flex-col gap-4">
            <CardHeader>
              <CardTitle asChild>
                <h2 className="text-base">
                  Perkiraan tamu dan riwayat check-in
                </h2>
              </CardTitle>
              <CardDescription>
                Perkiraan jumlah tamu berasal dari RSVP tiap acara, jadi tamu
                yang hadir di beberapa acara dihitung di setiap acara. Check-in
                hanya mencakup catatan digital, bukan buku tamu fisik.
              </CardDescription>
            </CardHeader>
            <Table className={reportTable}>
              <TableCaption>Kehadiran per acara</TableCaption>
              <TableHeader>
                <TableRow>
                  {[
                    "Acara",
                    "Perkiraan tamu",
                    "Tamu datang",
                    "Perkiraan undangan",
                    "Undangan datang",
                    "Belum check-in",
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
            {summary.events.length === 0 && <p>Tidak ada acara yang cocok</p>}
            <Button
              variant="secondary"
              className="self-start"
              disabled={exporting}
              onClick={() => void download("SUMMARY")}
            >
              Unduh ringkasan per acara (CSV)
            </Button>
          </Card>
          <Card variant="paper" className="flex flex-col gap-4">
            <CardTitle asChild>
              <h2 className="text-base">Ringkasan per pihak</h2>
            </CardTitle>
            <Table className={reportTable}>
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
              <h2 className="text-base">Rincian per undangan</h2>
            </CardTitle>
            <Field>
              <FieldLabel htmlFor="report-kind">Jenis laporan</FieldLabel>
              <FormSelect
                id="report-kind"
                value={kind}
                disabled={exporting}
                options={reportKindOptions}
                onValueChange={(next) => {
                  changed();
                  setKind(next as api.ReportKind);
                }}
              />
            </Field>
            {rows.items.length === 0 ? (
              <p>Tidak ada undangan yang cocok</p>
            ) : (
              <Table className={reportTable}>
                <TableCaption>
                  {kind === "RSVP"
                    ? "Satu baris per undangan"
                    : "Satu baris per undangan dan acara"}
                </TableCaption>
                <TableHeader>
                  <TableRow>
                    {[
                      "Undangan",
                      "RSVP",
                      "Jumlah tamu",
                      "Catatan makanan",
                      ...(kind === "RSVP" ? [] : ["Acara", "Perkiraan"]),
                      ...(kind === "CHECKIN"
                        ? ["Tamu datang", "Check-in (WIB)", "Metode / staf"]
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
                      <TableCell>
                        <RsvpStatusBadge status={r.rsvpStatus} />
                      </TableCell>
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
                              ? "Dicatat pemilik"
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
                Sebelumnya
              </Button>
              <Button
                variant="secondary"
                disabled={exporting || page >= rows.page.totalPages}
                onClick={() => {
                  setLoading(true);
                  setPage((n) => n + 1);
                }}
              >
                Berikutnya
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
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
