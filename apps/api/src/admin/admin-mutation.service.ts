import { normalizeInviter } from "./inviter.js";
import { randomUUID } from "node:crypto";
import { lockEvents } from "../events/event-lock.js";
import {
  isSupportedInvitationSessionCount,
  MAX_INVITATION_SESSIONS,
} from "../invitations/eligibility-policy.js";
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
} from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client.js";
import {
  type InvitationInviter,
  InvitationSide,
  InvitationStatus,
  InviteeCategory,
  RSVPAttendeeType,
  RSVPStatus,
} from "../generated/prisma/client.js";
import { conflict, notFound, validationError } from "../auth/auth-errors.js";
import { PrismaService } from "../database/prisma.service.js";
import { MAX_PAGE_SIZE } from "../common/admin-query.js";
import { isAdminDeletionConflict } from "../database/admin-deletion-conflict.js";
import {
  PublicRsvpService,
  type SubmitAdminRsvpOverrideCommand,
} from "../invitations/public-rsvp.service.js";
import { isPublicRsvpDomainError } from "../invitations/public-rsvp.errors.js";
import { childLimit } from "../invitations/child-limit.js";
import { rsvpEventWhere } from "../invitations/rsvp-required.js";
import { CredentialService } from "../security/credential.service.js";
import type { DerivedCredential } from "../security/credential.types.js";
import { AdminReadService } from "./admin-read.service.js";
import { normalizeWhatsappNumber } from "./whatsapp-number.js";
import {
  adminGuestMessageSelect,
  mapAdminGuestMessageItem,
} from "./admin-guest-message-item.js";
import {
  type AdminGuestMessageItemDto,
  type AdminRsvpDetailResponseDto,
  type AdminInvitationDetailResponseDto,
  type AdminInvitationPublicUrlResponseDto,
} from "./dto/admin-read.dto.js";
import type { AssignMessageTemplateResponseDto } from "./dto/message-templates.dto.js";
import type {
  RsvpWithoutGuestApplyResponseDto,
  RsvpWithoutGuestFailedResultDto,
  RsvpWithoutGuestPreviewResponseDto,
  RsvpWithoutGuestSkipReason,
  AdminBulkArchiveResponseDto,
  AdminBulkDeleteResponseDto,
  AdminInviteeMutationDto,
  ArchiveAdminInvitationResponseDto,
  CreateAdminInvitationResponseDto,
  ReplaceAdminInvitationEventsResponseDto,
  UnarchiveAdminInvitationResponseDto,
} from "./dto/admin-mutation.dto.js";
import { PublicInvitationBaseUrlService } from "./public-invitation-base-url.service.js";
import { type AdminActor, recordAdminActivity } from "./admin-activity.js";
import { lockHouseholdNames, lockMessageTemplates } from "./household-lock.js";
import {
  assignableMessageTemplate,
  compatible,
  messageTemplateConflict,
} from "./message-templates.js";

const UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const WRITABLE_UPDATE_FIELDS = new Set([
  "displayName",
  "greetingName",
  "allowPlusOne",
  "maxAdditionalChildren",
  "rsvpDeadlineAt",
  "notes",
  "inviter",
  "side",
  "messageTemplateId",
  "recipientPhone",
]);
const CREATE_FIELDS = new Set([
  "displayName",
  "greetingName",
  "allowPlusOne",
  "maxAdditionalChildren",
  "rsvpDeadlineAt",
  "notes",
  "inviter",
  "side",
  "messageTemplateId",
  "recipientPhone",
  "eventIds",
  "invitees",
]);
const MAX_ASSIGNMENTS = 100;
const INVITEE_FIELDS = new Set(["fullName", "label"]);
const UPDATE_INVITEE_FIELDS = new Set([
  "expectedUpdatedAt",
  "fullName",
  "label",
]);
const REPLACE_EVENTS_FIELDS = new Set(["eventIds"]);
const OVERRIDE_RSVP_FIELDS = new Set([
  "attendees",
  "dietaryNotes",
  "eventSelections",
  "expectedVersion",
  "guestSelfServiceDisabled",
  "overrideReason",
  "status",
]);
const RSVP_WITHOUT_GUEST_ITEM_FIELDS = new Set([
  "attendees",
  "eventSelections",
  "expectedVersion",
  "invitationId",
]);
const RSVP_WITHOUT_GUEST_REASON = "Tanpa RSVP (massal)";
const UPDATE_GUEST_MESSAGE_FIELDS = new Set(["isHidden"]);
const OVERRIDE_REASON_MAX_CODE_POINTS = 500;

type PlainObject = Record<string, unknown>;

export type NormalizedInviteeInput = {
  fullName: string;
  label: string | null;
};

export type NormalizedCreateInput = {
  allowPlusOne: boolean;
  displayName: string;
  eventIds: string[];
  greetingName: string | null;
  invitees: NormalizedInviteeInput[];
  maxAdditionalChildren: number;
  messageTemplateId?: string | null;
  notes: string | null;
  /** Optional so stored import previews from before the column still decode. */
  recipientPhone?: string | null;
  rsvpDeadlineAt: Date | null;
  side?: InvitationSide | null;
  inviter?: InvitationInviter | null;
};

type NormalizedUpdateInput = {
  expectedUpdatedAt: Date;
  values: {
    allowPlusOne?: boolean;
    displayName?: string;
    greetingName?: string | null;
    maxAdditionalChildren?: number;
    messageTemplateId?: string | null;
    notes?: string | null;
    recipientPhone?: string | null;
    rsvpDeadlineAt?: Date | null;
    side?: InvitationSide | null;
    inviter?: InvitationInviter | null;
  };
};

type NormalizedInviteeUpdateInput = {
  expectedUpdatedAt: Date;
  values: {
    fullName?: string;
    label?: string | null;
  };
};

type NormalizedAdminRsvpOverrideInput = Omit<
  SubmitAdminRsvpOverrideCommand,
  "invitationId" | "submittedByAdminUserId"
>;

type NormalizedGuestMessageUpdateInput = {
  isHidden: boolean;
};

type LockedInvitationRow = {
  id: string;
  archivedAt: Date | null;
  openCount: number;
  firstOpenedAt: Date | null;
  lastOpenedAt: Date | null;
  publicTokenHash: string;
  publicTokenVersion: number;
  referenceCode: string;
  displayName: string;
  greetingName: string | null;
  status: InvitationStatus;
  updatedAt: Date;
};

type InviteeMutationRow = {
  id: string;
  invitationId: string;
  fullName: string;
  category: InviteeCategory;
  label: string | null;
  displayOrder: number;
  createdAt: Date;
  updatedAt: Date;
};

function isPlainObject(value: unknown): value is PlainObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertKnownKeys(
  value: PlainObject,
  allowed: ReadonlySet<string>,
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      validationError();
    }
  }
}

