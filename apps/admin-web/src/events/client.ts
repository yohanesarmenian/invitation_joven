"use client";
import { latestCsrf } from "../auth/csrf";
import { createInvitationApiClient } from "@wedding-invitation/api-client/src/index";
import { currentSession } from "../auth/browser-client";
import { errorCode } from "../auth/auth-state";
import {
  isEventCatalog,
  isManagedEvent,
  type EventFields,
  type ManagedEvent,
} from "./contract";
export type {
  EventFields,
  EventOverview,
  ManagedEvent,
  ManagedEventOverview,
} from "./contract";
export type Result<T> =
  | { kind: "ok"; data: T }
  | { kind: "error"; code: string; csrfToken?: string }
  | { kind: "uncertain" };
const client = () =>
  createInvitationApiClient({
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
  });
async function run<T>(
  call: () => Promise<{ data?: unknown; error?: unknown; response: Response }>,
  guard: (value: unknown) => value is T,
  mutation = false,
): Promise<Result<T>> {
  try {
    const { data, error, response } = await call();
    if (response.ok && guard(data)) return { kind: "ok", data };
    if (response.status === 401)
      return { kind: "error", code: "UNAUTHENTICATED" };
    const code = errorCode(error);
    if (response.status === 403 && code === "CSRF_INVALID") {
      const session = await currentSession();
      return {
        kind: "error",
        code:
          session.kind === "unauthenticated"
            ? "UNAUTHENTICATED"
            : "CSRF_INVALID",
        ...(session.kind === "authenticated"
          ? { csrfToken: session.auth.csrfToken }
          : {}),
      };
    }
    if ([400, 403, 404, 409].includes(response.status))
      return { kind: "error", code: code ?? String(response.status) };
  } catch {
    /* Do not log payloads or replay a mutation. */
  }
  return mutation
    ? { kind: "uncertain" }
    : { kind: "error", code: "UNAVAILABLE" };
}
export const list = () =>
  run(
    () =>
      client().GET("/api/admin/event-management", {
        signal: AbortSignal.timeout(20_000),
      }),
    isEventCatalog,
  );
export const save = (
  body: EventFields,
  csrf: string,
  saved: ManagedEvent | null,
) =>
  run(
    () =>
      saved
        ? client().PUT("/api/admin/event-management/{eventId}", {
            params: { path: { eventId: saved.id } },
            body: { ...body, expectedVersion: saved.version },
            headers: { "X-CSRF-Token": latestCsrf(csrf) },
            signal: AbortSignal.timeout(30_000),
          })
        : client().POST("/api/admin/event-management", {
            body,
            headers: { "X-CSRF-Token": latestCsrf(csrf) },
            signal: AbortSignal.timeout(30_000),
          }),
    isManagedEvent,
    true,
  );

export {
  toWibMinute as toWib,
  fromWibMinute as fromWib,
} from "../forms/wib-date-time";
