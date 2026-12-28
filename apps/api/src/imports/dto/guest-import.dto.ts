import { inviters } from "../../admin/inviter.js";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  adminInvitationSides,
  type AdminInvitationSide,
} from "../../admin/dto/admin-read.dto.js";

export const guestImportRowStatuses = [
  "VALID",
  "VALID_WITH_WARNINGS",
  "ERROR",
] as const;

export const guestImportIssueCodes = [
  "REQUIRED_FIELD",
  "INVALID_VALUE",
  "INVALID_JSON",
  "INVALID_DATE",
  "UNKNOWN_EVENT",
  "INACTIVE_EVENT",
  "INVALID_INVITEE",
  "POSSIBLE_DUPLICATE",
  "UNRESOLVED_MESSAGE_TEMPLATE",
  "MESSAGE_TEMPLATE_IGNORED",
  "RECIPIENT_PHONE_REFORMATTED",
] as const;

export const guestImportMessageTemplateSources = [
  "ROW",
  "MAPPING",
  "IMPORT_DEFAULT",
  "SIDE_DEFAULT",
] as const;
export type GuestImportMessageTemplateSource =
  (typeof guestImportMessageTemplateSources)[number];

export const guestImportUnresolvedTemplateReasons = [
  "NOT_FOUND",
  "RENAMED",
  "AMBIGUOUS",
  "ARCHIVED",
  "INCOMPATIBLE",
] as const;

export type GuestImportRowStatus = (typeof guestImportRowStatuses)[number];
export type GuestImportIssueCode = (typeof guestImportIssueCodes)[number];

export class GuestImportIssueDto {
  @ApiProperty({ type: Number })
  rowNumber: number;

  @ApiProperty({ nullable: true, type: String })
  column: string | null;

  @ApiProperty({ nullable: true, type: String })
  field: string | null;

  @ApiProperty({ enum: guestImportIssueCodes, type: String })
  code: GuestImportIssueCode;

  @ApiProperty({ type: String })
  message: string;
}

export class GuestImportParsedInviteeDto {
  @ApiProperty({ type: String })
  fullName: string;

  @ApiProperty({ nullable: true, type: String })
  label: string | null;
}

export class GuestImportMessageTemplateRefDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ type: String })
  name: string;
}

export class GuestImportUnresolvedMessageTemplateDto {
  @ApiProperty({
    description: "Name as typed in the first row that used it.",
    type: String,
  })
  rawName: string;

  @ApiProperty({ enum: guestImportUnresolvedTemplateReasons, type: String })
  reason: (typeof guestImportUnresolvedTemplateReasons)[number];

  @ApiProperty({ isArray: true, type: Number })
  rowNumbers: number[];

  @ApiPropertyOptional({ type: () => GuestImportMessageTemplateRefDto })
  suggestion?: GuestImportMessageTemplateRefDto;
}

export class GuestImportParsedRsvpDto {
  @ApiProperty({ enum: ["ACCEPTED", "DECLINED"], type: String })
  status: "ACCEPTED" | "DECLINED";

  @ApiProperty({ type: Boolean })
  partnerAttending: boolean;

  @ApiProperty({ type: Number })
  childrenAttending: number;

  @ApiPropertyOptional({
    description:
      'Present and true when column N "Tanpa RSVP" is Ya on a Hadir row: the commit turns guest RSVP off for the invitation.',
    enum: [true],
    type: Boolean,
  })
  guestSelfServiceDisabled?: true;

  @ApiProperty({
    description:
      "Named guest + attending partner + attending children; 0 when declined.",
    type: Number,
  })
  totalGuests: number;

  @ApiProperty({
    description:
      "RSVP-required sessions the answer covers; every one is attending when status is ACCEPTED.",
    isArray: true,
    type: String,
  })
  eventSlugs: string[];

  @ApiPropertyOptional({ isArray: true, type: String })
  eventNames?: string[];
}

export class GuestImportParsedRowDto {
  @ApiProperty({ type: String })
  displayName: string;

  @ApiProperty({ nullable: true, type: String })
  greetingName: string | null;

  @ApiProperty({ type: Boolean })
  allowPlusOne: boolean;

  @ApiProperty({ type: Number })
  maxAdditionalChildren: number;

  @ApiProperty({ nullable: true, type: String })
  rsvpDeadlineLocal: string | null;

  @ApiProperty({ format: "date-time", nullable: true, type: String })
  rsvpDeadlineAt: string | null;

