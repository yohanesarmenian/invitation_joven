import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  AdminPageMetadataDto,
  adminInvitationSideFilters,
  adminInvitationSides,
  type AdminInvitationSide,
  type AdminInvitationSideFilter,
  InvitationMessageTemplateSummaryDto,
} from "./admin-read.dto.js";

export const distributionStatuses = ["PENDING", "SENT", "SKIPPED"] as const;
export type DistributionStatusValue = (typeof distributionStatuses)[number];
export const distributionStatusFilters = [
  ...distributionStatuses,
  "NEEDS_CHECK",
] as const;
export const distributionPhoneFilters = ["present", "missing"] as const;
export const distributionSenderRoles = [
  "OWNER",
  "INVITATION_MANAGER",
  "INVITATION_SENDER",
  "GUEST_MANAGER",
  "CHECKIN_STAFF",
] as const;

const PHONE_DESCRIPTION =
  'WhatsApp number as E.164 digits without "+", or null.';

export class DistributionListQueryDto {
  @ApiPropertyOptional({ maxLength: 100, type: String })
  search?: string;

  @ApiPropertyOptional({ enum: adminInvitationSideFilters, type: String })
  side?: AdminInvitationSideFilter;

  @ApiPropertyOptional({
    description: "Message template id, or UNASSIGNED.",
    type: String,
  })
  messageTemplate?: string;

  @ApiPropertyOptional({
    description: "Assignee account id, UNASSIGNED, or ME.",
    type: String,
  })
  assignee?: string;

  @ApiPropertyOptional({ enum: distributionStatusFilters, type: String })
  status?: (typeof distributionStatusFilters)[number];

  @ApiPropertyOptional({ enum: distributionPhoneFilters, type: String })
  phone?: (typeof distributionPhoneFilters)[number];

  @ApiPropertyOptional({ minimum: 1, type: Number })
  page?: number;

  @ApiPropertyOptional({ maximum: 100, minimum: 1, type: Number })
  pageSize?: number;
}

export class DistributionAssigneeDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ type: String })
  email: string;

  @ApiProperty({
    description:
      "False once the account is disabled or no longer holds OWNER or INVITATION_SENDER; its rows stay assigned.",
    type: Boolean,
  })
  eligible: boolean;
}

export class DistributionListItemDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ enum: adminInvitationSides, nullable: true, type: String })
  side: AdminInvitationSide | null;

  @ApiProperty({
    nullable: true,
    type: () => InvitationMessageTemplateSummaryDto,
  })
  messageTemplate: InvitationMessageTemplateSummaryDto | null;

  @ApiProperty({ description: PHONE_DESCRIPTION, nullable: true, type: String })
  recipientPhone: string | null;

  @ApiProperty({ enum: distributionStatuses, type: String })
  status: DistributionStatusValue;

  @ApiProperty({ minimum: 0, type: Number })
  version: number;

  @ApiProperty({ type: Boolean })
  needsCheck: boolean;

  @ApiProperty({ nullable: true, type: () => DistributionAssigneeDto })
  assignee: DistributionAssigneeDto | null;

  @ApiProperty({ format: "date-time", nullable: true, type: String })
  sentAt: string | null;

  @ApiProperty({ nullable: true, type: String })
  sentByEmail: string | null;

  @ApiProperty({
    description: "SENT, and the public link was rotated after the send.",
    type: Boolean,
  })
  linkChangedAfterSend: boolean;
}

export class DistributionListResponseDto {
  @ApiProperty({ type: () => [DistributionListItemDto] })
  items: DistributionListItemDto[];

  @ApiProperty({ type: () => AdminPageMetadataDto })
  page: AdminPageMetadataDto;
}

export class DistributionTotalsDto {
  @ApiProperty({ minimum: 0, type: Number })
  total: number;

  @ApiProperty({ minimum: 0, type: Number })
  pending: number;

  @ApiProperty({ minimum: 0, type: Number })
  sent: number;

  @ApiProperty({ minimum: 0, type: Number })
  skipped: number;

  @ApiProperty({ minimum: 0, type: Number })
  needsCheck: number;

  @ApiProperty({ minimum: 0, type: Number })
  missingPhone: number;

  @ApiProperty({ minimum: 0, type: Number })
  unassigned: number;
}

export class DistributionAssigneeCountsDto {
  @ApiProperty({ nullable: true, type: () => DistributionAssigneeDto })
  assignee: DistributionAssigneeDto | null;

  @ApiProperty({ minimum: 0, type: Number })
  pending: number;

  @ApiProperty({ minimum: 0, type: Number })
  sent: number;

  @ApiProperty({ minimum: 0, type: Number })
  skipped: number;
}

export class DistributionSummaryResponseDto {
  @ApiProperty({ type: () => DistributionTotalsDto })
  totals: DistributionTotalsDto;

  @ApiProperty({ type: () => [DistributionAssigneeCountsDto] })
  byAssignee: DistributionAssigneeCountsDto[];
}

export class DistributionSenderDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ type: String })
  email: string;

  @ApiProperty({ enum: distributionSenderRoles, isArray: true, type: String })
  roles: (typeof distributionSenderRoles)[number][];
}

