"use client";
import { createInvitationApiClient } from "@wedding-invitation/api-client/src/index";
import { errorCode, errorField } from "../auth/auth-state";
import { latestCsrf } from "../auth/csrf";
import {
  isDistributionPrepared,
  isDistributionQueue,
  isDistributionState,
  type DistributionPrepared,
  type DistributionQueue,
  type DistributionState,
  type DistributionStatus,
} from "./contract";

/** What the server said about the row when it refused a stale write. */
export type ChangedDetails = {
  status?: DistributionStatus;
  sentAt?: string | null;
  sentByEmail?: string | null;
  invitationIds?: string[];
};
export type DistributionFailure =
  | { kind: "session-ended" | "csrf" | "forbidden" | "not-found" }
  | { kind: "changed"; details: ChangedDetails }
  /** CONFLICT: busy, archived, or a transition the state machine refuses. */
  | { kind: "conflict" }
  | { kind: "invalid"; field?: string }
  /** Network, timeout or an unexpected answer: the write may or may not have landed. */
  | { kind: "uncertain" };
export type DistributionResult<T> =
  { kind: "ok"; data: T } | DistributionFailure;

function client() {
  return createInvitationApiClient({
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
  });
}

// Same convention as the invitation routes: the generated paths carry the id in the template.
const at = <S extends "prepared" | "opened" | "status">(id: string, step: S) =>
  `/api/admin/distribution/${encodeURIComponent(id)}/${step}` as `/api/admin/distribution/{invitationId}/${S}`;

function details(error: unknown): ChangedDetails {
  const value =
    typeof error === "object" && error !== null && "error" in error
      ? (error.error as { details?: unknown }).details
      : undefined;
  if (typeof value !== "object" || value === null) return {};
  const d = value as Record<string, unknown>;
  return {
    status:
      d.status === "PENDING" || d.status === "SENT" || d.status === "SKIPPED"
        ? d.status
        : undefined,
    sentAt: typeof d.sentAt === "string" ? d.sentAt : null,
    sentByEmail: typeof d.sentByEmail === "string" ? d.sentByEmail : null,
    invitationIds: Array.isArray(d.invitationIds)
      ? d.invitationIds.filter((id): id is string => typeof id === "string")
      : undefined,
  };
}

async function settle<T>(
  request: Promise<{ data?: unknown; error?: unknown; response: Response }>,
  guard: (value: unknown) => value is T,
): Promise<DistributionResult<T>> {
  try {
    const { data, error, response } = await request;
    if (response.ok)
      return guard(data) ? { kind: "ok", data } : { kind: "uncertain" };
    const code = errorCode(error);
    if (response.status === 401) return { kind: "session-ended" };
    if (response.status === 403)
      return { kind: code === "CSRF_INVALID" ? "csrf" : "forbidden" };
    if (response.status === 404) return { kind: "not-found" };
    if (response.status === 409 && code === "DISTRIBUTION_CHANGED")
      return { kind: "changed", details: details(error) };
    if (response.status === 409) return { kind: "conflict" };
    if (response.status === 400)
      return { kind: "invalid", field: errorField(error) };
    return { kind: "uncertain" };
  } catch {
    return { kind: "uncertain" };
  }
}

const timeout = () => AbortSignal.timeout(20_000);

export function loadQueue(): Promise<DistributionResult<DistributionQueue>> {
  return settle(
    client().GET("/api/admin/distribution/queue", { signal: timeout() }),
    isDistributionQueue,
  );
}

/** Fresh every time a card is shown or opened: never cached, never logged. */
export function loadPrepared(
  invitationId: string,
): Promise<DistributionResult<DistributionPrepared>> {
  return settle(
    client().GET(at(invitationId, "prepared"), {
      signal: timeout(),
    }),
    isDistributionPrepared,
  );
}

/**
 * Advisory "WhatsApp was opened": a lost or slow answer never blocks the handoff,
 * but an explicit refusal (session, access, assignment, archive) does.
 */
export function markOpened(
  invitationId: string,
  csrfToken: string,
): Promise<DistributionResult<undefined>> {
  return settle(
    client().POST(at(invitationId, "opened"), {
      headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
      signal: AbortSignal.timeout(3_000),
    }),
    (value): value is undefined => value === undefined,
  );
}

export function setDistributionStatus(
  invitationId: string,
  body: {
    status: DistributionStatus;
    expectedVersion: number;
    /** Reuse it when retrying the same attempt, so a lost answer never records twice. */
    operationId: string;
    linkVersion?: number;
  },
  csrfToken: string,
): Promise<DistributionResult<DistributionState>> {
  return settle(
    client().PUT(at(invitationId, "status"), {
      body,
      headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
      signal: timeout(),
    }),
    isDistributionState,
  );
}

export function assignSender(
  body: {
    invitations: { id: string; expectedVersion: number }[];
    assigneeAdminUserId: string | null;
  },
  csrfToken: string,
): Promise<DistributionResult<{ updatedCount: number }>> {
  return settle(
    client().POST("/api/admin/distribution/assign", {
      body,
      headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
      signal: timeout(),
    }),
    (v): v is { updatedCount: number } =>
      typeof v === "object" &&
      v !== null &&
      "updatedCount" in v &&
      typeof v.updatedCount === "number",
  );
}
