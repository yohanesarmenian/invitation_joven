"use client";
import { createInvitationApiClient } from "@wedding-invitation/api-client/src/index";
import { errorCode } from "../auth/auth-state";
import { latestCsrf } from "../auth/csrf";
import { safeInvitationUrl } from "./create-workflow";
import { hasInvitationLink } from "./message-template";

export type ReminderRecord = { id: string; sentAt: string };
/** The fixed RSVP reminder for one invitation, read fresh before every hand-off. */
export type ReminderDraft = {
  message: string;
  publicUrl: string;
  recipientPhone: string | null;
  /** Newest first. */
  history: ReminderRecord[];
};
export type ReminderFailure = {
  kind:
    | "session-ended"
    | "csrf"
    | "forbidden"
    | "not-found"
    /** 409: answered, archived or past the initial RSVP deadline. */
    | "ineligible"
    | "invalid"
    /** Network, timeout or an unexpected answer: a write may or may not have landed. */
    | "uncertain";
};
export type ReminderResult<T> = { kind: "ok"; data: T } | ReminderFailure;

const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === "string";

export const isReminderRecord = (v: unknown): v is ReminderRecord =>
  object(v) &&
  text(v.id) &&
  v.id !== "" &&
  text(v.sentAt) &&
  Number.isFinite(Date.parse(v.sentAt));

export const isReminderDraft = (v: unknown): v is ReminderDraft =>
  object(v) &&
  safeInvitationUrl(v.publicUrl) &&
  // The message must carry the verified link, never another one.
  text(v.message) &&
  hasInvitationLink(v.message, v.publicUrl) &&
  (v.recipientPhone === null ||
    (text(v.recipientPhone) && /^[1-9]\d{7,14}$/.test(v.recipientPhone))) &&
  Array.isArray(v.history) &&
  v.history.every(isReminderRecord);

// Same convention as the invitation routes: the generated path carries the id in the template.
const path = (id: string) =>
  `/api/admin/invitations/${encodeURIComponent(id)}/reminders` as "/api/admin/invitations/{invitationId}/reminders";

function client() {
  return createInvitationApiClient({
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
  });
}

async function settle<T>(
  request: Promise<{ data?: unknown; error?: unknown; response: Response }>,
  guard: (value: unknown) => value is T,
): Promise<ReminderResult<T>> {
  try {
    const { data, error, response } = await request;
    if (response.ok)
      return guard(data) ? { kind: "ok", data } : { kind: "uncertain" };
    if (response.status === 401) return { kind: "session-ended" };
    if (response.status === 403)
      return {
        kind: errorCode(error) === "CSRF_INVALID" ? "csrf" : "forbidden",
      };
    if (response.status === 404) return { kind: "not-found" };
    if (response.status === 409) return { kind: "ineligible" };
    if (response.status === 400) return { kind: "invalid" };
    return { kind: "uncertain" };
  } catch {
    return { kind: "uncertain" };
  }
}

/** Never cached or logged: the message carries the guest's bearer link. */
export function loadReminder(
  invitationId: string,
): Promise<ReminderResult<ReminderDraft>> {
  return settle(
    client().GET(path(invitationId), { signal: AbortSignal.timeout(20_000) }),
    isReminderDraft,
  );
}

/** The owner's own "sent" mark. Reuse `operationId` on retry so a lost answer never records twice. */
export function confirmReminder(
  invitationId: string,
  operationId: string,
  csrfToken: string,
): Promise<ReminderResult<ReminderRecord>> {
  return settle(
    client().POST(path(invitationId), {
      body: { operationId },
      headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
      signal: AbortSignal.timeout(20_000),
    }),
    isReminderRecord,
  );
}

const KEY = "invitation-reminder:";

/** The open attempt's operation id (no guest data), so a reload still offers its confirmation. */
export function reminderAttempt(invitationId: string): string | null {
  try {
    return sessionStorage.getItem(KEY + invitationId);
  } catch {
    return null;
  }
}

export function rememberAttempt(invitationId: string, operationId: string) {
  try {
    sessionStorage.setItem(KEY + invitationId, operationId);
  } catch {}
}

export function forgetAttempt(invitationId: string) {
  try {
    sessionStorage.removeItem(KEY + invitationId);
  } catch {}
}
