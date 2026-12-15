import { randomBytes } from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  AdminRole,
  AdminUserStatus,
  Prisma,
} from "../generated/prisma/client.js";
import { recordAdminActivity } from "../admin/admin-activity.js";
import {
  buildAdminPageMetadata,
  parseAdminPagination,
} from "../common/admin-query.js";
import { PrismaService } from "../database/prisma.service.js";
import {
  conflict,
  forbidden,
  notFound,
  reauthFailed,
  staffStale,
  validationError,
} from "./auth-errors.js";
import { AdminPasswordService } from "./password.service.js";
import {
  AdminSessionService,
  type AuthenticatedAdminContext,
} from "./admin-session.service.js";
import { LoginThrottleService } from "./login-throttle.service.js";
import { STAFF_ACCESS_LOCK_ID } from "./staff-access-lock.js";
import {
  ASSIGNABLE_STAFF_ROLES,
  type AdminStaffDto,
  type AdminStaffListItemDto,
  type AdminStaffListResponseDto,
  type CreateAdminStaffCommand,
  type ResetAdminStaffPasswordCommand,
  type UpdateAdminStaffRolesCommand,
  type UpdateAdminStaffStatusCommand,
} from "./dto/admin-staff.dto.js";
import {
  decideAccessChange,
  type AccessChange,
  type AccessDecision,
  type AccessDenial,
} from "./staff-access-policy.js";

const UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const STAFF_LIST_QUERY_FIELDS = new Set(["page", "pageSize", "status", "role"]);
const ROLE_VALUES = new Set<string>(Object.values(AdminRole));

type Actor = AuthenticatedAdminContext["user"];

const staffSelect = {
  accessVersion: true,
  email: true,
  id: true,
  isPrimaryOwner: true,
  mustChangePassword: true,
  roles: true,
  status: true,
} satisfies Prisma.AdminUserSelect;
type StaffRecord = Prisma.AdminUserGetPayload<{ select: typeof staffSelect }>;

