"use client";

import Link from "next/link";
import { ChevronDownIcon } from "lucide-react";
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
import { RsvpPolicySettings } from "./rsvp-policy-settings";
import { Button } from "./ui/button";
import { NativeSelect } from "./ui/native-select";
import { Card, CardTitle } from "./ui/card";
import { Checkbox } from "./ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./ui/collapsible";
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

const viewLabels = {
  LIVE: "Data terkini",
  FROZEN: "Versi tersimpan",
  CHANGES: "Perubahan",
};

const reportLabels: Record<string, string> = {
  ACCEPTED: "Hadir",
  DECLINED: "Tidak hadir",
  PENDING: "Belum menjawab",
  SESSION_ADDED: "Sesi ditambahkan",
  NEW_INVITATION: "Undangan baru",
  ENTERED_SCOPE: "Masuk dalam cakupan laporan",
  LEFT_SCOPE: "Keluar dari cakupan laporan",
  WALK_IN: "Tamu datang langsung",
  ARCHIVED: "Undangan diarsipkan",
  RESTORED: "Undangan dipulihkan dari arsip",
  RSVP_STATUS_CHANGED: "Status RSVP berubah",
  SESSION_PARTICIPATION_CHANGED: "Keikutsertaan dalam sesi berubah",
  INVITEE_COUNT_CHANGED: "Jumlah tamu terdaftar berubah",
  EXPECTED_INCREASED: "Perkiraan jumlah tamu bertambah",
  EXPECTED_DECREASED: "Perkiraan jumlah tamu berkurang",
  CAPACITY_ADJUSTMENT_CHANGED: "Penyesuaian kapasitas berubah",
  RECEPTION_CAPACITY_LEDGER: "Catatan penyesuaian kapasitas di lokasi",
  CHANGE_CAUSE_NOT_VERIFIABLE: "Penyebab perubahan belum dapat dipastikan",
  INITIAL_SUBMISSION: "Jawaban pertama",
  GUEST_UPDATE: "Perubahan oleh tamu",
  OWNER_OVERRIDE: "Perubahan oleh pemilik",
  EVENT_REMOVED: "Sesi dihapus oleh pemilik",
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
          Unduh rincian undangan dan sesi versi resmi (CSV)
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

export function CateringReports({ csrfToken }: { csrfToken: string }) {
  const [eventId, setEventId] = useState("");
  const [archived, setArchived] = useState(false);
  const [live, setLive] = useState<CateringLive>();
  const [events, setEvents] = useState<CateringLive["totals"]["events"]>([]);
  const [snapshots, setSnapshots] = useState<CateringSnapshot[]>();
  const [version, setVersion] = useState(0);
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

  useEffect(() => {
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
          : "Laporan katering gagal dimuat. Muat ulang laporan untuk mencoba lagi.",
      );
    });
    return () => {
      active = false;
    };
  }, [archived, eventId, refresh]);

  useEffect(() => {
    if (!version) return;
    let active = true;
    void cateringComparison(version).then((result) => {
      if (!active) return;
      setCompareError(result.kind !== "ok");
      setComparison(result.kind === "ok" ? result.data : undefined);
    });
    return () => {
      active = false;
    };
  }, [version, refresh]);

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
      setFeedback(
        `Laporan katering V${result.data.version} tersimpan pada ${stamp(result.data.capturedAt)}.`,
      );
    } else if (result.kind === "version-conflict") {
      setUncertain(undefined);
      setConflictVersion(result.latestVersion);
      setFeedback(
        `Versi resmi lain sudah tersimpan. Permintaan Anda tidak diterapkan. V${result.latestVersion} adalah versi terbaru saat diperiksa.`,
      );
    } else if (refreshed && !uncertain) {
      setFeedback("Sesi diperbarui. Simpan versi resmi sekali lagi.");
    } else if (result.kind === "uncertain" || uncertain) {
      setUncertain(request);
      setFeedback(
        result.kind === "rejected"
          ? "Pemeriksaan ditolak. Pastikan Anda masih masuk, lalu periksa kembali hasil penyimpanan."
          : "Versi resmi mungkin sudah tersimpan. Periksa hasil penyimpanan sebelum membuat versi baru.",
      );
    } else {
      setFeedback(
        "Permintaan penyimpanan ditolak. Tinjau daftar versi terbaru dan pastikan Anda masih masuk sebelum menyimpan versi baru.",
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
      <Card asChild>
        <Collapsible className="flex flex-col gap-3">
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              className="self-start [&[data-state=open]>svg]:rotate-180"
            >
              Atur batas waktu RSVP
              <ChevronDownIcon data-icon="inline-end" />
            </Button>
          </CollapsibleTrigger>
          {/* forceMount keeps the settings form in the DOM; closed content is only hidden. */}
          <CollapsibleContent forceMount className="data-[state=closed]:hidden">
            <RsvpPolicySettings csrfToken={csrfToken} />
          </CollapsibleContent>
        </Collapsible>
      </Card>
      <Card className="flex flex-col gap-4" aria-labelledby="catering-reports">
        <CardTitle asChild>
          <h2 id="catering-reports" className="text-lg">
            Laporan katering
          </h2>
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Jumlah tamu dihitung per sesi. Satu orang bisa terhitung di beberapa
          sesi.
        </p>
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label="Tampilan laporan katering"
        >
          {(["LIVE", "FROZEN", "CHANGES"] as const).map((item) => (
            <Button
              variant={view === item ? "default" : "secondary"}
              type="button"
              key={viewLabels[item]}
              aria-pressed={view === item}
              onClick={() => setView(item)}
            >
              {viewLabels[item]}
            </Button>
          ))}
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
              Perkiraan jumlah tamu dan riwayat kehadiran
            </h3>
            <FieldSet disabled={busy || !!uncertain}>
              <FieldLegend>
                Filter data terkini dan versi resmi berikutnya
              </FieldLegend>
              <FieldDescription>
                Filter ini terpisah dari filter laporan RSVP di bawah, karena
                juga menentukan cakupan versi resmi berikutnya.
              </FieldDescription>
              <Field>
                <FieldLabel htmlFor="catering-event">Sesi</FieldLabel>
                <NativeSelect
                  id="catering-event"
                  value={eventId}
                  onChange={(event) => setEventId(event.currentTarget.value)}
                >
                  <option value="">Semua sesi</option>
                  {events.map((event) => (
                    <option key={event.id} value={event.id}>
                      {event.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field orientation="horizontal">
                <Checkbox
                  id="catering-archived"
                  checked={archived}
                  onCheckedChange={(checked) => setArchived(checked === true)}
                />
                <FieldLabel htmlFor="catering-archived">
                  Sertakan undangan yang diarsipkan dalam laporan katering
                </FieldLabel>
              </Field>
            </FieldSet>
            {liveMatches && (
              <>
                <p>
                  Diperbarui pada {stamp(live.generatedAt)} ·{" "}
                  {archived
                    ? "Termasuk undangan yang diarsipkan"
                    : "Hanya undangan aktif"}{" "}
                  · Perkiraan katering mengacu pada jumlah tamu dalam RSVP.
                  Riwayat kehadiran hanya mencakup pencatatan digital. Tamu yang
                  hanya mengisi buku tamu fisik tidak terhitung.
                </p>
                <HouseholdTotals data={live.totals} />
                <Table className="wrap-normal [&_th]:whitespace-normal">
                  <TableCaption>Jumlah tamu terkini per sesi</TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col">Sesi</TableHead>
                      <TableHead scope="col">
                        Perkiraan tamu dari RSVP
                      </TableHead>
                      <TableHead scope="col">
                        Riwayat penyesuaian kapasitas
                      </TableHead>
                      <TableHead scope="col">
                        Total setelah penyesuaian
                      </TableHead>
                      <TableHead scope="col">Tamu tercatat hadir</TableHead>
                      <TableHead scope="col">
                        Undangan dengan sebagian tamu hadir
                      </TableHead>
                      <TableHead scope="col">
                        Tamu yang datang langsung
                      </TableHead>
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
              <NativeSelect
                id="catering-version"
                value={version}
                onChange={(event) =>
                  setVersion(Number(event.currentTarget.value))
                }
              >
                {!snapshots?.length && (
                  <option value={0}>Belum ada versi tersimpan</option>
                )}
                {snapshots?.map((snapshot) => (
                  <option value={snapshot.version} key={snapshot.version}>
                    V{snapshot.version} · {stamp(snapshot.capturedAt)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {compareError && (
              <ActionFeedback tone="error">
                Perbandingan gagal dimuat. Muat ulang laporan untuk mencoba
                lagi.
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
                  · Perbandingan menggunakan sesi yang dipilih saat versi ini
                  disimpan.
                </p>
                {view === "FROZEN" ? (
                  <HouseholdTotals data={selected.frozen} />
                ) : (
                  <p>
                    Perbandingan diperbarui pada {stamp(selected.generatedAt)}.
                  </p>
                )}
                <Table className="wrap-normal [&_th]:whitespace-normal">
                  <TableCaption>
                    {view === "FROZEN"
                      ? "Jumlah tamu pada versi resmi"
                      : "Perkiraan tamu per sesi saat disimpan dan saat ini"}
                  </TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col">Sesi</TableHead>
                      <TableHead scope="col">Perkiraan saat disimpan</TableHead>
                      {view === "CHANGES" && (
                        <>
                          <TableHead scope="col">Perkiraan saat ini</TableHead>
                          <TableHead scope="col">Selisih jumlah tamu</TableHead>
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
                    <Table className="wrap-normal [&_th]:whitespace-normal">
                      <TableCaption>
                        Perubahan per undangan dan sesi
                      </TableCaption>
                      <TableHeader>
                        <TableRow>
                          <TableHead scope="col">Undangan</TableHead>
                          <TableHead scope="col">Sesi</TableHead>
                          <TableHead scope="col">Status RSVP</TableHead>
                          <TableHead scope="col">
                            Perkiraan jumlah tamu
                          </TableHead>
                          <TableHead scope="col">
                            Perubahan dan bukti pendukung
                          </TableHead>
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
