import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  AdminPageMetadataDto,
  adminInvitationSides,
  type AdminInvitationSide,
} from "../admin/dto/admin-read.dto.js";
export const reportKinds = ["RSVP", "CHECKIN", "NOT_ARRIVED"] as const;
export type ReportKind = (typeof reportKinds)[number];
export const rsvpStatuses = ["PENDING", "ACCEPTED", "DECLINED"] as const;
export const rsvpStatusFilters = [...rsvpStatuses, "NOT_REQUIRED"] as const;
export class ReportFilterDto {
  @ApiPropertyOptional({ enum: ["exclude", "include"], default: "exclude" })
  archived?: string;
  @ApiPropertyOptional({ format: "uuid", type: String }) eventId?: string;
}
export class ReportListQueryDto extends ReportFilterDto {
  @ApiPropertyOptional({ enum: reportKinds, default: "RSVP" }) kind?: string;
  @ApiPropertyOptional({ minimum: 1, type: Number }) page?: number;
  @ApiPropertyOptional({ minimum: 1, maximum: 100, type: Number })
  pageSize?: number;
  @ApiPropertyOptional({
    enum: rsvpStatusFilters,
    description:
      "Only rows with this RSVP status (no RSVP counts as PENDING). PENDING keeps unanswered rows that need an RSVP; NOT_REQUIRED keeps unanswered rows that need none. Meant for kind=RSVP. Export is never status-filtered.",
  })
  rsvpStatus?: string;
}
export class ReportExportQueryDto extends ReportFilterDto {
  @ApiPropertyOptional({
    enum: ["SUMMARY", ...reportKinds],
    default: "SUMMARY",
  })
  kind?: string;
}
export class ReportEventDto {
  @ApiProperty({ format: "uuid", type: String }) id: string;
  @ApiProperty({ type: String }) name: string;
  @ApiProperty({ type: Boolean }) isActive: boolean;
  @ApiProperty({ minimum: 0, type: Number }) expectedAttendeeCount: number;
  @ApiProperty({ minimum: 0, type: Number }) expectedHouseholds: number;
  @ApiProperty({ minimum: 0, type: Number }) actualAttendeeCount: number;
  @ApiProperty({ minimum: 0, type: Number }) checkedInHouseholds: number;
  @ApiProperty({ minimum: 0, type: Number }) notArrivedHouseholds: number;
}
export class ReportSideDto {
  @ApiProperty({ enum: adminInvitationSides, nullable: true, type: String })
  side: AdminInvitationSide | null;
  @ApiProperty({ minimum: 0, type: Number }) invitations: number;
  @ApiProperty({
    minimum: 0,
    type: Number,
    description: "Unanswered invitations that need an RSVP.",
  })
  pending: number;
  @ApiProperty({
    minimum: 0,
    type: Number,
    description: "Unanswered invitations whose events ask for no RSVP.",
  })
  notRequired: number;
  @ApiProperty({ minimum: 0, type: Number }) accepted: number;
  @ApiProperty({ minimum: 0, type: Number }) declined: number;
  @ApiProperty({ minimum: 0, type: Number }) attendingHeadcount: number;
}
export class ReportSummaryDto {
  @ApiProperty({ format: "date-time", type: String }) generatedAt: string;
  @ApiProperty({ enum: ["exclude", "include"] }) archived:
    "exclude" | "include";
  @ApiProperty({ type: () => [ReportEventDto] }) events: ReportEventDto[];
  @ApiProperty({
    description:
      "RSVP totals per invitation side in GROOM, BRIDE, SHARED, unassigned (null) order.",
    type: () => [ReportSideDto],
  })
  sides: ReportSideDto[];
}
export class ReportRowEventCountDto {
  @ApiProperty({ format: "uuid", type: String }) eventId: string;
  @ApiProperty({ type: Boolean }) rsvpRequired: boolean;
  @ApiProperty({ minimum: 0, type: Number }) expectedAttendeeCount: number;
}
export class ReportRowDto {
  @ApiProperty({ format: "uuid", type: String }) invitationId: string;
  @ApiProperty({ type: String }) displayName: string;
  @ApiProperty({ enum: ["ACTIVE", "ARCHIVED"] }) invitationStatus: string;
  @ApiProperty({ enum: rsvpStatuses })
  rsvpStatus: string;
  @ApiProperty({
    type: Boolean,
    description: "False when none of the invitation's events asks for an RSVP.",
  })
  rsvpRequired: boolean;
  @ApiProperty({
    nullable: true,
    format: "uuid",
    type: String,
    description:
      "The invitation's RSVP, for the RSVP detail link; null before any answer.",
  })
  rsvpId: string | null;
  @ApiProperty({
    minimum: 0,
    type: Number,
    description: "Adults in the RSVP (every attendee that is not a child).",
  })
  adultCount: number;
  @ApiProperty({
    minimum: 0,
    type: Number,
    description:
      "Children in the RSVP: ADDITIONAL_CHILD plus named invitees in the CHILD category.",
  })
  childCount: number;
  @ApiProperty({
    type: () => [ReportRowEventCountDto],
    description:
      "kind=RSVP: people per attending event of an accepted RSVP, in event display order and the same event scope as eventId. Empty for other kinds.",
  })
  eventCounts: ReportRowEventCountDto[];
  @ApiProperty({ nullable: true, type: String }) dietaryNotes: string | null;
  @ApiProperty({ minimum: 0, type: Number }) rsvpHouseholdSize: number;
  @ApiProperty({ nullable: true, format: "uuid", type: String }) eventId:
    string | null;
  @ApiProperty({ nullable: true, type: String }) eventName: string | null;
  @ApiProperty({ nullable: true, minimum: 0, type: Number })
  expectedAttendeeCount: number | null;
  @ApiProperty({ nullable: true, minimum: 1, type: Number })
  actualAttendeeCount: number | null;
  @ApiProperty({ nullable: true, format: "date-time", type: String })
  checkedInAt: string | null;
  @ApiProperty({ nullable: true, enum: ["QR", "MANUAL"], type: String })
  method: string | null;
  @ApiProperty({ nullable: true, type: String }) operatorEmail: string | null;
}
export class ReportListDto {
  @ApiProperty({ format: "date-time", type: String }) generatedAt: string;
  @ApiProperty({ type: () => [ReportRowDto] }) items: ReportRowDto[];
  @ApiProperty({ type: () => AdminPageMetadataDto }) page: AdminPageMetadataDto;
}
