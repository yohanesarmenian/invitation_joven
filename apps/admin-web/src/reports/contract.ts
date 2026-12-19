import type {
  ApiComponents,
  ApiPaths,
} from "@wedding-invitation/api-client/src/index";
import { isNullableSide } from "../invitations/side";
type Schemas = ApiComponents["schemas"];
export type Summary = Schemas["ReportSummaryDto"];
export type ReportList = Schemas["ReportListDto"];
export type Filters = NonNullable<
  ApiPaths["/api/admin/reports/summary"]["get"]["parameters"]["query"]
>;
export type ReportKind = NonNullable<
  NonNullable<
    ApiPaths["/api/admin/reports/households"]["get"]["parameters"]["query"]
  >["kind"]
>;
export type RsvpStatusFilter = NonNullable<
  NonNullable<
    ApiPaths["/api/admin/reports/households"]["get"]["parameters"]["query"]
  >["rsvpStatus"]
>;
export const obj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null;
export const count = (v: unknown) =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
export const time = (v: unknown) =>
  typeof v === "string" && Number.isFinite(Date.parse(v));
export const nullableText = (v: unknown) => v === null || typeof v === "string";
export const isSummary = (v: unknown): v is Summary =>
  obj(v) &&
  time(v.generatedAt) &&
  (v.archived === "exclude" || v.archived === "include") &&
  Array.isArray(v.events) &&
  v.events.every(
    (e) =>
      obj(e) &&
      typeof e.id === "string" &&
      typeof e.name === "string" &&
      typeof e.isActive === "boolean" &&
      [
        e.expectedAttendeeCount,
        e.actualAttendeeCount,
        e.expectedHouseholds,
        e.checkedInHouseholds,
        e.notArrivedHouseholds,
      ].every(count),
  ) &&
  Array.isArray(v.sides) &&
  v.sides.every(
    (s) =>
      obj(s) &&
      isNullableSide(s.side) &&
      [
        s.invitations,
        s.pending,
        s.accepted,
        s.declined,
        s.notRequired,
        s.attendingHeadcount,
      ].every(count),
  );
export const isReportList = (v: unknown): v is ReportList =>
  obj(v) &&
  time(v.generatedAt) &&
  obj(v.page) &&
  [v.page.number, v.page.pageSize, v.page.totalItems, v.page.totalPages].every(
    count,
  ) &&
  Array.isArray(v.items) &&
  v.items.every(
    (r) =>
      obj(r) &&
      typeof r.invitationId === "string" &&
      typeof r.displayName === "string" &&
      (r.invitationStatus === "ACTIVE" || r.invitationStatus === "ARCHIVED") &&
      ["PENDING", "ACCEPTED", "DECLINED"].includes(String(r.rsvpStatus)) &&
      count(r.rsvpHouseholdSize) &&
      nullableText(r.rsvpId) &&
      count(r.adultCount) &&
      count(r.childCount) &&
      Array.isArray(r.eventCounts) &&
      r.eventCounts.every(
        (c) =>
          obj(c) &&
          typeof c.eventId === "string" &&
          count(c.expectedAttendeeCount),
      ) &&
      nullableText(r.dietaryNotes) &&
      nullableText(r.eventId) &&
      nullableText(r.eventName) &&
      (r.expectedAttendeeCount === null || count(r.expectedAttendeeCount)) &&
      (r.actualAttendeeCount === null || count(r.actualAttendeeCount)) &&
      (r.checkedInAt === null || time(r.checkedInAt)) &&
      (r.method === null || r.method === "QR" || r.method === "MANUAL") &&
      nullableText(r.operatorEmail),
  );
export type RsvpPolicy = Schemas["RsvpPolicyDto"];
export type RsvpPolicyUpdate = Schemas["UpdateRsvpPolicyDto"];
export type CateringLive = Schemas["CateringLiveDto"];
export type CateringSnapshot = Schemas["CateringSnapshotDto"];
export type CateringComparison = Schemas["CateringComparisonDto"];
export type FreezeCatering = Schemas["FreezeCateringDto"];

export function policyResponse(v: unknown): v is RsvpPolicy {
  return (
    obj(v) &&
    count(v.version) &&
    typeof v.allowLateEdits === "boolean" &&
    [v.initialDeadlineAt, v.finalEditDeadlineAt].every(
      (date) => date === null || time(date),
    ) &&
    (v.rsvpContactPhone === null ||
      (typeof v.rsvpContactPhone === "string" &&
        /^[1-9]\d{7,14}$/.test(v.rsvpContactPhone))) &&
    count(v.activeExceptionCount) &&
    Array.isArray(v.activeExceptions) &&
    v.activeExceptions.every(
      (row) =>
        obj(row) &&
        typeof row.id === "string" &&
        typeof row.displayName === "string" &&
        time(row.rsvpDeadlineAt),
    )
  );
}

export function snapshotResponse(v: unknown): v is CateringSnapshot {
  return (
    obj(v) &&
    count(v.version) &&
    count(v.schemaVersion) &&
    time(v.capturedAt) &&
    typeof v.capturedById === "string" &&
    nullableText(v.eventId) &&
    typeof v.includeArchived === "boolean"
  );
}

export function isCateringTotals(
  v: unknown,
): v is Schemas["CateringTotalsDto"] {
  return (
    obj(v) &&
    [v.households, v.namedInvitees, v.accepted, v.declined, v.pending].every(
      count,
    ) &&
    Array.isArray(v.events) &&
    v.events.every(
      (row) =>
        obj(row) &&
        typeof row.id === "string" &&
        typeof row.name === "string" &&
        [
          row.expected,
          row.rsvpExpected,
          row.capacityAdjustment,
          row.actual,
          row.partialHouseholds,
          row.walkinActual,
        ].every(count),
    )
  );
}

export const isCateringLive = (v: unknown): v is CateringLive =>
  obj(v) &&
  time(v.generatedAt) &&
  nullableText(v.eventId) &&
  typeof v.includeArchived === "boolean" &&
  isCateringTotals(v.totals);

export const isSnapshotList = (v: unknown): v is CateringSnapshot[] =>
  Array.isArray(v) && v.every(snapshotResponse);
