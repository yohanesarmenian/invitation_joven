"use client";
import { latestCsrf } from "../auth/csrf";
import {
  createInvitationApiClient,
  type ApiPaths,
} from "@wedding-invitation/api-client/src/index";
import { errorCode, errorField } from "../auth/auth-state";
import {
  count,
  isCateringLive,
  isCateringTotals,
  isReportList,
  isSnapshotList,
  isSummary,
  nullableText,
  obj,
  policyResponse,
  snapshotResponse,
  time,
  type CateringComparison,
  type CateringSnapshot,
  type FreezeCatering,
  type Filters,
  type ReportKind,
  type RsvpPolicyUpdate,
  type RsvpStatusFilter,
} from "./contract";
// Named re-exports: Next rejects `export *` in a client boundary.
export { isSummary } from "./contract";
export type {
  CateringComparison,
  CateringLive,
  CateringSnapshot,
  Filters,
  FreezeCatering,
  ReportKind,
  ReportList,
  RsvpPolicy,
  RsvpStatusFilter,
  RsvpPolicyUpdate,
  Summary,
} from "./contract";
type Result<T> =
  { kind: "ok"; data: T } | { kind: "error"; code: string; field?: string };
const client = () =>
  createInvitationApiClient({
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
  });
async function run<T>(
  request: () => Promise<{
    data?: unknown;
    error?: unknown;
    response: Response;
  }>,
  guard: (v: unknown) => v is T,
): Promise<Result<T>> {
  try {
    const { data, error, response } = await request();
    if (response.ok && guard(data)) return { kind: "ok", data };
    return {
      kind: "error",
      code:
        response.status === 401
          ? "UNAUTHENTICATED"
          : response.status === 403
            ? errorCode(error) === "CSRF_INVALID"
              ? "CSRF_INVALID"
              : "FORBIDDEN"
            : (errorCode(error) ?? "NETWORK_ERROR"),
      ...(errorField(error) && { field: errorField(error) }),
    };
  } catch {
    return { kind: "error", code: "NETWORK_ERROR" };
  }
}
export const summary = (f: Filters) =>
  run(
    () =>
      client().GET("/api/admin/reports/summary", {
        params: { query: f },
        signal: AbortSignal.timeout(20_000),
      }),
    isSummary,
  );
export const list = (
  f: Filters,
  kind: ReportKind,
  page: number,
  rsvpStatus?: RsvpStatusFilter,
) =>
  run(
    () =>
      client().GET("/api/admin/reports/households", {
        params: {
          query: {
            ...f,
            kind,
            page,
            pageSize: 25,
            ...(rsvpStatus && { rsvpStatus }),
          },
        },
        signal: AbortSignal.timeout(20_000),
      }),
    isReportList,
  );
export const exportCsv = (f: Filters, kind: ReportKind | "SUMMARY") =>
  run(
    () =>
      client().GET("/api/admin/reports/export", {
        params: { query: { ...f, kind } },
        parseAs: "text",
        signal: AbortSignal.timeout(30_000),
      }),
    (v): v is string =>
      (typeof v === "string" && v.startsWith('\ufeff"')) ||
      (typeof v === "string" && v.startsWith('"eventId"')) ||
      (typeof v === "string" && v.startsWith('"invitationId"')),
  );

export const exportRsvpWorkbook = (f: Filters) =>
  run(
    () =>
      client().GET("/api/admin/reports/export.xlsx", {
        params: { query: f },
        parseAs: "blob",
        signal: AbortSignal.timeout(30_000),
      }),
    (v): v is Blob =>
      v instanceof Blob &&
      v.size > 0 &&
      v.type ===
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );

export const rsvpPolicy = () =>
  run(
    () =>
      client().GET("/api/admin/rsvp-policy", {
        signal: AbortSignal.timeout(20_000),
      }),
    policyResponse,
  );

