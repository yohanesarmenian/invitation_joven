import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from "@nestjs/common";
import { conflict, notFound, validationError } from "../auth/auth-errors.js";
import type { AuthenticatedAdminContext } from "../auth/admin-session.service.js";
import {
  buildAdminPageMetadata,
  parseAdminPagination,
  parseAdminSearch,
} from "../common/admin-query.js";
import { isAdminDeletionConflict } from "../database/admin-deletion-conflict.js";
import { PrismaService } from "../database/prisma.service.js";
import {
  AdminRole,
  AdminUserStatus,
  DistributionStatus,
  InvitationStatus,
  type Prisma,
} from "../generated/prisma/client.js";
import { recordAdminActivity, type AdminActor } from "./admin-activity.js";
import { DEFAULT_MESSAGE_TEMPLATE } from "./admin-message-template.controller.js";
import {
  AdminReadService,
  mapMessageTemplateSummary,
  effectiveRsvpDeadline,
  messageTemplateSummarySelect,
  messageTemplateWhere,
  parseMessageTemplateFilter,
  recordedRsvp,
  recordedRsvpSelect,
  parseSideFilter,
  sideWhere,
} from "./admin-read.service.js";
import type {
  DistributionAssignResponseDto,
  DistributionAssigneeDto,
  DistributionListResponseDto,
  DistributionPreparedDto,
  DistributionQueueResponseDto,
  DistributionSendersResponseDto,
  DistributionStateDto,
  DistributionSummaryResponseDto,
} from "./dto/distribution.dto.js";
import { assignedTemplateLabel } from "./invitation-message-workbook.js";
import {
  fillMessageTemplate,
  recordedRsvpMessage,
} from "./message-template.js";

/** Who may see which distribution rows. Senders only ever reach their own assignments. */
export type DistributionScope =
  { kind: "all" } | { kind: "assigned"; adminUserId: string };

export function distributionScope(
  user: Pick<AuthenticatedAdminContext["user"], "id" | "roles">,
): DistributionScope | null {
  if (user.roles.includes(AdminRole.OWNER)) return { kind: "all" };
  if (user.roles.includes(AdminRole.INVITATION_SENDER))
    return { adminUserId: user.id, kind: "assigned" };
  return null;
}

type StatusAction =
  "DISTRIBUTION_MARKED_SENT" | "DISTRIBUTION_SKIPPED" | "DISTRIBUTION_RESET";

/** The whole status machine: a missing entry is a 409. */
const TRANSITIONS: Record<
  DistributionStatus,
  Partial<Record<DistributionStatus, StatusAction>>
> = {
  PENDING: {
    SENT: "DISTRIBUTION_MARKED_SENT",
    SKIPPED: "DISTRIBUTION_SKIPPED",
  },
  SKIPPED: { PENDING: "DISTRIBUTION_RESET", SENT: "DISTRIBUTION_MARKED_SENT" },
  SENT: { PENDING: "DISTRIBUTION_RESET" },
};

const UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const LIST_QUERY_FIELDS = new Set([
  "assignee",
  "messageTemplate",
  "page",
  "pageSize",
  "phone",
  "search",
  "side",
  "status",
]);
const MAX_ASSIGNMENTS = 100;
const SENDER_ROLES: AdminRole[] = [
  AdminRole.OWNER,
  AdminRole.INVITATION_SENDER,
];

const stateSelect = {
  displayName: true,
  distribution: {
    select: {
      assigneeAdminUserId: true,
      lastOperationId: true,
      openedAt: true,
      openedBy: { select: { email: true } },
      sentAt: true,
      sentBy: { select: { email: true } },
      sentLinkVersion: true,
      status: true,
      version: true,
    },
  },
  greetingName: true,
  id: true,
  messageTemplate: {
    select: { archivedAt: true, body: true, id: true, name: true },
  },
  publicTokenHash: true,
  publicTokenVersion: true,
  recipientPhone: true,
  referenceCode: true,
  status: true,
} satisfies Prisma.InvitationSelect;