function assertUuid(value: string): void {
  if (!UUID_PATTERN.test(value)) {
    validationError();
  }
}

function normalizeRequiredText(value: unknown): string {
  if (typeof value !== "string") {
    validationError();
  }

  const normalized = value.trim();

  if (normalized.length === 0) {
    validationError();
  }

  return normalized;
}

function normalizeNullableUuid(value: unknown): string | null {
  if (value === null) {
    return null;
  }

  if (typeof value !== "string") {
    validationError();
  }

  assertUuid(value);
  return value.toLowerCase();
}

function normalizeSide(value: unknown): InvitationSide | null {
  if (value === undefined || value === null) {
    return null;
  }

  if (
    typeof value !== "string" ||
    !Object.values<string>(InvitationSide).includes(value)
  ) {
    validationError();
  }

  return value as InvitationSide;
}

/** 400 names the field but never echoes the number. */
export function normalizeRecipientPhone(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const result =
    typeof value === "string" ? normalizeWhatsappNumber(value) : null;
  if (!result?.ok) {
    throw new BadRequestException({
      code: "VALIDATION_ERROR",
      details: { field: "recipientPhone" },
      message: result?.message ?? "Validation error",
    });
  }
  return result.digits;
}

function normalizeNullableText(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value !== "string") {
    validationError();
  }

  const normalized = value.trim();

  return normalized.length === 0 ? null : normalized;
}

function normalizeBoolean(value: unknown): boolean {
  if (typeof value !== "boolean") {
    validationError();
  }

  return value;
}

function normalizeExpectedVersion(value: unknown): number | null {
  if (value === null) {
    return null;
  }

  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 1) {
    return value;
  }

  validationError();
}

function normalizeNonNegativeInteger(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    validationError();
  }

  return value;
}

function normalizeOptionalDate(value: unknown): Date | null {
  if (value === null) {
    return null;
  }

  if (typeof value !== "string") {
    validationError();
  }

  const parsed = new Date(value);

  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString() !== value) {
    validationError();
  }

  return parsed;
}

function normalizeRequiredDate(value: unknown): Date {
  if (typeof value !== "string") {
    validationError();
  }

  const parsed = new Date(value);

  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString() !== value) {
    validationError();
  }

  return parsed;
}

function normalizeUuidList(
  value: unknown,
  minimum: number,
  maximum = MAX_INVITATION_SESSIONS,
): string[] {
  if (
    !Array.isArray(value) ||
    value.length < minimum ||
    value.length > maximum
  ) {
    validationError();
  }

  const eventIds = value.map((eventId) => {
    if (typeof eventId !== "string") {
      validationError();
    }
    assertUuid(eventId);
    return eventId.toLowerCase();
  });

  if (new Set(eventIds).size !== eventIds.length) {
    validationError();
  }

  return eventIds;
}

function normalizeOverrideReason(value: unknown): string {
  const normalized = normalizeRequiredText(value);

  if ([...normalized].length > OVERRIDE_REASON_MAX_CODE_POINTS) {
    validationError();
  }

  return normalized;
}

function normalizeRsvpStatus(
  value: unknown,
): NormalizedAdminRsvpOverrideInput["status"] {
  if (value === RSVPStatus.ACCEPTED || value === RSVPStatus.DECLINED) {
    return value;
  }

  validationError();
}

function normalizeRsvpEventSelections(
  value: unknown,
): NormalizedAdminRsvpOverrideInput["eventSelections"] {
  if (!Array.isArray(value)) {
    validationError();
  }

  return value.map((selection) => {
    if (!isPlainObject(selection)) {
      validationError();
    }

    assertKnownKeys(
      selection,
      new Set(["attending", "eventId", "expectedAttendeeCount"]),
    );

    if (typeof selection.attending !== "boolean") {
      validationError();
    }

    if (
      typeof selection.eventId !== "string" ||
      !UUID_PATTERN.test(selection.eventId)
    ) {
      validationError();
    }

    if (
      typeof selection.expectedAttendeeCount !== "number" ||
      !Number.isSafeInteger(selection.expectedAttendeeCount) ||
      selection.expectedAttendeeCount < 0
    ) {
      validationError();
    }

    return {
      attending: selection.attending,
      eventId: selection.eventId,
      expectedAttendeeCount: selection.expectedAttendeeCount,
    };
  });
}

function normalizeRsvpAttendees(
  value: unknown,
): NormalizedAdminRsvpOverrideInput["attendees"] {
  if (!Array.isArray(value)) {
    validationError();
  }

  return value.map((attendee) => {
    if (!isPlainObject(attendee)) {
      validationError();
    }

    assertKnownKeys(attendee, new Set(["inviteeId", "quantity", "type"]));

    if (
      attendee.type !== RSVPAttendeeType.NAMED_INVITEE &&
      attendee.type !== RSVPAttendeeType.PLUS_ONE &&
      attendee.type !== RSVPAttendeeType.ADDITIONAL_CHILD
    ) {
      validationError();
    }

    if (
      attendee.inviteeId !== undefined &&
      attendee.inviteeId !== null &&
      (typeof attendee.inviteeId !== "string" ||
        !UUID_PATTERN.test(attendee.inviteeId))
    ) {
      validationError();
    }

    if (
      typeof attendee.quantity !== "number" ||
      !Number.isSafeInteger(attendee.quantity) ||
      attendee.quantity < 1
    ) {
      validationError();
    }

    return {
      inviteeId: attendee.inviteeId,
      quantity: attendee.quantity,
      type: attendee.type,
    };
  });
}

function normalizeAdminRsvpOverrideInput(
  body: unknown,
): NormalizedAdminRsvpOverrideInput {
  if (!isPlainObject(body)) {
    validationError();
  }

  assertKnownKeys(body, OVERRIDE_RSVP_FIELDS);

  if (
    !Object.hasOwn(body, "expectedVersion") ||
    !Object.hasOwn(body, "status") ||
    !Object.hasOwn(body, "eventSelections") ||
    !Object.hasOwn(body, "attendees") ||
    !Object.hasOwn(body, "overrideReason")
  ) {
    validationError();
  }

  const status = normalizeRsvpStatus(body.status);
  const guestSelfServiceDisabled =
    body.guestSelfServiceDisabled === undefined
      ? undefined
      : normalizeBoolean(body.guestSelfServiceDisabled);
  if (guestSelfServiceDisabled && status !== RSVPStatus.ACCEPTED) {
    throw new BadRequestException({
      code: "VALIDATION_ERROR",
      details: { field: "guestSelfServiceDisabled" },
      message: "guestSelfServiceDisabled requires status ACCEPTED",
    });
  }

  return {
    attendees: normalizeRsvpAttendees(body.attendees),
    dietaryNotes:
      body.dietaryNotes === undefined
        ? undefined
        : normalizeNullableText(body.dietaryNotes),
    eventSelections: normalizeRsvpEventSelections(body.eventSelections),
    expectedVersion: normalizeExpectedVersion(body.expectedVersion),
    guestSelfServiceDisabled,
    overrideReason: normalizeOverrideReason(body.overrideReason),
    status,
  };
}

