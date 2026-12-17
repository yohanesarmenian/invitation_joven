"use client";

import { ChevronDownIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FORBIDDEN } from "../src/auth/auth-state";
import { recoverCsrf, sessionEnded } from "../src/auth/session-expiry";
import {
  loadPrepared,
  loadQueue,
  markOpened,
  setDistributionStatus,
  type ChangedDetails,
  type DistributionFailure,
} from "../src/distribution/client";
import {
  GENERAL_TEMPLATE,
  MANUAL_CONFIRMATION,
  type DistributionPrepared,
  type DistributionQueue as Queue,
  type DistributionState,
} from "../src/distribution/contract";
import { launchWhatsApp } from "../src/distribution/handoff";
import { formatWibShort } from "../src/forms/wib-date-time";
import { displayPhone } from "../src/invitations/phone";
import { hasInvitationLink } from "../src/invitations/message-template";
import { useHydrated } from "../src/invitations/use-hydrated";
import { ActionFeedback, type FeedbackTone } from "./action-feedback";
import { DistributionStatusBadge } from "./status-badge";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Progress } from "./ui/progress";
import { Skeleton } from "./ui/skeleton";
import { WhatsAppFallback } from "./whatsapp-fallback";

const NOT_ASSIGNED = "Undangan ini tidak lagi ditugaskan ke Anda.";
const NOT_SAVED = "Belum tersimpan. Periksa koneksi lalu tekan Coba lagi.";
const UNKNOWN_SAVE =
  "Belum pasti tersimpan. Periksa koneksi lalu tekan Coba lagi, status tidak akan tercatat dua kali.";

type Busy = "open" | "SENT" | "SKIPPED" | null;
/** A message about one card; `next` offers "Lanjut" (the card is done elsewhere), `retry` repeats the same attempt. */
type Notice = {
  id: string;
  tone: FeedbackTone;
  text: string;
  next?: boolean;
  retry?: "SENT" | "SKIPPED";
};

export function doneElsewhere(details: ChangedDetails) {
  if (details.status === "SENT")
    return `Sudah ditandai terkirim${details.sentByEmail ? ` oleh ${details.sentByEmail}` : ""}${details.sentAt ? ` (${formatWibShort(details.sentAt)})` : ""}.`;
  if (details.status === "SKIPPED")
    return "Undangan ini sudah dilewati di tempat lain.";
  return "Undangan ini sudah berubah. Muat ulang untuk melihat versi terbaru.";
}

/** A secondary queue action whose consequence is read out with it. */
function QueueMenuItem({
  id,
  label,
  hint,
  onSelect,
}: {
  id: string;
  label: string;
  hint: string;
  onSelect: () => void;
}) {
  return (
    <DropdownMenuItem
      aria-labelledby={id}
      aria-describedby={`${id}-hint`}
      className="flex-col items-start gap-0.5 py-2"
      onSelect={onSelect}
    >
      <span id={id} className="font-medium">
        {label}
      </span>
      <span id={`${id}-hint`} className="text-xs text-muted-foreground">
        {hint}
      </span>
    </DropdownMenuItem>
  );
}

function stored(key: string): string[] {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(key) ?? "[]");
    if (Array.isArray(saved) && saved.every((id) => typeof id === "string"))
      return saved;
  } catch {}
  return [];
}

/**
 * One assigned invitation at a time: open the prepared message in the sender's own WhatsApp,
 * then record what happened. Only "Tandai terkirim & lanjut" records a send.
 */
