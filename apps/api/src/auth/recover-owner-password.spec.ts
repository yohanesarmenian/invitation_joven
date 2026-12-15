import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getDatabaseUrl } from "../database/database-url.js";
import { AdminRole, PrismaClient } from "../generated/prisma/client.js";
import { AdminPasswordService } from "./password.service.js";
import { recoverPrimaryOwnerPassword } from "./recover-owner-password.js";

const prisma = new PrismaClient({ adapter: new PrismaPg(getDatabaseUrl()) });
const passwordService = new AdminPasswordService();
const NEW_PASSWORD = "operator chosen temporary passphrase";

async function cleanAdminAuth() {
  await prisma.checkinRecord.deleteMany();
  await prisma.guestImportPreview.deleteMany();
  await prisma.adminActivityEvent.deleteMany();
  await prisma.guestImportBatch.deleteMany();
  await prisma.rSVP.updateMany({
    data: { submittedByAdminUserId: null },
    where: { submittedByAdminUserId: { not: null } },
  });
  await prisma.adminSession.deleteMany();
  await prisma.adminUser.deleteMany();
}

async function user(email: string, primary: boolean) {
  const created = await prisma.adminUser.create({
    data: {
      email,
      isPrimaryOwner: primary,
      passwordHash: await passwordService.hashPassword(
        "old owner password value",
      ),
      roles: [AdminRole.OWNER],
    },
  });
  await prisma.adminSession.create({
    data: {
      adminUserId: created.id,
      csrfTokenHash: `csrf-${email}`,
      expiresAt: new Date(Date.now() + 60_000),
      sessionTokenHash: `session-${email}`,
    },
  });
  return created;
}

beforeEach(cleanAdminAuth);
afterAll(async () => {
  await cleanAdminAuth();
  await prisma.$disconnect();
});

describe("recoverPrimaryOwnerPassword", () => {
  it("resets only the primary owner, forces a change, ends its sessions, and records evidence", async () => {
    const primary = await user("primary@example.com", true);
    const other = await user("other-owner@example.com", false);

    await expect(
      recoverPrimaryOwnerPassword({
        password: NEW_PASSWORD,
        passwordService,
        prisma,
      }),
    ).resolves.toEqual({ recovered: true });

    const after = await prisma.adminUser.findUniqueOrThrow({
      where: { id: primary.id },
    });
    expect(after.mustChangePassword).toBe(true);
    expect(after.accessVersion).toBeGreaterThan(primary.accessVersion);
    await expect(
      passwordService.verifyPassword(after.passwordHash, NEW_PASSWORD),
    ).resolves.toBe(true);
    await expect(
      prisma.adminSession.count({
        where: { adminUserId: primary.id, revokedAt: null },
      }),
    ).resolves.toBe(0);
    await expect(
      prisma.adminSession.count({
        where: { adminUserId: other.id, revokedAt: null },
      }),
    ).resolves.toBe(1);
    const events = await prisma.adminActivityEvent.findMany();
    expect(events).toEqual([
      expect.objectContaining({
        action: "OWNER_PASSWORD_RECOVERED",
        actorAdminUserId: primary.id,
        targetAdminUserId: primary.id,
      }),
    ]);
    expect(JSON.stringify(events)).not.toContain(NEW_PASSWORD);
  });

  it("refuses without a primary owner and rejects weak passwords before touching data", async () => {
    await user("not-primary@example.com", false);

    await expect(
      recoverPrimaryOwnerPassword({
        password: NEW_PASSWORD,
        passwordService,
        prisma,
      }),
    ).resolves.toEqual({ reason: "NO_PRIMARY_OWNER", recovered: false });
    await expect(
      recoverPrimaryOwnerPassword({
        password: "short",
        passwordService,
        prisma,
      }),
    ).rejects.toThrow();
    await expect(prisma.adminActivityEvent.count()).resolves.toBe(0);
  });
});