  @ApiProperty({ type: () => [GuestImportParsedInviteeDto] })
  invitees: GuestImportParsedInviteeDto[];

  @ApiProperty({ isArray: true, type: String })
  eligibleEventSlugs: string[];

  @ApiPropertyOptional({ isArray: true, type: String })
  eligibleEventNames?: string[];

  @ApiPropertyOptional({
    description:
      "Present only when the row's Pihak or the import's defaultSide sets a side.",
    enum: adminInvitationSides,
    type: String,
  })
  side?: AdminInvitationSide;
  @ApiPropertyOptional({ enum: inviters, type: String })
  inviter?: import("../../generated/prisma/client.js").InvitationInviter;

  @ApiPropertyOptional({
    description:
      'Present only when the row\'s Nomor WhatsApp is filled: E.164 digits without "+".',
    type: String,
  })
  recipientPhone?: string;

  @ApiPropertyOptional({
    description:
      "OWNER simple-list imports only: the RSVP answer recorded with the new invitation. Absent when the row's RSVP columns are blank.",
    type: () => GuestImportParsedRsvpDto,
  })
  rsvp?: GuestImportParsedRsvpDto;

  @ApiPropertyOptional({
    description:
      "Resolved message template; null = Templat umum. Omitted for INVITATION_MANAGER imports.",
    nullable: true,
    type: () => GuestImportMessageTemplateRefDto,
  })
  messageTemplate?: GuestImportMessageTemplateRefDto | null;

  @ApiPropertyOptional({
    description:
      "Which rule picked messageTemplate; null when nothing did. Omitted for INVITATION_MANAGER imports.",
    enum: guestImportMessageTemplateSources,
    nullable: true,
    type: String,
  })
  messageTemplateSource?: GuestImportMessageTemplateSource | null;
}

export class GuestImportPreviewRowDto {
  @ApiProperty({ type: Number })
  rowNumber: number;

  @ApiProperty({ enum: guestImportRowStatuses, type: String })
  status: GuestImportRowStatus;

  @ApiProperty({ type: () => [GuestImportIssueDto] })
  errors: GuestImportIssueDto[];

  @ApiProperty({ type: () => [GuestImportIssueDto] })
  warnings: GuestImportIssueDto[];

  @ApiPropertyOptional({ type: () => GuestImportParsedRowDto })
  parsed?: GuestImportParsedRowDto;
}

export class GuestImportPreviewSummaryDto {
  @ApiProperty({ type: Number })
  totalRows: number;

  @ApiProperty({ type: Number })
  validRows: number;

  @ApiProperty({ type: Number })
  errorRows: number;

  @ApiProperty({ type: Number })
  warningRows: number;
}

export class GuestImportValidateResponseDto {
  @ApiPropertyOptional({ enum: [2, 3], type: Number })
  templateVersion?: 2 | 3;

  @ApiProperty({ format: "uuid", type: String })
  previewId: string;

  @ApiProperty({ format: "date-time", type: String })
  expiresAt: string;

  @ApiProperty({ type: () => GuestImportPreviewSummaryDto })
  summary: GuestImportPreviewSummaryDto;

  @ApiProperty({ type: () => [GuestImportPreviewRowDto] })
  rows: GuestImportPreviewRowDto[];

  @ApiProperty({
    description:
      "Template names that did not resolve, grouped by name and reason, for the mapping UI.",
    type: () => [GuestImportUnresolvedMessageTemplateDto],
  })
  unresolvedMessageTemplates: GuestImportUnresolvedMessageTemplateDto[];
}

export class GuestImportCommitRequestDto {
  @ApiProperty({ format: "uuid", type: String })
  previewId: string;

  @ApiProperty({ isArray: true, type: Number })
  includeRowNumbers: number[];

  @ApiProperty({ isArray: true, type: Number })
  acknowledgedWarningRowNumbers: number[];
}

export class GuestImportBatchReceiptDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ enum: ["COMMITTED"], type: String })
  status: "COMMITTED";

  @ApiProperty({ type: Number })
  createdInvitationCount: number;

  @ApiProperty({ type: Number })
  createdInviteeCount: number;

  @ApiProperty({ type: Number })
  warningCount: number;
}

export class GuestImportCommitResponseDto {
  @ApiProperty({ type: () => GuestImportBatchReceiptDto })
  importBatch: GuestImportBatchReceiptDto;
}