export function DistributionQueue({
  initial,
  csrfToken,
  userId,
}: {
  initial: Queue;
  csrfToken: string;
  userId: string;
}) {
  const [queue, setQueue] = useState(initial);
  // "Tunda" lasts for this tab only (sessionStorage); null until read after hydration.
  const storageKey = `pengiriman:nanti:${userId}`;
  const hydrated = useHydrated();
  const [picked, setDeferred] = useState<string[] | null>(null);
  const deferred = picked ?? (hydrated ? stored(storageKey) : null);
  const [card, setCard] = useState<{
    id: string;
    prepared?: DistributionPrepared;
    failed?: boolean;
  } | null>(null);
  const [opened, setOpened] = useState<string[]>([]);
  const [changed, setChanged] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);
  // Retrying the same attempt reuses its operation id, so a lost answer never records twice.
  const attempt = useRef<{ key: string; operationId: string } | null>(null);

  const active = deferred
    ? queue.items.filter((item) => !deferred.includes(item.invitationId))
    : [];
  const current = active[0];
  const currentId = current?.invitationId;
  const shown = card?.id === currentId ? card : null;
  const prepared = shown?.prepared;
  const missingLink =
    !!prepared && !hasInvitationLink(prepared.message, prepared.publicUrl);
  const shownNotice = notice?.id === currentId ? notice : null;
  const confirming =
    !!prepared &&
    (prepared.needsCheck || opened.includes(prepared.invitationId));

  useEffect(() => {
    if (!currentId) return;
    let live = true;
    void loadPrepared(currentId).then((result) => {
      if (!live) return;
      if (result.kind === "ok") {
        setCard({ id: currentId, prepared: result.data });
        if (result.data.status !== "PENDING")
          setNotice({
            id: currentId,
            tone: "warning",
            text: doneElsewhere({
              status: result.data.status,
              sentAt: result.data.sent?.at,
              sentByEmail: result.data.sent?.byEmail,
            }),
            next: true,
          });
        return;
      }
      setCard({ id: currentId, failed: true });
      handle(currentId, result);
    });
    return () => {
      live = false;
    };
    // handle() only reads setters and stable values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId, reloads]);

  function saveDeferred(ids: string[]) {
    setDeferred(ids);
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(ids));
    } catch {}
  }

  async function refreshQueue() {
    const result = await loadQueue();
    if (result.kind === "ok") {
      setQueue(result.data);
      setNotice(null);
      setReloads((n) => n + 1);
      return;
    }
    if (result.kind === "session-ended") sessionEnded();
    else if (result.kind === "forbidden" || result.kind === "csrf")
      recoverCsrf();
    else
      toast.error("Antrean belum dapat dimuat ulang.", {
        action: {
          label: "Muat ulang halaman",
          onClick: () => window.location.reload(),
        },
      });
  }

  /** The failures every request shares. */
  function handle(id: string, result: DistributionFailure, retry?: Busy) {
    switch (result.kind) {
      case "session-ended":
        sessionEnded();
        return;
      case "not-found":
        toast.warning(NOT_ASSIGNED);
        void refreshQueue();
        return;
      case "forbidden":
        // The session guard rechecks the account; a lost role leaves this area.
        recoverCsrf();
        setNotice({ id, tone: "error", text: FORBIDDEN });
        return;
      case "csrf":
        recoverCsrf();
        setNotice({
          id,
          tone: "warning",
          text: "Halaman diperbarui. Tekan sekali lagi.",
          retry: retry === "SENT" || retry === "SKIPPED" ? retry : undefined,
        });
        return;
      case "changed":
        setNotice({
          id,
          tone: "warning",
          text: doneElsewhere(result.details),
          next: true,
        });
        return;
      case "conflict":
        setNotice({
          id,
          tone: "warning",
          text: "Undangan ini tidak bisa diubah sekarang, mungkin sudah diarsipkan.",
          next: true,
        });
        return;
      default:
        setNotice({
          id,
          tone: "error",
          text:
            retry === "SENT" || retry === "SKIPPED"
              ? result.kind === "uncertain"
                ? UNKNOWN_SAVE
                : NOT_SAVED
              : "Belum dapat memuat pesan. Periksa koneksi lalu coba lagi.",
          retry: retry === "SENT" || retry === "SKIPPED" ? retry : undefined,
        });
    }
  }

  async function openWhatsApp() {
    if (!prepared || busy || missingLink) return;
    const id = prepared.invitationId;
    setBusy("open");
    setNotice(null);
    try {
      // Re-read right before handing off: the number or message may have changed since the card loaded.
      const result = await loadPrepared(id);
      if (result.kind !== "ok") {
        handle(id, result);
        return;
      }
      const fresh = result.data;
      setCard({ id, prepared: fresh });
      if (fresh.status !== "PENDING") {
        setNotice({
          id,
          tone: "warning",
          text: doneElsewhere({
            status: fresh.status,
            sentAt: fresh.sent?.at,
            sentByEmail: fresh.sent?.byEmail,
          }),
          next: true,
        });
        return;
      }
      if (!hasInvitationLink(fresh.message, fresh.publicUrl)) {
        setChanged(null);
        return;
      }
      if (
        fresh.recipientPhone !== prepared.recipientPhone ||
        fresh.message !== prepared.message ||
        fresh.publicUrl !== prepared.publicUrl
      ) {
        setChanged(id);
        return;
      }
      setChanged(null);
      const opened = await markOpened(id, csrfToken);
      // Only a refusal the server stated stops the handoff; "uncertain" (offline, timeout, 5xx) goes ahead.
      if (opened.kind !== "ok" && opened.kind !== "uncertain") {
        handle(id, opened);
        return;
      }
      setOpened((ids) => [...ids, id]);
      launchWhatsApp(id, fresh.recipientPhone, fresh.message);
    } finally {
      setBusy(null);
    }
  }

  async function record(status: "SENT" | "SKIPPED") {
    if (!prepared || busy) return;
    const id = prepared.invitationId;
    // Named before the refresh moves the queue on.
    const invitationName = current?.name ?? prepared.recipientName;
    const key = `${id}:${status}:${prepared.version}`;
    if (attempt.current?.key !== key)
      attempt.current = { key, operationId: crypto.randomUUID() };
    setBusy(status);
    setNotice(null);
    const result = await setDistributionStatus(
      id,
      {
        status,
        expectedVersion: prepared.version,
        operationId: attempt.current.operationId,
        ...(status === "SENT" ? { linkVersion: prepared.linkVersion } : {}),
      },
      csrfToken,
    );
    setBusy(null);
    if (result.kind !== "ok") {
      handle(id, result, status);
      return;
    }
    attempt.current = null;
    // An undo brings the card back unopened, matching the server.
    setOpened((ids) => ids.filter((x) => x !== id));
    const name = prepared.recipientName;
    if (status === "SENT")
      toast.success(`${name} ditandai terkirim.`, {
        description: "Tanda dari Anda, bukan bukti pesan diterima.",
        duration: 10_000,
        action: { label: "Urungkan", onClick: () => void undo(result.data) },
      });
    else
      toast(`${invitationName} ditandai dilewati.`, {
        description: "Bisa dikembalikan ke antrean dari daftar Dilewati.",
      });
    await refreshQueue();
  }

  async function backToQueue(
    state: Pick<DistributionState, "invitationId" | "version">,
  ) {
    const result = await setDistributionStatus(
      state.invitationId,
      {
        status: "PENDING",
        expectedVersion: state.version,
        operationId: crypto.randomUUID(),
      },
      csrfToken,
    );
    if (result.kind === "ok") {
      await refreshQueue();
      return true;
    }
    if (result.kind === "session-ended") sessionEnded();
    else if (result.kind === "not-found") {
      toast.warning(NOT_ASSIGNED);
      await refreshQueue();
    } else {
      if (result.kind === "csrf" || result.kind === "forbidden") recoverCsrf();
      toast.error(
        "Belum dapat dikembalikan ke antrean. Antrean dimuat ulang; coba lagi.",
      );
      await refreshQueue();
    }
    return false;
  }

  async function undo(state: DistributionState) {
    if (await backToQueue(state)) toast("Tanda terkirim diurungkan.");
  }

  async function restore(item: Queue["skipped"][number]) {
    if (restoring) return;
    setRestoring(item.invitationId);
    try {
      if (await backToQueue(item))
        toast(`${item.name} dikembalikan ke antrean.`);
    } finally {
      setRestoring(null);
    }
  }

  const { pending, sent, skipped } = queue.counts;
  const total = pending + sent + skipped;
  const later = deferred
    ? queue.items.filter((item) => deferred.includes(item.invitationId))
    : [];

  return (
    <div className="flex flex-col gap-6">
      <section aria-label="Progres antrean" className="flex flex-col gap-2">
        <p className="text-sm tabular-nums">
          <strong>{pending}</strong> belum dikirim · {sent} ditandai terkirim ·{" "}
          {skipped} dilewati
        </p>
        <Progress
          value={total ? Math.round((sent / total) * 100) : 0}
          aria-label="Undangan saya yang ditandai terkirim"
          className="h-2"
        />
      </section>

      {!deferred ? (
        <Skeleton className="h-80 w-full rounded-xl" />
      ) : current ? (
        <Card
          aria-labelledby="queue-card-title"
          className="flex flex-col gap-4"
        >
          <CardHeader>
            <p className="text-xs text-muted-foreground tabular-nums">
              {active.length > 1
                ? `Undangan berikutnya · ${active.length} tersisa`
                : "Undangan terakhir di antrean"}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle asChild>
                <h2 id="queue-card-title" className="text-lg wrap-anywhere">
                  {current.name}
                </h2>
              </CardTitle>
              {confirming && <DistributionStatusBadge status="NEEDS_CHECK" />}
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {!prepared ? (
              shown?.failed ? null : (
                <div aria-busy="true" className="flex flex-col gap-2">
                  <span className="sr-only">Memuat pesan…</span>
                  <Skeleton className="h-5 w-48" />
                  <Skeleton className="h-28 w-full" />
                </div>
              )
            ) : (
              <>
                {/* Who and where first, then the message itself; the details that rarely matter follow it. */}
                <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
                  {prepared.recipientName !== current.name && (
                    <>
                      <dt className="text-muted-foreground">Penerima</dt>
                      <dd className="wrap-anywhere">
                        {prepared.recipientName}
                      </dd>
                    </>
                  )}
                  <dt className="text-muted-foreground">Nomor WhatsApp</dt>
                  <dd>
                    <span
                      className="tabular-nums font-medium"
                      data-testid="queue-phone"
                    >
                      {prepared.recipientPhone
                        ? displayPhone(prepared.recipientPhone)
                        : "Tanpa nomor"}
                    </span>
                    {!prepared.recipientPhone && (
                      <span className="block text-muted-foreground">
                        WhatsApp akan meminta Anda memilih kontak, atau salin
                        pesan ini dan kirim sendiri.
                      </span>
                    )}
                  </dd>
                </dl>
                <div>
                  <h3 className="mb-1 text-sm text-muted-foreground">Pesan</h3>
                  <p
                    data-testid="queue-message"
                    className="rounded-lg border bg-muted/40 p-3 text-sm whitespace-pre-wrap wrap-anywhere"
                  >
                    {prepared.message}
                  </p>
                </div>
                <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
                  <dt className="text-muted-foreground">Template</dt>
                  <dd className="wrap-anywhere">
                    {prepared.messageTemplate?.name ?? GENERAL_TEMPLATE}
                  </dd>
                  <dt className="text-muted-foreground">Tautan pribadi</dt>
                  <dd className="wrap-anywhere">{prepared.publicUrl}</dd>
                </dl>
                {missingLink && !shownNotice?.next && (
                  <ActionFeedback tone="error">
                    <p>
                      Pesan belum memuat tautan undangan ini. Minta pemilik
                      menambahkan [LINK UNDANGAN] ke template, lalu muat ulang
                      pesan.
                    </p>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={!!busy}
                      onClick={() => {
                        setCard(null);
                        setNotice(null);
                        setReloads((n) => n + 1);
                      }}
                    >
                      Muat ulang pesan
                    </Button>
                  </ActionFeedback>
                )}
                {!missingLink && changed === prepared.invitationId && (
                  <ActionFeedback tone="warning">
                    Nomor atau pesan baru saja berubah. Periksa yang tampil di
                    atas, lalu tekan Buka WhatsApp sekali lagi.
                  </ActionFeedback>
                )}
              </>
            )}

            <div aria-live="polite">
              {shownNotice && (
                <ActionFeedback
                  tone={shownNotice.tone}
                  className="flex flex-col items-start gap-2"
                >
                  <p>{shownNotice.text}</p>
                  {shownNotice.next ? (
                    <Button
                      type="button"
                      variant="secondary"
                      className="min-h-11"
                      onClick={() => void refreshQueue()}
                    >
                      Lanjut
                    </Button>
                  ) : shownNotice.retry ? (
                    <Button
                      type="button"
                      variant="secondary"
                      className="min-h-11"
                      disabled={!!busy}
                      onClick={() => void record(shownNotice.retry!)}
                    >
                      Coba lagi
                    </Button>
                  ) : !prepared ? (
                    <Button
                      type="button"
                      variant="secondary"
                      className="min-h-11"
                      onClick={() => {
                        setNotice(null);
                        setReloads((n) => n + 1);
                      }}
                    >
                      Coba lagi
                    </Button>
                  ) : null}
                </ActionFeedback>
              )}
            </div>

            {prepared && !shownNotice?.next && (
              <>
                {confirming && (
                  <div className="flex flex-col gap-1">
                    <p className="font-medium">
                      Sudah menekan Kirim di WhatsApp?
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {MANUAL_CONFIRMATION}
                    </p>
                    {!missingLink && (
                      <WhatsAppFallback invitationId={prepared.invitationId} />
                    )}
                  </div>
                )}
                {/* Phones: the two main actions stay in reach at the bottom of the screen; defer and skip wait in a menu. */}
                <div className="grid grid-cols-2 gap-2 max-sm:sticky max-sm:bottom-0 max-sm:z-10 max-sm:-mx-3.5 max-sm:border-t max-sm:bg-card max-sm:px-3.5 max-sm:py-3 sm:flex sm:flex-wrap">
                  {confirming ? (
                    <>
                      <Button
                        type="button"
                        className="col-span-2 min-h-12 sm:min-h-11"
                        disabled={!!busy}
                        onClick={() => void record("SENT")}
                      >
                        {busy === "SENT"
                          ? "Menyimpan…"
                          : "Tandai terkirim & lanjut"}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-12 sm:min-h-11"
                        disabled={!!busy || missingLink}
                        onClick={() => void openWhatsApp()}
                      >
                        {busy === "open" ? "Memeriksa…" : "Buka WhatsApp lagi"}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        type="button"
                        className="col-span-2 min-h-12 sm:min-h-11"
                        disabled={!!busy || missingLink}
                        onClick={() => void openWhatsApp()}
                      >
                        {busy === "open" ? "Memeriksa…" : "Buka WhatsApp"}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-12 sm:min-h-11"
                        disabled={!!busy || missingLink}
                        onClick={() =>
                          navigator.clipboard.writeText(prepared.message).then(
                            () => toast.success("Pesan disalin."),
                            () =>
                              toast.warning(
                                "Papan klip tidak tersedia. Pilih dan salin pesan secara manual.",
                              ),
                          )
                        }
                      >
                        Salin pesan
                      </Button>
                    </>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        className="min-h-12 sm:ml-auto sm:min-h-11"
                        disabled={!!busy}
                      >
                        {busy === "SKIPPED"
                          ? "Menyimpan…"
                          : "Tunda atau lewati"}
                        <ChevronDownIcon aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-72">
                      <QueueMenuItem
                        id="queue-defer"
                        label="Tunda di sesi ini"
                        hint="Pindah ke akhir antrean di tab ini saja. Tidak ada yang dicatat."
                        onSelect={() => {
                          saveDeferred([...deferred, prepared.invitationId]);
                          toast(
                            `${current.name} ditunda sampai tab ini ditutup.`,
                          );
                        }}
                      />
                      <QueueMenuItem
                        id="queue-skip"
                        label="Tandai dilewati"
                        hint="Dicatat sebagai dilewati dan keluar dari antrean. Bisa dikembalikan dari daftar Dilewati."
                        onSelect={() => void record("SKIPPED")}
                      />
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card aria-labelledby="queue-done-title">
          <CardHeader>
            <CardTitle asChild>
              <h2 id="queue-done-title" className="text-lg">
                {later.length ? "Tinggal yang ditunda" : "Antrean selesai"}
              </h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <p className="text-sm">
              {sent} ditandai terkirim · {skipped} dilewati
              {later.length ? ` · ${later.length} ditunda untuk nanti` : ""}.
            </p>
            {later.length > 0 && (
              <ul className="flex flex-col divide-y rounded-lg border">
                {later.map((item) => (
                  <li
                    key={item.invitationId}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                  >
                    <span className="wrap-anywhere">{item.name}</span>
                    <Button
                      type="button"
                      variant="secondary"
                      className="min-h-11"
                      onClick={() =>
                        saveDeferred(
                          deferred.filter((id) => id !== item.invitationId),
                        )
                      }
                    >
                      Kirim sekarang
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <div>
              <Button asChild variant="secondary" className="min-h-11">
                <Link href="/pengiriman" prefetch={false}>
                  Kembali ke Pengiriman
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {queue.skipped.length > 0 && (
        <section
          aria-labelledby="queue-skipped"
          className="flex flex-col gap-2"
        >
          <h2 id="queue-skipped" className="text-base font-semibold">
            Dilewati
          </h2>
          <ul className="flex flex-col divide-y rounded-lg border">
            {queue.skipped.map((item) => (
              <li
                key={item.invitationId}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <span className="wrap-anywhere">{item.name}</span>
                <Button
                  type="button"
                  variant="secondary"
                  className="min-h-11"
                  disabled={restoring !== null}
                  onClick={() => void restore(item)}
                >
                  {restoring === item.invitationId
                    ? "Menyimpan…"
                    : "Kembalikan ke antrean"}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
