import { Logger } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { AdminAuthService } from "./admin-auth.service.js";
import { LoginThrottleService } from "./login-throttle.service.js";

describe("AdminAuthService", () => {
  it("keeps a successful login when background session cleanup fails", async () => {
    const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
    const user = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-000000000001",
      email: "owner@example.com",
      mustChangePassword: false,
      passwordHash: "hash",
      role: "OWNER",
      status: "ACTIVE",
    };
    const tx = { adminSession: { create: vi.fn() }, adminUser: { update: vi.fn() } };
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
        cleanupExpiredSessions: vi.fn().mockRejectedValue(new Error("db down")),
      } as never,
    );

    const result = await service.login({ email: user.email, password: "x" });
    await new Promise((resolve) => setImmediate(resolve));

    expect(result.sessionToken).toBe("session");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("db down"));
    warn.mockRestore();
  });
});
