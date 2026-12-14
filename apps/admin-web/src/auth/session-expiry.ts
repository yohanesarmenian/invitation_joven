"use client";

import { errorCode, SESSION_ENDED_PATH } from "./auth-state";

// Distinct from "admin:session-ended", which editors treat as a confirmed sign-out and clear drafts on.
export const SESSION_LOST_EVENT = "admin:session-lost";

/**
 * Call after a confirmed 401. Inside an admin page the session guard keeps the
 * page and its unsaved work and asks for the password in place; anywhere else
 * this falls back to the login page.
 */
export function sessionEnded() {
  const unhandled = window.dispatchEvent(
    new Event(SESSION_LOST_EVENT, { cancelable: true }),
  );
  if (unhandled) window.location.replace(SESSION_ENDED_PATH);
}

/** Splits a raw fetch auth failure: 401 ends the session, 403 never does. */
export async function authFailure(
  response: Response,
): Promise<"session-ended" | "csrf" | "forbidden" | null> {
  if (response.status === 401) return "session-ended";
  if (response.status !== 403) return null;
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => null);
  return errorCode(body) === "CSRF_INVALID" ? "csrf" : "forbidden";
}

export const CSRF_STALE_EVENT = "admin:csrf-stale";

/**
 * After CSRF_INVALID: the session guard asks the server for the current token and
 * adopts it only for the same account (another account leaves, discarding drafts).
 * No re-render, so drafts stay mounted.
 */
export function recoverCsrf() {
  window.dispatchEvent(new Event(CSRF_STALE_EVENT));
}
