"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { FORBIDDEN } from "../src/auth/auth-state";
import { recoverCsrf, sessionEnded } from "../src/auth/session-expiry";
import {
  loadPrepared,
  setDistributionStatus,
  type DistributionFailure,
} from "../src/distribution/client";
import {
  MANUAL_CONFIRMATION,
  type DistributionPrepared,
} from "../src/distribution/contract";
import {
  forgetHandoff,
  handedOff,
  openWhatsApp,
} from "../src/distribution/handoff";
import { formatWibShort } from "../src/forms/wib-date-time";
import { displayPhone } from "../src/invitations/phone";
import { useHydrated } from "../src/invitations/use-hydrated";
import { ActionFeedback } from "./action-feedback";
import { doneElsewhere } from "./distribution-queue";
import { retryHint } from "./retry-hint";
import { DistributionStatusBadge } from "./status-badge";
import { Button } from "./ui/button";
import { WhatsAppFallback } from "./whatsapp-fallback";

const NO_PHONE = "Tanpa nomor. WhatsApp akan meminta Anda memilih kontak.";

export function phoneChanged(phone: string | null) {
  return phone
    ? `Nomor WhatsApp baru saja berubah menjadi ${displayPhone(phone)}. Tekan Buka WhatsApp sekali lagi bila sudah benar.`
    : `Nomor WhatsApp baru saja dihapus. ${NO_PHONE} Tekan Buka WhatsApp sekali lagi.`;
}

/** What to tell the sender when a distribution read or write is refused; null when the session guard takes over. */
export const UNKNOWN_SAVE =
  "Status mungkin sudah tersimpan. Tekan sekali lagi untuk memastikannya; status tidak akan tercatat dua kali.";

/** Shown when a message would reach the guest without the invitation's current link. */
export const NO_LINK =
  "Pesan belum memuat tautan undangan ini, jadi WhatsApp tidak dibuka. Template perlu memuat [LINK UNDANGAN].";

export function sendFailure(
  result: DistributionFailure | { kind: "no-link" },
  writing = false,
): string | null {
  switch (result.kind) {
    case "no-link":
      return NO_LINK;
    case "session-ended":
      sessionEnded();
      return null;
    case "not-found":
      return "Undangan ini tidak ditugaskan ke Anda.";
    case "forbidden":
      // The session guard rechecks the account; a lost role leaves this area.
      recoverCsrf();
      return FORBIDDEN;
    case "csrf":
      recoverCsrf();
      return "Halaman diperbarui. Tekan sekali lagi.";
    case "changed":
      return doneElsewhere(result.details);
    case "conflict":
      return "Undangan ini tidak bisa diubah sekarang, mungkin sudah diarsipkan.";
    default:
      // An uncertain write may already have landed; the retry reuses its operation id.
      return writing && result.kind === "uncertain"
        ? UNKNOWN_SAVE
        : writing
          ? `Belum tersimpan. ${retryHint()}`
          : `Status pengiriman belum dapat diperiksa. ${retryHint()}`;
  }
}

// Retrying the same confirmation reuses its operation id, so a lost answer never records twice.
const attempts = new Map<string, string>();

/** The sender's own "Tandai terkirim": the app never infers a send. */
export async function recordSent(
  prepared: DistributionPrepared,
  csrfToken: string,
) {
  const key = `${prepared.invitationId}:${prepared.version}`;
  const operationId = attempts.get(key) ?? crypto.randomUUID();
  attempts.set(key, operationId);
  const result = await setDistributionStatus(
    prepared.invitationId,
    {
      status: "SENT",
      expectedVersion: prepared.version,
      operationId,
      linkVersion: prepared.linkVersion,
    },
    csrfToken,
  );
  if (result.kind === "ok") {
    attempts.delete(key);
    forgetHandoff(prepared.invitationId);
    toast.success(`${prepared.recipientName} ditandai terkirim.`, {
      description: "Tanda dari Anda, bukan bukti pesan diterima.",
    });
  }
  return result;
}

