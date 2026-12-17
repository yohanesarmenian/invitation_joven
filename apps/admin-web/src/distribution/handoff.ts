"use client";
import { loadPrepared, markOpened, type DistributionFailure } from "./client";
import { whatsappUrl, type DistributionPrepared } from "./contract";
import { hasInvitationLink } from "../invitations/message-template";

const KEY = "wa-handoff";

// In memory only, so the guest message never lands in storage.
let last: { id: string; phone: string | null; message: string } | undefined;

/** What this tab last handed to WhatsApp for the invitation, for the visible fallback links. */
export function lastHandoff(invitationId: string) {
  return last?.id === invitationId ? last : undefined;
}

/** One app hand-off per press; any retry is another explicit press on a visible link. */
export function launchWhatsApp(
  invitationId: string,
  phone: string | null,
  message: string,
) {
  last = { id: invitationId, phone, message };
  const anchor = document.createElement("a");
  anchor.href = whatsappUrl(phone, message);
  // Attached so document click listeners (and the e2e interceptor) see it.
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
}

/** True when this tab last handed this invitation to WhatsApp, so the way back can offer "Tandai terkirim". */
export function handedOff(invitationId: string) {
  try {
    return sessionStorage.getItem(KEY) === invitationId;
  } catch {
    return false;
  }
}

export function forgetHandoff(invitationId: string) {
  try {
    if (handedOff(invitationId)) sessionStorage.removeItem(KEY);
  } catch {}
}

export type Handoff =
  | { kind: "opened"; data: DistributionPrepared }
  /** The number differs from the one on screen: show it and let the sender press again. */
  | { kind: "phone-changed"; data: DistributionPrepared }
  | { kind: "aborted" }
  /** The message lacks the invitation's current link; nothing was recorded or opened. */
  | { kind: "no-link" }
  | DistributionFailure;

/**
 * The queue's handoff for any entry point: re-read the recipient, record the advisory
 * "WhatsApp dibuka", then hand the message to the WhatsApp app. Never records a send.
 */
export async function openWhatsApp(
  invitationId: string,
  csrfToken: string,
  /** The number on the sender's screen (null: "Tanpa nomor"); any other fresh number needs a second press. */
  shownPhone: string | null,
  message: (fresh: DistributionPrepared) => string,
  signal?: AbortSignal,
): Promise<Handoff> {
  const result = await loadPrepared(invitationId);
  if (signal?.aborted) return { kind: "aborted" };
  if (result.kind !== "ok") return result;
  let fresh = result.data;
  if (fresh.recipientPhone !== shownPhone)
    return { kind: "phone-changed", data: fresh };
  // Checked before "WhatsApp dibuka" is recorded: a message without the guest's link is never sent.
  const text = message(fresh);
  if (!hasInvitationLink(text, fresh.publicUrl)) return { kind: "no-link" };
  // A row already marked sent is only re-opened: nothing is left to confirm.
  if (fresh.status !== "SENT") {
    const opened = await markOpened(invitationId, csrfToken);
    if (signal?.aborted) return { kind: "aborted" };
    // Only a refusal the server stated stops the handoff; "uncertain" (offline, timeout, 5xx) goes ahead.
    if (opened.kind !== "ok" && opened.kind !== "uncertain") return opened;
    // The page stays while the app opens: mirror the server, which flags only PENDING rows "Perlu dicek".
    if (opened.kind === "ok" && fresh.status === "PENDING")
      fresh = { ...fresh, needsCheck: true };
    try {
      sessionStorage.setItem(KEY, invitationId);
    } catch {}
  }
  launchWhatsApp(invitationId, fresh.recipientPhone, text);
  return { kind: "opened", data: fresh };
}
