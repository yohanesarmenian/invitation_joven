import { inviterFilters, inviters, type InviterFilter } from "../inviter.js";
import type { InvitationInviter } from "../../generated/prisma/client.js";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export const adminInvitationStatuses = ["ACTIVE", "ARCHIVED"] as const;
export type AdminInvitationStatus = (typeof adminInvitationStatuses)[number];

export const adminInvitationSides = ["GROOM", "BRIDE", "SHARED"] as const;
export type AdminInvitationSide = (typeof adminInvitationSides)[number];
// UNASSIGNED selects invitations whose side is still null.
export const adminInvitationSideFilters = [
  ...adminInvitationSides,
  "UNASSIGNED",
] as const;
export type AdminInvitationSideFilter =
  (typeof adminInvitationSideFilters)[number];

export const adminRsvpStatuses = ["PENDING", "ACCEPTED", "DECLINED"] as const;
export type AdminRsvpStatus = (typeof adminRsvpStatuses)[number];
/** List filters only: NOT_REQUIRED is an unanswered invitation none of whose events asks for an RSVP. */
export const adminRsvpStatusFilters = [
  ...adminRsvpStatuses,
  "NOT_REQUIRED",
] as const;
export type AdminRsvpStatusFilter = (typeof adminRsvpStatusFilters)[number];
/** The RSVP list also offers answers currently attributed to an admin (manual or Excel import). */
export const adminRsvpListStatusFilters = [
  ...adminRsvpStatusFilters,
  "ADMIN_CONFIRMED",
] as const;
export type AdminRsvpListStatusFilter =
  (typeof adminRsvpListStatusFilters)[number];

export const adminInviteeCategories = ["ADULT", "CHILD"] as const;
export type AdminInviteeCategory = (typeof adminInviteeCategories)[number];

export const adminCheckinPassStatuses = [
  "ACTIVE",
  "REVOKED",
  "EXPIRED",
] as const;
export type AdminCheckinPassStatus = (typeof adminCheckinPassStatuses)[number];

export const adminInvitationSortFields = [
  "createdAt",
  "updatedAt",
  "displayName",
  "status",
  "lastOpenedAt",
] as const;
export type AdminInvitationSortField =
  (typeof adminInvitationSortFields)[number];

export const adminRsvpSortFields = [
  "createdAt",
  "updatedAt",
  "status",
] as const;
export type AdminRsvpSortField = (typeof adminRsvpSortFields)[number];

export const adminGuestMessageHiddenFilters = [
  "all",
  "visible",
  "hidden",
] as const;
export type AdminGuestMessageHiddenFilter =
  (typeof adminGuestMessageHiddenFilters)[number];

export const adminGuestMessageSortFields = ["createdAt"] as const;
export type AdminGuestMessageSortField =
  (typeof adminGuestMessageSortFields)[number];

export class AdminPageMetadataDto {
  @ApiProperty({ minimum: 1, type: Number })
  number: number;

  @ApiProperty({ maximum: 100, minimum: 1, type: Number })
  pageSize: number;

  @ApiProperty({ minimum: 0, type: Number })
  totalItems: number;

  @ApiProperty({ minimum: 0, type: Number })
  totalPages: number;
}

export class AdminDashboardInvitationMetricsDto {
  @ApiProperty({ minimum: 0, type: Number })
  active: number;

  @ApiProperty({ minimum: 0, type: Number })
  archived: number;

  @ApiProperty({ minimum: 0, type: Number })
  openedActive: number;
}

export class AdminDashboardRsvpMetricsDto {
  @ApiProperty({
    minimum: 0,
    type: Number,
    description: "Unanswered invitations that need an RSVP.",
  })
  pending: number;

  @ApiProperty({
    minimum: 0,
    type: Number,
    description:
      "Unanswered invitations none of whose events asks for an RSVP. pending + notRequired + accepted + declined is the total.",
  })
  notRequired: number;

  @ApiProperty({ minimum: 0, type: Number })
  accepted: number;

  @ApiProperty({ minimum: 0, type: Number })
  declined: number;
}

