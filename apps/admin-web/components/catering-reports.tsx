"use client";
import { toast } from "sonner";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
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
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { currentSession } from "../src/auth/browser-client";
import { ActionFeedback } from "./action-feedback";
import { InfoTip } from "./info-tip";
import { Button } from "./ui/button";
import { FormSelect } from "./form-select";
import { Card, CardTitle } from "./ui/card";
import { Checkbox } from "./ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "./ui/field";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";

const wib = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
});
const stamp = (value: string) => wib.format(new Date(value)) + " WIB";

// Column headers stay on one line; row headers (names) may wrap.
const reportTable = "wrap-normal [&_tbody_th]:whitespace-normal";

const liveColumns = [
  ["Perkiraan", "Perkiraan jumlah tamu dari RSVP."],
  ["Penyesuaian", "Riwayat penyesuaian kapasitas di lokasi."],
  ["Total", "Perkiraan setelah penyesuaian kapasitas."],
  ["Check-in", "Tamu yang tercatat hadir lewat check-in digital."],
  ["Sebagian", "Undangan yang baru sebagian tamunya hadir."],
  ["Langsung", "Tamu yang datang langsung tanpa RSVP."],
] as const;

const viewLabels = {
  LIVE: "Data terkini",
  FROZEN: "Versi tersimpan",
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
  INVITEE_COUNT_CHANGED: "Jumlah tamu terdaftar berubah",
  EXPECTED_INCREASED: "Perkiraan jumlah tamu bertambah",
  EXPECTED_DECREASED: "Perkiraan jumlah tamu berkurang",
  CAPACITY_ADJUSTMENT_CHANGED: "Penyesuaian kapasitas berubah",
  RECEPTION_CAPACITY_LEDGER: "Catatan penyesuaian kapasitas di lokasi",
  CHANGE_CAUSE_NOT_VERIFIABLE: "Penyebab perubahan belum dapat dipastikan",
  INITIAL_SUBMISSION: "Jawaban pertama",
  GUEST_UPDATE: "Perubahan oleh tamu",
  OWNER_OVERRIDE: "Perubahan oleh pemilik",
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

function statusText(status: string | null) {
  return status === null ? "Di luar cakupan" : reportLabel(status);
}

function HouseholdTotals({ data }: { data: CateringLive["totals"] }) {
  return (
    <p>
      {data.households} undangan · {data.namedInvitees} tamu terdaftar ·{" "}
      {data.accepted} hadir · {data.declined} tidak hadir · {data.pending} belum
      menjawab
    </p>
  );
}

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
  const [error, setError] = useState("");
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
      setError(
        current.kind === "ok" && history.kind === "ok"
          ? ""
          : "Belum dapat memuat laporan katering. Coba lagi.",
      );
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
      window.location.replace(SESSION_ENDED_PATH);
      return;
    }
    if (result.kind === "rejected" && result.code === "CSRF_INVALID") {
      const session = await currentSession();
      if (session.kind === "unauthenticated") {
        window.location.replace(SESSION_ENDED_PATH);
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
        `Laporan katering V${result.data.version} disimpan pada ${stamp(result.data.capturedAt)}.`,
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
          : "Versi resmi mungkin sudah tersimpan. Periksa hasil penyimpanan sebelum membuat versi baru.",
      );
    } else {
      setFeedback(
        "Belum dapat menyimpan versi resmi. Tinjau daftar versi terbaru, lalu coba lagi.",
      );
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
        <CardTitle asChild>
          <h2 id="catering-reports" className="text-base">
            Laporan katering
          </h2>
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Jumlah tamu dihitung per acara. Satu orang bisa terhitung di beberapa
          acara.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {/* Segmented control: the pressed view is raised, not a second primary button. */}
          <div
            className="inline-flex flex-wrap gap-1 rounded-lg bg-muted p-1"
            role="group"
            aria-label="Tampilan laporan katering"
          >
            {(["LIVE", "FROZEN", "CHANGES"] as const).map((item) => (
              <Button
                variant="ghost"
                type="button"
                key={viewLabels[item]}
                aria-pressed={view === item}
                className="aria-pressed:bg-background aria-pressed:shadow-sm"
                onClick={() => setView(item)}
              >
                {viewLabels[item]}
              </Button>
            ))}
          </div>
          <Button
            variant="secondary"
            type="button"
            onClick={() => setRefresh((value) => value + 1)}
          >
            Muat ulang laporan katering
          </Button>
        </div>
        <ActionFeedback tone="error">{error}</ActionFeedback>
        {feedback && <p role="status">{feedback}</p>}
        {conflictVersion !== undefined && (
          <Button
            variant="secondary"
            type="button"
            disabled={!snapshots?.[0] || snapshots[0].version < conflictVersion}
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
        )}
        {uncertain && (
          <Button
            variant="secondary"
            type="button"
            disabled={busy}
            onClick={() => void freeze()}
          >
            Periksa hasil penyimpanan
          </Button>
        )}
        {view === "LIVE" ? (
          <>
            <h3 className="text-base font-medium">
              Perkiraan jumlah tamu dan riwayat check-in
            </h3>
            <FieldSet disabled={busy || !!uncertain}>
              <FieldLegend>
                Filter data terkini dan versi resmi berikutnya
              </FieldLegend>
              <FieldDescription>
                Filter ini terpisah dari filter laporan RSVP, karena juga
                menentukan cakupan versi resmi berikutnya.
              </FieldDescription>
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
                <p>
                  Diperbarui pada {stamp(live.generatedAt)} ·{" "}
                  {archived
                    ? "Termasuk undangan yang diarsipkan"
                    : "Hanya undangan aktif"}{" "}
                  · Perkiraan katering mengacu pada jumlah tamu dalam RSVP.
                  Riwayat check-in hanya mencakup catatan digital. Tamu yang
                  hanya mengisi buku tamu fisik tidak terhitung.
                </p>
                <HouseholdTotals data={live.totals} />
                <Table className={reportTable}>
                  <TableCaption>Jumlah tamu terkini per acara</TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col">Acara</TableHead>
                      {liveColumns.map(([label, text]) => (
                        <TableHead scope="col" key={label}>
                          <span className="inline-flex items-center gap-1">
                            {label}
                            <InfoTip
                              label={`Tentang kolom ${label}`}
                              text={text}
                            />
                          </span>
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {live.totals.events.map((event) => (
                      <TableRow key={event.id}>
                        <TableHead scope="row">{event.name}</TableHead>
                        <TableCell>{event.rsvpExpected}</TableCell>
                        <TableCell>{event.capacityAdjustment}</TableCell>
                        <TableCell>{event.expected}</TableCell>
                        <TableCell>{event.actual}</TableCell>
                        <TableCell>{event.partialHouseholds}</TableCell>
                        <TableCell>{event.walkinActual}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <p>
                  {snapshots?.length
                    ? `Versi resmi terbaru: V${snapshots[0]!.version}.`
                    : snapshots
                      ? "Belum ada versi resmi."
                      : "Memuat daftar versi…"}
                </p>
                <Button
                  type="button"
                  className="self-start"
                  disabled={
                    !snapshots ||
                    !live.totals.events.length ||
                    busy ||
                    !!uncertain ||
                    conflictVersion !== undefined
                  }
                  onClick={() => void freeze()}
                >
                  {busy
                    ? "Menyimpan…"
                    : "Simpan jumlah tamu sebagai versi resmi"}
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
                  `V${snapshot.version} · ${stamp(snapshot.capturedAt)}`,
                ])}
                onValueChange={(next) => setVersion(Number(next))}
              />
            </Field>
            {compareError && (
              <ActionFeedback tone="error">
                Belum dapat memuat perbandingan. Coba lagi.
              </ActionFeedback>
            )}
            {selected && (
              <>
                <p>
                  V{version} tersimpan pada{" "}
                  {stamp(selected.snapshot.capturedAt)} ·{" "}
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
                    Perbandingan diperbarui pada {stamp(selected.generatedAt)}.
                  </p>
                )}
                <Table className={reportTable}>
                  <TableCaption>
                    {view === "FROZEN"
                      ? "Jumlah tamu pada versi resmi"
                      : "Perkiraan tamu per acara saat disimpan dan saat ini"}
                  </TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col">Acara</TableHead>
                      <TableHead scope="col">Saat disimpan</TableHead>
                      {view === "CHANGES" && (
                        <>
                          <TableHead scope="col">Saat ini</TableHead>
                          <TableHead scope="col">Selisih</TableHead>
                        </>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selected.frozen.events.map((event, index) => (
                      <TableRow key={event.id}>
                        <TableHead scope="row">{event.name}</TableHead>
                        <TableCell>{event.expected}</TableCell>
                        {view === "CHANGES" && (
                          <>
                            <TableCell>
                              {selected.live.events[index]?.expected}
                            </TableCell>
                            <TableCell>
                              {(selected.live.events[index]?.expected ?? 0) -
                                event.expected}
                            </TableCell>
                          </>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {view === "CHANGES" &&
                  (selected.changes.length ? (
                    <Table className={reportTable}>
                      <TableCaption>
                        Perubahan per undangan dan acara
                      </TableCaption>
                      <TableHeader>
                        <TableRow>
                          <TableHead scope="col">Undangan</TableHead>
                          <TableHead scope="col">Acara</TableHead>
                          <TableHead scope="col">Status RSVP</TableHead>
                          <TableHead scope="col">Perkiraan</TableHead>
                          <TableHead scope="col">Perubahan dan bukti</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {selected.changes.map((row) => (
                          <TableRow key={row.invitationId + "/" + row.eventId}>
                            <TableHead scope="row">
                              <Link href={`/invitations/${row.invitationId}`}>
                                Lihat undangan {row.invitationId.slice(0, 8)}
                              </Link>
                            </TableHead>
                            <TableCell>
                              {
                                selected.frozen.events.find(
                                  (event) => event.id === row.eventId,
                                )?.name
                              }
                            </TableCell>
                            <TableCell>
                              {statusText(row.previousStatus)} →{" "}
                              {statusText(row.currentStatus)}
                            </TableCell>
                            <TableCell>
                              {row.frozenExpected} → {row.currentExpected} (
                              {row.netChange > 0 ? "+" : ""}
                              {row.netChange})
                            </TableCell>
                            <TableCell>
                              {row.changes.map(reportLabel).join(", ")}.{" "}
                              {row.evidence.map(reportLabel).join(", ")}.
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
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
