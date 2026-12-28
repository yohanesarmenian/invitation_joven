import { normalizeInviter } from "./inviter.js";
import type { InvitationInviter } from "../generated/prisma/client.js";
import { timingSafeEqual } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client.js";
import { InvitationStatus, RSVPStatus } from "../generated/prisma/client.js";
import { conflict, notFound, validationError } from "../auth/auth-errors.js";
import {
  buildAdminPageMetadata,
  parseAdminPagination,
  parseAdminSearch,
  parseAdminSort,
} from "../common/admin-query.js";
import { PrismaService } from "../database/prisma.service.js";
import { CredentialService } from "../security/credential.service.js";
import { MAX_INVITATION_SESSIONS } from "../invitations/eligibility-policy.js";
import { describeRsvpHistory } from "../invitations/rsvp-history.js";
import type { RecordedRsvp } from "./message-template.js";
import {
  eventNeedsRsvpSql,
  needsRsvpSql,
  needsRsvpWhere,
} from "../invitations/rsvp-required.js";
import {
  adminEligibilityFilters,
  adminOpeningFilters,
  adminGuestMessageHiddenFilters,
  adminGuestMessageSortFields,
  adminInvitationSideFilters,
  adminInvitationSortFields,
  adminInvitationStatuses,
  adminRsvpSortFields,
  adminRsvpListStatusFilters,
  adminRsvpStatusFilters,
  type AdminDashboardResponseDto,
  type AdminEventsResponseDto,
  type AdminGuestMessageHiddenFilter,
  type AdminGuestMessageListResponseDto,
  type AdminGuestMessageSortField,
  type AdminInvitationDetailResponseDto,
  type AdminInvitationListResponseDto,
  type AdminInvitationOverviewDto,
  type AdminInvitationPublicUrlResponseDto,
  type AdminInvitationSide,
  type AdminInvitationSideFilter,
  type AdminInvitationStatus,
  type AdminRsvpDetailResponseDto,
  type AdminRsvpListResponseDto,
  type AdminRsvpSortField,
  type AdminRsvpListStatusFilter,
  type AdminRsvpStatusFilter,
  type InvitationMessageTemplateSummaryDto,
} from "./dto/admin-read.dto.js";
import { PublicInvitationBaseUrlService } from "./public-invitation-base-url.service.js";
import {
  adminGuestMessageSelect,
  mapAdminGuestMessageItem,
} from "./admin-guest-message-item.js";

type QueryBag = Record<string, unknown>;

type DashboardCountsRow = {
  active: bigint | number;
  archived: bigint | number;
  openedActive: bigint | number;
  pending: bigint | number;
  notRequired: bigint | number;
  accepted: bigint | number;
  declined: bigint | number;
};

type ExpectedByEventRow = {
  eventId: string;
  slug: string;
  name: string;
  rsvpRequired: boolean;
  expectedAttendeeCount: bigint | number;
  acceptedInvitations: bigint | number;
  pendingInvitations: bigint | number;
  pendingEstimate: bigint | number;
};

const INVITATION_SORT_MAP = {
  createdAt: "createdAt",
  displayName: "displayName",
  lastOpenedAt: "lastOpenedAt",
  status: "status",
  updatedAt: "updatedAt",
} satisfies Record<
  (typeof adminInvitationSortFields)[number],
  keyof Prisma.InvitationOrderByWithRelationInput
>;
const RSVP_SORT_MAP = {
  createdAt: "createdAt",
  status: "status",
  updatedAt: "lastUpdatedAt",
} satisfies Record<
  AdminRsvpSortField,
  keyof Prisma.RSVPOrderByWithRelationInput
>;
const GUEST_MESSAGE_SORT_MAP = {
  createdAt: "createdAt",
} satisfies Record<
  AdminGuestMessageSortField,
  keyof Prisma.GuestMessageOrderByWithRelationInput
>;
const MESSAGE_LIST_QUERY_FIELDS = new Set([
  "hidden",
  "invitationId",
  "page",
  "pageSize",
  "search",
  "sortBy",
  "sortOrder",
]);
const UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

const invitationListQueryFields = new Set([
  "page",
  "pageSize",
  "sortBy",
  "sortOrder",
  "status",
  "rsvpStatus",
  "search",
  "eligibility",
  "eventId",
  "secondEventId",
  "opening",
  "inviter",
  "side",
  "messageTemplate",
]);
const MESSAGE_EXPORT_QUERY_FIELDS = new Set([
  "messageTemplate",
  "side",
  "inviter",
]);
export const messageTemplateSummarySelect = {
  archivedAt: true,
  id: true,
  name: true,
  side: true,
} satisfies Prisma.MessageTemplateSelect;

export function mapMessageTemplateSummary(
  template: {
    archivedAt: Date | null;
    id: string;
    name: string;
    side: AdminInvitationSide | null;
  } | null,
): InvitationMessageTemplateSummaryDto | null {
  return template === null
    ? null
    : {
        archived: template.archivedAt !== null,
        id: template.id,
        name: template.name,
        side: template.side,
      };
}
const adminEventSelect = {
  id: true,
  slug: true,
  name: true,
  isActive: true,
  displayOrder: true,
} satisfies Prisma.EventSelect;
const adminEventOrder = [
  { displayOrder: "asc" },
  { id: "asc" },
] satisfies Prisma.EventOrderByWithRelationInput[];

/** The saved answer a share message reports; see recordedRsvpTemplate. */
export const recordedRsvpSelect = {
  select: {
    status: true,
    guestSelfServiceDisabled: true,
    eventSelections: {
      where: { attending: true },
      orderBy: adminEventOrder.map((event) => ({ event })),
      select: {
        expectedAttendeeCount: true,
        event: { select: { isActive: true, name: true, rsvpRequired: true } },
      },
    },
  },
} satisfies Prisma.RSVPDefaultArgs;