export class DistributionSendersResponseDto {
  @ApiProperty({ type: () => [DistributionSenderDto] })
  items: DistributionSenderDto[];
}

export class DistributionAssignInvitationDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({
    description: "The row's version as last read; 0 when never assigned.",
    minimum: 0,
    type: Number,
  })
  expectedVersion: number;
}

export class DistributionAssignRequestDto {
  @ApiProperty({
    maxItems: 100,
    minItems: 1,
    type: () => [DistributionAssignInvitationDto],
  })
  invitations: DistributionAssignInvitationDto[];

  @ApiProperty({
    description:
      "An ACTIVE OWNER or INVITATION_SENDER account; null unassigns.",
    format: "uuid",
    nullable: true,
    type: String,
  })
  assigneeAdminUserId: string | null;
}

export class DistributionAssignResponseDto {
  @ApiProperty({
    description:
      "Rows whose assignee changed; rows already on it are not written.",
    minimum: 0,
    type: Number,
  })
  updatedCount: number;
}

export class DistributionQueueItemDto {
  @ApiProperty({ format: "uuid", type: String })
  invitationId: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: Boolean })
  hasPhone: boolean;

  @ApiProperty({ type: Boolean })
  needsCheck: boolean;

  @ApiProperty({ minimum: 0, type: Number })
  version: number;
}

export class DistributionSkippedItemDto {
  @ApiProperty({ format: "uuid", type: String })
  invitationId: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ minimum: 0, type: Number })
  version: number;
}

export class DistributionQueueCountsDto {
  @ApiProperty({ minimum: 0, type: Number })
  pending: number;

  @ApiProperty({ minimum: 0, type: Number })
  sent: number;

  @ApiProperty({ minimum: 0, type: Number })
  skipped: number;
}

export class DistributionQueueResponseDto {
  @ApiProperty({
    description: "PENDING rows: needsCheck first, then display name, then id.",
    type: () => [DistributionQueueItemDto],
  })
  items: DistributionQueueItemDto[];

  @ApiProperty({ type: () => [DistributionSkippedItemDto] })
  skipped: DistributionSkippedItemDto[];

  @ApiProperty({ type: () => DistributionQueueCountsDto })
  counts: DistributionQueueCountsDto;
}

export class DistributionOpenedDto {
  @ApiProperty({ format: "date-time", type: String })
  at: string;

  @ApiProperty({ type: String })
  byEmail: string;
}

export class DistributionSentDto {
  @ApiProperty({ format: "date-time", type: String })
  at: string;

  @ApiProperty({ type: String })
  byEmail: string;

  @ApiProperty({ minimum: 1, type: Number })
  linkVersion: number;
}

export class DistributionTemplateRefDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ type: String })
  name: string;
}

export class DistributionStateDto {
  @ApiProperty({ format: "uuid", type: String })
  invitationId: string;

  @ApiProperty({ minimum: 0, type: Number })
  version: number;

  @ApiProperty({ enum: distributionStatuses, type: String })
  status: DistributionStatusValue;

  @ApiProperty({ type: Boolean })
  needsCheck: boolean;

  @ApiProperty({ nullable: true, type: () => DistributionOpenedDto })
  opened: DistributionOpenedDto | null;

  @ApiProperty({ nullable: true, type: () => DistributionSentDto })
  sent: DistributionSentDto | null;

  @ApiProperty({ description: "greetingName, else displayName.", type: String })
  recipientName: string;

  @ApiProperty({
    description: "null means the general template.",
    nullable: true,
    type: () => DistributionTemplateRefDto,
  })
  messageTemplate: DistributionTemplateRefDto | null;

  @ApiProperty({
    description: "The invitation's current publicTokenVersion.",
    minimum: 1,
    type: Number,
  })
  linkVersion: number;
}

export class DistributionPreparedDto extends DistributionStateDto {
  @ApiProperty({ description: PHONE_DESCRIPTION, nullable: true, type: String })
  recipientPhone: string | null;

  @ApiProperty({
    description: "Filled message. Contains the bearer link; never log it.",
    type: String,
  })
  message: string;

  @ApiProperty({
    description:
      "The export's Template column label: the template name, Pesan umum, Konfirmasi kehadiran or a Tanpa RSVP label.",
    type: String,
  })
  messageLabel: string;

  @ApiProperty({ description: "Bearer link; never log it.", type: String })
  publicUrl: string;

  @ApiPropertyOptional({
    description:
      "Effective RSVP deadline: the invitation's own, else the general policy's. null means none.",
    format: "date-time",
    nullable: true,
    type: String,
  })
  effectiveRsvpDeadlineAt?: string | null;
}

export class DistributionStatusRequestDto {
  @ApiProperty({ enum: distributionStatuses, type: String })
  status: DistributionStatusValue;

  @ApiProperty({ minimum: 0, type: Number })
  expectedVersion: number;

  @ApiProperty({
    description:
      "Client-generated per attempt; a retry reuses it and changes nothing twice.",
    format: "uuid",
    type: String,
  })
  operationId: string;

  @ApiPropertyOptional({
    description:
      "Required for SENT, absent otherwise: the linkVersion of the prepared message that was sent (1..current).",
    minimum: 1,
    type: Number,
  })
  linkVersion?: number;
}