@Injectable()
export class AdminStaffService {
  private readonly logger = new Logger(AdminStaffService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AdminPasswordService)
    private readonly passwordService: AdminPasswordService,
    @Inject(AdminSessionService)
    private readonly sessionService: AdminSessionService,
    @Inject(LoginThrottleService)
    private readonly throttleService: LoginThrottleService,
  ) {}

  async listStaff(
    query: Record<string, unknown>,
  ): Promise<AdminStaffListResponseDto> {
    if (Object.keys(query).some((key) => !STAFF_LIST_QUERY_FIELDS.has(key))) {
      validationError();
    }
    const page = parseAdminPagination(query);
    const where = {
      roles: this.parseRoleFilter(query.role),
      status: this.parseStatusFilter(query.status),
    } satisfies Prisma.AdminUserWhereInput;
    const [totalItems, staff] = await this.prisma.$transaction([
      this.prisma.adminUser.count({ where }),
      this.prisma.adminUser.findMany({
        orderBy: [
          { isPrimaryOwner: "desc" },
          { createdAt: "desc" },
          { id: "asc" },
        ],
        select: { ...staffSelect, createdAt: true, lastLoginAt: true },
        skip: page.skip,
        take: page.pageSize,
        where,
      }),
    ]);

    return {
      assignableRoles: [...ASSIGNABLE_STAFF_ROLES],
      items: staff.map((item): AdminStaffListItemDto => ({
        ...this.mapStaff(item),
        createdAt: item.createdAt.toISOString(),
        lastLoginAt: item.lastLoginAt?.toISOString() ?? null,
      })),
      page: buildAdminPageMetadata(page, totalItems),
    };
  }

  async createStaff(
    actor: Actor,
    command: CreateAdminStaffCommand,
  ): Promise<{ staff: AdminStaffDto; temporaryPassword: string }> {
    // Owners are made by promotion only, and only from roles on offer.
    if (
      command.roles.some(
        (role) =>
          !(ASSIGNABLE_STAFF_ROLES as readonly AdminRole[]).includes(role),
      )
    ) {
      validationError();
    }
    const temporaryPassword = this.generateTemporaryPassword();
    const passwordHash =
      await this.passwordService.hashPassword(temporaryPassword);

    try {
      const staff = await this.prisma.$transaction(async (tx) => {
        await this.lockAndCheckActor(tx, actor);
        const created = await tx.adminUser.create({
          data: {
            email: command.email,
            mustChangePassword: true,
            passwordHash,
            roles: command.roles,
            status: AdminUserStatus.ACTIVE,
          },
          select: staffSelect,
        });
        await recordAdminActivity(tx, this.activityActor(actor), {
          action: "STAFF_CREATED",
          newRoles: created.roles,
          targetAdminUserId: created.id,
        });
        return created;
      });

      return { staff: this.mapStaff(staff), temporaryPassword };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        conflict("Staff email already exists");
      }

      throw error;
    }
  }

  async updateStaffStatus(
    actor: Actor,
    staffId: string,
    command: UpdateAdminStaffStatusCommand,
    client?: string,
  ): Promise<AdminStaffDto> {
    const { staff } = await this.changeAccess(
      actor,
      staffId,
      command,
      { kind: "status", status: command.status },
      client,
    );
    return staff;
  }

  async updateStaffRoles(
    actor: Actor,
    staffId: string,
    command: UpdateAdminStaffRolesCommand,
    client?: string,
  ): Promise<AdminStaffDto> {
    const { staff } = await this.changeAccess(
      actor,
      staffId,
      command,
      { kind: "roles", roles: command.roles },
      client,
    );
    return staff;
  }

  async resetStaffPassword(
    actor: Actor,
    staffId: string,
    command: ResetAdminStaffPasswordCommand,
    client?: string,
  ): Promise<{ staff: AdminStaffDto; temporaryPassword: string }> {
    const temporaryPassword = this.generateTemporaryPassword();
    const passwordHash =
      await this.passwordService.hashPassword(temporaryPassword);
    const { staff } = await this.changeAccess(
      actor,
      staffId,
      command,
      { kind: "resetPassword" },
      client,
      passwordHash,
    );
    return { staff, temporaryPassword };
  }

  /**
   * Decides on a fresh read, verifies the actor's password outside the lock, then re-reads both
   * accounts under the lock and re-decides: a concurrent change makes the request stale, never partial.
   */
  private async changeAccess(
    actor: Actor,
    staffId: string,
    command: {
      expectedAccessVersion: number;
      confirmationPassword: string | null;
    },
    change: AccessChange,
    client: string | undefined,
    newPasswordHash?: string,
  ): Promise<{ staff: AdminStaffDto }> {
    if (!UUID_PATTERN.test(staffId)) {
      validationError();
    }
    const preview = await this.prisma.adminUser.findUnique({
      select: staffSelect,
      where: { id: staffId },
    });
    if (preview === null) {
      notFound();
    }
    const previewDecision = this.decide(actor, preview, change);
    const confirmed = previewDecision.needsConfirmation;
    if (confirmed) {
      await this.confirmActorPassword(
        actor,
        command.confirmationPassword,
        change,
        staffId,
        client,
      );
    }

    const staff = await this.prisma.$transaction(async (tx) => {
      await this.lockAndCheckActor(tx, actor);
      const target = await tx.adminUser.findUnique({
        select: staffSelect,
        where: { id: staffId },
      });
      if (target === null) {
        notFound();
      }
      if (target.accessVersion !== command.expectedAccessVersion) {
        staffStale();
      }
      const decision = this.decide(actor, target, change);
      if (decision.needsConfirmation && !confirmed) {
        staffStale();
      }
      if (decision.action === null) {
        return target;
      }

      const updated = await tx.adminUser.update({
        data:
          change.kind === "roles"
            ? { roles: change.roles }
            : change.kind === "status"
              ? { status: change.status }
              : { mustChangePassword: true, passwordHash: newPasswordHash },
        select: staffSelect,
        where: { id: target.id },
      });
      if (decision.revokeSessions) {
        await this.sessionService.revokeSessionsForUser(target.id, {}, tx);
      }
      await recordAdminActivity(tx, this.activityActor(actor), {
        action: decision.action,
        targetAdminUserId: target.id,
        ...(change.kind === "roles"
          ? { newRoles: updated.roles, previousRoles: target.roles }
          : {}),
      });
      return updated;
    });

    return { staff: this.mapStaff(staff) };
  }

  private decide(
    actor: Actor,
    target: StaffRecord,
    change: AccessChange,
  ): Extract<AccessDecision, { allowed: true }> {
    const decision = decideAccessChange(
      actor,
      target,
      change,
      ASSIGNABLE_STAFF_ROLES,
    );
    if (!decision.allowed) {
      this.deny(decision.denial, change, actor.id, target.id);
    }
    return decision;
  }

  private deny(
    denial: AccessDenial | "REAUTH_FAILED",
    change: AccessChange,
    actorId: string,
    targetId: string,
  ): never {
    // Protected server log: opaque ids and the rule only, never emails or passwords.
    this.logger.warn(
      `Staff access change rejected: op=${change.kind} reason=${denial} actor=${actorId} target=${targetId}`,
    );
    switch (denial) {
      case "REAUTH_FAILED":
        return reauthFailed();
      case "ROLE_NOT_ASSIGNABLE":
        return validationError();
      case "PROMOTION_INELIGIBLE":
        return conflict(
          "Only an active account that has changed its initial password can become an owner",
        );
      default:
        return forbidden();
    }
  }

  // Counts toward the login throttle: a hijacked session cannot brute-force the owner's password here.
  private async confirmActorPassword(
    actor: Actor,
    password: string | null,
    change: AccessChange,
    targetId: string,
    client: string | undefined,
  ): Promise<void> {
    if (password === null) {
      validationError();
    }
    await this.throttleService.withAttempt(
      actor.email,
      async () => {
        const record = await this.prisma.adminUser.findUnique({
          select: { passwordHash: true },
          where: { id: actor.id },
        });
        const matches =
          record !== null &&
          (await this.passwordService.verifyPassword(
            record.passwordHash,
            password,
          ));
        if (!matches) {
          this.throttleService.recordFailure(actor.email, client);
          this.deny("REAUTH_FAILED", change, actor.id, targetId);
        }
      },
      client,
    );
  }

  /** The actor's own access may have changed since the guard read it. */
  private async lockAndCheckActor(
    tx: Prisma.TransactionClient,
    actor: Actor,
  ): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${STAFF_ACCESS_LOCK_ID})`;
    const current = await tx.adminUser.findUnique({
      select: {
        isPrimaryOwner: true,
        mustChangePassword: true,
        roles: true,
        status: true,
      },
      where: { id: actor.id },
    });
    if (
      current === null ||
      current.status !== AdminUserStatus.ACTIVE ||
      current.mustChangePassword ||
      !current.roles.includes(AdminRole.OWNER) ||
      current.isPrimaryOwner !== actor.isPrimaryOwner
    ) {
      forbidden();
    }
  }

  private activityActor(actor: Actor) {
    return { id: actor.id, role: actor.legacyRole };
  }

  private generateTemporaryPassword(): string {
    return randomBytes(24).toString("base64url");
  }

  private mapStaff(staff: StaffRecord): AdminStaffDto {
    return {
      accessVersion: staff.accessVersion,
      email: staff.email,
      id: staff.id,
      isPrimaryOwner: staff.isPrimaryOwner,
      mustChangePassword: staff.mustChangePassword,
      roles: staff.roles,
      status: staff.status,
    };
  }

  private parseRoleFilter(value: unknown): { has: AdminRole } | undefined {
    if (value === undefined || value === "") {
      return undefined;
    }
    if (typeof value !== "string" || !ROLE_VALUES.has(value)) {
      validationError();
    }
    return { has: value as AdminRole };
  }

  private parseStatusFilter(value: unknown): AdminUserStatus | undefined {
    if (value === undefined || value === null || value === "") {
      return undefined;
    }

    if (
      Array.isArray(value) ||
      (value !== AdminUserStatus.ACTIVE && value !== AdminUserStatus.DISABLED)
    ) {
      validationError();
    }

    return value;
  }
}