export class AdminDashboardEventDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ type: String })
  slug: string;

  @ApiProperty({ type: String })
  name: string;
}

export class AdminDashboardExpectedByEventDto {
  @ApiProperty({ type: () => AdminDashboardEventDto })
  event: AdminDashboardEventDto;

  @ApiProperty({
    type: Boolean,
    description:
      "False when the event does not ask for an RSVP; its pending counts are then 0.",
  })
  rsvpRequired: boolean;

  @ApiProperty({
    minimum: 0,
    type: Number,
    description: "Confirmed people: accepted RSVPs attending this event.",
  })
  expectedAttendeeCount: number;

  @ApiProperty({
    minimum: 0,
    type: Number,
    description: "Eligible invitations that answered Hadir for this event.",
  })
  acceptedInvitations: number;

  @ApiProperty({
    minimum: 0,
    type: Number,
    description: "Eligible invitations without an answer (no RSVP or PENDING).",
  })
  pendingInvitations: number;

  @ApiProperty({
    minimum: 0,
    type: Number,
    description:
      "Maximum people from pending invitations: 1, plus 1 when a partner is allowed, plus the expected children.",
  })
  pendingEstimate: number;

  @ApiProperty({
    minimum: 0,
    type: Number,
    description: "expectedAttendeeCount + pendingEstimate.",
  })
  estimatedTotal: number;
}

export class AdminDashboardResponseDto {
  @ApiProperty({ type: () => AdminDashboardInvitationMetricsDto })
  invitations: AdminDashboardInvitationMetricsDto;

  @ApiProperty({ type: () => AdminDashboardRsvpMetricsDto })
  rsvp: AdminDashboardRsvpMetricsDto;

  @ApiProperty({
    type: () => [AdminDashboardExpectedByEventDto],
    description:
      "One row per active event in display order, zeros included. Active, non-walk-in invitations only.",
  })
  expectedByEvent: AdminDashboardExpectedByEventDto[];
}

export class AdminEventDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ type: String })
  slug: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: Boolean })
  isActive: boolean;

  @ApiProperty({ type: Number })
  displayOrder: number;
}

export class AdminCatalogEventDto extends AdminEventDto {
  @ApiPropertyOptional({ nullable: true, format: "date-time", type: String })
  startsAt?: string | null;

  @ApiPropertyOptional({ nullable: true, format: "date-time", type: String })
  endsAt?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String }) venueName?:
    string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) address?:
    string | null;
}
export class AdminEventsResponseDto {
  @ApiProperty({ type: () => [AdminCatalogEventDto] })
  events: AdminCatalogEventDto[];
}

export const adminEligibilityFilters = [
  "includes",
  "exact",
  "none",
  "legacy",
] as const;
export const adminOpeningFilters = ["opened", "unopened"] as const;

export class AdminInvitationListQueryDto {
  // These two enums are documented by the operation's explicit ApiQuery entries.
  eligibility?: (typeof adminEligibilityFilters)[number];

  @ApiPropertyOptional({ format: "uuid", type: String })
  eventId?: string;

  @ApiPropertyOptional({ format: "uuid", type: String })
  secondEventId?: string;

  opening?: (typeof adminOpeningFilters)[number];

  @ApiPropertyOptional({ enum: adminInvitationStatuses, type: String })
  status?: AdminInvitationStatus;

  @ApiPropertyOptional({ enum: adminRsvpStatusFilters, type: String })
  rsvpStatus?: AdminRsvpStatusFilter;

  @ApiPropertyOptional({ enum: adminInvitationSideFilters, type: String })
  side?: AdminInvitationSideFilter;
  @ApiPropertyOptional({ enum: inviterFilters, type: String })
  inviter?: InviterFilter;

  @ApiPropertyOptional({
    description:
      "Message template id, or UNASSIGNED. OWNER only; INVITATION_MANAGER gets 403.",
    type: String,
  })
  messageTemplate?: string;

  @ApiPropertyOptional({ maxLength: 100, type: String })
  search?: string;

  @ApiPropertyOptional({ enum: adminInvitationSortFields, type: String })
  sortBy?: AdminInvitationSortField;