export function recordedRsvp(
  rsvp: Prisma.RSVPGetPayload<typeof recordedRsvpSelect> | null,
): RecordedRsvp | null {
  return (
    rsvp && {
      status: rsvp.status,
      guestSelfServiceDisabled: rsvp.guestSelfServiceDisabled,
      sessions: rsvp.eventSelections.map(
        ({ event, expectedAttendeeCount }) => ({
          ...event,
          count: expectedAttendeeCount,
        }),
      ),
    }
  );
}

function parseInvitationActivity(query: QueryBag) {
  for (const [key, value] of Object.entries(query)) {
    if (!invitationListQueryFields.has(key) || typeof value !== "string")
      validationError();
  }

  const eligibility = adminEligibilityFilters.find(
    (value) => value === query.eligibility,
  );
  const opening = adminOpeningFilters.find((value) => value === query.opening);
  const hasEvents = eligibility === "includes" || eligibility === "exact";
  const eventId = parseOptionalUuid(query.eventId)?.toLowerCase();
  const secondEventId = parseOptionalUuid(query.secondEventId)?.toLowerCase();
  if (
    (query.eligibility !== undefined && !eligibility) ||
    (query.opening !== undefined && !opening) ||
    (hasEvents && !eventId) ||
    (!hasEvents &&
      (query.eventId !== undefined || query.secondEventId !== undefined)) ||
    (query.secondEventId !== undefined &&
      (!secondEventId || eventId === secondEventId))
  )
    validationError();

  return {
    eligibility,
    opening,
    eventIds: [eventId, secondEventId].filter((id) => id !== undefined),
  };
}

async function invitationOverview(
  tx: Prisma.TransactionClient,
): Promise<AdminInvitationOverviewDto> {
  const [counts] = await tx.$queryRaw<
    Array<{
      households: number;
      opened: number;
      pending: number;
      notRequired: number;
      accepted: number;
      declined: number;
    }>
  >`
    SELECT COUNT(*)::int AS "households",
      COUNT(*) FILTER (WHERE i.open_count > 0)::int AS "opened",
      COUNT(*) FILTER (WHERE (r.id IS NULL OR r.status = 'PENDING') AND ${needsRsvpSql("i")})::int AS "pending",
      COUNT(*) FILTER (WHERE (r.id IS NULL OR r.status = 'PENDING') AND NOT ${needsRsvpSql("i")})::int AS "notRequired",
      COUNT(*) FILTER (WHERE r.status = 'ACCEPTED')::int AS "accepted",
      COUNT(*) FILTER (WHERE r.status = 'DECLINED')::int AS "declined"
    FROM invitations i LEFT JOIN rsvps r ON r.invitation_id = i.id
    WHERE i.status = 'ACTIVE'
  `;
  const namedGuests = await tx.invitee.count({
    where: { invitation: { status: InvitationStatus.ACTIVE } },
  });
  const events = await tx.event.findMany({
    orderBy: adminEventOrder,
    select: {
      ...adminEventSelect,
      _count: {
        select: {
          invitationEvents: {
            where: { invitation: { status: InvitationStatus.ACTIVE } },
          },
        },
      },
    },
  });
  const { households, opened, pending, notRequired, accepted, declined } =
    counts!;
  return {
    households,
    namedGuests,
    opened,
    unopened: households - opened,
    rsvp: { pending, notRequired, accepted, declined },
    events: events.map(({ _count, ...event }) => ({
      ...event,
      eligibleHouseholds: _count.invitationEvents,
    })),
  };
}

async function invitationsNeedingRsvp(
  tx: Prisma.TransactionClient,
  ids: string[],
): Promise<Set<string>> {
  const rows = await tx.invitation.findMany({
    where: { id: { in: ids }, ...needsRsvpWhere },
    select: { id: true },
  });
  return new Set(rows.map(({ id }) => id));
}

function toIsoDate(value: Date | null): string | null {
  return value?.toISOString() ?? null;
}

function toIsoDateRequired(value: Date): string {
  return value.toISOString();
}

function toNumber(value: bigint | number): number {
  return Number(value);
}

function parseStatusFilter(value: unknown): AdminInvitationStatus | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (
    Array.isArray(value) ||
    !adminInvitationStatuses.includes(value as AdminInvitationStatus)
  ) {
    validationError();
  }

  return value as AdminInvitationStatus;
}

export function parseSideFilter(
  value: unknown,
): AdminInvitationSideFilter | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (
    Array.isArray(value) ||
    !adminInvitationSideFilters.includes(value as AdminInvitationSideFilter)
  ) {
    validationError();
  }

  return value as AdminInvitationSideFilter;
}

export function sideWhere(side: AdminInvitationSideFilter) {
  return { side: side === "UNASSIGNED" ? null : side };
}

type MessageTemplateFilter = string | "UNASSIGNED";

export function parseMessageTemplateFilter(
  value: unknown,
): MessageTemplateFilter | null {
  if (value === undefined || value === "") {
    return null;
  }
  if (value === "UNASSIGNED") {
    return value;
  }
  return parseOptionalUuid(value)!.toLowerCase();
}

export function messageTemplateWhere(filter: MessageTemplateFilter) {
  return { messageTemplateId: filter === "UNASSIGNED" ? null : filter };
}

function parseInviterFilter(
  value: unknown,
): InvitationInviter | null | undefined {
  if (value === undefined || value === "") return undefined;
  if (value === null) validationError();
  return value === "UNASSIGNED" ? null : normalizeInviter(value);
}

/** The one filter behind the message export and its summary count. */
export function buildMessageExportWhere(
  query: QueryBag,
): Prisma.InvitationWhereInput {
  for (const [key, value] of Object.entries(query)) {
    if (!MESSAGE_EXPORT_QUERY_FIELDS.has(key) || typeof value !== "string") {
      validationError();
    }
  }
  const inviter = parseInviterFilter(query.inviter);
  const side = parseSideFilter(query.side);
  const messageTemplate = parseMessageTemplateFilter(query.messageTemplate);
  return {
    AND: [
      { status: InvitationStatus.ACTIVE },
      ...(inviter === undefined ? [] : [{ inviter }]),
      ...(side === null ? [] : [sideWhere(side)]),
      ...(messageTemplate === null
        ? []
        : [messageTemplateWhere(messageTemplate)]),
    ],
  };
}