export const saveRsvpPolicy = (body: RsvpPolicyUpdate, csrf: string) =>
  run(
    () =>
      client().PUT("/api/admin/rsvp-policy", {
        body,
        headers: { "X-CSRF-Token": latestCsrf(csrf) },
        signal: AbortSignal.timeout(20_000),
      }),
    policyResponse,
  );

export const cateringLive = (
  query: NonNullable<
    ApiPaths["/api/admin/reports/catering/live"]["get"]["parameters"]["query"]
  >,
) =>
  run(
    () =>
      client().GET("/api/admin/reports/catering/live", {
        params: { query },
        signal: AbortSignal.timeout(20_000),
      }),
    isCateringLive,
  );

export const cateringSnapshots = () =>
  run(
    () =>
      client().GET("/api/admin/reports/catering/snapshots", {
        signal: AbortSignal.timeout(20_000),
      }),
    isSnapshotList,
  );

type FreezeResult =
  | { kind: "ok"; data: CateringSnapshot }
  | { kind: "rejected"; code: string }
  | { kind: "version-conflict"; latestVersion: number }
  | { kind: "uncertain" };

export async function freezeCatering(
  body: FreezeCatering,
  csrf: string,
): Promise<FreezeResult> {
  try {
    const { response, data, error } = await client().POST(
      "/api/admin/reports/catering/snapshots",
      {
        body,
        headers: { "X-CSRF-Token": latestCsrf(csrf) },
        signal: AbortSignal.timeout(30_000),
      },
    );
    if (response.ok) {
      if (
        snapshotResponse(data) &&
        data.schemaVersion > 0 &&
        data.version === body.expectedVersion + 1 &&
        data.eventId === body.eventId &&
        data.includeArchived === body.includeArchived
      )
        return { kind: "ok", data };
      return { kind: "uncertain" };
    }
    const responseError = error as unknown;
    const code = errorCode(responseError);
    switch (response.status) {
      case 400:
        if (code === "VALIDATION_ERROR") return { kind: "rejected", code };
        break;
      case 401:
        if (code === "UNAUTHENTICATED") return { kind: "rejected", code };
        break;
      case 403:
        if (code === "FORBIDDEN" || code === "CSRF_INVALID")
          return { kind: "rejected", code };
        break;
      case 409: {
        if (code !== "CATERING_SNAPSHOT_VERSION_CONFLICT") break;
        const details =
          obj(responseError) &&
          obj(responseError.error) &&
          responseError.error.details;
        const latestVersion = obj(details) ? details.latestVersion : undefined;
        if (
          typeof latestVersion === "number" &&
          Number.isSafeInteger(latestVersion) &&
          latestVersion > body.expectedVersion
        )
          return { kind: "version-conflict", latestVersion };
        break;
      }
    }
  } catch {
    // A transport or response parsing failure can occur after commit.
  }
  return { kind: "uncertain" };
}

export const cateringComparison = (version: number) =>
  run(
    () =>
      client().GET("/api/admin/reports/catering/snapshots/{version}", {
        params: { path: { version } },
        signal: AbortSignal.timeout(20_000),
      }),
    (v): v is CateringComparison =>
      obj(v) &&
      snapshotResponse(v.snapshot) &&
      time(v.generatedAt) &&
      isCateringTotals(v.frozen) &&
      isCateringTotals(v.live) &&
      Array.isArray(v.changes) &&
      v.changes.every(
        (row) =>
          obj(row) &&
          typeof row.invitationId === "string" &&
          typeof row.eventId === "string" &&
          nullableText(row.previousStatus) &&
          nullableText(row.currentStatus) &&
          count(row.frozenExpected) &&
          count(row.currentExpected) &&
          Number.isSafeInteger(row.netChange) &&
          Array.isArray(row.changes) &&
          row.changes.every((label) => typeof label === "string") &&
          Array.isArray(row.evidence) &&
          row.evidence.every((label) => typeof label === "string"),
      ),
  );
