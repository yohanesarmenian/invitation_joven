"use client";
import { formatWib } from "../src/forms/wib-date-time";
import { toast } from "sonner";

import Link from "next/link";
import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  cateringComparison,
  cateringLive,
  cateringSnapshots,
  freezeCatering,
  type CateringComparison,
  type CateringLive,
  type CateringSnapshot,
  type FreezeCatering,
} from "../src/reports/client";
import { sessionEnded } from "../src/auth/session-expiry";
import { currentSession } from "../src/auth/browser-client";
import { ActionFeedback } from "./action-feedback";
import { cn } from "../lib/utils";
import { InfoTip } from "./info-tip";
import { LoadError } from "./page-error";
import { RsvpStatusBadge } from "./status-badge";
import { Button } from "./ui/button";
import { FormSelect } from "./form-select";
import { Card } from "./ui/card";
import { Checkbox } from "./ui/checkbox";
import { Field, FieldLabel, FieldLegend, FieldSet } from "./ui/field";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";

// Column headers stay on one line; row headers (names) may wrap.
const reportTable = "wrap-normal [&_tbody_th]:whitespace-normal";
// Count tables: numbers right-aligned under right-aligned headers, so digits line up.
const countTable = `${reportTable} [&_td]:text-right [&_td]:tabular-nums [&_thead_th:not(:first-child)]:text-right`;

type EventRow = { id: string; name: string };
type Column<Row> = {
  label: string;
  tip?: string;
  value: (row: Row, index: number) => ReactNode;
};

// Snapshots taken before the flag existed have no `rsvpRequired`; they read as asking for RSVP.
const rsvpCount = (event: { rsvpRequired?: boolean }, value: number) =>
  event.rsvpRequired === false ? (
    <RsvpStatusBadge status="PENDING" rsvpRequired={false} />
  ) : (
    value
  );
const liveColumns: Column<CateringLive["totals"]["events"][number]>[] = [
  {
    label: "Dari RSVP",
    tip: "Orang yang diperkirakan hadir di acara ini menurut jawaban RSVP.",
    value: (event) => rsvpCount(event, event.rsvpExpected),
  },
  {
    label: "Penyesuaian",
    tip: "Penyesuaian kapasitas di lokasi untuk acara ini. Sudah termasuk dalam total.",
    value: (event) => signed(event.capacityAdjustment),
  },
  {
    label: "Total orang",
    tip: "Dari RSVP ditambah penyesuaian. Berlaku untuk acara ini saja.",
    value: (event) => event.expected,
  },
];
// Digital check-in is paused, so adjustments are usually zero; then one column says it all.
const simpleLiveColumns: typeof liveColumns = [
  {
    label: "Perkiraan orang",
    tip: "Orang yang diperkirakan hadir di acara ini menurut jawaban RSVP.",
    value: (event) => rsvpCount(event, event.expected),
  },
];

function ColumnLabel({ label, tip }: { label: string; tip?: string }) {
  if (!tip) return label;
  return (
    <span className="inline-flex items-center gap-1">
      {label}
      <InfoTip label={`Tentang kolom ${label}`} text={tip} />
    </span>
  );
}

