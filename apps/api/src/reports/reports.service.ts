import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { validationError } from "../auth/auth-errors.js";
import {
  buildAdminPageMetadata,
  parseAdminPagination,
} from "../common/admin-query.js";
import {
  reportKinds,
  rsvpStatusFilters,
  type ReportKind,
  type ReportRowDto,
  type ReportSummaryDto,
  type ReportListDto,
} from "./report.dto.js";
import { adminInvitationSides } from "../admin/dto/admin-read.dto.js";
import { csv } from "./csv.js";
import { buildRsvpWorkbook, type RsvpWorkbookRow } from "./rsvp-workbook.js";
import {
  eventNeedsRsvpSql,
  needsRsvpSql,
} from "../invitations/rsvp-required.js";
type Filter = { archived: "exclude" | "include"; eventId: string | null };
type DatabaseRow = Omit<ReportRowDto, "checkedInAt"> & {
  checkedInAt: Date | null;
};
const EXPORT_LIMIT = 10_000;
function assertExportLimit(count: number) {
  if (count > EXPORT_LIMIT) {
    throw new ConflictException({
      code: "REPORT_TOO_LARGE",
      message: "Filter the report to at most 10000 rows",
      details: null,
    });
  }
}
function filter(
  query: Record<string, unknown>,
  allowed: readonly string[],
): Filter {
  if (Object.keys(query).some((key) => !allowed.includes(key)))
    validationError();
  const archived = query.archived ?? "exclude",
    eventId = query.eventId ?? null;
  if (archived !== "exclude" && archived !== "include") validationError();
  if (
    eventId !== null &&
    (typeof eventId !== "string" ||
      !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(eventId))
  )
    validationError();
  return { archived, eventId };
}
function kind(
  value: unknown,
  fallback: ReportKind | "SUMMARY",
  summary = false,
): ReportKind | "SUMMARY" {
  const selected = value ?? fallback;
  if (
    ![...reportKinds, ...(summary ? ["SUMMARY"] : [])].includes(
      selected as string,
    )
  )
    validationError();
  return selected as ReportKind | "SUMMARY";
}
const active = (f: Filter) =>
  f.archived === "include" ? Prisma.sql`TRUE` : Prisma.sql`i.status='ACTIVE'`;
const eventFilter = (f: Filter) =>
  f.eventId
    ? Prisma.sql`e.id=${f.eventId}::uuid`
    : f.archived === "include"
      ? Prisma.sql`TRUE`
      : Prisma.sql`e.is_active`;

