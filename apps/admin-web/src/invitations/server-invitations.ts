import { isInviter } from "./inviter";
import { formatWib } from "../forms/wib-date-time";
import "server-only";
import { cookies } from "next/headers";
import {
  createInvitationApiClient,
  type AdminEventsResponse,
  type AdminInvitationDetailResponse,
  type AdminInvitationListResponse,
} from "@wedding-invitation/api-client/src/index";
import { getAdminApiBaseUrl } from "../auth/api-config";
import {
  isAssignedTemplate,
  isEvent,
  isEvents,
  isInvitationDetail,
  isUuid,
} from "./contract";
import {
  templateOptionsRead,
  type TemplateOptionsRead,
} from "./message-templates";
import type { InvitationQuery } from "./query";
import { isInvitationOrigin } from "./create-workflow";
import { isNullableSide } from "./side";
import { logReadFailure } from "../server-read-log";

export type ReadResult<T> =
  | { kind: "ready"; data: T }
  | { kind: "unauthenticated" | "forbidden" | "not-found" | "unavailable" };
const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const count = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const date = (v: unknown) =>
  typeof v === "string" && Number.isFinite(Date.parse(v));
const nullableDate = (v: unknown) => v === null || date(v);
// INVITATION_MANAGER responses omit open-tracking and RSVP data; present values must still be valid.
const optional = (v: unknown, valid: (v: unknown) => boolean) =>
  v === undefined || valid(v);
