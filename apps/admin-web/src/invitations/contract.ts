import { isInviter } from "./inviter";
import type {
  AdminEventsResponse,
  AdminInviteeMutationResponse,
  AdminInvitationDetailResponse,
  AdminInvitationPublicUrlResponse,
  ReplaceAdminInvitationEventsResponse,
} from "@wedding-invitation/api-client/src/index";

import { isInvitationOrigin } from "./create-workflow";
import { isNullableSide } from "./side";

const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const count = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const positiveCount = (v: unknown) => count(v) && v >= 1;
const date = (v: unknown) =>
  typeof v === "string" && Number.isFinite(Date.parse(v));
const nullableDate = (v: unknown) => v === null || date(v);
// INVITATION_MANAGER responses omit RSVP, message, check-in, and open-tracking data.
const optional = (v: unknown, valid: (v: unknown) => boolean) =>
  v === undefined || valid(v);
export const isUuid = (v: unknown) =>
  typeof v === "string" && /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v);

/** OWNER responses carry the assignment; INVITATION_MANAGER responses omit the key. */
export function isAssignedTemplate(v: unknown) {
  return (
    v === null ||
    (object(v) &&
      isUuid(v.id) &&
      typeof v.name === "string" &&
      isNullableSide(v.side) &&
      typeof v.archived === "boolean")
  );
}

export function isEvents(v: unknown): v is AdminEventsResponse {
  return (
    object(v) &&
    Array.isArray(v.events) &&
    v.events.every(
      (event) =>
        object(event) &&
        isUuid(event.id) &&
        typeof event.slug === "string" &&
        typeof event.name === "string" &&
        typeof event.isActive === "boolean" &&
        (event.startsAt === undefined || nullableDate(event.startsAt)) &&
        (event.endsAt === undefined || nullableDate(event.endsAt)) &&
        (event.venueName === undefined ||
          event.venueName === null ||
          typeof event.venueName === "string") &&
        (event.address === undefined ||
          event.address === null ||
          typeof event.address === "string") &&
        count(event.displayOrder),
    )
  );
}

function isInvitee(v: unknown) {
  return (
    object(v) &&
    isUuid(v.id) &&
    typeof v.fullName === "string" &&
    (v.category === "ADULT" || v.category === "CHILD") &&
    (v.label === null || typeof v.label === "string") &&
    count(v.displayOrder) &&
    date(v.updatedAt)
  );
}
export function isInviteeMutation(
  v: unknown,
): v is AdminInviteeMutationResponse {
  return (
    object(v) &&
    isUuid(v.id) &&
    isUuid(v.invitationId) &&
    typeof v.fullName === "string" &&
    (v.category === "ADULT" || v.category === "CHILD") &&
    (v.label === null || typeof v.label === "string") &&
    count(v.displayOrder) &&
    date(v.createdAt) &&
    date(v.updatedAt)
  );
}
export function isEvent(
  v: unknown,
): v is AdminEventsResponse["events"][number] {
  return (
    object(v) &&
    isUuid(v.id) &&
    typeof v.slug === "string" &&
    typeof v.name === "string" &&
    typeof v.isActive === "boolean" &&
    count(v.displayOrder)
  );
}
function isEligibility(v: unknown) {
  return object(v) && isEvent(v.event);
}
function isRsvp(v: unknown) {
  return (
    v === null ||
    (object(v) &&
      (v.status === "PENDING" ||
        v.status === "ACCEPTED" ||
        v.status === "DECLINED") &&
      positiveCount(v.version) &&
      Array.isArray(v.attendingEvents) &&
      v.attendingEvents.every(isEvent) &&
      typeof v.guestSelfServiceDisabled === "boolean" &&
      nullableDate(v.submittedAt) &&
      date(v.lastUpdatedAt))
  );
}
function isMessages(v: unknown) {
  return object(v) && count(v.total) && count(v.hidden) && v.hidden <= v.total;
}
function isPass(v: unknown) {
  return (
    object(v) &&
    (v.status === "ACTIVE" ||
      v.status === "REVOKED" ||
      v.status === "EXPIRED") &&
    positiveCount(v.credentialVersion) &&
    date(v.issuedAt) &&
    nullableDate(v.revokedAt) &&
    (v.revocationReason === null || typeof v.revocationReason === "string") &&
    nullableDate(v.expiresAt)
  );
}

export function isInvitationDetail(
  v: unknown,
): v is AdminInvitationDetailResponse {
  if (
    !object(v) ||
    !object(v.invitation) ||
    (v.publicInvitationOrigin !== undefined &&
      v.publicInvitationOrigin !== null &&
      !isInvitationOrigin(v.publicInvitationOrigin))
  )
    return false;
  const i = v.invitation;
  return (
    isUuid(i.id) &&
    typeof i.displayName === "string" &&
    (i.greetingName === null || typeof i.greetingName === "string") &&
    (i.status === "ACTIVE" || i.status === "ARCHIVED") &&
    isNullableSide(i.side) &&
    (i.inviter == null || isInviter(i.inviter)) &&
    typeof i.allowPlusOne === "boolean" &&
    count(i.maxAdditionalChildren) &&
    nullableDate(i.rsvpDeadlineAt) &&
    (i.notes === null || typeof i.notes === "string") &&
    positiveCount(i.publicTokenVersion) &&
    optional(i.openCount, count) &&
    optional(i.firstOpenedAt, nullableDate) &&
    optional(i.lastOpenedAt, nullableDate) &&
    date(i.createdAt) &&
    date(i.updatedAt) &&
    nullableDate(i.archivedAt) &&
    Array.isArray(i.invitees) &&
    i.invitees.every(isInvitee) &&
    Array.isArray(i.eligibility) &&
    i.eligibility.every(isEligibility) &&
    optional(i.rsvp, isRsvp) &&
    optional(i.messages, isMessages) &&
    optional(i.messageTemplate, isAssignedTemplate) &&
    optional(
      i.checkinPasses,
      (passes) => Array.isArray(passes) && passes.every(isPass),
    )
  );
}

export function isPublicUrl(v: unknown): v is AdminInvitationPublicUrlResponse {
  return (
    object(v) &&
    typeof v.publicUrl === "string" &&
    v.publicUrl.length > 0 &&
    positiveCount(v.publicTokenVersion)
  );
}

export function isInvitationEventsMutation(
  v: unknown,
): v is ReplaceAdminInvitationEventsResponse {
  return (
    object(v) &&
    Array.isArray(v.eligibility) &&
    v.eligibility.every(isEligibility)
  );
}
