import { inviters } from "../inviter.js";
import type { InvitationInviter } from "../../generated/prisma/client.js";
import { AssignMessageTemplateInvitationDto } from "./message-templates.dto.js";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { MAX_PAGE_SIZE } from "../../common/admin-query.js";
import { MAX_INVITATION_SESSIONS } from "../../invitations/eligibility-policy.js";
import {
  publicRsvpMutationStatuses,
  SubmitPublicRsvpAttendeeDto,
  SubmitPublicRsvpEventSelectionDto,
  type PublicRsvpMutationStatus,
} from "../../invitations/dto/public-rsvp.dto.js";
import {
  AdminInvitationDetailDto,
  AdminInvitationEligibilityDto,
  adminInviteeCategories,
  type AdminInviteeCategory,
  adminInvitationStatuses,
  type AdminInvitationStatus,
  adminInvitationSides,
  type AdminInvitationSide,
} from "./admin-read.dto.js";

export class CreateAdminInvitationInviteeDto {
  @ApiProperty({ type: String })
  fullName: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  label?: string | null;
}

export class CreateAdminInvitationRequestDto {
  @ApiProperty({ type: String })
  displayName: string;

  @ApiProperty({ nullable: true, type: String })
  greetingName: string | null;

  @ApiPropertyOptional({
    description:
      'WhatsApp number in any common format (08…, +62…, +country code); stored as E.164 digits without "+". null or empty clears it.',
    nullable: true,
    type: String,
  })
  recipientPhone?: string | null;

  @ApiProperty({ type: Boolean })
  allowPlusOne: boolean;

  @ApiProperty({ minimum: 0, type: Number })
  maxAdditionalChildren: number;

  @ApiProperty({ format: "date-time", nullable: true, type: String })
  rsvpDeadlineAt: string | null;

  @ApiProperty({ nullable: true, type: String })
  notes: string | null;

  @ApiPropertyOptional({
    enum: adminInvitationSides,
    nullable: true,
    type: String,
  })
  side?: AdminInvitationSide | null;
  @ApiPropertyOptional({ enum: inviters, type: String, nullable: true })
  inviter?: InvitationInviter | null;

  @ApiPropertyOptional({
    description:
      "OWNER only; INVITATION_MANAGER sending this key gets 403. Must be active and fit the side.",
    format: "uuid",
    nullable: true,
    type: String,
  })
  messageTemplateId?: string | null;

  @ApiProperty({
    description: "One or two active wedding sessions.",
    items: { format: "uuid", type: "string" },
    minItems: 1,
    maxItems: MAX_INVITATION_SESSIONS,
    type: "array",
    uniqueItems: true,
  })
  eventIds: string[];

  @ApiProperty({
    description:
      'Exactly one named guest per invitation, for example "Budi & Sisca". The server stores it as ADULT; children are counted in maxAdditionalChildren.',
    maxItems: 1,
    minItems: 1,
    type: () => [CreateAdminInvitationInviteeDto],
  })
  invitees: CreateAdminInvitationInviteeDto[];
}

export class CreateAdminInvitationResponseDto {
  @ApiProperty({ type: () => AdminInvitationDetailDto })
  invitation: AdminInvitationDetailDto;

  @ApiProperty({ type: String })
  publicUrl: string;

  @ApiProperty({ minimum: 1, type: Number })
  publicTokenVersion: number;
}

export class UpdateAdminInvitationRequestDto {
  @ApiProperty({ format: "date-time", type: String })
  expectedUpdatedAt: string;

  @ApiPropertyOptional({ type: String })
  displayName?: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  greetingName?: string | null;

  @ApiPropertyOptional({
    description:
      'WhatsApp number in any common format (08…, +62…, +country code); stored as E.164 digits without "+". null or empty clears it.',
    nullable: true,
    type: String,
  })
  recipientPhone?: string | null;

  @ApiPropertyOptional({ type: Boolean })
  allowPlusOne?: boolean;

