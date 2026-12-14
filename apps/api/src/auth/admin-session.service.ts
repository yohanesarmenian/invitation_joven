import { Inject, Injectable, Optional } from "@nestjs/common";
import type { AdminRole, AdminUserStatus } from "../generated/prisma/client.js";
import { AdminRole as AdminRoleEnum, AdminUserStatus as AdminUserStatusEnum } from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { csrfInvalid, forbidden, unauthenticated } from "./auth-errors.js";
import { AdminCookieService } from "./cookie.service.js";
import { ADMIN_AUTH_CLOCK, type AdminAuthClock } from "./login-throttle.service.js";
import { AdminSessionTokenService } from "./session-token.service.js";

const ABSOLUTE_SESSION_MS = 12 * 60 * 60 * 1000;
const IDLE_TIMEOUT_MS = 60 * 60 * 1000;
const CLEANUP_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export type AuthenticatedAdminContext = {
  rawSessionTokenBytes: Buffer;
  csrfToken: string;
  user: {
    id: string;
    email: string;
    role: AdminRole;
    status: AdminUserStatus;
    mustChangePassword: boolean;
  };
  session: {
    id: string;
    csrfTokenHash: string | null;
    expiresAt: Date;
    idleExpiresAt: Date;
  };
};

@Injectable()
export class AdminSessionService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AdminCookieService) private readonly cookieService: AdminCookieService,
    @Inject(AdminSessionTokenService)
    private readonly tokenService: AdminSessionTokenService,
    @Optional()
    @Inject(ADMIN_AUTH_CLOCK)
    private readonly currentTime: AdminAuthClock = () => new Date(),
  ) {}

  getAbsoluteSessionMs(): number {
    return ABSOLUTE_SESSION_MS;
  }

  async authenticate(cookieHeader: string | string[] | undefined): Promise<AuthenticatedAdminContext> {
    const sessionToken = this.cookieService.parseSessionCookie(cookieHeader);

    if (sessionToken === null) {
      unauthenticated();
    }

    const rawSessionTokenBytes = this.tokenService.parseSessionToken(sessionToken);

    if (rawSessionTokenBytes === null) {
      unauthenticated();
    }

    const sessionTokenHash =
      this.tokenService.hashSessionTokenBytes(rawSessionTokenBytes);
    const session = await this.prisma.adminSession.findUnique({
      where: { sessionTokenHash },
      select: {
        id: true,
        csrfTokenHash: true,
        createdAt: true,
        expiresAt: true,
        lastSeenAt: true,
        revokedAt: true,
        adminUser: {
          select: {
            id: true,
            email: true,
            mustChangePassword: true,
            role: true,
            status: true,
          },
        },
      },
    });

    if (session === null) {
      unauthenticated();
    }

    const now = this.currentTime();
    const effectiveActivity = session.lastSeenAt ?? session.createdAt;

    if (
      session.adminUser.status !== AdminUserStatusEnum.ACTIVE ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() <= now.getTime() ||
      now.getTime() - effectiveActivity.getTime() >= IDLE_TIMEOUT_MS
    ) {
      unauthenticated();
    }

    // Reads never count as activity: SSR, prefetch and polling must not keep an unattended tab alive.
    return {
      rawSessionTokenBytes,
      csrfToken: this.tokenService.deriveCsrfToken(rawSessionTokenBytes),
      user: session.adminUser,
      session: {
        id: session.id,
        csrfTokenHash: session.csrfTokenHash,
        expiresAt: session.expiresAt,
        idleExpiresAt: this.idleExpiresAt(effectiveActivity),
      },
    };
  }

  idleExpiresAt(lastActivity: Date): Date {
    return new Date(lastActivity.getTime() + IDLE_TIMEOUT_MS);
  }

  /**
   * Records genuine user activity for an already authenticated session. The
   * write re-checks every validity condition so a session revoked, expired,
   * idled out or disabled after `authenticate` can never be revived.
   */
  async recordActivity(context: AuthenticatedAdminContext): Promise<void> {
    const now = this.currentTime();
    const idleCutoff = new Date(now.getTime() - IDLE_TIMEOUT_MS);
    const { count } = await this.prisma.adminSession.updateMany({
      data: { lastSeenAt: now },
      where: {
        id: context.session.id,
        revokedAt: null,
        expiresAt: { gt: now },
        adminUser: { is: { status: AdminUserStatusEnum.ACTIVE } },
        OR: [
          { lastSeenAt: { gt: idleCutoff } },
          { lastSeenAt: null, createdAt: { gt: idleCutoff } },
        ],
      },
    });

    if (count === 0) {
      unauthenticated();
    }

    context.session.idleExpiresAt = this.idleExpiresAt(now);
  }

  assertOwner(context: AuthenticatedAdminContext): void {
    this.assertRoles(context, [AdminRoleEnum.OWNER]);
  }

  assertRoles(
    context: AuthenticatedAdminContext,
    allowedRoles: readonly AdminRole[],
  ): void {
    if (!allowedRoles.includes(context.user.role)) {
      forbidden();
    }
  }

  assertCsrf(context: AuthenticatedAdminContext, csrfToken: string | undefined): void {
    if (
      typeof csrfToken !== "string" ||
      !this.tokenService.csrfTokenHashMatches(
        context.session.csrfTokenHash,
        csrfToken,
      )
    ) {
      csrfInvalid();
    }
  }

  async revokeCurrentSession(sessionId: string): Promise<void> {
    await this.prisma.adminSession.updateMany({
      data: { revokedAt: this.currentTime() },
      where: {
        id: sessionId,
        revokedAt: null,
      },
    });
  }

  // Unawaited so callers can run it in one $transaction with the account change.
  revokeSessionsForUser(
    adminUserId: string,
    options: { exceptSessionId?: string } = {},
  ) {
    return this.prisma.adminSession.updateMany({
      data: { revokedAt: this.currentTime() },
      where: {
        adminUserId,
        id:
          options.exceptSessionId === undefined
            ? undefined
            : { not: options.exceptSessionId },
        revokedAt: null,
      },
    });
  }

  async cleanupExpiredSessions(): Promise<void> {
    const cutoff = new Date(this.currentTime().getTime() - CLEANUP_RETENTION_MS);

    await this.prisma.adminSession.deleteMany({
      where: {
        OR: [
          { expiresAt: { lt: cutoff } },
          { revokedAt: { lt: cutoff } },
        ],
      },
    });
  }
}