/** The server's send state for one invitation, read again when the page comes back from WhatsApp. */
export function usePrepared(invitationId: string, enabled: boolean) {
  const [state, setState] = useState<{
    id?: string;
    data?: DistributionPrepared;
    failure?: DistributionFailure;
  }>({});
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const load = () =>
      void loadPrepared(invitationId).then((result) => {
        if (!live) return;
        if (result.kind === "session-ended") sessionEnded();
        setState(
          result.kind === "ok"
            ? { id: invitationId, data: result.data }
            : { id: invitationId, failure: result },
        );
      });
    load();
    const shown = (event: PageTransitionEvent) => event.persisted && load();
    window.addEventListener("pageshow", shown);
    return () => {
      live = false;
      window.removeEventListener("pageshow", shown);
    };
  }, [invitationId, enabled]);
  // Another invitation's (or a disabled) answer must never offer a confirmation here.
  const current = enabled && state.id === invitationId ? state : {};
  return [
    current.data,
    (data: DistributionPrepared) => setState({ id: data.invitationId, data }),
    current.failure,
  ] as const;
}

/** Back on the list after a handoff: offer the explicit confirmation without growing the row. */
export function useHandoffReturn(invitationId: string, csrfToken?: string) {
  useEffect(() => {
    if (!csrfToken) return;
    let live = true;
    function confirm(prepared: DistributionPrepared) {
      void recordSent(prepared, csrfToken!).then((result) => {
        if (result.kind === "ok") return;
        const text = sendFailure(result, true);
        if (!text) return;
        if (result.kind === "uncertain")
          toast.warning(text, {
            action: { label: "Coba lagi", onClick: () => confirm(prepared) },
          });
        else toast.warning(text);
      });
    }
    function offer() {
      if (!handedOff(invitationId)) return;
      void loadPrepared(invitationId).then((result) => {
        if (!live || result.kind !== "ok") return;
        const prepared = result.data;
        if (prepared.status === "SENT") {
          forgetHandoff(invitationId);
          return;
        }
        toast.custom(
          (id) => (
            <div className="grid w-(--width) max-w-full gap-3 rounded-lg border bg-popover p-4 text-sm text-popover-foreground shadow-lg">
              <div className="grid gap-1">
                <p className="font-medium wrap-anywhere">
                  Sudah mengirim ke {prepared.recipientName}?
                </p>
                <p className="text-muted-foreground">
                  Tandai hanya bila Anda sudah menekan Kirim di WhatsApp.
                </p>
                <WhatsAppFallback invitationId={invitationId} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    forgetHandoff(invitationId);
                    toast.dismiss(id);
                  }}
                >
                  Belum
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    toast.dismiss(id);
                    confirm(prepared);
                  }}
                >
                  Tandai terkirim
                </Button>
              </div>
            </div>
          ),
          { id: `wa-confirm-${invitationId}`, duration: Infinity },
        );
      });
    }
    offer();
    const shown = (event: PageTransitionEvent) => event.persisted && offer();
    // Phones: back from the WhatsApp app, which hid this tab without unloading it.
    const back = () => document.visibilityState === "visible" && offer();
    window.addEventListener("pageshow", shown);
    document.addEventListener("visibilitychange", back);
    return () => {
      live = false;
      window.removeEventListener("pageshow", shown);
      document.removeEventListener("visibilitychange", back);
    };
  }, [invitationId, csrfToken]);
}

/**
 * Status, number and the explicit "Tandai terkirim", offered once the message is ready or after a
 * handoff. The handoff prompt survives a refresh: the server keeps "WhatsApp dibuka" until the
 * sender confirms or the row changes.
 */