function normalizeRsvpWithoutGuestPreview(body: unknown): string[] {
  if (!isPlainObject(body)) {
    validationError();
  }
  assertKnownKeys(body, new Set(["invitationIds"]));
  return normalizeUuidList(body.invitationIds, 1, MAX_PAGE_SIZE);
}

function normalizeRsvpWithoutGuestApply(body: unknown) {
  if (!isPlainObject(body)) {
    validationError();
  }
  assertKnownKeys(body, new Set(["items"]));
  if (
    !Array.isArray(body.items) ||
    body.items.length < 1 ||
    body.items.length > MAX_PAGE_SIZE
  ) {
    validationError();
  }
  const items = body.items.map((item: unknown) => {
    if (
      !isPlainObject(item) ||
      !Object.hasOwn(item, "expectedVersion") ||
      typeof item.invitationId !== "string"
    ) {
      validationError();
    }
    assertKnownKeys(item, RSVP_WITHOUT_GUEST_ITEM_FIELDS);
    assertUuid(item.invitationId);
    return {
      attendees: normalizeRsvpAttendees(item.attendees),
      eventSelections: normalizeRsvpEventSelections(item.eventSelections),
      expectedVersion: normalizeExpectedVersion(item.expectedVersion),
      invitationId: item.invitationId.toLowerCase(),
    };
  });
  if (
    new Set(items.map(({ invitationId }) => invitationId)).size !== items.length
  ) {
    validationError();
  }
  return items;
}

function rsvpWithoutGuestFailure(
  error: unknown,
): Omit<RsvpWithoutGuestFailedResultDto, "invitationId"> {
  const skipped = (code: RsvpWithoutGuestSkipReason, message: string) => ({
    code,
    message,
    outcome: "SKIPPED" as const,
  });
  if (isPublicRsvpDomainError(error)) {
    if (error.code === "RSVP_ALREADY_ANSWERED")
      return skipped("ANSWERED", error.message);
    if (error.code === "RSVP_LOCKED_AFTER_CHECKIN")
      return skipped("DISABLED", error.message);
    if (error.code === "RSVP_NOT_REQUIRED")
      return skipped("NO_RSVP_SESSION", error.message);
    return {
      code: error.code,
      message: error.message,
      outcome: error.code === "RSVP_VERSION_CONFLICT" ? "CONFLICT" : "INVALID",
    };
  }
  if (error instanceof HttpException) {
    const status = error.getStatus();
    if (status === 404) return skipped("NOT_FOUND", "Invitation not found.");
    if (status === 409) return skipped("ARCHIVED", "Invitation is archived.");
  }
  throw error;
}

function normalizeGuestMessageUpdateInput(
  body: unknown,
): NormalizedGuestMessageUpdateInput {
  if (!isPlainObject(body)) {
    validationError();
  }

  assertKnownKeys(body, UPDATE_GUEST_MESSAGE_FIELDS);

  if (!Object.hasOwn(body, "isHidden")) {
    validationError();
  }

  return { isHidden: normalizeBoolean(body.isHidden) };
}

function normalizeInviteeInput(body: unknown): NormalizedInviteeInput {
  if (!isPlainObject(body)) {
    validationError();
  }

  assertKnownKeys(body, INVITEE_FIELDS);

  return {
    fullName: normalizeRequiredText(body.fullName),
    label: normalizeNullableText(body.label),
  };
}

// One named adult per invitation; children are only a count (OWNER 2026-12-18).
function normalizeInvitees(value: unknown): NormalizedInviteeInput[] {
  if (!Array.isArray(value) || value.length !== 1) {
    validationError();
  }

  return value.map((item) => {
    if (!isPlainObject(item)) {
      validationError();
    }

    return normalizeInviteeInput(item);
  });
}

export function normalizeAdminCreateInvitationInput(
  body: unknown,
  source: "new-invitation" | "stored-import-preview" = "new-invitation",
): NormalizedCreateInput {
  if (!isPlainObject(body)) {
    validationError();
  }

  assertKnownKeys(body, CREATE_FIELDS);

  return {
    allowPlusOne: normalizeBoolean(body.allowPlusOne),
    displayName: normalizeRequiredText(body.displayName),
    // Older previews can be decoded for selected-row revalidation. They never
    // reach graph creation without the current session limit being enforced.
    eventIds: normalizeUuidList(
      body.eventIds,
      1,
      source === "stored-import-preview" ? Number.POSITIVE_INFINITY : undefined,
    ),
    greetingName: normalizeNullableText(body.greetingName),
    invitees: normalizeInvitees(body.invitees),
    maxAdditionalChildren: normalizeNonNegativeInteger(
      body.maxAdditionalChildren,
    ),
    messageTemplateId:
      body.messageTemplateId === undefined
        ? null
        : normalizeNullableUuid(body.messageTemplateId),
    notes: normalizeNullableText(body.notes),
    recipientPhone: normalizeRecipientPhone(body.recipientPhone),
    rsvpDeadlineAt: normalizeOptionalDate(body.rsvpDeadlineAt),
    inviter: normalizeInviter(body.inviter),
    side: normalizeSide(body.side),
  };
}

function normalizeUpdateInput(body: unknown): NormalizedUpdateInput {
  if (!isPlainObject(body)) {
    validationError();
  }

  assertKnownKeys(
    body,
    new Set(["expectedUpdatedAt", ...WRITABLE_UPDATE_FIELDS]),
  );

  if (!Object.hasOwn(body, "expectedUpdatedAt")) {
    validationError();
  }

  const values: NormalizedUpdateInput["values"] = {};

  if (Object.hasOwn(body, "displayName")) {
    values.displayName = normalizeRequiredText(body.displayName);
  }

  if (Object.hasOwn(body, "greetingName")) {
    values.greetingName = normalizeNullableText(body.greetingName);
  }

  if (Object.hasOwn(body, "allowPlusOne")) {
    values.allowPlusOne = normalizeBoolean(body.allowPlusOne);
  }

  if (Object.hasOwn(body, "maxAdditionalChildren")) {
    values.maxAdditionalChildren = normalizeNonNegativeInteger(
      body.maxAdditionalChildren,
    );
  }

  if (Object.hasOwn(body, "rsvpDeadlineAt")) {
    values.rsvpDeadlineAt = normalizeOptionalDate(body.rsvpDeadlineAt);
  }

  if (Object.hasOwn(body, "notes")) {
    values.notes = normalizeNullableText(body.notes);
  }

  if (Object.hasOwn(body, "inviter"))
    values.inviter = normalizeInviter(body.inviter);
  if (Object.hasOwn(body, "side")) {
    values.side = normalizeSide(body.side);
  }

  if (Object.hasOwn(body, "messageTemplateId")) {
    values.messageTemplateId = normalizeNullableUuid(body.messageTemplateId);
  }

  if (Object.hasOwn(body, "recipientPhone")) {
    values.recipientPhone = normalizeRecipientPhone(body.recipientPhone);
  }

  if (Object.keys(values).length === 0) {
    validationError();
  }

  return {
    expectedUpdatedAt: normalizeRequiredDate(body.expectedUpdatedAt),
    values,
  };
}