  @ApiPropertyOptional({ enum: ["asc", "desc"], type: String })
  sortOrder?: "asc" | "desc";

  @ApiPropertyOptional({ minimum: 1, type: Number })
  page?: number;

  @ApiPropertyOptional({ maximum: 100, minimum: 1, type: Number })
  pageSize?: number;
}

export class InvitationMessageTemplateSummaryDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ enum: adminInvitationSides, nullable: true, type: String })
  side: AdminInvitationSide | null;

  @ApiProperty({ type: Boolean })
  archived: boolean;
}

export class AdminInvitationListItemDto {
  @ApiProperty({ type: () => [AdminEventDto] })
  eligibleEvents: AdminEventDto[];

  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ type: String })
  displayName: string;

  @ApiProperty({ nullable: true, type: String })
  greetingName: string | null;

  @ApiProperty({
    description: 'WhatsApp number as E.164 digits without "+", or null.',
    nullable: true,
    type: String,
  })
  recipientPhone: string | null;
  @ApiProperty({ enum: inviters, type: String, nullable: true })
  inviter: InvitationInviter | null;

  @ApiProperty({ enum: adminInvitationStatuses, type: String })
  status: AdminInvitationStatus;

  @ApiProperty({ enum: adminInvitationSides, nullable: true, type: String })
  side: AdminInvitationSide | null;

  @ApiPropertyOptional({
    description: "Omitted for INVITATION_MANAGER.",
    nullable: true,
    type: () => InvitationMessageTemplateSummaryDto,
  })
  messageTemplate?: InvitationMessageTemplateSummaryDto | null;

  @ApiPropertyOptional({
    description: "Omitted for INVITATION_MANAGER.",
    enum: adminRsvpStatuses,
    type: String,
  })
  rsvpStatus?: AdminRsvpStatus;

  @ApiPropertyOptional({
    description:
      "False when none of the invitation's events asks for an RSVP. Omitted for INVITATION_MANAGER.",
    type: Boolean,
  })
  rsvpRequired?: boolean;

  @ApiProperty({ minimum: 0, type: Number })
  inviteeCount: number;

  @ApiPropertyOptional({
    description: "Omitted for INVITATION_MANAGER.",
    minimum: 0,
    type: Number,
  })
  openCount?: number;

  @ApiPropertyOptional({
    description: "Omitted for INVITATION_MANAGER.",
    format: "date-time",
    nullable: true,
    type: String,
  })
  lastOpenedAt?: string | null;

  @ApiPropertyOptional({
    description:
      "When a sender marked the message sent (distribution status SENT), else null. Omitted for INVITATION_MANAGER.",
    format: "date-time",
    nullable: true,
    type: String,
  })
  sentAt?: string | null;

  @ApiProperty({ format: "date-time", nullable: true, type: String })
  rsvpDeadlineAt: string | null;

  @ApiProperty({ format: "date-time", type: String })
  createdAt: string;

  @ApiProperty({ format: "date-time", type: String })
  updatedAt: string;

  @ApiProperty({ format: "date-time", nullable: true, type: String })
  archivedAt: string | null;
}

export class AdminInvitationEventCountDto extends AdminEventDto {
  @ApiProperty({ minimum: 0, type: Number })
  eligibleHouseholds: number;
}

export class AdminInvitationOverviewDto {
  @ApiProperty({ minimum: 0, type: Number })
  households: number;

  @ApiProperty({ minimum: 0, type: Number })
  namedGuests: number;

  @ApiPropertyOptional({
    description: "Omitted for INVITATION_MANAGER.",
    minimum: 0,
    type: Number,
  })
  opened?: number;

  @ApiPropertyOptional({
    description: "Omitted for INVITATION_MANAGER.",
    minimum: 0,
    type: Number,
  })
  unopened?: number;

  @ApiPropertyOptional({
    description: "Omitted for INVITATION_MANAGER.",
    type: () => AdminDashboardRsvpMetricsDto,
  })
  rsvp?: AdminDashboardRsvpMetricsDto;

  @ApiProperty({ type: () => [AdminInvitationEventCountDto] })
  events: AdminInvitationEventCountDto[];
}