type StateRow = Prisma.InvitationGetPayload<{ select: typeof stateSelect }>;

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isEligible(user: { roles: AdminRole[]; status: AdminUserStatus }) {
  return (
    user.status === AdminUserStatus.ACTIVE &&
    user.roles.some((role) => SENDER_ROLES.includes(role))
  );
}

function assignee(
  user: {
    email: string;
    id: string;
    roles: AdminRole[];
    status: AdminUserStatus;
  } | null,
): DistributionAssigneeDto | null {
  return user && { email: user.email, eligible: isEligible(user), id: user.id };
}

function distributionChanged(details: Record<string, unknown>): never {
  throw new ConflictException({
    code: "DISTRIBUTION_CHANGED",
    details,
    message: "Distribution has changed.",
  });
}

function mapState(row: StateRow): DistributionStateDto {
  const d = row.distribution;
  const status = d?.status ?? DistributionStatus.PENDING;
  return {
    invitationId: row.id,
    linkVersion: row.publicTokenVersion,
    messageTemplate: row.messageTemplate && {
      id: row.messageTemplate.id,
      name: row.messageTemplate.name,
    },
    needsCheck: status === DistributionStatus.PENDING && !!d?.openedAt,
    opened:
      d?.openedAt && d.openedBy
        ? { at: d.openedAt.toISOString(), byEmail: d.openedBy.email }
        : null,
    recipientName: row.greetingName ?? row.displayName,
    sent:
      d?.sentAt && d.sentBy && d.sentLinkVersion !== null
        ? {
            at: d.sentAt.toISOString(),
            byEmail: d.sentBy.email,
            linkVersion: d.sentLinkVersion,
          }
        : null,
    status,
    version: d?.version ?? 0,
  };
}

function parseStatusBody(body: unknown) {
  if (!isPlainObject(body)) validationError();
  for (const key of Object.keys(body))
    if (
      !["expectedVersion", "linkVersion", "operationId", "status"].includes(key)
    )
      validationError();
  const { expectedVersion, linkVersion, operationId, status } = body;
  if (
    !Object.values(DistributionStatus).includes(status as DistributionStatus) ||
    !Number.isSafeInteger(expectedVersion) ||
    (expectedVersion as number) < 0 ||
    !isUuid(operationId) ||
    (status === DistributionStatus.SENT
      ? !Number.isSafeInteger(linkVersion) || (linkVersion as number) < 1
      : linkVersion !== undefined)
  )
    validationError();
  return {
    expectedVersion: expectedVersion as number,
    linkVersion: linkVersion as number | undefined,
    operationId: operationId.toLowerCase(),
    status: status as DistributionStatus,
  };
}

function parseAssignBody(body: unknown) {
  if (
    !isPlainObject(body) ||
    Object.keys(body).length !== 2 ||
    !Array.isArray(body.invitations) ||
    !Object.hasOwn(body, "assigneeAdminUserId")
  )
    validationError();
  const { assigneeAdminUserId, invitations } = body;
  if (
    (assigneeAdminUserId !== null && !isUuid(assigneeAdminUserId)) ||
    invitations.length < 1 ||
    invitations.length > MAX_ASSIGNMENTS
  )
    validationError();
  const items = invitations.map((item: unknown) => {
    if (
      !isPlainObject(item) ||
      Object.keys(item).length !== 2 ||
      !isUuid(item.id) ||
      !Number.isSafeInteger(item.expectedVersion) ||
      (item.expectedVersion as number) < 0
    )
      validationError();
    return {
      expectedVersion: item.expectedVersion as number,
      id: item.id.toLowerCase(),
    };
  });
  if (new Set(items.map((item) => item.id)).size !== items.length)
    validationError();
  return {
    assigneeAdminUserId: assigneeAdminUserId?.toLowerCase() ?? null,
    items: items.sort((a, b) => (a.id < b.id ? -1 : 1)),
  };
}

function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
): T | null {
  if (value === undefined || value === "") return null;
  if (!allowed.includes(value as T)) validationError();
  return value as T;
}