function isOverview(v: unknown) {
  if (!object(v) || !Array.isArray(v.events)) return false;
  const { rsvp } = v;
  return (
    count(v.households) &&
    count(v.namedGuests) &&
    ((v.opened === undefined && v.unopened === undefined) ||
      (count(v.opened) &&
        count(v.unopened) &&
        v.opened + v.unopened === v.households)) &&
    (rsvp === undefined ||
      (object(rsvp) &&
        count(rsvp.pending) &&
        count(rsvp.accepted) &&
        count(rsvp.declined) &&
        count(rsvp.notRequired) &&
        rsvp.pending + rsvp.accepted + rsvp.declined + rsvp.notRequired ===
          v.households)) &&
    v.events.every(
      (event) =>
        object(event) &&
        count(event.eligibleHouseholds) &&
        count(v.households) &&
        event.eligibleHouseholds <= v.households &&
        isEvent(event),
    )
  );
}
export function isInvitationList(v: unknown): v is AdminInvitationListResponse {
  if (
    !object(v) ||
    !Array.isArray(v.items) ||
    !object(v.page) ||
    !isOverview(v.overview) ||
    (v.publicInvitationOrigin !== null &&
      !isInvitationOrigin(v.publicInvitationOrigin))
  )
    return false;
  const p = v.page;
  return (
    count(p.number) &&
    p.number >= 1 &&
    count(p.pageSize) &&
    p.pageSize >= 1 &&
    p.pageSize <= 100 &&
    count(p.totalItems) &&
    count(p.totalPages) &&
    p.totalPages === Math.ceil(p.totalItems / p.pageSize) &&
    v.items.length <= p.pageSize &&
    v.items.every(
      (row) =>
        object(row) &&
        isUuid(row.id) &&
        Array.isArray(row.eligibleEvents) &&
        row.eligibleEvents.every(isEvent) &&
        typeof row.displayName === "string" &&
        (row.greetingName === null || typeof row.greetingName === "string") &&
        (row.status === "ACTIVE" || row.status === "ARCHIVED") &&
        isNullableSide(row.side) &&
        (row.inviter == null || isInviter(row.inviter)) &&
        optional(
          row.rsvpStatus,
          (s) => s === "PENDING" || s === "ACCEPTED" || s === "DECLINED",
        ) &&
        count(row.inviteeCount) &&
        optional(row.openCount, count) &&
        date(row.createdAt) &&
        date(row.updatedAt) &&
        nullableDate(row.archivedAt) &&
        nullableDate(row.rsvpDeadlineAt) &&
        optional(row.lastOpenedAt, nullableDate) &&
        optional(row.messageTemplate, isAssignedTemplate),
    )
  );
}
export async function clientForRead() {
  const name =
    process.env.NODE_ENV === "production"
      ? "__Host-admin_session"
      : "admin_session";
  const cookie = (await cookies()).get(name);
  return createInvitationApiClient({
    baseUrl: getAdminApiBaseUrl(),
    cache: "no-store",
    redirect: "error",
    headers: cookie ? { Cookie: `${name}=${cookie.value}` } : {},
  });
}
export function result<T>(
  status: number,
  data: unknown,
  guard: (value: unknown) => value is T,
): ReadResult<T> {
  if (status === 401) return { kind: "unauthenticated" };
  if (status === 403) return { kind: "forbidden" };
  if (status === 404) return { kind: "not-found" };
  return status === 200 && guard(data)
    ? { kind: "ready", data }
    : { kind: "unavailable" };
}
export async function getInvitations(
  query: InvitationQuery,
): Promise<ReadResult<AdminInvitationListResponse>> {
  try {
    const { data, response } = await (
      await clientForRead()
    ).GET("/api/admin/invitations", { params: { query } });
    const read = result(response.status, data, isInvitationList);
    if (
      read.kind === "ready" &&
      (read.data.page.number !== query.page ||
        read.data.page.pageSize !== query.pageSize)
    )
      return { kind: "unavailable" };
    return read;
  } catch (error) {
    logReadFailure("getInvitations", error);
    return { kind: "unavailable" };
  }
}
export async function getImportDeadlineHint(): Promise<string> {
  try {
    const { data, response } = await (
      await clientForRead()
    ).GET("/api/admin/rsvp-policy");
    if (
      response.ok &&
      data &&
      nullableDate(data.initialDeadlineAt) &&
      nullableDate(data.finalEditDeadlineAt)
    ) {
      if (data.initialDeadlineAt === null)
        return "Belum ada batas teknis RSVP yang ditetapkan.";
      const first = formatWib(data.initialDeadlineAt);
      if (
        data.allowLateEdits &&
        data.finalEditDeadlineAt !== data.initialDeadlineAt
      )
        return (
          "Kirim pertama sampai " +
          first +
          ". Perubahan " +
          (data.finalEditDeadlineAt
            ? "sampai " + formatWib(data.finalEditDeadlineAt)
            : "tanpa batas akhir") +
          "."
        );
      return "Kirim dan ubah RSVP sampai " + first + ".";
    }
  } catch (error) {
    logReadFailure("getImportDeadlineHint", error);
    /* The import still inherits server policy when this read is unavailable. */
  }
  return "Tanggal batas belum dapat ditampilkan. Periksa pengaturan RSVP.";
}
export async function getEvents(): Promise<ReadResult<AdminEventsResponse>> {
  try {
    const { data, response } = await (
      await clientForRead()
    ).GET("/api/admin/events");
    const read = result(response.status, data, isEvents);
    // Explicit projection keeps any unexpected response properties server-only.
    return read.kind === "ready"
      ? {
          kind: "ready",
          data: {
            events: read.data.events.map(
              ({
                id,
                slug,
                name,
                isActive,
                displayOrder,
                startsAt,
                endsAt,
                venueName,
                address,
              }) => ({
                id,
                slug,
                name,
                isActive,
                displayOrder,
                ...(startsAt !== undefined ? { startsAt } : {}),
                ...(endsAt !== undefined ? { endsAt } : {}),
                ...(venueName !== undefined ? { venueName } : {}),
                ...(address !== undefined ? { address } : {}),
              }),
            ),
          },
        }
      : read;
  } catch (error) {
    logReadFailure("getEvents", error);
    return { kind: "unavailable" };
  }
}
export async function getInvitationDetail(
  invitationId: string,
): Promise<ReadResult<AdminInvitationDetailResponse>> {
  if (!isUuid(invitationId)) return { kind: "not-found" };
  try {
    const path =
      `/api/admin/invitations/${encodeURIComponent(invitationId)}` as "/api/admin/invitations/{invitationId}";
    const { data, response } = await (await clientForRead()).GET(path);
    return result(response.status, data, isInvitationDetail);
  } catch (error) {
    logReadFailure("getInvitationDetail", error);
    return { kind: "unavailable" };
  }
}

/** OWNER form, filter and export choices. A 401 is "unavailable" here: the page's own session check signs out. */
export async function getMessageTemplateOptions(): Promise<TemplateOptionsRead> {
  try {
    const { data, response } = await (
      await clientForRead()
    ).GET("/api/admin/message-templates");
    return templateOptionsRead(response.status, data);
  } catch (error) {
    logReadFailure("getMessageTemplateOptions", error);
    return { kind: "unavailable" };
  }
}