/** Counts per event: a table from `sm` up, one card per event on phones. The last column is the headline figure. */
function EventCounts<Row extends EventRow>({
  caption,
  rows,
  columns,
}: {
  caption: string;
  rows: Row[];
  columns: Column<Row>[];
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="font-medium">
        Perkiraan orang per acara
      </h3>
      {rows.length > 1 && (
        <p className="text-sm text-muted-foreground">
          Tamu yang hadir di dua acara dihitung di masing-masing acara.
        </p>
      )}
      <ul aria-label={caption} className="flex flex-col gap-3 sm:hidden">
        {rows.map((row, index) => (
          <li key={row.id} className="rounded-lg border p-3">
            <h4 className="font-medium">{row.name}</h4>
            <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
              {columns.map((column, at) => {
                const headline = at === columns.length - 1;
                const ruled = headline && columns.length > 1 && "border-t pt-1";
                return (
                  <Fragment key={column.label}>
                    <dt
                      className={cn(
                        headline ? "font-medium" : "text-muted-foreground",
                        ruled,
                      )}
                    >
                      <ColumnLabel {...column} />
                    </dt>
                    <dd
                      className={cn(
                        "text-right tabular-nums",
                        headline && "text-base font-semibold",
                        ruled,
                      )}
                    >
                      {column.value(row, index)}
                    </dd>
                  </Fragment>
                );
              })}
            </dl>
          </li>
        ))}
      </ul>
      <Table className={countTable} containerClassName="max-sm:hidden">
        <TableCaption>{caption}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Acara</TableHead>
            {columns.map((column) => (
              <TableHead scope="col" key={column.label}>
                <ColumnLabel {...column} />
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, index) => (
            <TableRow key={row.id}>
              <TableHead scope="row">{row.name}</TableHead>
              {columns.map((column) => (
                <TableCell key={column.label}>
                  {column.value(row, index)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

const viewLabels = {
  LIVE: "Terkini",
  FROZEN: "Versi resmi",
  CHANGES: "Perubahan",
};

const reportLabels: Record<string, string> = {
  ACCEPTED: "Hadir",
  DECLINED: "Tidak hadir",
  PENDING: "Belum menjawab",
  SESSION_ADDED: "Acara ditambahkan",
  NEW_INVITATION: "Undangan baru",
  ENTERED_SCOPE: "Masuk dalam cakupan laporan",
  LEFT_SCOPE: "Keluar dari cakupan laporan",
  WALK_IN: "Tamu datang langsung",
  ARCHIVED: "Undangan diarsipkan",
  RESTORED: "Undangan dipulihkan dari arsip",
  RSVP_STATUS_CHANGED: "Status RSVP berubah",
  SESSION_PARTICIPATION_CHANGED: "Keikutsertaan dalam acara berubah",
  INVITEE_COUNT_CHANGED: "Jumlah tamu diundang berubah",
  EXPECTED_INCREASED: "Perkiraan jumlah tamu bertambah",
  EXPECTED_DECREASED: "Perkiraan jumlah tamu berkurang",
  CAPACITY_ADJUSTMENT_CHANGED: "Penyesuaian kapasitas berubah",
  RECEPTION_CAPACITY_LEDGER: "Catatan penyesuaian kapasitas di lokasi",
  CHANGE_CAUSE_NOT_VERIFIABLE: "Penyebab perubahan belum dapat dipastikan",
  INITIAL_SUBMISSION: "RSVP pertama",
  GUEST_UPDATE: "Diubah oleh tamu",
  OWNER_OVERRIDE: "Diubah oleh pemilik",
  EXCEL_IMPORT: "Diisi lewat impor Excel",
  EVENT_REMOVED: "Acara dihapus oleh pemilik",
  ON_SITE_RSVP: "RSVP di lokasi",
};

function reportLabel(code: string): string {
  const revision = /^LATEST_RSVP_REVISION_(\d+): (.+)$/.exec(code);
  if (revision) {
    const action = reportLabels[revision[2]!] ?? revision[2];
    return `Revisi RSVP terbaru (${revision[1]}): ${action}`;
  }
  return reportLabels[code] ?? code;
}

const signed = (value: number) => (value > 0 ? `+${value}` : `${value}`);

function statusText(status: string | null) {
  return status === null ? "Di luar cakupan" : reportLabel(status);
}

/** Answers count invitations and names count people on them; neither is a per-event headcount. */
function HouseholdTotals({
  data,
  names = true,
}: {
  data: CateringLive["totals"];
  /** The live view leaves out invited names; frozen versions keep them as saved. */
  names?: boolean;
}) {
  const answersId = useId();
  const namesId = useId();
  const answers = [
    ["Undangan", data.households],
    ["Hadir", data.accepted],
    ["Tidak hadir", data.declined],
    ["Belum menjawab", data.pending],
    ...(data.notRequired ? ([["Tanpa RSVP", data.notRequired]] as const) : []),
  ] as const;
  const stat = (label: string, value: number) => (
    // The number reads first; the label stays first in the DOM, as dl needs.
    <div key={label} className="flex flex-col-reverse">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:gap-8">
      <section aria-labelledby={answersId} className="flex flex-col gap-2">
        <h3 id={answersId} className="font-medium">
          RSVP per undangan
        </h3>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:flex sm:flex-wrap sm:gap-x-8">
          {answers.map(([label, value]) => stat(label, value))}
        </dl>
      </section>
      {names && (
        <section
          aria-labelledby={namesId}
          className="flex flex-col gap-2 border-t pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-8"
        >
          <h3 id={namesId} className="font-medium">
            Tamu diundang
          </h3>
          <dl>{stat("Total nama di semua undangan", data.namedInvitees)}</dl>
        </section>
      )}
    </div>
  );
}

// A confirmed rejection; every other notice is a recoverable or uncertain outcome.
const saveFailed =
  "Belum dapat menyimpan versi resmi. Tinjau daftar versi terbaru, lalu coba lagi.";

function exportLinks(version: number) {
  const path = `/api/admin/reports/catering/snapshots/${version}/export?kind=`;
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5 [&_a]:underline [&_a]:underline-offset-4">
      <li>
        <a href={path + "summary"} download>
          Unduh ringkasan versi resmi (CSV)
        </a>
      </li>
      <li>
        <a href={path + "households"} download>
          Unduh rincian undangan dan acara versi resmi (CSV)
        </a>
      </li>
      <li>
        <a href={path + "changes"} download>
          Unduh daftar perubahan (CSV)
        </a>
      </li>
    </ul>
  );
}

type ChangeRow = CateringComparison["changes"][number];

/** Per-invitation changes: a table from `sm` up, one card per row on phones. */
function ChangeRows({
  rows,
  eventName,
}: {
  rows: ChangeRow[];
  eventName: (id: string) => string | undefined;
}) {
  const caption = "Perubahan per undangan dan acara";
  const columns: [string, (row: ChangeRow) => ReactNode][] = [
    ["Acara", (row) => eventName(row.eventId)],
    [
      "Status RSVP",
      (row) =>
        `${statusText(row.previousStatus)} → ${statusText(row.currentStatus)}`,
    ],
    [
      "Perkiraan",
      (row) =>
        `${row.frozenExpected} → ${row.currentExpected} (${signed(row.netChange)})`,
    ],
    [
      "Perubahan dan bukti",
      (row) =>
        `${row.changes.map(reportLabel).join(", ")}. ${row.evidence.map(reportLabel).join(", ")}.`,
    ],
  ];
  const key = (row: ChangeRow) => row.invitationId + "/" + row.eventId;
  const link = (row: ChangeRow) => (
    <Link href={`/invitations/${row.invitationId}`}>
      Lihat undangan {row.invitationId.slice(0, 8)}
    </Link>
  );
  return (
    <>
      <ul aria-label={caption} className="flex flex-col gap-3 sm:hidden">
        {rows.map((row) => (
          <li key={key(row)} className="rounded-lg border p-3 text-sm">
            <h3 className="font-medium underline-offset-4 [&_a]:underline">
              {link(row)}
            </h3>
            <dl className="mt-2 flex flex-col gap-2">
              {columns.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd>{value(row)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <Table className={reportTable} containerClassName="max-sm:hidden">
        <TableCaption>{caption}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Undangan</TableHead>
            {columns.map(([label]) => (
              <TableHead scope="col" key={label}>
                {label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={key(row)}>
              <TableHead scope="row">{link(row)}</TableHead>
              {columns.map(([label, value]) => (
                <TableCell key={label}>{value(row)}</TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}

export function CateringReports({
  csrfToken,
  initial,
}: {
  csrfToken: string;
  /** Server-read first paint for the default filters; skips the first browser read. */
  initial?: { live: CateringLive; snapshots: CateringSnapshot[] };
}) {
  const [eventId, setEventId] = useState("");
  const [archived, setArchived] = useState(false);
  const [live, setLive] = useState(initial?.live);
  const [events, setEvents] = useState<CateringLive["totals"]["events"]>(
    initial?.live.totals.events ?? [],
  );
  const [snapshots, setSnapshots] = useState(initial?.snapshots);
  const [version, setVersion] = useState(initial?.snapshots[0]?.version ?? 0);
  const [comparison, setComparison] = useState<CateringComparison>();
  const [view, setView] = useState<"LIVE" | "FROZEN" | "CHANGES">("LIVE");
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState(false);
  const [compareError, setCompareError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState<FreezeCatering>();
  const [conflictVersion, setConflictVersion] = useState<number>();
  const [csrf, setCsrf] = useState(csrfToken);
  const locking = useRef(false);
  const readKey = `${archived}|${eventId}|${refresh}`;
  // A ref, not a flag: StrictMode re-runs the effect and must skip it again.
  const skip = useRef(initial ? readKey : "");

  useEffect(() => {
    if (readKey === skip.current) return;
    skip.current = "";
    let active = true;
    void Promise.all([
      cateringLive({
        archived: archived ? "include" : "exclude",
        ...(eventId ? { eventId } : {}),
      }),
      cateringSnapshots(),
    ]).then(([current, history]) => {
      if (!active) return;
      if (current.kind === "ok") {
        setLive(current.data);
        if (!eventId) setEvents(current.data.totals.events);
      } else setLive(undefined);
      if (history.kind === "ok") {
        setSnapshots(history.data);
        setVersion((value) => value || history.data[0]?.version || 0);
      } else setSnapshots(undefined);
      setError(current.kind !== "ok" || history.kind !== "ok");
    });
    return () => {
      active = false;
    };
  }, [archived, eventId, refresh, readKey]);

  // The comparison is only shown outside the live view; fetch it when opened.
  const comparing = view !== "LIVE";
  useEffect(() => {
    if (!version || !comparing) return;
    let active = true;
    void cateringComparison(version).then((result) => {
      if (!active) return;
      setCompareError(result.kind !== "ok");
      setComparison(result.kind === "ok" ? result.data : undefined);
    });
    return () => {
      active = false;
    };
  }, [version, refresh, comparing]);

  async function freeze() {
    if (locking.current || conflictVersion !== undefined) return;
    let request = uncertain;
    if (!request) {
      if (!snapshots || !liveMatches) return;
      request = {
        operationId: crypto.randomUUID(),
        eventId: eventId || null,
        includeArchived: archived,
        expectedVersion: snapshots[0]?.version ?? 0,
      };
    }
    locking.current = true;
    setBusy(true);
    const result = await freezeCatering(request, csrf);
    let refreshed = false;
    if (result.kind === "rejected" && result.code === "UNAUTHENTICATED") {
      locking.current = false;
      setBusy(false);
      sessionEnded();
      return;
    }
    if (result.kind === "rejected" && result.code === "CSRF_INVALID") {
      const session = await currentSession();
      if (session.kind === "unauthenticated") {
        locking.current = false;
        setBusy(false);
        sessionEnded();
        return;
      }
      if (session.kind === "authenticated") {
        setCsrf(session.auth.csrfToken);
        refreshed = true;
      }
    }
    locking.current = false;
    setBusy(false);
    setRefresh((value) => value + 1);
    if (result.kind === "ok") {
      setUncertain(undefined);
      setVersion(result.data.version);
      setView("FROZEN");
      setFeedback("");
      toast.success(
        `Laporan katering V${result.data.version} disimpan pada ${formatWib(result.data.capturedAt)}.`,
      );
    } else if (result.kind === "version-conflict") {
      setUncertain(undefined);
      setConflictVersion(result.latestVersion);
      setFeedback(
        `Versi resmi lain baru disimpan di tempat lain, jadi perubahan Anda tidak diterapkan. Tinjau V${result.latestVersion} sebagai versi terbaru.`,
      );
    } else if (refreshed && !uncertain) {
      setFeedback("Halaman diperbarui. Simpan sekali lagi.");
    } else if (result.kind === "uncertain" || uncertain) {
      setUncertain(request);
      setFeedback(
        result.kind === "rejected"
          ? "Belum dapat memeriksa hasil penyimpanan. Muat ulang halaman, lalu periksa lagi."
          : "Versi ini mungkin sudah tersimpan. Periksa hasil penyimpanan sebelum menyimpan lagi.",
      );
    } else {
      setFeedback(saveFailed);
    }
  }

  const selected =
    comparison?.snapshot.version === version ? comparison : undefined;
  const liveMatches =
    live &&
    live.includeArchived === archived &&
    live.eventId === (eventId || null);
  return (
    <>
      <Card className="flex flex-col gap-4" aria-labelledby="catering-reports">
        {/* The Katering tab already names this card; the heading stays for screen readers. */}
        <h2 id="catering-reports" className="sr-only">
          Laporan katering
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {/* Segmented control: the pressed view is raised, not a second primary button.
              Phones get three equal columns; long labels wrap inside their segment. */}
          <div
            className="grid w-full grid-cols-3 gap-1 rounded-lg bg-muted p-1 sm:inline-flex sm:w-fit"
            role="group"
            aria-label="Tampilan laporan katering"
          >
            {(["LIVE", "FROZEN", "CHANGES"] as const).map((item) => (
              <Button
                variant="ghost"
                type="button"
                key={viewLabels[item]}
                aria-pressed={view === item}
                className="h-auto min-h-9 px-1.5 leading-tight whitespace-normal wrap-break-word aria-pressed:bg-background aria-pressed:shadow-sm sm:px-3"
                onClick={() => setView(item)}
              >
                {viewLabels[item]}
              </Button>
            ))}
          </div>
          <InfoTip
            label="Tentang laporan katering"
            text="Jumlah tamu dihitung per acara, jadi satu orang bisa terhitung di beberapa acara. Filter di sini terpisah dari laporan RSVP dan juga menentukan cakupan versi resmi berikutnya."
          />
        </div>
        {error && (
          <LoadError
            subject="laporan katering"
            retry={() => setRefresh((value) => value + 1)}
          />
        )}
        <ActionFeedback
          tone={feedback === saveFailed ? "error" : "warning"}
          action={
            conflictVersion !== undefined ? (
              <Button
                size="sm"
                variant="secondary"
                type="button"
                disabled={
                  !snapshots?.[0] || snapshots[0].version < conflictVersion
                }
                onClick={() => {
                  if (!snapshots?.[0] || snapshots[0].version < conflictVersion)
                    return;
                  setVersion(snapshots[0].version);
                  setView("FROZEN");
                  setConflictVersion(undefined);
                }}
              >
                Tinjau versi terbaru
              </Button>
            ) : (
              uncertain && (
                <Button
                  size="sm"
                  variant="secondary"
                  type="button"
                  disabled={busy}
                  onClick={() => void freeze()}
                >
                  Periksa hasil penyimpanan
                </Button>
              )
            )
          }
        >
          {feedback}
        </ActionFeedback>
        {view === "LIVE" ? (
          <>
            {/* Filters wait for a working read; the retry above comes first. */}
            <FieldSet disabled={busy || !!uncertain || error}>
              <FieldLegend className="sr-only">
                Filter laporan katering
              </FieldLegend>
              <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
                <Field className="sm:w-64">
                  <FieldLabel htmlFor="catering-event">Acara</FieldLabel>
                  <FormSelect
                    id="catering-event"
                    value={eventId}
                    emptyLabel="Semua acara"
                    options={events.map((event) => [event.id, event.name])}
                    onValueChange={setEventId}
                  />
                </Field>
                <Field orientation="horizontal" className="min-h-9 w-auto">
                  <Checkbox
                    id="catering-archived"
                    checked={archived}
                    onCheckedChange={(checked) => setArchived(checked === true)}
                  />
                  <FieldLabel htmlFor="catering-archived">
                    Sertakan undangan yang diarsipkan dalam laporan katering
                  </FieldLabel>
                </Field>
              </div>
            </FieldSet>
            {liveMatches && (
              <>
                <HouseholdTotals data={live.totals} names={false} />
                <EventCounts
                  caption="Jumlah tamu terkini per acara"
                  rows={live.totals.events}
                  columns={
                    live.totals.events.some(
                      (event) => event.capacityAdjustment !== 0,
                    )
                      ? liveColumns
                      : simpleLiveColumns
                  }
                />
                <p className="text-sm text-muted-foreground">
                  Diperbarui pada {formatWib(live.generatedAt)} ·{" "}
                  {archived
                    ? "Termasuk undangan yang diarsipkan"
                    : "Hanya undangan aktif"}{" "}
                  · Dari jumlah tamu dalam RSVP.
                </p>
                <p>
                  {snapshots?.length
                    ? `Versi resmi terbaru: V${snapshots[0]!.version}.`
                    : snapshots
                      ? "Belum ada versi resmi."
                      : "Memuat daftar versi…"}
                </p>
                <Button
                  type="button"
                  className="w-full sm:w-auto sm:self-start"
                  disabled={
                    !snapshots ||
                    !live.totals.events.length ||
                    busy ||
                    !!uncertain ||
                    conflictVersion !== undefined
                  }
                  onClick={() => void freeze()}
                >
                  {busy ? "Menyimpan…" : "Simpan versi resmi"}
                </Button>
              </>
            )}
          </>
        ) : (
          <>
            <Field>
              <FieldLabel htmlFor="catering-version">Versi resmi</FieldLabel>
              <FormSelect
                id="catering-version"
                value={snapshots?.length ? String(version) : ""}
                placeholder="Belum ada versi tersimpan"
                options={(snapshots ?? []).map((snapshot) => [
                  String(snapshot.version),
                  `V${snapshot.version} · ${formatWib(snapshot.capturedAt)}`,
                ])}
                onValueChange={(next) => setVersion(Number(next))}
              />
            </Field>
            {compareError && (
              <LoadError
                subject="perbandingan"
                retry={() => setRefresh((value) => value + 1)}
              />
            )}
            {selected && (
              <>
                <p>
                  V{version} tersimpan pada{" "}
                  {formatWib(selected.snapshot.capturedAt)} ·{" "}
                  {selected.snapshot.includeArchived
                    ? "Termasuk undangan yang diarsipkan"
                    : "Hanya undangan aktif"}{" "}
                  · Perbandingan menggunakan acara yang dipilih saat versi ini
                  disimpan.
                </p>
                {view === "FROZEN" ? (
                  <HouseholdTotals data={selected.frozen} />
                ) : (
                  <p>
                    Perbandingan diperbarui pada{" "}
                    {formatWib(selected.generatedAt)}.
                  </p>
                )}
                <EventCounts
                  caption={
                    view === "FROZEN"
                      ? "Jumlah tamu pada versi resmi"
                      : "Perkiraan tamu per acara saat disimpan dan saat ini"
                  }
                  rows={selected.frozen.events}
                  columns={[
                    {
                      label: "Saat disimpan",
                      value: (event) => event.expected,
                    },
                    ...(view === "CHANGES"
                      ? [
                          {
                            label: "Saat ini",
                            value: (_: EventRow, index: number) =>
                              selected.live.events[index]?.expected,
                          },
                          {
                            label: "Selisih",
                            value: (
                              event: { expected: number },
                              index: number,
                            ) =>
                              signed(
                                (selected.live.events[index]?.expected ?? 0) -
                                  event.expected,
                              ),
                          },
                        ]
                      : []),
                  ]}
                />
                {view === "CHANGES" &&
                  (selected.changes.length ? (
                    <ChangeRows
                      rows={selected.changes}
                      eventName={(id) =>
                        selected.frozen.events.find((event) => event.id === id)
                          ?.name
                      }
                    />
                  ) : (
                    <p>Belum ada perubahan untuk filter yang disimpan.</p>
                  ))}
                {exportLinks(version)}
              </>
            )}
          </>
        )}
      </Card>
    </>
  );
}