export class AdminInvitationListResponseDto {
  @ApiProperty({ type: String, nullable: true })
  publicInvitationOrigin: string | null;

  @ApiProperty({ type: () => AdminInvitationOverviewDto })
  overview: AdminInvitationOverviewDto;

  @ApiProperty({ type: () => [AdminInvitationListItemDto] })
  items: AdminInvitationListItemDto[];

  @ApiProperty({ type: () => AdminPageMetadataDto })
  page: AdminPageMetadataDto;
}

export class AdminRsvpListQueryDto {
  @ApiPropertyOptional({
    enum: adminRsvpListStatusFilters,
    type: String,
    description:
      "ADMIN_CONFIRMED keeps accepted or declined answers whose current source is an OWNER entry or Excel import.",
  })
  status?: AdminRsvpListStatusFilter;

  @ApiPropertyOptional({ format: "uuid", type: String })
  eventId?: string;

  @ApiPropertyOptional({ enum: adminInvitationSideFilters, type: String })
  side?: AdminInvitationSideFilter;

  @ApiPropertyOptional({ maxLength: 100, type: String })
  search?: string;

  @ApiPropertyOptional({ enum: adminRsvpSortFields, type: String })
  sortBy?: AdminRsvpSortField;

  @ApiPropertyOptional({ enum: ["asc", "desc"], type: String })
  sortOrder?: "asc" | "desc";

  @ApiPropertyOptional({ minimum: 1, type: Number })
  page?: number;

  @ApiPropertyOptional({ maximum: 100, minimum: 1, type: Number })
  pageSize?: number;
}

export class AdminRsvpInvitationSummaryDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ type: String })
  displayName: string;

  @ApiProperty({ enum: adminInvitationStatuses, type: String })
  status: AdminInvitationStatus;
}

export class AdminRsvpListItemDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ type: () => AdminRsvpInvitationSummaryDto })
  invitation: AdminRsvpInvitationSummaryDto;

  @ApiProperty({ enum: adminRsvpStatuses, type: String })
  status: AdminRsvpStatus;

  @ApiProperty({
    type: Boolean,
    description: "False when none of the invitation's events asks for an RSVP.",
  })
  rsvpRequired: boolean;

  @ApiProperty({ minimum: 1, type: Number })
  version: number;

  @ApiProperty({ minimum: 0, type: Number })
  attendeeCount: number;

  @ApiProperty({ minimum: 0, type: Number })
  attendingEventCount: number;

  @ApiProperty({ format: "date-time", type: String })
  createdAt: string;

  @ApiProperty({ format: "date-time", type: String })
  updatedAt: string;

  @ApiProperty({ type: Boolean })
  submittedByAdmin: boolean;
}

export class AdminRsvpListResponseDto {
  @ApiProperty({ type: () => [AdminRsvpListItemDto] })
  items: AdminRsvpListItemDto[];

  @ApiProperty({ type: () => AdminPageMetadataDto })
  page: AdminPageMetadataDto;
}

export class AdminGuestMessageListQueryDto {
  @ApiPropertyOptional({ enum: adminGuestMessageHiddenFilters, type: String })
  hidden?: AdminGuestMessageHiddenFilter;

  @ApiPropertyOptional({ format: "uuid", type: String })
  invitationId?: string;

  @ApiPropertyOptional({ maxLength: 100, type: String })
  search?: string;

  @ApiPropertyOptional({ enum: adminGuestMessageSortFields, type: String })
  sortBy?: AdminGuestMessageSortField;

  @ApiPropertyOptional({ enum: ["asc", "desc"], type: String })
  sortOrder?: "asc" | "desc";

  @ApiPropertyOptional({ minimum: 1, type: Number })
  page?: number;

  @ApiPropertyOptional({ maximum: 100, minimum: 1, type: Number })
  pageSize?: number;
}

export class AdminGuestMessageInvitationSummaryDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ type: String })
  displayName: string;
}