@Injectable()
export class DistributionService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AdminReadService) private readonly reads: AdminReadService,
  ) {}

  async list(
    query: Record<string, unknown>,
    actorId: string,
  ): Promise<DistributionListResponseDto> {
    for (const [key, value] of Object.entries(query))
      if (!LIST_QUERY_FIELDS.has(key) || typeof value !== "string")
        validationError();
    const page = parseAdminPagination(query);
    const search = parseAdminSearch(query);
    const side = parseSideFilter(query.side);
    const template = parseMessageTemplateFilter(query.messageTemplate);
    const status = oneOf(query.status, [
      "PENDING",
      "SENT",
      "SKIPPED",
      "NEEDS_CHECK",
    ] as const);
    const phone = oneOf(query.phone, ["present", "missing"] as const);
    let assigneeId: string | null | undefined;
    if (query.assignee === "UNASSIGNED") assigneeId = null;
    else if (query.assignee === "ME") assigneeId = actorId;
    else if (query.assignee !== undefined && query.assignee !== "") {
      if (!isUuid(query.assignee)) validationError();
      assigneeId = query.assignee.toLowerCase();
    }

    const noRow = { distribution: { is: null } };
    const and: Prisma.InvitationWhereInput[] = [
      { status: InvitationStatus.ACTIVE },
    ];
    if (search !== null)
      and.push({
        OR: [
          { displayName: { contains: search, mode: "insensitive" } },
          { greetingName: { contains: search, mode: "insensitive" } },
          {
            invitees: {
              some: { fullName: { contains: search, mode: "insensitive" } },
            },
          },
        ],
      });
    if (side !== null) and.push(sideWhere(side));
    if (template !== null) and.push(messageTemplateWhere(template));
    if (phone !== null)
      and.push({ recipientPhone: phone === "present" ? { not: null } : null });
    if (assigneeId === null)
      and.push({
        OR: [noRow, { distribution: { is: { assigneeAdminUserId: null } } }],
      });
    else if (assigneeId !== undefined)
      and.push({ distribution: { is: { assigneeAdminUserId: assigneeId } } });
    if (status === "PENDING")
      and.push({ OR: [noRow, { distribution: { is: { status } } }] });
    else if (status === "NEEDS_CHECK")
      and.push({
        distribution: {
          is: { openedAt: { not: null }, status: DistributionStatus.PENDING },
        },
      });
    else if (status !== null) and.push({ distribution: { is: { status } } });
    const where = { AND: and };

    const [totalItems, rows] = await this.prisma.$transaction(
      [
        this.prisma.invitation.count({ where }),
        this.prisma.invitation.findMany({
          orderBy: [{ displayName: "asc" }, { id: "asc" }],
          select: {
            displayName: true,
            distribution: {
              select: {
                assignee: {
                  select: { email: true, id: true, roles: true, status: true },
                },
                openedAt: true,
                sentAt: true,
                sentBy: { select: { email: true } },
                sentLinkVersion: true,
                status: true,
                version: true,
              },
            },
            id: true,
            messageTemplate: { select: messageTemplateSummarySelect },
            publicTokenVersion: true,
            recipientPhone: true,
            side: true,
          },
          skip: page.skip,
          take: page.pageSize,
          where,
        }),
      ],
      { isolationLevel: "RepeatableRead" },
    );

    return {
      items: rows.map((row) => {
        const d = row.distribution;
        const rowStatus = d?.status ?? DistributionStatus.PENDING;
        return {
          assignee: assignee(d?.assignee ?? null),
          id: row.id,
          linkChangedAfterSend:
            rowStatus === DistributionStatus.SENT &&
            d?.sentLinkVersion !== row.publicTokenVersion,
          messageTemplate: mapMessageTemplateSummary(row.messageTemplate),
          name: row.displayName,
          needsCheck: rowStatus === DistributionStatus.PENDING && !!d?.openedAt,
          recipientPhone: row.recipientPhone,
          sentAt: d?.sentAt?.toISOString() ?? null,
          sentByEmail: d?.sentBy?.email ?? null,
          side: row.side,
          status: rowStatus,
          version: d?.version ?? 0,
        };
      }),
      page: buildAdminPageMetadata(page, totalItems),
    };
  }

  async summary(): Promise<DistributionSummaryResponseDto> {
    const groups = await this.prisma.$queryRaw<
      {
        assigneeId: string | null;
        missingPhone: number;
        needsCheck: number;
        pending: number;
        sent: number;
        skipped: number;
      }[]
    >`
      SELECT d.assignee_admin_user_id AS "assigneeId",
        count(*) FILTER (WHERE coalesce(d.status, 'PENDING') = 'PENDING')::int AS pending,
        count(*) FILTER (WHERE d.status = 'SENT')::int AS sent,
        count(*) FILTER (WHERE d.status = 'SKIPPED')::int AS skipped,
        count(*) FILTER (WHERE d.status = 'PENDING' AND d.opened_at IS NOT NULL)::int AS "needsCheck",
        count(*) FILTER (WHERE i.recipient_phone IS NULL)::int AS "missingPhone"
      FROM invitations i
      LEFT JOIN invitation_distributions d ON d.invitation_id = i.id
      WHERE i.status = 'ACTIVE'
      GROUP BY d.assignee_admin_user_id`;
    const users = await this.prisma.adminUser.findMany({
      select: { email: true, id: true, roles: true, status: true },
      where: {
        id: { in: groups.flatMap((g) => (g.assigneeId ? [g.assigneeId] : [])) },
      },
    });
    const byId = new Map(users.map((user) => [user.id, user]));
    const sum = (key: keyof (typeof groups)[number]) =>
      groups.reduce((total, g) => total + (g[key] as number), 0);
    const unassigned = groups.find((g) => g.assigneeId === null);
    const byAssignee = groups
      .map((g) => ({
        assignee: assignee(
          g.assigneeId ? (byId.get(g.assigneeId) ?? null) : null,
        ),
        pending: g.pending,
        sent: g.sent,
        skipped: g.skipped,
      }))
      .sort((a, b) =>
        !a.assignee
          ? 1
          : !b.assignee
            ? -1
            : a.assignee.email.localeCompare(b.assignee.email),
      );
    return {
      byAssignee,
      totals: {
        missingPhone: sum("missingPhone"),
        needsCheck: sum("needsCheck"),
        pending: sum("pending"),
        sent: sum("sent"),
        skipped: sum("skipped"),
        total: sum("pending") + sum("sent") + sum("skipped"),
        unassigned: unassigned
          ? unassigned.pending + unassigned.sent + unassigned.skipped
          : 0,
      },
    };
  }

  async senders(): Promise<DistributionSendersResponseDto> {
    const items = await this.prisma.adminUser.findMany({
      orderBy: [{ email: "asc" }, { id: "asc" }],
      select: { email: true, id: true, roles: true },
      where: {
        roles: { hasSome: SENDER_ROLES },
        status: AdminUserStatus.ACTIVE,
      },
    });
    return { items };
  }

  /** All or nothing, like template assignment: any missing, archived, or stale row writes nothing. */
  async assign(
    body: unknown,
    actor: AdminActor,
  ): Promise<DistributionAssignResponseDto> {
    const input = parseAssignBody(body);
    const ids = input.items.map((item) => item.id);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<
          {
            assigneeId: string | null;
            id: string;
            status: InvitationStatus;
            version: number;
          }[]
        >`
          SELECT i.id, i.status, d.assignee_admin_user_id AS "assigneeId",
            coalesce(d.version, 0) AS version
          FROM invitations i
          LEFT JOIN invitation_distributions d ON d.invitation_id = i.id
          WHERE i.id = ANY(${ids}::uuid[])
          ORDER BY i.id
          FOR UPDATE OF i NOWAIT`;
        // FOR SHARE: a concurrent revoke or disable waits for this assignment, then wins.
        if (input.assigneeAdminUserId !== null) {
          const [user] = await tx.$queryRaw<
            { roles: AdminRole[]; status: AdminUserStatus }[]
          >`
            SELECT roles::text[] AS roles, status::text AS status FROM admin_users
            WHERE id = ${input.assigneeAdminUserId}::uuid FOR SHARE`;
          if (!user || !isEligible(user))
            throw new BadRequestException({
              code: "VALIDATION_ERROR",
              details: { field: "assigneeAdminUserId" },
              message: "Choose an active owner or sender account.",
            });
        }
        const byId = new Map(rows.map((row) => [row.id, row]));
        const stale = input.items
          .filter(({ expectedVersion, id }) => {
            const row = byId.get(id);
            return (
              !row ||
              row.status !== InvitationStatus.ACTIVE ||
              row.version !== expectedVersion
            );
          })
          .map((item) => item.id);
        if (stale.length > 0) distributionChanged({ invitationIds: stale });

        const changed = rows.filter(
          (row) => row.assigneeId !== input.assigneeAdminUserId,
        );
        for (const row of changed) {
          await tx.invitationDistribution.upsert({
            create: {
              assigneeAdminUserId: input.assigneeAdminUserId,
              invitationId: row.id,
              version: 1,
            },
            update: {
              assigneeAdminUserId: input.assigneeAdminUserId,
              version: { increment: 1 },
            },
            where: { invitationId: row.id },
          });
          await recordAdminActivity(tx, actor, {
            action: "DISTRIBUTION_ASSIGNED",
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

  // shortcut: unpaginated, fine for one wedding's few hundred rows per sender; paginate if a sender ever holds thousands.
  async queue(adminUserId: string): Promise<DistributionQueueResponseDto> {
    const rows = await this.prisma.invitationDistribution.findMany({
      select: {
        invitation: { select: { displayName: true, recipientPhone: true } },
        invitationId: true,
        openedAt: true,
        status: true,
        version: true,
      },
      where: {
        assigneeAdminUserId: adminUserId,
        invitation: { status: InvitationStatus.ACTIVE },
      },
    });
    const byName = (a: (typeof rows)[number], b: (typeof rows)[number]) =>
      a.invitation.displayName.localeCompare(b.invitation.displayName) ||
      (a.invitationId < b.invitationId ? -1 : 1);
    const pending = rows.filter(
      (row) => row.status === DistributionStatus.PENDING,
    );
    const skipped = rows.filter(
      (row) => row.status === DistributionStatus.SKIPPED,
    );
    return {
      counts: {
        pending: pending.length,
        sent: rows.length - pending.length - skipped.length,
        skipped: skipped.length,
      },
      items: pending
        .sort(
          (a, b) => Number(!!b.openedAt) - Number(!!a.openedAt) || byName(a, b),
        )
        .map((row) => ({
          hasPhone: row.invitation.recipientPhone !== null,
          invitationId: row.invitationId,
          name: row.invitation.displayName,
          needsCheck: !!row.openedAt,
          version: row.version,
        })),
      skipped: skipped.sort(byName).map((row) => ({
        invitationId: row.invitationId,
        name: row.invitation.displayName,
        version: row.version,
      })),
    };
  }

  async prepared(
    invitationId: string,
    scope: DistributionScope,
  ): Promise<DistributionPreparedDto> {
    if (!isUuid(invitationId)) notFound();
    const [row, general, generalDeadlineAt] = await Promise.all([
      this.prisma.invitation.findUnique({
        select: {
          ...stateSelect,
          rsvp: recordedRsvpSelect,
          rsvpDeadlineAt: true,
        },
        where: { id: invitationId },
      }),
      this.prisma.invitationMessageTemplate.findUnique({ where: { id: 1 } }),
      this.reads.readGeneralRsvpDeadline(),
    ]);
    this.assertReachable(row, scope);
    const publicUrl = this.reads.buildPublicUrl(row);
    const effectiveRsvpDeadlineAt = effectiveRsvpDeadline(
      row.rsvpDeadlineAt,
      generalDeadlineAt,
    );
    const assigned = row.messageTemplate && {
      archived: row.messageTemplate.archivedAt !== null,
      body: row.messageTemplate.body,
      name: row.messageTemplate.name,
    };
    const recorded = recordedRsvpMessage(recordedRsvp(row.rsvp), assigned);
    return {
      ...mapState(row),
      effectiveRsvpDeadlineAt,
      messageLabel: recorded?.label ?? assignedTemplateLabel(assigned),
      message: fillMessageTemplate(
        recorded?.template ??
          row.messageTemplate?.body ??
          general?.template ??
          DEFAULT_MESSAGE_TEMPLATE,
        {
          deadlineAt: effectiveRsvpDeadlineAt,
          link: publicUrl,
          name: row.greetingName ?? row.displayName,
        },
      ),
      publicUrl,
      recipientPhone: row.recipientPhone,
    };
  }

  /** Advisory "WhatsApp was opened": never touches status or version. */
  async opened(
    invitationId: string,
    scope: DistributionScope,
    actor: AdminActor,
  ): Promise<void> {
    if (!isUuid(invitationId)) notFound();
    await this.prisma.$transaction(async (tx) => {
      const row = await this.lockState(tx, invitationId);
      this.assertReachable(row, scope);
      const now = new Date();
      await tx.invitationDistribution.upsert({
        create: { invitationId, openedAt: now, openedByAdminUserId: actor.id },
        update: { openedAt: now, openedByAdminUserId: actor.id },
        where: { invitationId },
      });
    });
  }

  async setStatus(
    invitationId: string,
    body: unknown,
    scope: DistributionScope,
    actor: AdminActor,
  ): Promise<DistributionStateDto> {
    if (!isUuid(invitationId)) notFound();
    const input = parseStatusBody(body);
    return this.prisma.$transaction(async (tx) => {
      const row = await this.lockState(tx, invitationId);
      this.assertReachable(row, scope);
      const current = mapState(row);
      if (input.operationId === row.distribution?.lastOperationId)
        return current;
      if (input.expectedVersion !== current.version)
        distributionChanged({
          sentAt: current.sent?.at ?? null,
          sentByEmail: current.sent?.byEmail ?? null,
          status: current.status,
          version: current.version,
        });
      if (input.status === current.status) return current;
      const action = TRANSITIONS[current.status][input.status];
      if (!action) conflict("Return the invitation to the queue first.");
      if (
        input.linkVersion !== undefined &&
        input.linkVersion > row.publicTokenVersion
      )
        validationError();

      const values =
        input.status === DistributionStatus.SENT
          ? {
              openedAt: null,
              openedByAdminUserId: null,
              sentAt: new Date(),
              sentByAdminUserId: actor.id,
              sentLinkVersion: input.linkVersion!,
            }
          : input.status === DistributionStatus.SKIPPED
            ? { openedAt: null, openedByAdminUserId: null }
            : { sentAt: null, sentByAdminUserId: null, sentLinkVersion: null };
      const data = {
        ...values,
        lastOperationId: input.operationId,
        status: input.status,
      };
      await tx.invitationDistribution.upsert({
        create: { ...data, invitationId, version: 1 },
        update: { ...data, version: { increment: 1 } },
        where: { invitationId },
      });
      await recordAdminActivity(tx, actor, { action, invitationId });
      return mapState(
        await tx.invitation.findUniqueOrThrow({
          select: stateSelect,
          where: { id: invitationId },
        }),
      );
    });
  }

  /** Invitation row lock first (lock order), then read the state under it. */
  private async lockState(
    tx: Prisma.TransactionClient,
    invitationId: string,
  ): Promise<StateRow | null> {
    await tx.$queryRaw`SELECT id FROM invitations WHERE id = ${invitationId}::uuid FOR UPDATE`;
    return tx.invitation.findUnique({
      select: stateSelect,
      where: { id: invitationId },
    });
  }

  /** Out-of-scope reads as missing, so a sender never learns another sender's rows exist. */
  private assertReachable(
    row: StateRow | null,
    scope: DistributionScope,
  ): asserts row is StateRow {
    if (
      row === null ||
      (scope.kind === "assigned" &&
        row.distribution?.assigneeAdminUserId !== scope.adminUserId)
    )
      notFound();
    if (row.status !== InvitationStatus.ACTIVE)
      conflict("Invitation is archived.");
  }
}