// Existing assignments, including archived templates, must fit the new side.
// Callers hold the template assignment lock and the selected invitation locks.
async function assertAssignedTemplatesFit(
  tx: Prisma.TransactionClient,
  ids: string[],
  side: InvitationSide | null,
) {
  if (!ids.length || side === null) return;
  const assigned = await tx.messageTemplate.findMany({
    where: { id: { in: ids } },
    select: { side: true },
  });
  if (assigned.some((template) => !compatible(template.side, side))) {
    messageTemplateConflict(
      "MESSAGE_TEMPLATE_INCOMPATIBLE",
      "The assigned message template does not fit this side.",
    );
  }
}

function normalizeAssignment(
  body: unknown,
  fields: ("inviter" | "messageTemplateId" | "side")[],
) {
  if (!isPlainObject(body)) {
    validationError();
  }

  assertKnownKeys(body, new Set(["invitations", ...fields]));

  if (
    !fields.every((key) => Object.hasOwn(body, key)) ||
    !Array.isArray(body.invitations) ||
    body.invitations.length < 1 ||
    body.invitations.length > MAX_ASSIGNMENTS
  ) {
    validationError();
  }

  const invitations = body.invitations.map((item: unknown) => {
    if (!isPlainObject(item)) {
      validationError();
    }
    assertKnownKeys(item, new Set(["expectedUpdatedAt", "id"]));
    if (typeof item.id !== "string") {
      validationError();
    }
    assertUuid(item.id);
    return {
      expectedUpdatedAt: normalizeRequiredDate(item.expectedUpdatedAt),
      id: item.id.toLowerCase(),
    };
  });

  if (new Set(invitations.map((item) => item.id)).size !== invitations.length) {
    validationError();
  }

  const values: {
    side?: InvitationSide | null;
    inviter?: InvitationInviter | null;
    messageTemplateId?: string | null;
  } = {};
  if (fields.includes("side")) values.side = normalizeSide(body.side);
  if (fields.includes("inviter"))
    values.inviter = normalizeInviter(body.inviter);
  if (fields.includes("messageTemplateId"))
    values.messageTemplateId = normalizeNullableUuid(body.messageTemplateId);
  return { invitations, values };
}

function normalizeArchiveInput(body: unknown): void {
  if (body === undefined || body === null) {
    return;
  }

  if (!isPlainObject(body) || Object.keys(body).length !== 0) {
    validationError();
  }
}

/** `{ ids }`: 1..MAX_PAGE_SIZE distinct UUIDs, sorted so concurrent batches lock rows in one order. */
function normalizeBulkSelection(body: unknown): string[] {
  if (!isPlainObject(body)) {
    validationError();
  }

  assertKnownKeys(body, new Set(["ids"]));

  return normalizeUuidList(body.ids, 1, MAX_PAGE_SIZE).sort();
}

function normalizeExpectedTokenVersion(body: unknown): number {
  if (!isPlainObject(body)) {
    validationError();
  }

  assertKnownKeys(body, new Set(["expectedTokenVersion"]));

  if (
    typeof body.expectedTokenVersion !== "number" ||
    !Number.isSafeInteger(body.expectedTokenVersion) ||
    body.expectedTokenVersion < 1
  ) {
    validationError();
  }

  return body.expectedTokenVersion;
}

function normalizeInviteeUpdateInput(
  body: unknown,
): NormalizedInviteeUpdateInput {
  if (!isPlainObject(body)) {
    validationError();
  }

  assertKnownKeys(body, UPDATE_INVITEE_FIELDS);

  if (!Object.hasOwn(body, "expectedUpdatedAt")) {
    validationError();
  }

  const values: NormalizedInviteeUpdateInput["values"] = {};

  if (Object.hasOwn(body, "fullName")) {
    values.fullName = normalizeRequiredText(body.fullName);
  }

  if (Object.hasOwn(body, "label")) {
    values.label = normalizeNullableText(body.label);
  }

  if (Object.keys(values).length === 0) {
    validationError();
  }

  return {
    expectedUpdatedAt: normalizeRequiredDate(body.expectedUpdatedAt),
    values,
  };
}

function normalizeReplaceEventsInput(body: unknown): string[] {
  if (!isPlainObject(body)) {
    validationError();
  }

  assertKnownKeys(body, REPLACE_EVENTS_FIELDS);

  if (!Object.hasOwn(body, "eventIds")) {
    validationError();
  }

  return normalizeUuidList(body.eventIds, 0);
}

function nextMonotonicTimestamp(current: Date): Date {
  return new Date(Math.max(Date.now(), current.getTime() + 1));
}