  @ApiPropertyOptional({ minimum: 0, type: Number })
  maxAdditionalChildren?: number;

  @ApiPropertyOptional({ format: "date-time", nullable: true, type: String })
  rsvpDeadlineAt?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  notes?: string | null;

  @ApiPropertyOptional({
    enum: adminInvitationSides,
    nullable: true,
    type: String,
  })
  side?: AdminInvitationSide | null;
  @ApiPropertyOptional({ enum: inviters, type: String, nullable: true })
  inviter?: InvitationInviter | null;

  @ApiPropertyOptional({
    description:
      "OWNER only; INVITATION_MANAGER sending this key gets 403. Must be active and fit the side.",
    format: "uuid",
    nullable: true,
    type: String,
  })
  messageTemplateId?: string | null;
}

export class ArchiveAdminInvitationSummaryDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ enum: adminInvitationStatuses, type: String })
  status: AdminInvitationStatus;

  @ApiProperty({ format: "date-time", type: String })
  archivedAt: string;
}

export class ArchiveAdminInvitationResponseDto {
  @ApiProperty({ type: () => ArchiveAdminInvitationSummaryDto })
  invitation: ArchiveAdminInvitationSummaryDto;
}

export class UnarchiveAdminInvitationSummaryDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ enum: ["ACTIVE"], type: String })
  status: "ACTIVE";
}

export class UnarchiveAdminInvitationResponseDto {
  @ApiProperty({ type: () => UnarchiveAdminInvitationSummaryDto })
  invitation: UnarchiveAdminInvitationSummaryDto;
}

class InvitationAssignmentDto {
  @ApiProperty({
    minItems: 1,
    maxItems: 100,
    type: () => [AssignMessageTemplateInvitationDto],
  })
  invitations!: AssignMessageTemplateInvitationDto[];
}

export class AssignSideRequestDto extends InvitationAssignmentDto {
  @ApiProperty({ enum: adminInvitationSides, type: String, nullable: true })
  side!: AdminInvitationSide | null;
}

export class AssignInviterRequestDto extends InvitationAssignmentDto {
  @ApiProperty({ enum: inviters, type: String, nullable: true })
  inviter!: InvitationInviter | null;
}

export class AssignSideAndInviterRequestDto extends AssignSideRequestDto {
  @ApiProperty({ enum: inviters, type: String, nullable: true })
  inviter!: InvitationInviter | null;
}

class AdminBulkSelectionDto {
  @ApiProperty({
    description:
      "Rows to process in one all-or-nothing batch, at most one list page.",
    items: { format: "uuid", type: "string" },
    minItems: 1,
    maxItems: MAX_PAGE_SIZE,
    type: "array",
    uniqueItems: true,
  })
  ids: string[];
}

export class AdminBulkDeleteRequestDto extends AdminBulkSelectionDto {}
export class AdminBulkArchiveRequestDto extends AdminBulkSelectionDto {}

export class AdminBulkArchiveResponseDto {
  @ApiProperty({ minimum: 1, type: Number })
  archivedCount: number;
}

export class AdminBulkDeleteResponseDto {
  @ApiProperty({ minimum: 1, type: Number })
  deletedCount: number;
}

export class RegenerateInvitationTokenRequestDto {
  @ApiProperty({ minimum: 1, type: Number })
  expectedTokenVersion: number;
}

export class UpdateAdminInviteeRequestDto {
  @ApiProperty({ format: "date-time", type: String })
  expectedUpdatedAt: string;

  @ApiPropertyOptional({ type: String })
  fullName?: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  label?: string | null;
}

export class AdminInviteeMutationDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ format: "uuid", type: String })
  invitationId: string;

  @ApiProperty({ type: String })
  fullName: string;

  @ApiProperty({ enum: adminInviteeCategories, type: String })
  category: AdminInviteeCategory;

  @ApiProperty({ nullable: true, type: String })
  label: string | null;

  @ApiProperty({ type: Number })
  displayOrder: number;

  @ApiProperty({ format: "date-time", type: String })
  createdAt: string;

  @ApiProperty({ format: "date-time", type: String })
  updatedAt: string;
}