export class AdminGuestMessageItemDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ type: () => AdminGuestMessageInvitationSummaryDto })
  invitation: AdminGuestMessageInvitationSummaryDto;

  @ApiProperty({ nullable: true, type: String })
  authorName: string | null;

  @ApiProperty({
    description:
      "Guest signature choice. Null identifies a private legacy message.",
    enum: ["INVITATION", "CUSTOM", "ANONYMOUS", null],
    nullable: true,
    type: String,
  })
  nameMode: "INVITATION" | "CUSTOM" | "ANONYMOUS" | null;

  @ApiProperty({ type: String })
  message: string;

  @ApiProperty({ format: "date-time", type: String })
  createdAt: string;

  @ApiProperty({
    description:
      "Admin moderation flag. Clearing it never publishes a private legacy message.",
    type: Boolean,
  })
  isHidden: boolean;
}

export class AdminGuestMessageListResponseDto {
  @ApiProperty({ type: () => [AdminGuestMessageItemDto] })
  items: AdminGuestMessageItemDto[];

  @ApiProperty({ type: () => AdminPageMetadataDto })
  page: AdminPageMetadataDto;
}

export class AdminInviteeDetailDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ type: String })
  fullName: string;

  @ApiProperty({ enum: adminInviteeCategories, type: String })
  category: AdminInviteeCategory;

  @ApiProperty({ nullable: true, type: String })
  label: string | null;

  @ApiProperty({ type: Number })
  displayOrder: number;

  @ApiProperty({ format: "date-time", type: String })
  updatedAt: string;
}

export class AdminInvitationEligibilityDto {
  @ApiProperty({ type: () => AdminEventDto })
  event: AdminEventDto;

  @ApiProperty({
    description: "False when this session takes no RSVP answer.",
    type: Boolean,
  })
  rsvpRequired: boolean;
}

export class AdminAttendingEventDto extends AdminEventDto {
  @ApiProperty({ minimum: 0, type: Number })
  expectedAttendeeCount: number;

  @ApiProperty({ type: Boolean })
  rsvpRequired: boolean;
}

export class AdminInvitationRsvpSummaryDto {
  @ApiProperty({ type: () => [AdminAttendingEventDto] })
  attendingEvents: AdminAttendingEventDto[];

  @ApiProperty({ type: Boolean })
  guestSelfServiceDisabled: boolean;

  @ApiProperty({ enum: adminRsvpStatuses, type: String })
  status: AdminRsvpStatus;

  @ApiProperty({ minimum: 1, type: Number })
  version: number;

  @ApiProperty({ format: "date-time", nullable: true, type: String })
  submittedAt: string | null;

  @ApiProperty({ format: "date-time", type: String })
  lastUpdatedAt: string;
}

export class AdminGuestMessageSummaryDto {
  @ApiProperty({ minimum: 0, type: Number })
  total: number;

  @ApiProperty({ minimum: 0, type: Number })
  hidden: number;
}

export class AdminCheckinPassMetadataDto {
  @ApiProperty({ enum: adminCheckinPassStatuses, type: String })
  status: AdminCheckinPassStatus;

  @ApiProperty({ minimum: 1, type: Number })
  credentialVersion: number;

  @ApiProperty({ format: "date-time", type: String })
  issuedAt: string;

  @ApiProperty({ format: "date-time", nullable: true, type: String })
  revokedAt: string | null;

  @ApiProperty({ nullable: true, type: String })
  revocationReason: string | null;

  @ApiProperty({ format: "date-time", nullable: true, type: String })
  expiresAt: string | null;
}

export class AdminRsvpEventSelectionDto {
  @ApiProperty({ type: () => AdminEventDto })
  event: AdminEventDto;

  @ApiProperty({ type: Boolean })
  attending: boolean;

  @ApiProperty({ minimum: 0, type: Number })
  expectedAttendeeCount: number;
}

export class AdminRsvpAttendeeDto {
  @ApiProperty({
    enum: [
      "NAMED_INVITEE",
      "PLUS_ONE",
      "ADDITIONAL_CHILD",
      "UNNAMED_COMPANION",
    ],
    type: String,
  })
  type: "NAMED_INVITEE" | "PLUS_ONE" | "ADDITIONAL_CHILD" | "UNNAMED_COMPANION";

