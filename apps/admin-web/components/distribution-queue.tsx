"use client";

import { ChevronDownIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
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
import { retryHint } from "./retry-hint";
import { WhatsAppFallback } from "./whatsapp-fallback";

const NOT_ASSIGNED = "Undangan ini tidak lagi ditugaskan ke Anda.";
const REVOKED =
  "Akses pengiriman Anda sudah dicabut pemilik. Hubungi pemilik bila ini keliru.";
/** An uncertain mark may already have landed; the retry reuses its operation id, so it cannot count twice. */
const UNKNOWN_SAVE = {
  SENT: "Tanda terkirim mungkin sudah tersimpan. Tekan Coba lagi untuk memastikannya; status tidak akan tercatat dua kali.",
  SKIPPED:
    "Tanda dilewati mungkin sudah tersimpan. Tekan Coba lagi untuk memastikannya; status tidak akan tercatat dua kali.",
};

type Busy = "open" | "SENT" | "SKIPPED" | null;
/**
 * A message about one card; `next` offers "Lanjut" (the card is done elsewhere), `retry` repeats the same attempt,
 * `revoked` leads out of the queue (the sender role is gone).
 */
type Notice = {
  id: string;
  tone: FeedbackTone;
  text: string;
  next?: boolean;
  retry?: "SENT" | "SKIPPED";
  revoked?: boolean;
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
 * then record what happened. Only the "Tandai terkirim" actions record a send.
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
  // `phone` holds the number before and after a re-read; absent when only the message changed.
  const [changed, setChanged] = useState<{
    id: string;
    phone?: { from: string | null; to: string | null };
  } | null>(null);
  // Reassigned away: dropped at once, even if the refreshed queue is slow to agree.
  const [gone, setGone] = useState<string[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);
  // Retrying the same attempt reuses its operation id, so a lost answer never records twice.
  const attempt = useRef<{ key: string; operationId: string } | null>(null);

  const waiting = (items: Queue["items"]) =>
    deferred
      ? items.filter(
          (item) =>
            !deferred.includes(item.invitationId) &&
            !gone.includes(item.invitationId),
        )
      : [];
  const active = waiting(queue.items);
  const current = active[0];
  // Confirming this card also opens the next one, but only when the queue says it has a number.
  const openNext = active[1]?.hasPhone ? active[1].invitationId : undefined;
  const currentId = current?.invitationId;
  const shown = card?.id === currentId ? card : null;
  const prepared = shown?.prepared;
  const missingLink =
    !!prepared && !hasInvitationLink(prepared.message, prepared.publicUrl);
  const shownNotice = notice?.id === currentId ? notice : null;
  // A card done elsewhere, or a revoked role, leaves nothing to act on.
  const settled = !!shownNotice?.next || !!shownNotice?.revoked;
  // While a save is unconfirmed, "Coba lagi" is the only way forward.
  const retrying = !!shownNotice?.retry;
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
      return result.data;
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

  /** Counts only: the card keeps its notice until the sender presses Lanjut. */
  async function refreshCounts() {
    const result = await loadQueue();
    if (result.kind === "ok")
      setQueue((q) => ({ ...q, counts: result.data.counts }));
  }

  /** The failures every request shares. */
  function handle(id: string, result: DistributionFailure, retry?: Busy) {
    switch (result.kind) {
      case "session-ended":
        sessionEnded();
        return;
      case "not-found": {
        const name = queue.items.find((item) => item.invitationId === id)?.name;
        toast.warning(
          name
            ? `${name} tidak lagi ditugaskan ke Anda. Lanjut ke undangan berikutnya.`
            : NOT_ASSIGNED,
        );
        setGone((ids) => [...ids, id]);
        void refreshQueue();
        return;
      }
      case "forbidden":
        // The session guard rechecks the account; a lost role leaves this area.
        recoverCsrf();
        setNotice({ id, tone: "error", text: REVOKED, revoked: true });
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
        void refreshCounts();
        return;
      case "conflict":
        // Per-card writes answer 409 CONFLICT only for an archived invitation.
        setNotice({
          id,
          tone: "warning",
          text: "Undangan ini sudah diarsipkan pemilik, jadi tidak perlu dikirim.",
          next: true,
        });
        return;
      default:
        setNotice(
          retry === "SENT" || retry === "SKIPPED"
            ? result.kind === "uncertain"
              ? { id, tone: "warning", text: UNKNOWN_SAVE[retry], retry }
              : {
                  id,
                  tone: "error",
                  text: `Belum dapat menyimpan status. ${retryHint()}`,
                  retry,
                }
            : {
                id,
                tone: "error",
                text: `Belum dapat memuat pesan. ${retryHint()}`,
              },
        );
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
      await handOff(result.data, prepared);
    } finally {
      setBusy(null);
    }
  }

  /**
   * The checks between a fresh read and the app. `shown` is the card the sender is looking at;
   * without it (the next card, opened by a confirmation) nothing on screen can be out of date.
   */
  async function handOff(
    fresh: DistributionPrepared,
    shown?: DistributionPrepared,
  ) {
    const id = fresh.invitationId;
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
    if (shown && fresh.recipientPhone !== shown.recipientPhone) {
      setChanged({
        id,
        phone: { from: shown.recipientPhone, to: fresh.recipientPhone },
      });
      return;
    }
    if (
      shown &&
      (fresh.message !== shown.message || fresh.publicUrl !== shown.publicUrl)
    ) {
      setChanged({ id });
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
  }

  async function record(status: "SENT" | "SKIPPED", nextId?: string) {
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
        duration: 10_000,
        action: {
          label: "Urungkan",
          onClick: () =>
            void backToQueue(result.data).then(
              (ok) => ok && toast(`${invitationName} dikembalikan ke antrean.`),
            ),
        },
      });
    if (!nextId) {
      await refreshQueue();
      return;
    }
    setBusy("open");
    try {
      // Read the next card alongside the queue: each await after the click spends the browser's
      // user activation, which the whatsapp:// launch still needs.
      const [fresh, next] = await Promise.all([
        refreshQueue(),
        loadPrepared(nextId),
      ]);
      // Anything else (moved, no number now, failed read) waits on its card for its own Buka WhatsApp.
      if (
        fresh &&
        waiting(fresh.items)[0]?.invitationId === nextId &&
        next.kind === "ok" &&
        next.data.recipientPhone
      )
        await handOff(next.data);
    } finally {
      setBusy(null);
    }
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
              {confirming && !settled && (
                <DistributionStatusBadge status="NEEDS_CHECK" />
              )}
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
                {/* Who and where first, then the message itself. The personal link is already inside the message. */}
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
                  <dt className="text-muted-foreground">Template</dt>
                  <dd className="wrap-anywhere">
                    {prepared.messageTemplate?.name ?? GENERAL_TEMPLATE}
                  </dd>
                </dl>
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <h3 className="text-sm text-muted-foreground">Pesan</h3>
                    {/* Copying stays available after opening: it is the fallback when no app takes the hand-off. */}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={!!busy || missingLink || settled}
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
                  </div>
                  <p
                    data-testid="queue-message"
                    className="rounded-lg border bg-muted/40 p-3 text-sm whitespace-pre-wrap wrap-anywhere"
                  >
                    {prepared.message}
                  </p>
                </div>
                {missingLink && !settled && (
                  <ActionFeedback tone="error">
                    <p>
                      Pesan belum memuat tautan undangan ini. Minta pemilik
                      memperbaiki template, lalu lewati dulu.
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
                {!missingLink && changed?.id === prepared.invitationId && (
                  <ActionFeedback tone="warning">
                    {changed.phone
                      ? `Nomor WhatsApp baru saja berubah: ${displayPhone(changed.phone.from) || "tanpa nomor"} → ${displayPhone(changed.phone.to) || "tanpa nomor"}. Periksa, lalu tekan Buka WhatsApp sekali lagi.`
                      : "Pesan baru saja berubah. Periksa pesan di atas, lalu tekan Buka WhatsApp sekali lagi."}
                  </ActionFeedback>
                )}
              </>
            )}

            <div aria-live="polite">
              {shownNotice && (
                <ActionFeedback
                  tone={shownNotice.tone}
                  action={
                    shownNotice.next ? (
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-11"
                        onClick={() => void refreshQueue()}
                      >
                        Lanjut
                      </Button>
                    ) : shownNotice.revoked ? (
                      <Button asChild className="min-h-11">
                        <Link href="/pengiriman" prefetch={false}>
                          Kembali ke Pengiriman
                        </Link>
                      </Button>
                    ) : shownNotice.retry ? (
                      <Button
                        type="button"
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
                    ) : null
                  }
                >
                  {shownNotice.text}
                </ActionFeedback>
              )}
            </div>

            {prepared && !settled && (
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
                      // "Buka WhatsApp lagi" below already re-opens the app; only the web route is extra.
                      <WhatsAppFallback
                        invitationId={prepared.invitationId}
                        webOnly
                      />
                    )}
                  </div>
                )}
                {/* Phones: the main actions stay in reach at the bottom of the screen; defer and skip wait in a menu. */}
                <div className="grid grid-cols-2 gap-2 max-sm:sticky max-sm:bottom-0 max-sm:z-10 max-sm:-mx-3.5 max-sm:border-t max-sm:bg-card max-sm:px-3.5 max-sm:py-3 sm:flex sm:flex-wrap">
                  {confirming ? (
                    <>
                      <Button
                        type="button"
                        className="col-span-2 min-h-12 sm:min-h-11"
                        disabled={!!busy || retrying}
                        onClick={() => void record("SENT", openNext)}
                      >
                        {busy === "SENT"
                          ? "Menyimpan…"
                          : openNext
                            ? "Tandai terkirim & buka berikutnya"
                            : "Tandai terkirim & lanjut"}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-12 max-sm:px-2 sm:min-h-11"
                        disabled={!!busy || missingLink || retrying}
                        onClick={() => void openWhatsApp()}
                      >
                        {busy === "open" ? "Memeriksa…" : "Buka WhatsApp lagi"}
                      </Button>
                    </>
                  ) : (
                    <Button
                      type="button"
                      className="col-span-2 min-h-12 sm:min-h-11"
                      disabled={!!busy || missingLink || retrying}
                      onClick={() => void openWhatsApp()}
                    >
                      {busy === "open" ? "Memeriksa…" : "Buka WhatsApp"}
                    </Button>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        className={`min-h-12 max-sm:px-2 sm:ml-auto sm:min-h-11 ${confirming ? "" : "col-span-2"}`}
                        disabled={!!busy || retrying}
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
                      Kembalikan ke antrean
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