function mapInviteeMutation(row: InviteeMutationRow): AdminInviteeMutationDto {
  return {
    category: row.category,
    createdAt: row.createdAt.toISOString(),
    displayOrder: row.displayOrder,
    fullName: row.fullName,
    id: row.id,
    invitationId: row.invitationId,
    label: row.label,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export type CreatedAdminInvitationGraph = {
  createdInviteeCount: number;
  id: string;
  publicCredential: DerivedCredential;
  publicTokenVersion: number;
  referenceCode: string;
};

export async function assertActiveEventIds(
  tx: Prisma.TransactionClient,
  eventIds: readonly string[],
): Promise<void> {
  await lockEvents(tx, eventIds);
  const events = await tx.event.findMany({
    select: { id: true, isActive: true },
    where: { id: { in: [...eventIds] } },
  });

  if (
    events.length !== eventIds.length ||
    events.some((event) => !event.isActive)
  ) {
    validationError();
  }
}

export async function createAdminInvitationGraph(
  tx: Prisma.TransactionClient,
  credentialService: CredentialService,
  input: NormalizedCreateInput,
): Promise<CreatedAdminInvitationGraph> {
  if (!isSupportedInvitationSessionCount(input.eventIds.length)) {
    validationError();
  }
  await assertActiveEventIds(tx, input.eventIds);

  const id = randomUUID();
  const publicTokenVersion = 1;
  const publicCredential = credentialService.deriveCredential({
    namespace: "invitation",
    stableId: id,
    version: publicTokenVersion,
  });
  const publicTokenHash = credentialService.hashCredential(publicCredential);

  const { referenceCode } = await tx.invitation.create({
    data: {
      allowPlusOne: input.allowPlusOne,
      displayName: input.displayName,
      greetingName: input.greetingName,
      id,
      maxAdditionalChildren: input.maxAdditionalChildren,
      messageTemplateId: input.messageTemplateId ?? null,
      notes: input.notes,
      publicTokenHash,
      recipientPhone: input.recipientPhone ?? null,
      publicTokenVersion,
      rsvpDeadlineAt: input.rsvpDeadlineAt,
      inviter: input.inviter ?? null,
      side: input.side,
      status: InvitationStatus.ACTIVE,
    },
    select: { referenceCode: true },
  });
  await tx.invitationEvent.createMany({
    data: input.eventIds.map((eventId) => ({
      eventId,
      invitationId: id,
    })),
  });
  await tx.invitee.createMany({
    data: input.invitees.map((invitee, index) => ({
      category: InviteeCategory.ADULT,
      displayOrder: index,
      fullName: invitee.fullName,
      invitationId: id,
      label: invitee.label,
    })),
  });

  return {
    createdInviteeCount: input.invitees.length,
    id,
    publicCredential,
    publicTokenVersion,
    referenceCode,
  };
}

function changedFieldNames(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): string[] {
  const same = (a: unknown, b: unknown) =>
    a instanceof Date && b instanceof Date
      ? a.getTime() === b.getTime()
      : a === b;
  return Object.keys(after)
    .filter((field) => !same(before[field], after[field]))
    .sort();
}

@Injectable()
export class AdminMutationService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CredentialService)
    private readonly credentialService: CredentialService,
    @Inject(PublicInvitationBaseUrlService)
    private readonly publicBaseUrlService: PublicInvitationBaseUrlService,
    @Inject(AdminReadService)
    private readonly adminReadService: AdminReadService,
    @Inject(PublicRsvpService)
    private readonly publicRsvpService: PublicRsvpService,
  ) {}

  async createInvitation(
    body: unknown,
    actor: AdminActor,
  ): Promise<CreateAdminInvitationResponseDto> {
    const input = normalizeAdminCreateInvitationInput(body);
    // A configuration error must fail before a household can be committed.
    this.publicBaseUrlService.getBaseOrigin();
    const created = await this.prisma.$transaction(async (tx) => {
      await lockHouseholdNames(tx);
      if (input.messageTemplateId) {
        await lockMessageTemplates(tx, "assign");
        await assignableMessageTemplate(tx, input.messageTemplateId, [
          input.side ?? null,
        ]);
      }
      const graph = await createAdminInvitationGraph(
        tx,
        this.credentialService,
        input,
      );
      await recordAdminActivity(tx, actor, {
        action: "INVITATION_CREATED",
        invitationId: graph.id,
      });
      return graph;
    });

    const detail = await this.adminReadService.getInvitationDetail(created.id);

    return {
      invitation: detail.invitation,
      publicTokenVersion: created.publicTokenVersion,
      publicUrl: this.publicBaseUrlService.buildInvitationUrl({
        credential: created.publicCredential,
        referenceCode: created.referenceCode,
        name: input.greetingName ?? input.displayName,
      }),
    };
  }

  async updateInvitation(
    invitationId: string,
    body: unknown,
    actor: AdminActor,
  ): Promise<AdminInvitationDetailResponseDto> {
    assertUuid(invitationId);
    const input = normalizeUpdateInput(body);

    await this.prisma.$transaction(async (tx) => {
      // A rename can change which invitations an import preview matched.
      if (input.values.displayName !== undefined) {
        await lockHouseholdNames(tx);
      }
      const { messageTemplateId, side } = input.values;
      if (messageTemplateId !== undefined || side !== undefined) {
        await lockMessageTemplates(tx, "assign");
      }
      const invitation = await this.lockInvitation(tx, invitationId);
      this.assertInvitationActive(invitation);

      if (
        invitation.updatedAt.toISOString() !==
        input.expectedUpdatedAt.toISOString()
      ) {
        conflict("Invitation has changed.");
      }

      const fields = Object.keys(input.values);
      const before: Record<string, unknown> =
        await tx.invitation.findUniqueOrThrow({
          select: Object.fromEntries(
            [...fields, "messageTemplateId", "side"].map((field) => [
              field,
              true,
            ]),
          ),
          where: { id: invitation.id },
        });
      const nextSide =
        side === undefined ? (before.side as InvitationSide | null) : side;
      const nextTemplateId =
        messageTemplateId === undefined
          ? (before.messageTemplateId as string | null)
          : messageTemplateId;
      if (nextTemplateId !== null) {
        if (nextTemplateId !== before.messageTemplateId) {
          await assignableMessageTemplate(tx, nextTemplateId, [nextSide]);
        } else if (nextSide !== before.side) {
          await assertAssignedTemplatesFit(tx, [nextTemplateId], nextSide);
        }
      }
      await tx.invitation.update({
        data: {
          ...input.values,
          updatedAt: nextMonotonicTimestamp(invitation.updatedAt),
        },
        where: { id: invitation.id },
      });
      await recordAdminActivity(tx, actor, {
        action: "INVITATION_UPDATED",
        changedFields: changedFieldNames(before, input.values),
        invitationId: invitation.id,
      });
    });

    return this.adminReadService.getInvitationDetail(invitationId);
  }

  /** All or nothing: every listed invitation gets the template, or none does. */
  async assignMessageTemplate(
    body: unknown,
    actor: AdminActor,
  ): Promise<AssignMessageTemplateResponseDto> {
    return this.assignInvitations(
      normalizeAssignment(body, ["messageTemplateId"]),
      actor,
    );
  }

  assignSide(body: unknown, actor: AdminActor) {
    return this.assignInvitations(normalizeAssignment(body, ["side"]), actor);
  }

  assignInviter(body: unknown, actor: AdminActor) {
    return this.assignInvitations(
      normalizeAssignment(body, ["inviter"]),
      actor,
    );
  }

  assignSideAndInviter(body: unknown, actor: AdminActor) {
    return this.assignInvitations(
      normalizeAssignment(body, ["side", "inviter"]),
      actor,
    );
  }

  private async assignInvitations(
    input: ReturnType<typeof normalizeAssignment>,
    actor: AdminActor,
  ) {
    const ids = input.invitations.map((item) => item.id);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const { values } = input;
        if (values.messageTemplateId !== undefined || values.side !== undefined)
          await lockMessageTemplates(tx, "assign");
        const rows = await tx.$queryRaw<
          {
            id: string;
            inviter: InvitationInviter | null;
            messageTemplateId: string | null;
            side: InvitationSide | null;
            status: InvitationStatus;
            updatedAt: Date;
          }[]
        >`
          SELECT "id", "inviter"::text AS "inviter", "message_template_id" AS "messageTemplateId",
            "side"::text AS "side", "status"::text AS "status",
            "updated_at" AS "updatedAt"
          FROM "invitations"
          WHERE "id" = ANY(${ids}::uuid[])
          ORDER BY "id"
          FOR UPDATE NOWAIT
        `;
        if (rows.length !== ids.length) notFound();
        const byId = new Map(rows.map((row) => [row.id, row]));
        for (const item of input.invitations) {
          const row = byId.get(item.id)!;
          if (row.updatedAt.getTime() !== item.expectedUpdatedAt.getTime()) {
            conflict("Invitation has changed.");
          }
          if (row.status !== InvitationStatus.ACTIVE) {
            conflict("Invitation is archived.");
          }
        }
        if (values.messageTemplateId != null) {
          await assignableMessageTemplate(
            tx,
            values.messageTemplateId,
            rows.map((row) => row.side),
          );
        }

        const changed = rows
          .map((row) => ({
            row,
            changedFields: changedFieldNames(row, values),
          }))
          .filter(({ changedFields }) => changedFields.length > 0);
        if (values.side !== undefined) {
          await assertAssignedTemplatesFit(
            tx,
            changed.flatMap(({ row, changedFields }) =>
              changedFields.includes("side") && row.messageTemplateId
                ? [row.messageTemplateId]
                : [],
            ),
            values.side,
          );
        }
        for (const { row, changedFields } of changed) {
          await tx.invitation.update({
            data: {
              ...values,
              updatedAt: nextMonotonicTimestamp(row.updatedAt),
            },
            where: { id: row.id },
          });
          await recordAdminActivity(tx, actor, {
            action: "INVITATION_UPDATED",
            changedFields,
            invitationId: row.id,
          });
        }
        return { updatedCount: changed.length };
      });
    } catch (error) {
      if (isAdminDeletionConflict(error))
        conflict("Invitation is being updated.");
      throw error;
    }
  }

  async deleteInvitation(
    invitationId: string,
    actor: AdminActor,
  ): Promise<void> {
    assertUuid(invitationId);
    await this.deleteInvitations([invitationId], actor, false);
  }

  /** All or nothing: OWNERs bulk-delete archived invitations only. */
  async bulkDeleteInvitations(
    body: unknown,
    actor: AdminActor,
  ): Promise<AdminBulkDeleteResponseDto> {
    const ids = normalizeBulkSelection(body);
    await this.deleteInvitations(ids, actor, true);
    return { deletedCount: ids.length };
  }

  /** `ids` are distinct and sorted. One transaction: any missing, ineligible, or busy row deletes nothing. */
  private async deleteInvitations(
    ids: string[],
    actor: AdminActor,
    archivedOnly: boolean,
  ): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await lockHouseholdNames(tx);
        const rows = await tx.$queryRaw<
          { id: string; status: InvitationStatus }[]
        >`SELECT id, status FROM invitations WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE NOWAIT`;
        if (rows.length !== ids.length) notFound();
        if (
          archivedOnly &&
          rows.some((row) => row.status !== InvitationStatus.ARCHIVED)
        )
          conflict("Only archived invitations can be deleted in bulk.");
        for (const { id } of rows) {
          await tx.$queryRaw`SELECT public.delete_admin_invitation(${id}::uuid)`;
          await recordAdminActivity(tx, actor, {
            action: "INVITATION_DELETED",
            invitationId: id,
          });
        }
      });
    } catch (error) {
      if (isAdminDeletionConflict(error))
        conflict("Invitation is being updated.");
      throw error;
    }
  }

  async bulkArchiveInvitations(
    body: unknown,
    actor: AdminActor,
  ): Promise<AdminBulkArchiveResponseDto> {
    const ids = normalizeBulkSelection(body);
    try {
      await this.prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<
          Pick<LockedInvitationRow, "id" | "status" | "updatedAt">[]
        >`
          SELECT id, status, updated_at AS "updatedAt" FROM invitations
          WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE NOWAIT`;
        if (rows.length !== ids.length) notFound();
        if (rows.some((row) => row.status !== InvitationStatus.ACTIVE))
          conflict("Only active invitations can be archived in bulk.");
        for (const row of rows)
          await this.archiveLockedInvitation(tx, row, actor);
      });
    } catch (error) {
      if (isAdminDeletionConflict(error))
        conflict("Invitation is being updated.");
      throw error;
    }
    return { archivedCount: ids.length };
  }

  async archiveInvitation(
    invitationId: string,
    body: unknown,
    actor: AdminActor,
  ): Promise<ArchiveAdminInvitationResponseDto> {
    assertUuid(invitationId);
    normalizeArchiveInput(body);

    const archived = await this.prisma.$transaction(async (tx) => {
      const invitation = await this.lockInvitation(tx, invitationId);

      if (invitation.status === InvitationStatus.ARCHIVED) {
        if (invitation.archivedAt === null) {
          throw new Error("Archived invitation is missing archivedAt.");
        }

        return {
          archivedAt: invitation.archivedAt,
          id: invitation.id,
        };
      }

      return this.archiveLockedInvitation(tx, invitation, actor);
    });

    return {
      invitation: {
        archivedAt: archived.archivedAt.toISOString(),
        id: archived.id,
        status: InvitationStatus.ARCHIVED,
      },
    };
  }

  private async archiveLockedInvitation(
    tx: Prisma.TransactionClient,
    invitation: Pick<LockedInvitationRow, "id" | "updatedAt">,
    actor: AdminActor,
  ) {
    const archivedAt = new Date();
    const updated = await tx.invitation.update({
      data: {
        archivedAt,
        status: InvitationStatus.ARCHIVED,
        updatedAt: nextMonotonicTimestamp(invitation.updatedAt),
      },
      select: {
        archivedAt: true,
        id: true,
      },
      where: { id: invitation.id },
    });

    if (updated.archivedAt === null) {
      throw new Error("Failed to archive invitation.");
    }
    await recordAdminActivity(tx, actor, {
      action: "INVITATION_ARCHIVED",
      invitationId: updated.id,
    });

    return {
      archivedAt: updated.archivedAt,
      id: updated.id,
    };
  }

  /** Archive never rotated the credential, so the previous public link works again. */
  async unarchiveInvitation(
    invitationId: string,
    body: unknown,
    actor: AdminActor,
  ): Promise<UnarchiveAdminInvitationResponseDto> {
    assertUuid(invitationId);
    normalizeArchiveInput(body);

    const id = await this.prisma.$transaction(async (tx) => {
      const invitation = await this.lockInvitation(tx, invitationId);
      if (invitation.status === InvitationStatus.ACTIVE) return invitation.id;

      await tx.invitation.update({
        data: {
          archivedAt: null,
          status: InvitationStatus.ACTIVE,
          updatedAt: nextMonotonicTimestamp(invitation.updatedAt),
        },
        where: { id: invitation.id },
      });
      await recordAdminActivity(tx, actor, {
        action: "INVITATION_RESTORED",
        invitationId: invitation.id,
      });
      return invitation.id;
    });

    return { invitation: { id, status: InvitationStatus.ACTIVE } };
  }

  async regenerateInvitationToken(
    invitationId: string,
    body: unknown,
    actor: AdminActor,
  ): Promise<AdminInvitationPublicUrlResponseDto> {
    assertUuid(invitationId);
    const expectedTokenVersion = normalizeExpectedTokenVersion(body);

    const result = await this.prisma.$transaction(async (tx) => {
      const invitation = await this.lockInvitation(tx, invitationId);
      this.assertInvitationActive(invitation);

      if (invitation.publicTokenVersion !== expectedTokenVersion) {
        conflict("Invitation public token version has changed.");
      }

      const nextVersion = invitation.publicTokenVersion + 1;
      const credential = this.credentialService.deriveCredential({
        namespace: "invitation",
        stableId: invitation.id,
        version: nextVersion,
      });
      const publicTokenHash = this.credentialService.hashCredential(credential);

      await tx.invitation.update({
        data: {
          publicTokenHash,
          publicTokenVersion: nextVersion,
          updatedAt: nextMonotonicTimestamp(invitation.updatedAt),
        },
        where: { id: invitation.id },
      });
      await recordAdminActivity(tx, actor, {
        action: "INVITATION_LINK_ROTATED",
        invitationId: invitation.id,
      });

      return {
        credential,
        invitation,
        publicTokenVersion: nextVersion,
      };
    });

    return {
      publicTokenVersion: result.publicTokenVersion,
      publicUrl: this.publicBaseUrlService.buildInvitationUrl({
        credential: result.credential,
        referenceCode: result.invitation.referenceCode,
        name: result.invitation.greetingName ?? result.invitation.displayName,
      }),
    };
  }

  async updateInvitee(
    inviteeId: string,
    body: unknown,
    actor: AdminActor,
  ): Promise<AdminInviteeMutationDto> {
    assertUuid(inviteeId);
    const input = normalizeInviteeUpdateInput(body);

    const invitee = await this.prisma.$transaction(async (tx) => {
      const owner = await tx.invitee.findUnique({
        select: { invitationId: true },
        where: { id: inviteeId },
      });

      if (owner === null) {
        notFound();
      }

      const invitation = await this.lockInvitation(tx, owner.invitationId);
      this.assertInvitationActive(invitation);

      const current = await tx.invitee.findUnique({
        select: this.inviteeMutationSelect(),
        where: { id: inviteeId },
      });

      if (current === null || current.invitationId !== invitation.id) {
        notFound();
      }

      if (
        current.updatedAt.toISOString() !==
        input.expectedUpdatedAt.toISOString()
      ) {
        conflict("Invitee has changed.");
      }

      const updated = await tx.invitee.update({
        data: {
          ...input.values,
          updatedAt: nextMonotonicTimestamp(current.updatedAt),
        },
        select: this.inviteeMutationSelect(),
        where: { id: current.id },
      });
      await recordAdminActivity(tx, actor, {
        action: "INVITEE_UPDATED",
        changedFields: changedFieldNames(current, input.values),
        invitationId: invitation.id,
      });
      return updated;
    });

    return mapInviteeMutation(invitee);
  }

  async replaceInvitationEvents(
    invitationId: string,
    body: unknown,
    actor: AdminActor,
  ): Promise<ReplaceAdminInvitationEventsResponseDto> {
    assertUuid(invitationId);
    const desiredEventIds = normalizeReplaceEventsInput(body);

    const eligibility = await this.prisma.$transaction(async (tx) => {
      const invitation = await this.lockInvitation(tx, invitationId);
      this.assertInvitationActive(invitation);

      const currentRows = await tx.invitationEvent.findMany({
        select: {
          event: {
            select: {
              displayOrder: true,
              id: true,
              isActive: true,
              name: true,
              slug: true,
            },
          },
          eventId: true,
        },
        where: { invitationId: invitation.id },
      });
      const currentEventIds = new Set(currentRows.map((row) => row.eventId));
      const desiredEventIdSet = new Set(desiredEventIds);
      await lockEvents(tx, [...currentEventIds, ...desiredEventIds]);
      const events = await tx.event.findMany({
        select: {
          displayOrder: true,
          id: true,
          isActive: true,
          name: true,
          slug: true,
        },
        where: { id: { in: desiredEventIds } },
      });

      if (events.length !== desiredEventIds.length) {
        validationError();
      }

      if (
        events.some(
          (event) => !event.isActive && !currentEventIds.has(event.id),
        )
      ) {
        validationError();
      }

      const removedEventIds = [...currentEventIds].filter(
        (eventId) => !desiredEventIdSet.has(eventId),
      );
      const addedEventIds = desiredEventIds.filter(
        (eventId) => !currentEventIds.has(eventId),
      );

      if (removedEventIds.length > 0) {
        const referenced = await tx.rSVPEventSelection.count({
          where: {
            eventId: { in: removedEventIds },
            rsvp: { invitationId: invitation.id },
          },
        });

        if (referenced > 0) {
          conflict("Eligibility removal is referenced by an RSVP.");
        }
      }

      if (removedEventIds.length > 0) {
        await tx.invitationEvent.deleteMany({
          where: {
            eventId: { in: removedEventIds },
            invitationId: invitation.id,
          },
        });
      }

      if (addedEventIds.length > 0) {
        await tx.invitationEvent.createMany({
          data: addedEventIds.map((eventId) => ({
            eventId,
            invitationId: invitation.id,
          })),
        });
      }

      if (addedEventIds.length > 0 || removedEventIds.length > 0) {
        await recordAdminActivity(tx, actor, {
          action: "INVITATION_EVENTS_REPLACED",
          invitationId: invitation.id,
        });
      }

      const resultingRows = await tx.invitationEvent.findMany({
        orderBy: [{ event: { displayOrder: "asc" } }, { event: { id: "asc" } }],
        select: {
          event: {
            select: {
              displayOrder: true,
              id: true,
              isActive: true,
              name: true,
              rsvpRequired: true,
              slug: true,
            },
          },
        },
        where: { invitationId: invitation.id },
      });

      return resultingRows.map(({ event: { rsvpRequired, ...event } }) => ({
        event,
        rsvpRequired,
      }));
    });

    return { eligibility };
  }

  async overrideRsvp(
    invitationId: string,
    body: unknown,
    adminUserId: string,
  ): Promise<AdminRsvpDetailResponseDto> {
    assertUuid(invitationId);
    assertUuid(adminUserId);
    const input = normalizeAdminRsvpOverrideInput(body);
    const { rsvpId } = await this.publicRsvpService.submitAdminRsvpOverride({
      ...input,
      invitationId,
      submittedByAdminUserId: adminUserId,
    });

    return this.adminReadService.getRsvpDetail(rsvpId);
  }

  async previewRsvpWithoutGuest(
    body: unknown,
  ): Promise<RsvpWithoutGuestPreviewResponseDto> {
    const ids = normalizeRsvpWithoutGuestPreview(body);
    const rows = await this.prisma.invitation.findMany({
      select: {
        allowPlusOne: true,
        displayName: true,
        id: true,
        invitationEvents: {
          select: {
            event: {
              select: {
                displayOrder: true,
                id: true,
                name: true,
                startsAt: true,
              },
            },
          },
          where: { event: rsvpEventWhere },
        },
        invitees: {
          orderBy: [{ displayOrder: "asc" }, { id: "asc" }],
          select: { id: true },
          take: 1,
        },
        maxAdditionalChildren: true,
        rsvp: { select: { status: true, version: true } },
        status: true,
        walkinRegistration: { select: { id: true } },
      },
      where: { id: { in: ids } },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));

    return {
      items: ids.map((invitationId) => {
        const row = byId.get(invitationId);
        const skip = (reason: RsvpWithoutGuestSkipReason) => ({
          displayName: row?.displayName ?? null,
          invitationId,
          outcome: "SKIPPED" as const,
          reason,
        });
        if (!row) return skip("NOT_FOUND");
        if (row.status !== InvitationStatus.ACTIVE) return skip("ARCHIVED");
        if (row.walkinRegistration) return skip("DISABLED");
        if (row.rsvp && row.rsvp.status !== RSVPStatus.PENDING)
          return skip("ANSWERED");
        if (row.invitationEvents.length === 0) return skip("NO_RSVP_SESSION");
        return {
          childLimit: childLimit(row.maxAdditionalChildren),
          displayName: row.displayName,
          invitationId,
          inviteeId: row.invitees[0]?.id ?? null,
          outcome: "ELIGIBLE" as const,
          partnerAllowed: row.allowPlusOne,
          prefill: {
            childrenAttending: row.maxAdditionalChildren,
            partnerAttending: row.allowPlusOne,
          },
          rsvpVersion: row.rsvp?.version ?? null,
          sessions: row.invitationEvents
            .map(({ event }) => event)
            .sort((a, b) => a.displayOrder - b.displayOrder)
            .map((event) => ({
              eventId: event.id,
              name: event.name,
              startsAt: event.startsAt?.toISOString() ?? null,
            })),
        };
      }),
    };
  }

  async applyRsvpWithoutGuest(
    body: unknown,
    adminUserId: string,
  ): Promise<RsvpWithoutGuestApplyResponseDto> {
    assertUuid(adminUserId);
    const items = normalizeRsvpWithoutGuestApply(body);
    const results: RsvpWithoutGuestApplyResponseDto["results"] = [];
    for (const item of items) {
      try {
        const { version } =
          await this.publicRsvpService.submitAdminRsvpOverride({
            ...item,
            createOnly: true,
            guestSelfServiceDisabled: true,
            overrideReason: RSVP_WITHOUT_GUEST_REASON,
            status: RSVPStatus.ACCEPTED,
            submittedByAdminUserId: adminUserId,
          });
        results.push({
          invitationId: item.invitationId,
          outcome: "SAVED",
          rsvpVersion: version,
        });
      } catch (error) {
        results.push({
          invitationId: item.invitationId,
          ...rsvpWithoutGuestFailure(error),
        });
      }
    }
    return { results };
  }

  async updateGuestMessageVisibility(
    messageId: string,
    body: unknown,
  ): Promise<AdminGuestMessageItemDto> {
    assertUuid(messageId);
    const input = normalizeGuestMessageUpdateInput(body);

    const result = await this.prisma.guestMessage.updateMany({
      data: { isHidden: input.isHidden },
      where: { id: messageId },
    });

    if (result.count === 0) {
      notFound();
    }

    const message = await this.prisma.guestMessage.findUnique({
      select: adminGuestMessageSelect,
      where: { id: messageId },
    });

    if (message === null) {
      notFound();
    }

    return mapAdminGuestMessageItem(message);
  }

  async deleteGuestMessage(messageId: string): Promise<void> {
    assertUuid(messageId);
    // Wish submission replay rows cascade with the message.
    const result = await this.prisma.guestMessage.deleteMany({
      where: { id: messageId },
    });

    if (result.count === 0) {
      notFound();
    }
  }

  /** All or nothing, visible or hidden. The activity row keeps the count only. */
  async bulkDeleteGuestMessages(
    body: unknown,
    actor: AdminActor,
  ): Promise<AdminBulkDeleteResponseDto> {
    const ids = normalizeBulkSelection(body);
    return this.prisma.$transaction(async (tx) => {
      // Wish submission replay rows cascade with the message.
      const { count } = await tx.guestMessage.deleteMany({
        where: { id: { in: ids } },
      });
      if (count !== ids.length) notFound();
      await recordAdminActivity(tx, actor, {
        action: "GUEST_MESSAGES_DELETED",
        deletedCount: count,
      });
      return { deletedCount: count };
    });
  }

  private inviteeMutationSelect() {
    return {
      category: true,
      createdAt: true,
      displayOrder: true,
      fullName: true,
      id: true,
      invitationId: true,
      label: true,
      updatedAt: true,
    } satisfies Prisma.InviteeSelect;
  }

  private assertInvitationActive(invitation: LockedInvitationRow): void {
    if (invitation.status !== InvitationStatus.ACTIVE) {
      conflict("Invitation is archived.");
    }
  }

  private async lockInvitation(
    tx: Prisma.TransactionClient,
    invitationId: string,
  ): Promise<LockedInvitationRow> {
    const rows = await tx.$queryRaw<LockedInvitationRow[]>`
      SELECT
        "id",
        "archived_at" AS "archivedAt",
        "first_opened_at" AS "firstOpenedAt",
        "last_opened_at" AS "lastOpenedAt",
        "open_count" AS "openCount",
        "public_token_hash" AS "publicTokenHash",
        "public_token_version" AS "publicTokenVersion",
        "reference_code" AS "referenceCode",
        "display_name" AS "displayName",
        "greeting_name" AS "greetingName",
        "status"::text AS "status",
        "updated_at" AS "updatedAt"
      FROM "invitations"
      WHERE "id" = ${invitationId}::uuid
      FOR UPDATE
    `;
    const invitation = rows[0];

    if (invitation === undefined) {
      notFound();
    }

    return invitation;
  }
}