function parseRsvpStatusFilter<T extends string>(
  value: unknown,
  allowed: readonly T[],
): T | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (Array.isArray(value) || !allowed.includes(value as T)) {
    validationError();
  }

  return value as T;
}

function parseOptionalUuid(value: unknown): string | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (
    Array.isArray(value) ||
    typeof value !== "string" ||
    !UUID_PATTERN.test(value)
  ) {
    validationError();
  }

  return value;
}

function assertMessageListQueryFields(query: QueryBag): void {
  for (const key of Object.keys(query)) {
    if (!MESSAGE_LIST_QUERY_FIELDS.has(key)) {
      validationError();
    }
  }
}

function parseHiddenFilter(value: unknown): AdminGuestMessageHiddenFilter {
  if (value === undefined || value === null || value === "") {
    return "all";
  }

  if (
    Array.isArray(value) ||
    !adminGuestMessageHiddenFilters.includes(
      value as AdminGuestMessageHiddenFilter,
    )
  ) {
    validationError();
  }

  return value as AdminGuestMessageHiddenFilter;
}

function assertUuid(value: string): void {
  if (!UUID_PATTERN.test(value)) {
    validationError();
  }
}

function credentialLookupHashesMatch(
  actual: string,
  expected: string,
): boolean {
  const actualBuffer = Buffer.from(actual, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");

  return (
    actualBuffer.length === expectedBuffer.length &&
    timingSafeEqual(actualBuffer, expectedBuffer)
  );
}

@Injectable()
export class AdminReadService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CredentialService)
    private readonly credentialService: CredentialService,
    @Inject(PublicInvitationBaseUrlService)
    private readonly publicBaseUrlService: PublicInvitationBaseUrlService,
  ) {}

  async getDashboard(): Promise<AdminDashboardResponseDto> {
    const { countsRows, expectedRows } = await this.prisma.$transaction(
      async (tx) => {
        const countsRows = await tx.$queryRaw<DashboardCountsRow[]>`
        SELECT
          COUNT(*) FILTER (WHERE "i"."status" = 'ACTIVE')::int AS "active",
          COUNT(*) FILTER (WHERE "i"."status" = 'ARCHIVED')::int AS "archived",
          COUNT(*) FILTER (
            WHERE "i"."status" = 'ACTIVE' AND "i"."open_count" > 0
          )::int AS "openedActive",
          COUNT(*) FILTER (
            WHERE "i"."status" = 'ACTIVE'
              AND ("r"."id" IS NULL OR "r"."status" = 'PENDING')
              AND ${needsRsvpSql("i")}
          )::int AS "pending",
          COUNT(*) FILTER (
            WHERE "i"."status" = 'ACTIVE'
              AND ("r"."id" IS NULL OR "r"."status" = 'PENDING')
              AND NOT ${needsRsvpSql("i")}
          )::int AS "notRequired",
          COUNT(*) FILTER (
            WHERE "i"."status" = 'ACTIVE' AND "r"."status" = 'ACCEPTED'
          )::int AS "accepted",
          COUNT(*) FILTER (
            WHERE "i"."status" = 'ACTIVE' AND "r"."status" = 'DECLINED'
          )::int AS "declined"
        FROM "invitations" "i"
        LEFT JOIN "rsvps" "r" ON "r"."invitation_id" = "i"."id"
        WHERE NOT EXISTS (SELECT 1 FROM walkin_registrations w WHERE w.invitation_id = "i"."id")
      `;
        // Confirmed people come from selections; the estimate covers eligible invitations still unanswered.
        const expectedRows = await tx.$queryRaw<ExpectedByEventRow[]>`
        SELECT
          "e"."id"::text AS "eventId",
          "e"."slug",
          "e"."name",
          ${eventNeedsRsvpSql("e")} AS "rsvpRequired",
          CASE WHEN ${eventNeedsRsvpSql("e")} THEN COALESCE("p"."households", 0) ELSE 0 END::int AS "pendingInvitations",
          CASE WHEN ${eventNeedsRsvpSql("e")} THEN COALESCE("p"."people", 0) ELSE 0 END::int AS "pendingEstimate",
          COALESCE("x"."people", 0)::int AS "expectedAttendeeCount",
          COALESCE("x"."households", 0)::int AS "acceptedInvitations"
        FROM "events" "e"
        LEFT JOIN (
          SELECT "s"."event_id", SUM("s"."expected_attendee_count") AS "people", COUNT(*) AS "households"
          FROM "rsvp_event_selections" "s"
          INNER JOIN "rsvps" "r" ON "r"."id" = "s"."rsvp_id"
          INNER JOIN "invitations" "i" ON "i"."id" = "r"."invitation_id"
          WHERE "i"."status" = 'ACTIVE'
            AND "r"."status" = 'ACCEPTED'
            AND "s"."attending" = true
            AND NOT EXISTS (SELECT 1 FROM walkin_registrations w WHERE w.invitation_id = "i"."id")
          GROUP BY "s"."event_id"
        ) "x" ON "x"."event_id" = "e"."id"
        LEFT JOIN (
          SELECT "ie"."event_id", COUNT(*) AS "households",
            SUM(1 + CASE WHEN "i"."allow_plus_one" THEN 1 ELSE 0 END + "i"."max_additional_children") AS "people"
          FROM "invitation_events" "ie"
          INNER JOIN "invitations" "i" ON "i"."id" = "ie"."invitation_id"
          LEFT JOIN "rsvps" "r" ON "r"."invitation_id" = "i"."id"
          WHERE "i"."status" = 'ACTIVE'
            AND ("r"."id" IS NULL OR "r"."status" = 'PENDING')
            AND NOT EXISTS (SELECT 1 FROM walkin_registrations w WHERE w.invitation_id = "i"."id")
          GROUP BY "ie"."event_id"
        ) "p" ON "p"."event_id" = "e"."id"
        WHERE "e"."is_active" = true
        ORDER BY "e"."display_order" ASC, "e"."id" ASC
      `;

        return { countsRows, expectedRows };
      },
    );
    const counts = countsRows[0] ?? {
      accepted: 0,
      active: 0,
      archived: 0,
      declined: 0,
      notRequired: 0,
      openedActive: 0,
      pending: 0,
    };

    return {
      expectedByEvent: expectedRows.map((row) => ({
        event: {
          id: row.eventId,
          name: row.name,
          slug: row.slug,
        },
        rsvpRequired: row.rsvpRequired,
        expectedAttendeeCount: toNumber(row.expectedAttendeeCount),
        acceptedInvitations: toNumber(row.acceptedInvitations),
        pendingInvitations: toNumber(row.pendingInvitations),
        pendingEstimate: toNumber(row.pendingEstimate),
        estimatedTotal:
          toNumber(row.expectedAttendeeCount) + toNumber(row.pendingEstimate),
      })),
      invitations: {
        active: toNumber(counts.active),
        archived: toNumber(counts.archived),
        openedActive: toNumber(counts.openedActive),
      },
      rsvp: {
        accepted: toNumber(counts.accepted),
        declined: toNumber(counts.declined),
        notRequired: toNumber(counts.notRequired),
        pending: toNumber(counts.pending),
      },
    };
  }

  async getEvents(): Promise<AdminEventsResponseDto> {
    const events = await this.prisma.event.findMany({
      orderBy: [{ displayOrder: "asc" }, { id: "asc" }],
      select: {
        displayOrder: true,
        id: true,
        isActive: true,
        name: true,
        slug: true,
        startsAt: true,
        endsAt: true,
        venueName: true,
        address: true,
      },
    });

    return {
      events: events.map((event) => ({
        ...event,
        startsAt: event.startsAt?.toISOString() ?? null,
        endsAt: event.endsAt?.toISOString() ?? null,
      })),
    };
  }

  async listGuestMessages(
    query: QueryBag,
  ): Promise<AdminGuestMessageListResponseDto> {
    assertMessageListQueryFields(query);

    return this.listGuestMessagesForFilter({
      hidden: parseHiddenFilter(query.hidden),
      invitationId: parseOptionalUuid(query.invitationId),
      query,
    });
  }

  async listInvitationGuestMessages(
    invitationId: string,
    query: QueryBag,
  ): Promise<AdminGuestMessageListResponseDto> {
    assertUuid(invitationId);
    assertMessageListQueryFields(query);

    const queryInvitationId = parseOptionalUuid(query.invitationId);

    if (queryInvitationId !== null && queryInvitationId !== invitationId) {
      validationError();
    }

    const invitation = await this.prisma.invitation.findUnique({
      where: { id: invitationId },
      select: { id: true },
    });

    if (invitation === null) {
      notFound();
    }

    return this.listGuestMessagesForFilter({
      hidden: parseHiddenFilter(query.hidden),
      invitationId,
      query,
    });
  }

  async listRsvps(query: QueryBag): Promise<AdminRsvpListResponseDto> {
    const page = parseAdminPagination(query);
    const sort = parseAdminSort(query, adminRsvpSortFields, {
      sortBy: "updatedAt",
      sortOrder: "desc",
    });
    const search = parseAdminSearch(query);
    const status = parseRsvpStatusFilter(
      query.status,
      adminRsvpListStatusFilters,
    );
    const eventId = parseOptionalUuid(query.eventId);
    const side = parseSideFilter(query.side);
    const where = this.buildRsvpListWhere({ eventId, search, side, status });
    const orderBy: Prisma.RSVPOrderByWithRelationInput[] = [
      { [RSVP_SORT_MAP[sort.sortBy]]: sort.sortOrder },
      { id: "asc" },
    ];
    const { needsRsvp, rsvps, totalItems } = await this.prisma.$transaction(
      async (tx) => {
        const totalItems = await tx.rSVP.count({ where });
        const rsvps = await tx.rSVP.findMany({
          orderBy,
          skip: page.skip,
          take: page.pageSize,
          where,
          select: {
            attendees: { select: { quantity: true } },
            createdAt: true,
            eventSelections: { select: { attending: true } },
            id: true,
            invitation: {
              select: {
                displayName: true,
                id: true,
                status: true,
              },
            },
            lastUpdatedAt: true,
            status: true,
            submittedByAdminUserId: true,
            version: true,
          },
        });
        const needsRsvp = await invitationsNeedingRsvp(
          tx,
          rsvps.map((rsvp) => rsvp.invitation.id),
        );

        return { needsRsvp, rsvps, totalItems };
      },
    );

    return {
      items: rsvps.map((rsvp) => ({
        attendeeCount: rsvp.attendees.reduce(
          (total, attendee) => total + attendee.quantity,
          0,
        ),
        attendingEventCount: rsvp.eventSelections.filter(
          (selection) => selection.attending,
        ).length,
        createdAt: toIsoDateRequired(rsvp.createdAt),
        id: rsvp.id,
        invitation: rsvp.invitation,
        rsvpRequired: needsRsvp.has(rsvp.invitation.id),
        status: rsvp.status,
        submittedByAdmin: rsvp.submittedByAdminUserId !== null,
        updatedAt: toIsoDateRequired(rsvp.lastUpdatedAt),
        version: rsvp.version,
      })),
      page: buildAdminPageMetadata(page, totalItems),
    };
  }

  private async listGuestMessagesForFilter(input: {
    hidden: AdminGuestMessageHiddenFilter;
    invitationId: string | null;
    query: QueryBag;
  }): Promise<AdminGuestMessageListResponseDto> {
    const page = parseAdminPagination(input.query);
    const sort = parseAdminSort(input.query, adminGuestMessageSortFields, {
      sortBy: "createdAt",
      sortOrder: "desc",
    });
    const where = this.buildGuestMessageListWhere({
      hidden: input.hidden,
      invitationId: input.invitationId,
      search: parseAdminSearch(input.query),
    });
    const orderBy: Prisma.GuestMessageOrderByWithRelationInput[] = [
      { [GUEST_MESSAGE_SORT_MAP[sort.sortBy]]: sort.sortOrder },
      { id: "asc" },
    ];
    const { messages, totalItems } = await this.prisma.$transaction(
      async (tx) => {
        const totalItems = await tx.guestMessage.count({ where });
        const messages = await tx.guestMessage.findMany({
          orderBy,
          skip: page.skip,
          take: page.pageSize,
          where,
          select: adminGuestMessageSelect,
        });

        return { messages, totalItems };
      },
    );

    return {
      items: messages.map(mapAdminGuestMessageItem),
      page: buildAdminPageMetadata(page, totalItems),
    };
  }

  async getRsvpDetail(rsvpId: string): Promise<AdminRsvpDetailResponseDto> {
    assertUuid(rsvpId);
    const rsvp = await this.prisma.$transaction(
      (tx) =>
        tx.rSVP.findUnique({
          where: { id: rsvpId },
          select: {
            adminOverrideReason: true,
            changes: {
              orderBy: { revision: "desc" },
              select: {
                id: true,
                createdAt: true,
                action: true,
                verificationMethod: true,
                actorCategory: true,
                actorRole: true,
                actorAdminUserId: true,
                revision: true,
                overrideReason: true,
                previousValues: true,
                updatedValues: true,
                actorAdminUser: { select: { email: true } },
              },
            },
            attendees: {
              orderBy: [{ createdAt: "asc" }, { id: "asc" }],
              select: {
                attendeeType: true,
                displayName: true,
                inviteeId: true,
                quantity: true,
              },
            },
            checkinPasses: {
              orderBy: [{ issuedAt: "asc" }, { id: "asc" }],
              select: {
                credentialVersion: true,
                expiresAt: true,
                issuedAt: true,
                revocationReason: true,
                revokedAt: true,
                status: true,
              },
            },
            createdAt: true,
            dietaryNotes: true,
            eventSelections: {
              orderBy: [
                { event: { displayOrder: "asc" } },
                { event: { id: "asc" } },
              ],
              select: {
                attending: true,
                event: {
                  select: {
                    displayOrder: true,
                    id: true,
                    isActive: true,
                    name: true,
                    slug: true,
                  },
                },
                expectedAttendeeCount: true,
              },
            },
            guestNote: true,
            guestSelfServiceDisabled: true,
            id: true,
            invitation: {
              select: {
                displayName: true,
                id: true,
                status: true,
              },
            },
            lastUpdatedAt: true,
            status: true,
            submittedAt: true,
            submittedByAdminUser: {
              select: {
                email: true,
                id: true,
              },
            },
            submittedByAdminUserId: true,
            version: true,
          },
        }),
      { isolationLevel: "RepeatableRead" },
    );

    if (rsvp === null) {
      notFound();
    }

    return {
      history: rsvp.changes.map(
        ({ actorAdminUser, previousValues, updatedValues, ...entry }) => ({
          ...entry,
          createdAt: entry.createdAt.toISOString(),
          actorEmail:
            entry.actorCategory === "GUEST_LINK"
              ? null
              : (actorAdminUser?.email ?? null),
          ...describeRsvpHistory(previousValues, updatedValues),
        }),
      ),
      rsvp: {
        adminUser: rsvp.submittedByAdminUser ?? undefined,
        attendees: rsvp.attendees.map((attendee) => ({
          displayName: attendee.displayName,
          inviteeId: attendee.inviteeId,
          quantity: attendee.quantity,
          type: attendee.attendeeType,
        })),
        checkinPasses: rsvp.checkinPasses.map((pass) => ({
          credentialVersion: pass.credentialVersion,
          expiresAt: toIsoDate(pass.expiresAt),
          issuedAt: toIsoDateRequired(pass.issuedAt),
          revocationReason: pass.revocationReason,
          revokedAt: toIsoDate(pass.revokedAt),
          status: pass.status,
        })),
        createdAt: toIsoDateRequired(rsvp.createdAt),
        dietaryNotes: rsvp.dietaryNotes,
        eventSelections: rsvp.eventSelections.map((selection) => ({
          attending: selection.attending,
          event: selection.event,
          expectedAttendeeCount: selection.expectedAttendeeCount,
        })),
        guestNote: rsvp.guestNote,
        guestSelfServiceDisabled: rsvp.guestSelfServiceDisabled,
        id: rsvp.id,
        invitation: rsvp.invitation,
        overrideReason: rsvp.adminOverrideReason ?? undefined,
        status: rsvp.status,
        submittedAt: toIsoDate(rsvp.submittedAt),
        submittedByAdmin: rsvp.submittedByAdminUserId !== null,
        updatedAt: toIsoDateRequired(rsvp.lastUpdatedAt),
        version: rsvp.version,
      },
    };
  }

  async listInvitations(
    query: QueryBag,
  ): Promise<AdminInvitationListResponseDto> {
    const page = parseAdminPagination(query);
    const sort = parseAdminSort(query, adminInvitationSortFields, {
      sortBy: "createdAt",
      sortOrder: "desc",
    });
    const search = parseAdminSearch(query);
    const status = parseStatusFilter(query.status);
    const rsvpStatus = parseRsvpStatusFilter(
      query.rsvpStatus,
      adminRsvpStatusFilters,
    );
    const filters = parseInvitationActivity(query);
    const side = parseSideFilter(query.side);
    const messageTemplate = parseMessageTemplateFilter(query.messageTemplate);
    const baseWhere = this.buildInvitationListWhere({
      inviter: parseInviterFilter(query.inviter),
      messageTemplate,
      rsvpStatus,
      search,
      side,
      status,
    });
    const orderBy: Prisma.InvitationOrderByWithRelationInput[] = [
      { [INVITATION_SORT_MAP[sort.sortBy]]: sort.sortOrder },
      { id: "asc" },
    ];
    const { invitations, needsRsvp, totalItems, overview } =
      await this.prisma.$transaction(
        async (tx) => {
          const where: Prisma.InvitationWhereInput = {
            AND: [
              baseWhere,
              ...filters.eventIds.map((eventId) => ({
                invitationEvents: { some: { eventId } },
              })),
            ],
          };
          if (filters.eligibility === "exact") {
            where.invitationEvents = {
              every: { eventId: { in: filters.eventIds } },
            };
          } else if (filters.eligibility === "none") {
            where.invitationEvents = { none: {} };
          } else if (filters.eligibility === "legacy") {
            const legacy = await tx.invitationEvent.groupBy({
              by: ["invitationId"],
              having: { eventId: { _count: { gt: MAX_INVITATION_SESSIONS } } },
            });
            where.id = { in: legacy.map(({ invitationId }) => invitationId) };
          }
          if (filters.opening) {
            where.openCount = filters.opening === "opened" ? { gt: 0 } : 0;
          }
          const totalItems = await tx.invitation.count({ where });
          const invitations = await tx.invitation.findMany({
            orderBy,
            skip: page.skip,
            take: page.pageSize,
            where,
            select: {
              _count: { select: { invitees: true } },
              archivedAt: true,
              createdAt: true,
              displayName: true,
              distribution: { select: { sentAt: true } },
              greetingName: true,
              id: true,
              invitationEvents: {
                orderBy: adminEventOrder.map((event) => ({ event })),
                select: { event: { select: adminEventSelect } },
              },
              lastOpenedAt: true,
              messageTemplate: { select: messageTemplateSummarySelect },
              openCount: true,
              rsvp: { select: { status: true } },
              inviter: true,
              recipientPhone: true,
              rsvpDeadlineAt: true,
              side: true,
              status: true,
              updatedAt: true,
            },
          });

          return {
            invitations,
            needsRsvp: await invitationsNeedingRsvp(
              tx,
              invitations.map((invitation) => invitation.id),
            ),
            totalItems,
            overview: await invitationOverview(tx),
          };
        },
        { isolationLevel: "RepeatableRead" },
      );

    return {
      items: invitations.map((invitation) => ({
        archivedAt: toIsoDate(invitation.archivedAt),
        createdAt: toIsoDateRequired(invitation.createdAt),
        displayName: invitation.displayName,
        greetingName: invitation.greetingName,
        id: invitation.id,
        inviter: invitation.inviter,
        recipientPhone: invitation.recipientPhone,
        eligibleEvents: invitation.invitationEvents.map(({ event }) => event),
        inviteeCount: invitation._count.invitees,
        lastOpenedAt: toIsoDate(invitation.lastOpenedAt),
        messageTemplate: mapMessageTemplateSummary(invitation.messageTemplate),
        openCount: invitation.openCount,
        rsvpDeadlineAt: toIsoDate(invitation.rsvpDeadlineAt),
        rsvpStatus: invitation.rsvp?.status ?? RSVPStatus.PENDING,
        rsvpRequired: needsRsvp.has(invitation.id),
        sentAt: toIsoDate(invitation.distribution?.sentAt ?? null),
        side: invitation.side,
        status: invitation.status,
        updatedAt: toIsoDateRequired(invitation.updatedAt),
      })),
      page: buildAdminPageMetadata(page, totalItems),
      overview,
      publicInvitationOrigin: this.readPublicInvitationOrigin(),
    };
  }

  async getInvitationDetail(
    invitationId: string,
    includeReminders = false,
  ): Promise<AdminInvitationDetailResponseDto> {
    const { hiddenMessages, invitation, rsvpRequired, totalMessages } =
      await this.prisma.$transaction(async (tx) => {
        const invitation = await tx.invitation.findUnique({
          where: { id: invitationId },
          select: {
            archivedAt: true,
            allowPlusOne: true,
            checkinPasses: {
              orderBy: [{ issuedAt: "asc" }, { id: "asc" }],
              select: {
                credentialVersion: true,
                expiresAt: true,
                issuedAt: true,
                revocationReason: true,
                revokedAt: true,
                status: true,
              },
            },
            createdAt: true,
            displayName: true,
            firstOpenedAt: true,
            greetingName: true,
            id: true,
            inviter: true,
            recipientPhone: true,
            invitationEvents: {
              orderBy: [
                { event: { displayOrder: "asc" } },
                { event: { id: "asc" } },
              ],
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
            },
            invitees: {
              orderBy: [{ displayOrder: "asc" }, { id: "asc" }],
              select: {
                category: true,
                displayOrder: true,
                fullName: true,
                id: true,
                label: true,
                updatedAt: true,
              },
            },
            lastOpenedAt: true,
            maxAdditionalChildren: true,
            messageTemplate: { select: messageTemplateSummarySelect },
            notes: true,
            openCount: true,
            publicTokenVersion: true,
            rsvp: {
              select: {
                eventSelections: {
                  where: { attending: true },
                  orderBy: adminEventOrder.map((event) => ({ event })),
                  select: {
                    event: {
                      select: { ...adminEventSelect, rsvpRequired: true },
                    },
                    expectedAttendeeCount: true,
                  },
                },
                guestSelfServiceDisabled: true,
                lastUpdatedAt: true,
                status: true,
                submittedAt: true,
                version: true,
              },
            },
            reminders: includeReminders && {
              select: { sentAt: true },
              orderBy: { sentAt: "desc" },
            },
            rsvpDeadlineAt: true,
            side: true,
            status: true,
            updatedAt: true,
          },
        });
        const totalMessages = await tx.guestMessage.count({
          where: { invitationId },
        });
        const hiddenMessages = await tx.guestMessage.count({
          where: { invitationId, isHidden: true },
        });
        const rsvpRequired = (
          await invitationsNeedingRsvp(tx, [invitationId])
        ).has(invitationId);

        return { hiddenMessages, invitation, rsvpRequired, totalMessages };
      });

    if (invitation === null) {
      notFound();
    }

    return {
      publicInvitationOrigin: this.readPublicInvitationOrigin(),
      invitation: {
        archivedAt: toIsoDate(invitation.archivedAt),
        allowPlusOne: invitation.allowPlusOne,
        checkinPasses: invitation.checkinPasses.map((pass) => ({
          credentialVersion: pass.credentialVersion,
          expiresAt: toIsoDate(pass.expiresAt),
          issuedAt: toIsoDateRequired(pass.issuedAt),
          revocationReason: pass.revocationReason,
          revokedAt: toIsoDate(pass.revokedAt),
          status: pass.status,
        })),
        createdAt: toIsoDateRequired(invitation.createdAt),
        displayName: invitation.displayName,
        eligibility: invitation.invitationEvents.map(
          ({ event: { rsvpRequired, ...event } }) => ({ event, rsvpRequired }),
        ),
        firstOpenedAt: toIsoDate(invitation.firstOpenedAt),
        greetingName: invitation.greetingName,
        id: invitation.id,
        inviter: invitation.inviter,
        recipientPhone: invitation.recipientPhone,
        invitees: invitation.invitees.map((invitee) => ({
          category: invitee.category,
          displayOrder: invitee.displayOrder,
          fullName: invitee.fullName,
          id: invitee.id,
          label: invitee.label,
          updatedAt: toIsoDateRequired(invitee.updatedAt),
        })),
        lastOpenedAt: toIsoDate(invitation.lastOpenedAt),
        maxAdditionalChildren: invitation.maxAdditionalChildren,
        messageTemplate: mapMessageTemplateSummary(invitation.messageTemplate),
        messages: {
          hidden: hiddenMessages,
          total: totalMessages,
        },
        notes: invitation.notes,
        openCount: invitation.openCount,
        publicTokenVersion: invitation.publicTokenVersion,
        rsvp:
          invitation.rsvp === null
            ? null
            : {
                attendingEvents: invitation.rsvp.eventSelections.map(
                  ({ event, expectedAttendeeCount }) => ({
                    ...event,
                    expectedAttendeeCount,
                  }),
                ),
                guestSelfServiceDisabled:
                  invitation.rsvp.guestSelfServiceDisabled,
                lastUpdatedAt: toIsoDateRequired(invitation.rsvp.lastUpdatedAt),
                status: invitation.rsvp.status,
                submittedAt: toIsoDate(invitation.rsvp.submittedAt),
                version: invitation.rsvp.version,
              },
        ...(includeReminders && invitation.reminders?.length
          ? {
              reminderSentAt: invitation.reminders.map(({ sentAt }) =>
                toIsoDateRequired(sentAt),
              ),
            }
          : {}),
        rsvpDeadlineAt: toIsoDate(invitation.rsvpDeadlineAt),
        rsvpRequired,
        side: invitation.side,
        status: invitation.status,
        updatedAt: toIsoDateRequired(invitation.updatedAt),
      },
    };
  }

  async getInvitationPublicUrl(
    invitationId: string,
  ): Promise<AdminInvitationPublicUrlResponseDto> {
    const [invitation, generalDeadlineAt] = await Promise.all([
      this.prisma.invitation.findUnique({
        where: { id: invitationId },
        select: {
          displayName: true,
          greetingName: true,
          id: true,
          publicTokenHash: true,
          publicTokenVersion: true,
          referenceCode: true,
          rsvpDeadlineAt: true,
          status: true,
        },
      }),
      this.readGeneralRsvpDeadline(),
    ]);

    if (invitation === null) {
      notFound();
    }

    if (invitation.status !== InvitationStatus.ACTIVE) {
      conflict("Invitation is archived.");
    }

    return {
      effectiveRsvpDeadlineAt: effectiveRsvpDeadline(
        invitation.rsvpDeadlineAt,
        generalDeadlineAt,
      ),
      publicTokenVersion: invitation.publicTokenVersion,
      publicUrl: this.buildPublicUrl(invitation),
    };
  }

  /** The general RSVP policy deadline; one read serves every row of a request. */
  async readGeneralRsvpDeadline(): Promise<Date | null> {
    const policy = await this.prisma.weddingRsvpPolicy.findUnique({
      select: { initialDeadlineAt: true },
      where: { id: 1 },
    });
    return policy?.initialDeadlineAt ?? null;
  }

  // Bearer links for the matched invitations; the caller must not log them.
  async listInvitationLinks(where: Prisma.InvitationWhereInput): Promise<
    {
      effectiveRsvpDeadlineAt: string | null;
      messageTemplate:
        (InvitationMessageTemplateSummaryDto & { body: string }) | null;
      name: string;
      rsvp: RecordedRsvp | null;
      publicUrl: string;
      inviter: InvitationInviter | null;
      recipientPhone: string | null;
      side: AdminInvitationSide | null;
    }[]
  > {
    const [invitations, generalDeadlineAt] = await Promise.all([
      this.prisma.invitation.findMany({
        where,
        orderBy: [{ displayName: "asc" }, { id: "asc" }],
        select: {
          displayName: true,
          greetingName: true,
          id: true,
          inviter: true,
          messageTemplate: {
            select: { ...messageTemplateSummarySelect, body: true },
          },
          publicTokenHash: true,
          publicTokenVersion: true,
          recipientPhone: true,
          referenceCode: true,
          rsvp: recordedRsvpSelect,
          rsvpDeadlineAt: true,
          side: true,
        },
      }),
      this.readGeneralRsvpDeadline(),
    ]);
    return invitations.map((invitation) => ({
      effectiveRsvpDeadlineAt: effectiveRsvpDeadline(
        invitation.rsvpDeadlineAt,
        generalDeadlineAt,
      ),
      messageTemplate: invitation.messageTemplate && {
        ...mapMessageTemplateSummary(invitation.messageTemplate)!,
        body: invitation.messageTemplate.body,
      },
      name: invitation.greetingName ?? invitation.displayName,
      publicUrl: this.buildPublicUrl(invitation),
      rsvp: recordedRsvp(invitation.rsvp),
      inviter: invitation.inviter,
      recipientPhone: invitation.recipientPhone,
      side: invitation.side,
    }));
  }

  countInvitations(where: Prisma.InvitationWhereInput): Promise<number> {
    return this.prisma.invitation.count({ where });
  }

  /** Bearer link for one invitation; the caller must not log it. */
  buildPublicUrl(invitation: {
    displayName: string;
    greetingName: string | null;
    id: string;
    publicTokenHash: string;
    publicTokenVersion: number;
    referenceCode: string;
  }): string {
    const credential = this.credentialService.deriveCredential({
      namespace: "invitation",
      stableId: invitation.id,
      version: invitation.publicTokenVersion,
    });
    const hash = this.credentialService.hashCredential(credential);

    if (!credentialLookupHashesMatch(hash, invitation.publicTokenHash)) {
      throw new Error("Invitation public credential integrity check failed.");
    }

    return this.publicBaseUrlService.buildInvitationUrl({
      credential,
      referenceCode: invitation.referenceCode,
      name: invitation.greetingName ?? invitation.displayName,
    });
  }

  private readPublicInvitationOrigin(): string | null {
    try {
      return this.publicBaseUrlService.getBaseOrigin();
    } catch {
      // List and detail remain available if link sharing is misconfigured.
      return null;
    }
  }

  private buildInvitationListWhere(input: {
    inviter: InvitationInviter | null | undefined;
    messageTemplate: MessageTemplateFilter | null;
    rsvpStatus: AdminRsvpStatusFilter | null;
    search: string | null;
    side: AdminInvitationSideFilter | null;
    status: AdminInvitationStatus | null;
  }): Prisma.InvitationWhereInput {
    const and: Prisma.InvitationWhereInput[] = [];
    if (input.inviter !== undefined) and.push({ inviter: input.inviter });

    if (input.status !== null) {
      and.push({ status: input.status });
    }

    if (input.side !== null) {
      and.push(sideWhere(input.side));
    }

    if (input.messageTemplate !== null) {
      and.push(messageTemplateWhere(input.messageTemplate));
    }

    if (
      input.rsvpStatus === RSVPStatus.PENDING ||
      input.rsvpStatus === "NOT_REQUIRED"
    ) {
      and.push(
        {
          OR: [
            { rsvp: { is: null } },
            { rsvp: { is: { status: RSVPStatus.PENDING } } },
          ],
        },
        input.rsvpStatus === "NOT_REQUIRED"
          ? { NOT: needsRsvpWhere }
          : needsRsvpWhere,
      );
    } else if (input.rsvpStatus !== null) {
      and.push({ rsvp: { is: { status: input.rsvpStatus } } });
    }

    if (input.search !== null) {
      and.push({
        OR: [
          { displayName: { contains: input.search, mode: "insensitive" } },
          { greetingName: { contains: input.search, mode: "insensitive" } },
          {
            invitees: {
              some: {
                fullName: { contains: input.search, mode: "insensitive" },
              },
            },
          },
        ],
      });
    }

    return and.length === 0 ? {} : { AND: and };
  }

  private buildRsvpListWhere(input: {
    eventId: string | null;
    search: string | null;
    side: AdminInvitationSideFilter | null;
    status: AdminRsvpListStatusFilter | null;
  }): Prisma.RSVPWhereInput {
    const and: Prisma.RSVPWhereInput[] = [];

    if (input.status === "ADMIN_CONFIRMED") {
      // A guest's own later answer clears the admin attribution, so it drops out here.
      and.push({
        status: { in: [RSVPStatus.ACCEPTED, RSVPStatus.DECLINED] },
        submittedByAdminUserId: { not: null },
      });
    } else if (input.status === "NOT_REQUIRED") {
      and.push({
        status: RSVPStatus.PENDING,
        invitation: { NOT: needsRsvpWhere },
      });
    } else if (input.status === RSVPStatus.PENDING) {
      and.push({ status: input.status, invitation: needsRsvpWhere });
    } else if (input.status !== null) {
      and.push({ status: input.status });
    }

    if (input.side !== null) {
      and.push({ invitation: sideWhere(input.side) });
    }

    if (input.eventId !== null) {
      and.push({ eventSelections: { some: { eventId: input.eventId } } });
    }

    if (input.search !== null) {
      and.push({
        invitation: {
          OR: [
            { displayName: { contains: input.search, mode: "insensitive" } },
            { greetingName: { contains: input.search, mode: "insensitive" } },
            {
              invitees: {
                some: {
                  fullName: { contains: input.search, mode: "insensitive" },
                },
              },
            },
          ],
        },
      });
    }

    return and.length === 0 ? {} : { AND: and };
  }

  private buildGuestMessageListWhere(input: {
    hidden: AdminGuestMessageHiddenFilter;
    invitationId: string | null;
    search: string | null;
  }): Prisma.GuestMessageWhereInput {
    const and: Prisma.GuestMessageWhereInput[] = [];

    if (input.invitationId !== null) {
      and.push({ invitationId: input.invitationId });
    }

    if (input.hidden === "visible") {
      and.push({ isHidden: false });
    } else if (input.hidden === "hidden") {
      and.push({ isHidden: true });
    }

    if (input.search !== null) {
      and.push({
        OR: [
          { message: { contains: input.search, mode: "insensitive" } },
          { authorName: { contains: input.search, mode: "insensitive" } },
          {
            invitation: {
              displayName: { contains: input.search, mode: "insensitive" },
            },
          },
        ],
      });
    }

    return and.length === 0 ? {} : { AND: and };
  }
}

/** Same rule as the public invitation: the invitation's own deadline, else the general one. */
export function effectiveRsvpDeadline(
  own: Date | null,
  general: Date | null,
): string | null {
  return (own ?? general)?.toISOString() ?? null;
}