export function SendConfirmation({
  prepared,
  csrfToken,
  onChange,
  phone = false,
  ready,
}: {
  prepared: DistributionPrepared;
  csrfToken: string;
  onChange: (next: DistributionPrepared) => void;
  /** The list dialog names the number; the detail already shows it in Ringkasan. */
  phone?: boolean;
  /** The sender has the message in hand, for any channel: prepared, or just copied. */
  ready?: "prepared" | "copied";
}) {
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  // State lags a same-tick double click; the ref does not.
  const inFlight = useRef(false);
  const [dismissed, setDismissed] = useState(false);
  const [notice, setNotice] = useState<string>();
  // A closed dialog or detail must not be reopened or updated by a late answer.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const id = prepared.invitationId;
  const handoff =
    !dismissed && (prepared.needsCheck || (hydrated && handedOff(id)));
  const awaiting = prepared.status !== "SENT" && (handoff || Boolean(ready));

  async function confirm() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setNotice(undefined);
    const result = await recordSent(prepared, csrfToken);
    if (!mounted.current) return;
    if (result.kind === "ok") onChange({ ...prepared, ...result.data });
    else {
      if (result.kind === "changed") {
        const fresh = await loadPrepared(id);
        if (!mounted.current) return;
        if (fresh.kind === "ok") onChange(fresh.data);
      }
      setNotice(sendFailure(result, true) ?? undefined);
    }
    inFlight.current = false;
    setBusy(false);
  }

  return (
    <div className="grid min-w-0 gap-2 text-sm" data-testid="send-status">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-muted-foreground">Pengiriman</span>
        <DistributionStatusBadge
          status={prepared.needsCheck ? "NEEDS_CHECK" : prepared.status}
        />
        {prepared.sent && (
          <span className="wrap-anywhere">
            oleh {prepared.sent.byEmail} ({formatWibShort(prepared.sent.at)})
          </span>
        )}
      </p>
      {prepared.recipientPhone ? (
        phone && (
          <p>
            <span className="text-muted-foreground">Nomor WhatsApp</span>{" "}
            <span className="tabular-nums">
              {displayPhone(prepared.recipientPhone)}
            </span>
          </p>
        )
      ) : (
        <p className="text-muted-foreground">
          {phone ? NO_PHONE : "Pilih kontak saat WhatsApp terbuka."}
        </p>
      )}
      <div aria-live="polite">
        {notice && <ActionFeedback tone="warning">{notice}</ActionFeedback>}
      </div>
      {awaiting && (
        <div
          role="group"
          aria-label="Konfirmasi pengiriman"
          className="grid gap-2 rounded-lg border p-3"
        >
          <p className="font-medium" aria-live="polite">
            {ready === "copied"
              ? "Pesan disalin. Sudah dikirim?"
              : handoff
                ? "Sudah menekan Kirim di WhatsApp?"
                : "Sudah mengirim pesan ini?"}
          </p>
          <p className="text-muted-foreground">
            {prepared.opened &&
              `WhatsApp dibuka ${formatWibShort(prepared.opened.at)}. `}
            {MANUAL_CONFIRMATION}
          </p>
          <WhatsAppFallback invitationId={id} />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={busy}
              onClick={() => void confirm()}
            >
              {busy ? "Menyimpan…" : "Tandai terkirim"}
            </Button>
            {handoff && (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setDismissed(true);
                  forgetHandoff(id);
                }}
              >
                Belum terkirim
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Detail for an admin undangan who is also a sender: their assigned invitation goes through
 * the queue's handoff; anything else stays share-only.
 */
export function AssignedSend({
  invitationId,
  csrfToken,
  copyLink,
  recipientPhone,
}: {
  invitationId: string;
  csrfToken: string;
  copyLink: ReactNode;
  /** The number in Ringkasan, which the sender sees before pressing. */
  recipientPhone: string | null;
}) {
  const [prepared, setPrepared, failure] = usePrepared(invitationId, true);
  // The number the sender has been shown; a background re-read never moves it.
  const [seenPhone, setSeenPhone] = useState(recipientPhone);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>();

  async function open() {
    if (busy || !prepared) return;
    setBusy(true);
    setNotice(undefined);
    const result = await openWhatsApp(
      invitationId,
      csrfToken,
      seenPhone,
      (fresh) => fresh.message,
    );
    setBusy(false);
    if (result.kind === "aborted") return;
    if (result.kind === "opened") {
      setPrepared({ ...result.data });
      return;
    }
    if (result.kind === "phone-changed") {
      setPrepared(result.data);
      setSeenPhone(result.data.recipientPhone);
      setNotice(phoneChanged(result.data.recipientPhone));
      return;
    }
    setNotice(sendFailure(result) ?? undefined);
  }

  if (!prepared)
    return (
      <div className="grid justify-items-start gap-3">
        {copyLink}
        {failure && (
          <p className="text-sm text-muted-foreground">
            {failure.kind === "not-found"
              ? "Undangan ini tidak ditugaskan ke Anda untuk dikirim."
              : "Status pengiriman belum dapat dimuat."}{" "}
            Menyalin tautan tidak mencatat pengiriman.
          </p>
        )}
      </div>
    );
  return (
    <div className="grid min-w-0 gap-3">
      <SendConfirmation
        prepared={prepared}
        csrfToken={csrfToken}
        onChange={setPrepared}
      />
      <div className="grid grid-cols-[auto_auto] justify-start gap-2 max-sm:grid-cols-1">
        <Button type="button" disabled={busy} onClick={() => void open()}>
          {busy ? "Memeriksa…" : "Buka WhatsApp"}
        </Button>
        {copyLink}
      </div>
      <div aria-live="polite">
        {notice && <ActionFeedback tone="warning">{notice}</ActionFeedback>}
      </div>
    </div>
  );
}
