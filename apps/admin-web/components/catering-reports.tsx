"use client";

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
import { RsvpPolicySettings } from "./rsvp-policy-settings";
import { Button } from "./ui/button";
import { NativeSelect } from "./ui/native-select";
import { Card } from "./ui/card";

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
    <ul>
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
        <details>
          <summary>Atur batas waktu RSVP</summary>
          <RsvpPolicySettings csrfToken={csrfToken} />
        </details>
      </Card>
      <Card className="catering-panel" aria-labelledby="catering-reports">
        <h2 id="catering-reports">Laporan katering</h2>
        <p>
          Jumlah tamu dihitung per sesi. Satu orang bisa terhitung di beberapa
          sesi.
        </p>
        <div
          className="form-actions"
          role="group"
          aria-label="Tampilan laporan katering"
        >
          {(["LIVE", "FROZEN", "CHANGES"] as const).map((item) => (
            <button
              type="button"
              key={viewLabels[item]}
              aria-pressed={view === item}
              onClick={() => setView(item)}
            >
              {viewLabels[item]}
            </button>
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
          <button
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
          </button>
        )}
        {uncertain && (
          <button type="button" disabled={busy} onClick={() => void freeze()}>
            Periksa hasil penyimpanan
          </button>
        )}
        {view === "LIVE" ? (
          <>
            <h3>Perkiraan jumlah tamu dan riwayat kehadiran</h3>
            <fieldset disabled={busy || !!uncertain}>
              <legend>Filter data terkini dan versi resmi berikutnya</legend>
              <p>
                Filter ini terpisah dari filter laporan RSVP di bawah, karena
                juga menentukan cakupan versi resmi berikutnya.
              </p>
              <label>
                Sesi{" "}
                <NativeSelect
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
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={archived}
                  onChange={(event) => setArchived(event.currentTarget.checked)}
                />{" "}
                Sertakan undangan yang diarsipkan dalam laporan katering
              </label>
            </fieldset>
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
                <div className="report-table-scroll">
                  <table>
                    <caption>Jumlah tamu terkini per sesi</caption>
                    <thead>
                      <tr>
                        <th scope="col">Sesi</th>
                        <th scope="col">Perkiraan tamu dari RSVP</th>
                        <th scope="col">Riwayat penyesuaian kapasitas</th>
                        <th scope="col">Total setelah penyesuaian</th>
                        <th scope="col">Tamu tercatat hadir</th>
                        <th scope="col">Undangan dengan sebagian tamu hadir</th>
                        <th scope="col">Tamu yang datang langsung</th>
                      </tr>
                    </thead>
                    <tbody>
                      {live.totals.events.map((event) => (
                        <tr key={event.id}>
                          <th scope="row">{event.name}</th>
                          <td>{event.rsvpExpected}</td>
                          <td>{event.capacityAdjustment}</td>
                          <td>{event.expected}</td>
                          <td>{event.actual}</td>
                          <td>{event.partialHouseholds}</td>
                          <td>{event.walkinActual}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p>
                  {snapshots?.length
                    ? `Versi resmi terbaru: V${snapshots[0]!.version}.`
                    : snapshots
                      ? "Belum ada versi resmi."
                      : "Memuat daftar versi…"}
                </p>
                <button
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
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <label>
              Versi resmi{" "}
              <NativeSelect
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
            </label>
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
                <div className="report-table-scroll">
                  <table>
                    <caption>
                      {view === "FROZEN"
                        ? "Jumlah tamu pada versi resmi"
                        : "Perkiraan tamu per sesi saat disimpan dan saat ini"}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Sesi</th>
                        <th scope="col">Perkiraan saat disimpan</th>
                        {view === "CHANGES" && (
                          <>
                            <th scope="col">Perkiraan saat ini</th>
                            <th scope="col">Selisih jumlah tamu</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {selected.frozen.events.map((event, index) => (
                        <tr key={event.id}>
                          <th scope="row">{event.name}</th>
                          <td>{event.expected}</td>
                          {view === "CHANGES" && (
                            <>
                              <td>{selected.live.events[index]?.expected}</td>
                              <td>
                                {(selected.live.events[index]?.expected ?? 0) -
                                  event.expected}
                              </td>
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {view === "CHANGES" &&
                  (selected.changes.length ? (
                    <div className="report-table-scroll">
                      <table>
                        <caption>Perubahan per undangan dan sesi</caption>
                        <thead>
                          <tr>
                            <th scope="col">Undangan</th>
                            <th scope="col">Sesi</th>
                            <th scope="col">Status RSVP</th>
                            <th scope="col">Perkiraan jumlah tamu</th>
                            <th scope="col">Perubahan dan bukti pendukung</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selected.changes.map((row) => (
                            <tr key={row.invitationId + "/" + row.eventId}>
                              <th scope="row">
                                <Link href={`/invitations/${row.invitationId}`}>
                                  Lihat undangan {row.invitationId.slice(0, 8)}
                                </Link>
                              </th>
                              <td>
                                {
                                  selected.frozen.events.find(
                                    (event) => event.id === row.eventId,
                                  )?.name
                                }
                              </td>
                              <td>
                                {statusText(row.previousStatus)} →{" "}
                                {statusText(row.currentStatus)}
                              </td>
                              <td>
                                {row.frozenExpected} → {row.currentExpected} (
                                {row.netChange > 0 ? "+" : ""}
                                {row.netChange})
                              </td>
                              <td>
                                {row.changes.map(reportLabel).join(", ")}.{" "}
                                {row.evidence.map(reportLabel).join(", ")}.
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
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