  @ApiProperty({ format: "uuid", nullable: true, type: String })
  inviteeId: string | null;

  @ApiProperty({ nullable: true, type: String })
  displayName: string | null;

  @ApiProperty({ minimum: 1, type: Number })
  quantity: number;
}

export class AdminRsvpAdminUserDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ format: "email", type: String })
  email: string;
}

export class AdminRsvpDetailDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ type: Boolean })
  guestSelfServiceDisabled: boolean;

  @ApiProperty({ type: () => AdminRsvpInvitationSummaryDto })
  invitation: AdminRsvpInvitationSummaryDto;

  @ApiProperty({ enum: adminRsvpStatuses, type: String })
  status: AdminRsvpStatus;

  @ApiProperty({ minimum: 1, type: Number })
  version: number;

  @ApiProperty({ type: () => [AdminRsvpEventSelectionDto] })
  eventSelections: AdminRsvpEventSelectionDto[];

  @ApiProperty({ type: () => [AdminRsvpAttendeeDto] })
  attendees: AdminRsvpAttendeeDto[];

  @ApiProperty({ nullable: true, type: String })
  dietaryNotes: string | null;

  @ApiProperty({ nullable: true, type: String })
  guestNote: string | null;

  @ApiProperty({ format: "date-time", nullable: true, type: String })
  submittedAt: string | null;

  @ApiProperty({ format: "date-time", type: String })
  createdAt: string;

  @ApiProperty({ format: "date-time", type: String })
  updatedAt: string;

  @ApiProperty({ type: Boolean })
  submittedByAdmin: boolean;

  @ApiPropertyOptional({ type: () => AdminRsvpAdminUserDto })
  adminUser?: AdminRsvpAdminUserDto;

  @ApiPropertyOptional({ type: String })
  overrideReason?: string;

  @ApiProperty({ type: () => [AdminCheckinPassMetadataDto] })
  checkinPasses: AdminCheckinPassMetadataDto[];
}

export class AdminRsvpHistoryChangeDto {
  @ApiProperty({ type: String })
  field: string;
  @ApiProperty({ type: String })
  label: string;
  @ApiProperty({ type: String })
  before: string;
  @ApiProperty({ type: String })
  after: string;
}

export class AdminRsvpHistoryEntryDto {
  @ApiPropertyOptional({ type: String, nullable: true })
  verificationMethod?: string | null;
  @ApiProperty({ type: String, format: "uuid" })
  id: string;
  @ApiProperty({ type: String, format: "date-time" })
  createdAt: string;
  @ApiProperty({ type: String })
  action: string;
  @ApiProperty({ type: String })
  actorCategory: string;
  @ApiProperty({ type: String, nullable: true })
  actorRole: string | null;
  @ApiProperty({ type: String, nullable: true, format: "uuid" })
  actorAdminUserId: string | null;
  @ApiProperty({ type: Number })
  revision: number;
  @ApiProperty({ type: String, nullable: true })
  overrideReason: string | null;
  @ApiProperty({
    type: [String],
    description:
      "Indonesian summary of the saved answer. Filled when the entry has no earlier answer to compare, or nothing visible changed; empty otherwise.",
  })
  summary: string[];
  @ApiProperty({
    type: () => [AdminRsvpHistoryChangeDto],
    description:
      "Indonesian before/after of the answer fields that changed (Kehadiran, Jumlah hadir, Dewasa, Anak, Acara, Catatan makanan), derived at read time from the stored snapshots.",
  })
  changes: AdminRsvpHistoryChangeDto[];
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      "Email of the admin who made the change; null for guest-link changes or a removed admin.",
  })
  actorEmail: string | null;
}

export class AdminRsvpDetailResponseDto {
  @ApiProperty({ type: () => [AdminRsvpHistoryEntryDto] })
  history: AdminRsvpHistoryEntryDto[];

  @ApiProperty({ type: () => AdminRsvpDetailDto })
  rsvp: AdminRsvpDetailDto;
}

export class AdminInvitationDetailDto {
  @ApiPropertyOptional({
    type: [String],
    description:
      "Owner only. Manual RSVP reminder confirmations, newest first.",
  })
  reminderSentAt?: string[];