export class ReplaceAdminInvitationEventsRequestDto {
  @ApiProperty({
    description:
      "Complete eligibility set. An empty set explicitly revokes all eligibility where permitted.",
    items: { format: "uuid", type: "string" },
    minItems: 0,
    maxItems: MAX_INVITATION_SESSIONS,
    type: "array",
    uniqueItems: true,
  })
  eventIds: string[];
}

export class ReplaceAdminInvitationEventsResponseDto {
  @ApiProperty({ type: () => [AdminInvitationEligibilityDto] })
  eligibility: AdminInvitationEligibilityDto[];
}

export class UpdateAdminGuestMessageRequestDto {
  @ApiProperty({ type: Boolean })
  isHidden: boolean;
}

export class OverrideAdminRsvpRequestDto {
  @ApiProperty({ nullable: true, minimum: 1, type: Number })
  expectedVersion: number | null;

  @ApiProperty({ enum: publicRsvpMutationStatuses, type: String })
  status: PublicRsvpMutationStatus;

  @ApiProperty({ type: () => [SubmitPublicRsvpEventSelectionDto] })
  eventSelections: SubmitPublicRsvpEventSelectionDto[];

  @ApiProperty({ type: () => [SubmitPublicRsvpAttendeeDto] })
  attendees: SubmitPublicRsvpAttendeeDto[];

  @ApiPropertyOptional({ maxLength: 500, nullable: true, type: String })
  dietaryNotes?: string | null;

  @ApiPropertyOptional({
    description:
      "True hides the guest RSVP form and requires status ACCEPTED, otherwise 400 VALIDATION_ERROR. False restores it. Omitted keeps the current value. DECLINED always clears it.",
    type: Boolean,
  })
  guestSelfServiceDisabled?: boolean;

  @ApiProperty({ maxLength: 500, type: String })
  overrideReason: string;
}

export const rsvpWithoutGuestSkipReasons = [
  "ANSWERED",
  "ARCHIVED",
  "NO_RSVP_SESSION",
  "DISABLED",
  "NOT_FOUND",
] as const;
export type RsvpWithoutGuestSkipReason =
  (typeof rsvpWithoutGuestSkipReasons)[number];

export class RsvpWithoutGuestPreviewRequestDto {
  @ApiProperty({
    items: { format: "uuid", type: "string" },
    maxItems: MAX_PAGE_SIZE,
    minItems: 1,
    type: "array",
    uniqueItems: true,
  })
  invitationIds: string[];
}

export class RsvpWithoutGuestSessionDto {
  @ApiProperty({ format: "uuid", type: String })
  eventId: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ format: "date-time", nullable: true, type: String })
  startsAt: string | null;
}

export class RsvpWithoutGuestPrefillDto {
  @ApiProperty({ type: Boolean })
  partnerAttending: boolean;

  @ApiProperty({ minimum: 0, type: Number })
  childrenAttending: number;
}

export class RsvpWithoutGuestEligibleItemDto {
  @ApiProperty({ enum: ["ELIGIBLE"], type: String })
  outcome: "ELIGIBLE";

  @ApiProperty({ format: "uuid", type: String })
  invitationId: string;

  @ApiProperty({ type: String })
  displayName: string;

  @ApiProperty({
    description: "Send as expectedVersion: null when no RSVP row exists yet.",
    minimum: 1,
    nullable: true,
    type: Number,
  })
  rsvpVersion: number | null;

  @ApiProperty({
    description: "The named invitee sent as the NAMED_INVITEE attendee.",
    format: "uuid",
    nullable: true,
    type: String,
  })
  inviteeId: string | null;

