"use client";
import { formatWib } from "../src/forms/wib-date-time";
import { toast } from "sonner";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as api from "../src/reports/client";
import { sessionEnded } from "../src/auth/session-expiry";
import { Button } from "./ui/button";
import { FormSelect } from "./form-select";
import { Card, CardHeader, CardTitle } from "./ui/card";
import { InfoTip } from "./info-tip";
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
import { ListFooter } from "./list-footer";
import { ActionFeedback } from "./action-feedback";
import { homeLink, LoadError, PageError } from "./page-error";
import { StatusTabs } from "./status-tabs";
import { ClampedText } from "./clamped-text";

type RsvpStatus = api.RsvpStatusFilter | "";
const statusOptions = [
  ["ACCEPTED", "Hadir", "accepted"],
  ["PENDING", "Belum menjawab", "pending"],
  ["DECLINED", "Tidak hadir", "declined"],
  ["NOT_REQUIRED", "Tanpa RSVP", "notRequired"],
  ["", "Semua", "invitations"],
] as const;

function ReportTable({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null);
  const hint = useId();
  const [scrollable, setScrollable] = useState(false);
  useEffect(() => {
    const region = container.current;
    if (!region) return;
    const measure = () =>
      setScrollable(region.scrollWidth > region.clientWidth);
    measure();
    // Both the panel width and the table content can change independently.
    const observer = new ResizeObserver(measure);
    observer.observe(region);
    if (region.firstElementChild) observer.observe(region.firstElementChild);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      {scrollable && (
        <p className="text-sm text-muted-foreground" id={hint}>
          Geser tabel untuk melihat kolom lainnya.
        </p>
      )}
      <Table
        className="wrap-normal [&_tbody_th]:whitespace-normal"
        containerProps={{
          ref: container,
          ...(scrollable
            ? {
                role: "region",
                "aria-label": label,
                "aria-describedby": hint,
                tabIndex: 0,
              }
            : {}),
        }}
      >
        <TableCaption>{label}</TableCaption>
        {children}
      </Table>
    </>
  );
}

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
    [rsvpStatus, setRsvpStatus] = useState<RsvpStatus>("ACCEPTED"),
    [page, setPage] = useState(1),
    [reload, setReload] = useState(0),
    [loading, setLoading] = useState(!initial),
    [message, setMessage] = useState(""),
    [readError, setReadError] = useState<"failed" | "forbidden" | null>(null),
    [exporting, setExporting] = useState(false);
  const [eventOptions, setEventOptions] = useState<api.Summary["events"]>(
    initial?.summary.events ?? [],
  );
  const readKey = `${archived}|${eventId}|${rsvpStatus}|${page}|${reload}`;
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
    void Promise.all([
      api.summary(filter),
      api.list(filter, "RSVP", page, rsvpStatus || undefined),
    ]).then(([s, r]) => {
      if (!live) return;
      setLoading(false);
      if (s.kind === "ok" && r.kind === "ok") {
        setSummary(s.data);
        if (!eventId) setEventOptions(s.data.events);
        setRows(r.data);
        setMessage("");
        setReadError(null);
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
        sessionEnded();
        return;
      }
      setReadError(
        [s, r].some(
          (result) => result.kind === "error" && result.code === "FORBIDDEN",
        )
          ? "forbidden"
          : "failed",
      );
    });
    return () => {
      live = false;
    };
  }, [archived, eventId, rsvpStatus, page, reload, router, readKey]);
  function changed() {
    epoch.current++;
    setLoading(true);
    setMessage("");
    setPage(1);
  }
  function refresh() {
    changed();
    setReload((n) => n + 1);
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
      if (result.code === "UNAUTHENTICATED") sessionEnded();
      else
        setMessage(
          result.code === "REPORT_TOO_LARGE"
            ? "Tidak dapat mengunduh karena datanya terlalu banyak. Pilih satu acara, lalu coba lagi."
            : excel
              ? "Belum dapat mengunduh file Excel. Coba lagi."
              : "Belum dapat mengunduh file CSV. Coba lagi.",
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
        ? "File Excel diunduh. Jaga kerahasiaan catatan makanan."
        : "File CSV diunduh. Jaga kerahasiaan catatan makanan dan data staf.",
    );
  }
  // Same event scope as the row counts: the chosen event, or every listed event.
  const eventColumns = (summary?.events ?? []).filter(
    (event) => !eventId || event.id === eventId,
  );
  const sideTotal = (key: (typeof statusOptions)[number][2]) =>
    (summary?.sides ?? []).reduce((sum, side) => sum + side[key], 0);
  // "Tanpa RSVP" shows only once an event skips RSVP, so most weddings keep today's layout.
  const notRequired = sideTotal("notRequired") > 0;
  return (
    <div className="flex flex-col gap-6">
      <Card className="flex flex-col gap-4" aria-label="Filter laporan RSVP">
        <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
          <Field className="sm:w-64">
            <div className="flex items-center gap-1">
              <FieldLabel htmlFor="report-event">Acara</FieldLabel>
              <InfoTip
                label="Tentang filter laporan RSVP"
                text="Hanya mengubah laporan RSVP dan unduhan di bawah. Laporan katering memakai filternya sendiri."
              />
            </div>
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
          {!readError && (
            <Button
              variant="secondary"
              disabled={loading || exporting}
              onClick={refresh}
            >
              Muat ulang laporan
            </Button>
          )}
        </div>
      </Card>
      <p role="status">
        {loading ? "Memuat laporan…" : exporting ? "Menyiapkan unduhan…" : ""}
      </p>
      {!loading &&
        (readError === "forbidden" ? (
          <PageError title="Akses tidak tersedia" link={homeLink}>
            Akun Anda tidak memiliki akses ke laporan.
          </PageError>
        ) : readError === "failed" ? (
          <LoadError subject="laporan" retry={refresh} />
        ) : null)}
      <ActionFeedback tone="error">{message}</ActionFeedback>
      {!loading && summary && rows && (
        <>
          <p className="text-sm text-muted-foreground">
            Ringkasan diperbarui pada {formatWib(summary.generatedAt)}. File
            yang diunduh kemudian dapat memuat RSVP terbaru.
          </p>
          <Card className="flex flex-col gap-4">
            <CardHeader className="flex-row items-center gap-1">
              <CardTitle asChild>
                <h2 className="text-base">Perkiraan tamu per acara</h2>
              </CardTitle>
              <InfoTip
                label="Tentang perkiraan tamu per acara"
                text="Dari RSVP. Tamu yang hadir di beberapa acara dihitung di setiap acara."
              />
            </CardHeader>
            <ReportTable label="Kehadiran per acara">
              <TableHeader>
                <TableRow>
                  {["Acara", "Perkiraan tamu", "Perkiraan undangan"].map(
                    (label) => (
                      <TableHead key={label} scope="col">
                        {label}
                      </TableHead>
                    ),
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.events.map((e) => (
                  <TableRow key={e.id}>
                    <TableHead scope="row">{e.name}</TableHead>
                    <TableCell>{e.expectedAttendeeCount}</TableCell>
                    <TableCell>{e.expectedHouseholds}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </ReportTable>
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
          <Card className="flex flex-col gap-4">
            <CardTitle asChild>
              <h2 className="text-base">Ringkasan per pihak</h2>
            </CardTitle>
            <ReportTable label="RSVP per pihak tamu">
              <TableHeader>
                <TableRow>
                  {[
                    "Pihak",
                    "Undangan",
                    "Hadir",
                    "Tidak hadir",
                    "Belum menjawab",
                    ...(notRequired ? ["Tanpa RSVP"] : []),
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
                    {notRequired && <TableCell>{s.notRequired}</TableCell>}
                    <TableCell>{s.attendingHeadcount}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </ReportTable>
          </Card>
          <Card className="flex flex-col gap-4">
            <CardTitle asChild>
              <h2 className="text-base">Rincian per undangan</h2>
            </CardTitle>
            <StatusTabs
              label="Saring rincian menurut jawaban RSVP"
              value={rsvpStatus}
              options={statusOptions
                .filter(
                  ([status]) =>
                    status !== "NOT_REQUIRED" ||
                    notRequired ||
                    rsvpStatus === status,
                )
                .map(
                  ([status, text, key]) =>
                    [status, text, sideTotal(key)] as const,
                )}
              href={() => "/reports?tab=rsvp"}
              onChange={(status) => {
                changed();
                setRsvpStatus(status);
              }}
            />
            {rows.items.length === 0 ? (
              <p>Tidak ada undangan yang cocok</p>
            ) : (
              <ReportTable label="Satu baris per undangan">
                <TableHeader>
                  <TableRow>
                    {[
                      "Undangan",
                      "RSVP",
                      ...eventColumns.map((event) => event.name),
                      "Catatan makanan",
                    ].map((label, index) => (
                      <TableHead scope="col" key={`${index}-${label}`}>
                        {label}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.items.map((r) => (
                    <TableRow key={`${r.invitationId}-${r.eventId ?? "rsvp"}`}>
                      <TableHead scope="row">
                        <Link
                          href={
                            r.rsvpId
                              ? `/rsvps/${r.rsvpId}`
                              : `/invitations/${r.invitationId}`
                          }
                          prefetch={false}
                          className="underline underline-offset-4"
                        >
                          {r.displayName}
                        </Link>
                        {r.invitationStatus === "ARCHIVED"
                          ? " (diarsipkan)"
                          : ""}
                        {r.rsvpStatus === "ACCEPTED" && (
                          <span className="block text-sm font-normal text-muted-foreground">
                            {r.adultCount} dewasa
                            {r.childCount ? ` · ${r.childCount} anak` : ""}
                          </span>
                        )}
                      </TableHead>
                      <TableCell>
                        <RsvpStatusBadge
                          status={r.rsvpStatus}
                          rsvpRequired={r.rsvpRequired}
                        />
                      </TableCell>
                      {eventColumns.map((event) => {
                        const people = r.eventCounts.find(
                          (count) => count.eventId === event.id,
                        )?.expectedAttendeeCount;
                        return (
                          <TableCell key={event.id} className="tabular-nums">
                            {people ?? "—"}
                          </TableCell>
                        );
                      })}
                      <TableCell>
                        {r.dietaryNotes ? (
                          <ClampedText
                            text={r.dietaryNotes}
                            className="max-w-80 min-w-48"
                          />
                        ) : (
                          "—"
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </ReportTable>
            )}
            {rows.items.length > 0 && (
              <ListFooter
                label="Navigasi halaman laporan RSVP"
                noun="baris"
                page={rows.page}
                shown={rows.items.length}
                disabled={exporting}
                onPage={(n) => {
                  setLoading(true);
                  setPage(n);
                }}
              />
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                type="button"
                disabled={exporting}
                onClick={() => void download("RSVP")}
              >
                Unduh rincian undangan (CSV)
              </Button>
              <Button
                variant="secondary"
                type="button"
                lang="id"
                disabled={exporting}
                onClick={() => void download("RSVP_XLSX")}
              >
                Unduh Excel (.xlsx)
              </Button>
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