  @ApiPropertyOptional({
    description:
      "False when none of the invitation's events asks for an RSVP. Omitted for INVITATION_MANAGER.",
    type: Boolean,
  })
  rsvpRequired?: boolean;

  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ type: String })
  displayName: string;

  @ApiProperty({ nullable: true, type: String })
  greetingName: string | null;

  @ApiProperty({
    description: 'WhatsApp number as E.164 digits without "+", or null.',
    nullable: true,
    type: String,
  })
  recipientPhone: string | null;
  @ApiProperty({ enum: inviters, type: String, nullable: true })
  inviter: InvitationInviter | null;

  @ApiProperty({ enum: adminInvitationStatuses, type: String })
  status: AdminInvitationStatus;

  @ApiProperty({ enum: adminInvitationSides, nullable: true, type: String })
  side: AdminInvitationSide | null;

  @ApiPropertyOptional({
    description: "Omitted for INVITATION_MANAGER.",
    nullable: true,
    type: () => InvitationMessageTemplateSummaryDto,
  })
  messageTemplate?: InvitationMessageTemplateSummaryDto | null;

  @ApiProperty({ type: Boolean })
  allowPlusOne: boolean;

  @ApiProperty({ minimum: 0, type: Number })
  maxAdditionalChildren: number;

  @ApiProperty({ format: "date-time", nullable: true, type: String })
  rsvpDeadlineAt: string | null;

  @ApiProperty({ nullable: true, type: String })
  notes: string | null;

  @ApiProperty({ minimum: 1, type: Number })
  publicTokenVersion: number;

  @ApiPropertyOptional({
    description: "Omitted for INVITATION_MANAGER.",
    minimum: 0,
    type: Number,
  })
  openCount?: number;

  @ApiPropertyOptional({
    description: "Omitted for INVITATION_MANAGER.",
    format: "date-time",
    nullable: true,
    type: String,
  })
  firstOpenedAt?: string | null;

  @ApiPropertyOptional({
    description: "Omitted for INVITATION_MANAGER.",
    format: "date-time",
    nullable: true,
    type: String,
  })
  lastOpenedAt?: string | null;

  @ApiProperty({ format: "date-time", type: String })
  createdAt: string;

  @ApiProperty({ format: "date-time", type: String })
  updatedAt: string;

  @ApiProperty({ format: "date-time", nullable: true, type: String })
  archivedAt: string | null;

  @ApiProperty({ type: () => [AdminInviteeDetailDto] })
  invitees: AdminInviteeDetailDto[];

  @ApiProperty({ type: () => [AdminInvitationEligibilityDto] })
  eligibility: AdminInvitationEligibilityDto[];

  @ApiPropertyOptional({
    description: "Omitted for INVITATION_MANAGER.",
    nullable: true,
    type: () => AdminInvitationRsvpSummaryDto,
  })
  rsvp?: AdminInvitationRsvpSummaryDto | null;

  @ApiPropertyOptional({
    description: "Omitted for INVITATION_MANAGER.",
    type: () => AdminGuestMessageSummaryDto,
  })
  messages?: AdminGuestMessageSummaryDto;

  @ApiPropertyOptional({
    description: "Omitted for INVITATION_MANAGER.",
    type: () => [AdminCheckinPassMetadataDto],
  })
  checkinPasses?: AdminCheckinPassMetadataDto[];
}

export class AdminInvitationDetailResponseDto {
  @ApiPropertyOptional({ type: String, nullable: true })
  publicInvitationOrigin?: string | null;

  @ApiProperty({ type: () => AdminInvitationDetailDto })
  invitation: AdminInvitationDetailDto;
}

export class AdminInvitationPublicUrlResponseDto {
  @ApiProperty({ type: String })
  publicUrl: string;

  @ApiProperty({ minimum: 1, type: Number })
  publicTokenVersion: number;

  @ApiPropertyOptional({
    description:
      "Effective RSVP deadline: the invitation's own, else the general policy's. null means none.",
    format: "date-time",
    nullable: true,
    type: String,
  })
  effectiveRsvpDeadlineAt?: string | null;
}
