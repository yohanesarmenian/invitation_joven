import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { AdminRole, AdminUserStatus } from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { invalidCredentials } from "./auth-errors.js";
import type {
  AdminChangePasswordCommand,
  AdminLoginCommand,
} from "./dto/admin-auth.dto.js";
import {
  LoginThrottleService,
  ADMIN_AUTH_CLOCK,
  type AdminAuthClock,
} from "./login-throttle.service.js";
import { AdminPasswordService } from "./password.service.js";
import { AdminSessionService } from "./admin-session.service.js";
import { AdminSessionTokenService } from "./session-token.service.js";

export type AdminAuthResult = {
  sessionToken: string;
  csrfToken: string;
  response: {
    user: {
      id: string;
      email: string;
      role: AdminRole;
      roles: AdminRole[];
      isPrimaryOwner: boolean;
      mustChangePassword: boolean;
    };
    session: {
      expiresAt: string;
      idleExpiresAt: string;
    };
    csrfToken: string;
  };
};

@Injectable()
export class AdminAuthService {
  private readonly logger = new Logger(AdminAuthService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AdminPasswordService)
    private readonly passwordService: AdminPasswordService,
    @Inject(AdminSessionTokenService)
    private readonly tokenService: AdminSessionTokenService,
    @Inject(LoginThrottleService)
    private readonly throttleService: LoginThrottleService,
    @Inject(AdminSessionService)
    private readonly sessionService: AdminSessionService,
    @Optional()
    @Inject(ADMIN_AUTH_CLOCK)
    private readonly currentTime: AdminAuthClock = () => new Date(),
  ) {}

  login(command: AdminLoginCommand, client?: string): Promise<AdminAuthResult> {
    return this.throttleService.withAttempt(
      command.email,
      () => this.verifyLogin(command, client),
      client,
    );
  }

  private async verifyLogin(
    command: AdminLoginCommand,
    client?: string,
  ): Promise<AdminAuthResult> {
    const user = await this.prisma.adminUser.findUnique({
      where: { email: command.email },
      select: {
        id: true,
        email: true,
        isPrimaryOwner: true,
        mustChangePassword: true,
        passwordHash: true,
        role: true,
        roles: true,
        status: true,
      },
    });
    const authenticatable = user?.status === AdminUserStatus.ACTIVE;
    const passwordMatches =
      user === null
        ? await this.passwordService.verifyAgainstDummy(command.password)
        : await this.passwordService.verifyPassword(
            user.passwordHash,
            command.password,
          );

    if (!authenticatable || !passwordMatches) {
      this.throttleService.recordFailure(command.email, client);
      invalidCredentials();
    }

    const now = this.currentTime();
    const expiresAt = new Date(
      now.getTime() + this.sessionService.getAbsoluteSessionMs(),
    );
    const tokens = this.tokenService.generateSessionTokens();

    await this.prisma.$transaction(async (tx) => {
      await tx.adminSession.create({
        data: {
          adminUserId: user.id,
          createdAt: now,
          csrfTokenHash: tokens.csrfTokenHash,
          expiresAt,
          sessionTokenHash: tokens.sessionTokenHash,
        },
      });
      await tx.adminUser.update({
        data: { lastLoginAt: now },
        where: { id: user.id },
      });
    });
    this.throttleService.recordSuccess(command.email, client);
    // Best effort: a failed cleanup must not fail the login or crash the process.
    this.sessionService.cleanupExpiredSessions().catch((error: unknown) => {
      this.logger.warn(
        `Expired session cleanup failed: ${error instanceof Error ? error.message : "unknown error"}`,
      );
    });

    return {
      csrfToken: tokens.csrfToken,
      sessionToken: tokens.sessionToken,
      response: {
        csrfToken: tokens.csrfToken,
        session: {
          expiresAt: expiresAt.toISOString(),
          idleExpiresAt: this.sessionService.idleExpiresAt(now).toISOString(),
        },
        user: {
          email: user.email,
          id: user.id,
          isPrimaryOwner: user.isPrimaryOwner,
          mustChangePassword: user.mustChangePassword,
          role: user.role,
          roles: user.roles,
        },
      },
    };
  }

  // Throttled like login: a hijacked session cannot brute-force the current password here.
  changePassword(
    user: { id: string; email: string },
    currentSessionId: string,
    command: AdminChangePasswordCommand,
    client?: string,
  ): Promise<void> {
    return this.throttleService.withAttempt(
      user.email,
      () =>
        this.verifyAndChangePassword(user, currentSessionId, command, client),
      client,
    );
  }

  private async verifyAndChangePassword(
    { id, email }: { id: string; email: string },
    currentSessionId: string,
    command: AdminChangePasswordCommand,
    client?: string,
  ): Promise<void> {
    const user = await this.prisma.adminUser.findUnique({
      where: { id },
      select: { passwordHash: true, status: true },
    });

    const passwordMatches =
      user === null
        ? await this.passwordService.verifyAgainstDummy(command.currentPassword)
        : await this.passwordService.verifyPassword(
            user.passwordHash,
            command.currentPassword,
          );

    if (user?.status !== AdminUserStatus.ACTIVE || !passwordMatches) {
      this.throttleService.recordFailure(email, client);
      invalidCredentials();
    }

    const passwordHash = await this.passwordService.hashPassword(
      command.newPassword,
    );

    await this.prisma.$transaction(async (tx) => {
      // Only the hash just verified: a reset, recovery or disable committed meanwhile wins.
      const { count } = await tx.adminUser.updateMany({
        data: { mustChangePassword: false, passwordHash },
        where: {
          id,
          passwordHash: user.passwordHash,
          status: AdminUserStatus.ACTIVE,
        },
      });
      if (count === 0) {
        invalidCredentials();
      }
      await this.sessionService.revokeSessionsForUser(
        id,
        { exceptSessionId: currentSessionId },
        tx,
      );
    });
    this.throttleService.recordSuccess(email, client);
  }
}