  @ApiProperty({ type: Boolean })
  partnerAllowed: boolean;

  @ApiProperty({ minimum: 0, type: Number })
  childLimit: number;

  @ApiProperty({ type: () => RsvpWithoutGuestPrefillDto })
  prefill: RsvpWithoutGuestPrefillDto;

  @ApiProperty({
    description:
      "Active sessions that ask for an RSVP, in event order. Each count must be 1..party total.",
    type: () => [RsvpWithoutGuestSessionDto],
  })
  sessions: RsvpWithoutGuestSessionDto[];
}

export class RsvpWithoutGuestSkippedItemDto {
  @ApiProperty({ enum: ["SKIPPED"], type: String })
  outcome: "SKIPPED";

  @ApiProperty({ format: "uuid", type: String })
  invitationId: string;

  @ApiProperty({ nullable: true, type: String })
  displayName: string | null;

  @ApiProperty({ enum: rsvpWithoutGuestSkipReasons, type: String })
  reason: RsvpWithoutGuestSkipReason;
}

export class RsvpWithoutGuestPreviewResponseDto {
  @ApiProperty({
    description: "One item per requested id, in request order.",
    items: {
      oneOf: [
        { $ref: "#/components/schemas/RsvpWithoutGuestEligibleItemDto" },
        { $ref: "#/components/schemas/RsvpWithoutGuestSkippedItemDto" },
      ],
    },
    type: "array",
  })
  items: Array<
    RsvpWithoutGuestEligibleItemDto | RsvpWithoutGuestSkippedItemDto
  >;
}

export class RsvpWithoutGuestApplyItemDto {
  @ApiProperty({ format: "uuid", type: String })
  invitationId: string;

  @ApiProperty({ minimum: 1, nullable: true, type: Number })
  expectedVersion: number | null;

  @ApiProperty({ type: () => [SubmitPublicRsvpEventSelectionDto] })
  eventSelections: SubmitPublicRsvpEventSelectionDto[];

  @ApiProperty({ type: () => [SubmitPublicRsvpAttendeeDto] })
  attendees: SubmitPublicRsvpAttendeeDto[];
}

export class RsvpWithoutGuestApplyRequestDto {
  @ApiProperty({
    description:
      "Distinct invitations, at most one list page. Each is saved in its own transaction.",
    maxItems: MAX_PAGE_SIZE,
    minItems: 1,
    type: () => [RsvpWithoutGuestApplyItemDto],
  })
  items: RsvpWithoutGuestApplyItemDto[];
}

export class RsvpWithoutGuestSavedResultDto {
  @ApiProperty({ format: "uuid", type: String })
  invitationId: string;

  @ApiProperty({ enum: ["SAVED"], type: String })
  outcome: "SAVED";

  @ApiProperty({ minimum: 1, type: Number })
  rsvpVersion: number;
}

export class RsvpWithoutGuestFailedResultDto {
  @ApiProperty({ format: "uuid", type: String })
  invitationId: string;

  @ApiProperty({ enum: ["SKIPPED", "CONFLICT", "INVALID"], type: String })
  outcome: "SKIPPED" | "CONFLICT" | "INVALID";

  @ApiProperty({
    description:
      "SKIPPED uses a preview skip reason; CONFLICT is RSVP_VERSION_CONFLICT; INVALID is an RSVP error code.",
    type: String,
  })
  code: string;

  @ApiProperty({ type: String })
  message: string;
}

export class RsvpWithoutGuestApplyResponseDto {
  @ApiProperty({
    description: "One result per item, in request order.",
    items: {
      oneOf: [
        { $ref: "#/components/schemas/RsvpWithoutGuestSavedResultDto" },
        { $ref: "#/components/schemas/RsvpWithoutGuestFailedResultDto" },
      ],
    },
    type: "array",
  })
  results: Array<
    RsvpWithoutGuestSavedResultDto | RsvpWithoutGuestFailedResultDto
  >;
}
