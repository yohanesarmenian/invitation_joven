import { Logger } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { AdminAuthService } from "./admin-auth.service.js";
import { LoginThrottleService } from "./login-throttle.service.js";

describe("AdminAuthService", () => {
  it("keeps a successful login when background session cleanup fails", async () => {
    const warn = vi
      .spyOn(Logger.prototype, "warn")
      .mockImplementation(() => {});
    const user = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-000000000001",
      email: "owner@example.com",
      mustChangePassword: false,
      passwordHash: "hash",
      role: "OWNER",
      status: "ACTIVE",
    };
    const tx = {
      adminSession: { create: vi.fn() },
      adminUser: { update: vi.fn() },
    };
    const service = new AdminAuthService(
      {
        adminUser: { findUnique: vi.fn().mockResolvedValue(user) },
        $transaction: (run: (t: typeof tx) => Promise<void>) => run(tx),
      } as never,
      { verifyPassword: vi.fn().mockResolvedValue(true) } as never,
      {
        generateSessionTokens: () => ({
          csrfToken: "csrf",
          csrfTokenHash: "csrf-hash",
          sessionToken: "session",
          sessionTokenHash: "session-hash",
        }),
      } as never,
      new LoginThrottleService(),
      {
        getAbsoluteSessionMs: () => 60_000,
        idleExpiresAt: (from: Date) => new Date(from.getTime() + 60_000),
        cleanupExpiredSessions: vi.fn().mockRejectedValue(new Error("db down")),
      } as never,
    );

    const result = await service.login({ email: user.email, password: "x" });
    await new Promise((resolve) => setImmediate(resolve));

    expect(result.sessionToken).toBe("session");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("db down"));
    warn.mockRestore();
  });

  function passwordChangeService(updatedCount: number) {
    const tx = {
      adminUser: {
        updateMany: vi.fn().mockResolvedValue({ count: updatedCount }),
      },
    };
    const revokeSessionsForUser = vi.fn().mockResolvedValue({ count: 1 });
    const service = new AdminAuthService(
      {
        adminUser: {
          findUnique: vi
            .fn()
            .mockResolvedValue({ passwordHash: "hash", status: "ACTIVE" }),
        },
        $transaction: (run: (client: typeof tx) => Promise<unknown>) => run(tx),
      } as never,
      {
        hashPassword: vi.fn().mockResolvedValue("new-hash"),
        verifyPassword: vi.fn().mockResolvedValue(true),
      } as never,
      {} as never,
      new LoginThrottleService(),
      { revokeSessionsForUser } as never,
    );
    const change = () =>
      service.changePassword(
        { email: "a@example.test", id: "aaaaaaaa-aaaa-4aaa-8aaa-000000000001" },
        "current-session",
        { currentPassword: "old", newPassword: "new" } as never,
      );
    return { change, revokeSessionsForUser, tx };
  }

  it("writes only over the verified hash and revokes other sessions in the same transaction", async () => {
    const { change, revokeSessionsForUser, tx } = passwordChangeService(1);

    await change();

    expect(tx.adminUser.updateMany).toHaveBeenCalledWith({
      data: { mustChangePassword: false, passwordHash: "new-hash" },
      where: {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-000000000001",
        passwordHash: "hash",
        status: "ACTIVE",
      },
    });
    expect(revokeSessionsForUser).toHaveBeenCalledWith(
      "aaaaaaaa-aaaa-4aaa-8aaa-000000000001",
      { exceptSessionId: "current-session" },
      tx,
    );
  });

  it("loses to a reset, recovery or disable committed during the change", async () => {
    const { change, revokeSessionsForUser } = passwordChangeService(0);

    await expect(change()).rejects.toMatchObject({ status: 401 });
    expect(revokeSessionsForUser).not.toHaveBeenCalled();
  });
});