@Injectable()
export class ReportsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  async summary(query: Record<string, unknown>): Promise<ReportSummaryDto> {
    const f = filter(query, ["archived", "eventId"]);
    return this.prisma.$transaction((tx) => this.summaryIn(tx, f), {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
  }
  private async summaryIn(
    tx: Prisma.TransactionClient,
    f: Filter,
  ): Promise<ReportSummaryDto> {
    const events = await tx.$queryRaw<ReportSummaryDto["events"]>(Prisma.sql`
      WITH expected AS (
        SELECT s.event_id, SUM(s.expected_attendee_count)::int AS people, COUNT(*)::int AS households,
          COUNT(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM checkin_records c WHERE c.invitation_id=i.id AND c.event_id=s.event_id AND c.attendee_count>0))::int AS missing
        FROM rsvp_event_selections s JOIN rsvps r ON r.id=s.rsvp_id JOIN invitations i ON i.id=r.invitation_id
        WHERE r.status='ACCEPTED' AND s.attending AND ${active(f)}
          AND NOT EXISTS (SELECT 1 FROM walkin_registrations w WHERE w.invitation_id=i.id) GROUP BY s.event_id
      ), actual AS (
        SELECT c.event_id,SUM(c.attendee_count)::int AS people,COUNT(*)::int AS households
        FROM checkin_records c JOIN invitations i ON i.id=c.invitation_id WHERE ${active(f)} AND c.attendee_count>0 GROUP BY c.event_id
      )
      SELECT e.id,e.name,e.is_active AS "isActive",COALESCE(x.people,0)::int AS "expectedAttendeeCount",COALESCE(x.households,0)::int AS "expectedHouseholds",
        COALESCE(a.people,0)::int AS "actualAttendeeCount",COALESCE(a.households,0)::int AS "checkedInHouseholds",COALESCE(x.missing,0)::int AS "notArrivedHouseholds"
      FROM events e LEFT JOIN expected x ON x.event_id=e.id LEFT JOIN actual a ON a.event_id=e.id
      WHERE ${eventFilter(f)}
      ORDER BY e.display_order ASC,e.id ASC
    `);
    const sideRows = await tx.$queryRaw<ReportSummaryDto["sides"]>(Prisma.sql`
      SELECT i.side::text AS side,COUNT(*)::int AS invitations,
        COUNT(*) FILTER (WHERE rr."rsvpStatus"='PENDING' AND rr."rsvpRequired")::int AS pending,
        COUNT(*) FILTER (WHERE rr."rsvpStatus"='PENDING' AND NOT rr."rsvpRequired")::int AS "notRequired",
        COUNT(*) FILTER (WHERE rr."rsvpStatus"='ACCEPTED')::int AS accepted,
        COUNT(*) FILTER (WHERE rr."rsvpStatus"='DECLINED')::int AS declined,
        COALESCE(SUM(rr."rsvpHouseholdSize") FILTER (WHERE rr."rsvpStatus"='ACCEPTED'),0)::int AS "attendingHeadcount"
      FROM (${this.rowsSql(f, "RSVP")}) rr JOIN invitations i ON i.id=rr."invitationId"
      GROUP BY i.side
    `);
    const sides = [...adminInvitationSides, null].map(
      (side) =>
        sideRows.find((row) => row.side === side) ?? {
          side,
          invitations: 0,
          pending: 0,
          notRequired: 0,
          accepted: 0,
          declined: 0,
          attendingHeadcount: 0,
        },
    );
    return {
      generatedAt: new Date().toISOString(),
      archived: f.archived,
      events,
      sides,
    };
  }
  private rowsSql(f: Filter, selected: ReportKind): Prisma.Sql {
    const shared = Prisma.sql`i.id AS "invitationId",i.display_name AS "displayName",i.status::text AS "invitationStatus",COALESCE(r.status::text,'PENDING') AS "rsvpStatus",${needsRsvpSql("i")} AS "rsvpRequired",r.dietary_notes AS "dietaryNotes",COALESCE((SELECT SUM(a.quantity)::int FROM rsvp_attendees a WHERE a.rsvp_id=r.id),0)::int AS "rsvpHouseholdSize",r.id AS "rsvpId",
      COALESCE((SELECT SUM(a.quantity) FROM rsvp_attendees a LEFT JOIN invitees v ON v.id=a.invitee_id WHERE a.rsvp_id=r.id AND a.attendee_type<>'ADDITIONAL_CHILD' AND v.category IS DISTINCT FROM 'CHILD'),0)::int AS "adultCount",
      COALESCE((SELECT SUM(a.quantity) FROM rsvp_attendees a LEFT JOIN invitees v ON v.id=a.invitee_id WHERE a.rsvp_id=r.id AND (a.attendee_type='ADDITIONAL_CHILD' OR v.category='CHILD')),0)::int AS "childCount"`;
    if (selected === "RSVP")
      return Prisma.sql`
      SELECT ${shared},NULL::uuid AS "eventId",NULL::text AS "eventName",NULL::int AS "expectedAttendeeCount",NULL::int AS "actualAttendeeCount",NULL::timestamptz AS "checkedInAt",NULL::text AS method,NULL::text AS "operatorEmail",
        COALESCE((SELECT jsonb_agg(jsonb_build_object('eventId',e.id,'rsvpRequired',${eventNeedsRsvpSql("e")},'expectedAttendeeCount',s.expected_attendee_count) ORDER BY e.display_order,e.id)
          FROM rsvp_event_selections s JOIN events e ON e.id=s.event_id WHERE s.rsvp_id=r.id AND r.status='ACCEPTED' AND s.attending AND ${eventFilter(f)}),'[]'::jsonb) AS "eventCounts"
      FROM invitations i LEFT JOIN rsvps r ON r.invitation_id=i.id WHERE ${active(f)}
      AND NOT EXISTS (SELECT 1 FROM walkin_registrations w WHERE w.invitation_id=i.id)
      AND ${f.eventId ? Prisma.sql`EXISTS (SELECT 1 FROM invitation_events ie WHERE ie.invitation_id=i.id AND ie.event_id=${f.eventId}::uuid)` : Prisma.sql`TRUE`}
    `;
    if (selected === "CHECKIN")
      return Prisma.sql`
      SELECT ${shared},e.id AS "eventId",e.name AS "eventName",(s.expected_attendee_count + coalesce((SELECT sum(a.capacity_delta) FROM reception_actions a WHERE a.invitation_id=i.id AND a.event_id=e.id),0))::int AS "expectedAttendeeCount",c.attendee_count AS "actualAttendeeCount",c.checked_in_at AS "checkedInAt",c.method::text AS method,u.email AS "operatorEmail",'[]'::jsonb AS "eventCounts"
      FROM checkin_records c JOIN invitations i ON i.id=c.invitation_id JOIN events e ON e.id=c.event_id JOIN admin_users u ON u.id=c.confirmed_by_admin_user_id
      LEFT JOIN rsvps r ON r.invitation_id=i.id LEFT JOIN rsvp_event_selections s ON s.rsvp_id=r.id AND s.event_id=e.id
      WHERE ${active(f)} AND ${eventFilter(f)}
    `;
    return Prisma.sql`
      SELECT ${shared},e.id AS "eventId",e.name AS "eventName",s.expected_attendee_count AS "expectedAttendeeCount",NULL::int AS "actualAttendeeCount",NULL::timestamptz AS "checkedInAt",NULL::text AS method,NULL::text AS "operatorEmail",'[]'::jsonb AS "eventCounts"
      FROM rsvp_event_selections s JOIN rsvps r ON r.id=s.rsvp_id JOIN invitations i ON i.id=r.invitation_id JOIN events e ON e.id=s.event_id
      WHERE ${active(f)} AND ${eventFilter(f)} AND r.status='ACCEPTED' AND s.attending
      AND NOT EXISTS (SELECT 1 FROM walkin_registrations w WHERE w.invitation_id=i.id)
      AND NOT EXISTS(SELECT 1 FROM checkin_records c WHERE c.invitation_id=i.id AND c.event_id=e.id AND c.attendee_count>0)
    `;
  }
  private async readRows(
    tx: Prisma.TransactionClient,
    sql: Prisma.Sql,
    limit: number,
    offset = 0,
  ): Promise<ReportRowDto[]> {
    const rows = await tx.$queryRaw<DatabaseRow[]>(
      Prisma.sql`WITH report_rows AS (${sql}) SELECT * FROM report_rows ORDER BY "displayName" ASC,"invitationId" ASC,"eventId" ASC LIMIT ${limit} OFFSET ${offset}`,
    );
    return rows.map((row) => ({
      ...row,
      checkedInAt: row.checkedInAt?.toISOString() ?? null,
    }));
  }
  async list(query: Record<string, unknown>): Promise<ReportListDto> {
    const f = filter(query, [
        "archived",
        "eventId",
        "kind",
        "page",
        "pageSize",
        "rsvpStatus",
      ]),
      selected = kind(query.kind, "RSVP") as ReportKind,
      page = parseAdminPagination(query),
      status = query.rsvpStatus;
    if (
      status !== undefined &&
      !(rsvpStatusFilters as readonly unknown[]).includes(status)
    )
      validationError();
    const rows = this.rowsSql(f, selected),
      statusWhere =
        status === "NOT_REQUIRED"
          ? Prisma.sql`q."rsvpStatus"='PENDING' AND NOT q."rsvpRequired"`
          : status === "PENDING"
            ? Prisma.sql`q."rsvpStatus"='PENDING' AND q."rsvpRequired"`
            : Prisma.sql`q."rsvpStatus"=${status}`,
      sql = status
        ? Prisma.sql`SELECT * FROM (${rows}) q WHERE ${statusWhere}`
        : rows;
    return this.prisma.$transaction(
      async (tx) => {
        const totals = await tx.$queryRaw<Array<{ total: number }>>(
          Prisma.sql`WITH report_rows AS (${sql}) SELECT COUNT(*)::int AS total FROM report_rows`,
        );
        const items = await this.readRows(tx, sql, page.pageSize, page.skip);
        return {
          generatedAt: new Date().toISOString(),
          items,
          page: buildAdminPageMetadata(page, totals[0]?.total ?? 0),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  async export(
    query: Record<string, unknown>,
  ): Promise<{ body: string; filename: string }> {
    const f = filter(query, ["archived", "eventId", "kind"]),
      selected = kind(query.kind, "SUMMARY", true);
    const body = await this.prisma.$transaction(
      async (tx) => {
        if (selected === "SUMMARY") {
          const data = await this.summaryIn(tx, f);
          return csv(
            [
              "eventId",
              "eventName",
              "isActive",
              "expectedAttendeeCount",
              "expectedHouseholds",
              "actualAttendeeCount",
              "checkedInHouseholds",
              "notArrivedHouseholds",
            ],
            data.events.map((e) => [
              e.id,
              e.name,
              e.isActive,
              e.expectedAttendeeCount,
              e.expectedHouseholds,
              e.actualAttendeeCount,
              e.checkedInHouseholds,
              e.notArrivedHouseholds,
            ]),
          );
        }
        const rows = await this.readRows(
          tx,
          this.rowsSql(f, selected),
          EXPORT_LIMIT + 1,
        );
        assertExportLimit(rows.length);
        // RSVP rows get one people column per event, in display order.
        const events =
          selected === "RSVP"
            ? await tx.$queryRaw<{ id: string; name: string }[]>(
                Prisma.sql`SELECT e.id, e.name FROM events e WHERE ${eventFilter(f)} ORDER BY e.display_order ASC, e.id ASC`,
              )
            : [];
        return csv(
          [
            "invitationId",
            "household",
            "invitationStatus",
            "rsvpStatus",
            "dietaryNotes",
            "rsvpHouseholdSize",
            "eventId",
            "eventName",
            "expectedAttendeeCount",
            "actualAttendeeCount",
            "checkedInAtUtc",
            "method",
            "operatorEmail",
            "adultCount",
            "childCount",
            ...events.map((event) => event.name),
          ],
          rows.map((r) => [
            r.invitationId,
            r.displayName,
            r.invitationStatus,
            r.rsvpStatus,
            r.dietaryNotes,
            r.rsvpHouseholdSize,
            r.eventId,
            r.eventName,
            r.expectedAttendeeCount,
            r.actualAttendeeCount,
            r.checkedInAt,
            r.method,
            r.operatorEmail,
            r.adultCount,
            r.childCount,
            ...events.map(
              (event) =>
                r.eventCounts.find((count) => count.eventId === event.id)
                  ?.expectedAttendeeCount ?? 0,
            ),
          ]),
        );
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return {
      body,
      filename: `wedding-report-${selected.toLowerCase().replaceAll("_", "-")}.csv`,
    };
  }

  async exportRsvpWorkbook(query: Record<string, unknown>): Promise<Buffer> {
    const f = filter(query, ["archived", "eventId"]);
    const { rows, sessions } = await this.prisma.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<RsvpWorkbookRow[]>(Prisma.sql`
          WITH detail AS (
            SELECT "invitationId", "displayName", "invitationStatus", "rsvpStatus", "rsvpRequired", "dietaryNotes", "adultCount", "childCount"
            FROM (${this.rowsSql(f, "RSVP")}) AS report_rows
            ORDER BY "displayName" ASC, "invitationId" ASC
            LIMIT ${EXPORT_LIMIT + 1}
          )
          SELECT detail."displayName", detail."invitationStatus", detail."rsvpStatus", detail."rsvpRequired", detail."dietaryNotes", detail."adultCount", detail."childCount",
            COALESCE((
              SELECT jsonb_object_agg(s.event_id, s.expected_attendee_count)
              FROM rsvps r
              JOIN rsvp_event_selections s ON s.rsvp_id = r.id
              JOIN events e ON e.id = s.event_id
              WHERE r.invitation_id = detail."invitationId"
                AND r.status = 'ACCEPTED' AND s.attending AND ${eventFilter(f)}
            ), '{}'::jsonb) AS "sessionCounts"
          FROM detail
          ORDER BY detail."displayName" ASC, detail."invitationId" ASC
        `);
        assertExportLimit(rows.length);
        const sessions = await tx.$queryRaw<{ id: string; name: string }[]>(
          Prisma.sql`SELECT e.id, e.name FROM events e
                     WHERE ${eventFilter(f)} ORDER BY e.display_order ASC, e.id ASC`,
        );
        return { rows, sessions };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return buildRsvpWorkbook(sessions, rows);
  }
}
