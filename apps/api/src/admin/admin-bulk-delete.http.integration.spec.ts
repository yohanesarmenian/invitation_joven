import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AppModule } from "../app.module.js";
import { configureApp } from "../app.setup.js";
import { AdminPasswordService } from "../auth/password.service.js";
import { AdminSessionTokenService } from "../auth/session-token.service.js";
import { getDatabaseUrl } from "../database/database-url.js";
import {
  AdminRole,
  InvitationStatus,
  PrismaClient,
  RSVPStatus,
} from "../generated/prisma/client.js";

const ADMIN_ORIGIN = "http://localhost:3001";
const PUBLIC_ORIGIN = "http://localhost:3000";
const CREDENTIAL_SECRET = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
const ARCHIVE = "/api/admin/invitations/bulk-archive";
const INVITATIONS = "/api/admin/invitations/bulk-delete";
const MESSAGES = "/api/admin/messages/bulk-delete";

const prisma = new PrismaClient({ adapter: new PrismaPg(getDatabaseUrl()) });
const passwordService = new AdminPasswordService();
const tokenService = new AdminSessionTokenService();

type Session = Awaited<ReturnType<typeof createSession>>;

async function cleanDatabase() {
  await prisma.adminActivityEvent.deleteMany();
  await prisma.rSVP.deleteMany();
  await prisma.guestMessage.deleteMany();
  await prisma.invitationEvent.deleteMany();
  await prisma.invitee.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.adminSession.deleteMany();
  await prisma.adminUser.deleteMany();
}

async function createSession(role: AdminRole) {
  const user = await prisma.adminUser.create({
    data: {
      email: `${role.toLowerCase()}-${randomUUID()}@example.com`,
      passwordHash: await passwordService.hashPassword("correct horse battery"),
      role,
    },
  });
  const tokens = tokenService.generateSessionTokens();
  await prisma.adminSession.create({
    data: {
      adminUserId: user.id,
      csrfTokenHash: tokens.csrfTokenHash,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      sessionTokenHash: tokens.sessionTokenHash,
    },
  });
  return {
    cookie: `admin_session=${tokens.sessionToken}`,
    csrfToken: tokens.csrfToken,
    user,
  };
}

/** An invitation with an invitee, an RSVP, and a wish, so a delete has related rows to remove. */
async function seedInvitation(status: InvitationStatus, displayName: string) {
  return prisma.invitation.create({
    data: {
      archivedAt: status === InvitationStatus.ARCHIVED ? new Date() : null,
      displayName,
      publicTokenHash: randomUUID(),
      status,
      guestMessages: { create: { message: `${displayName} wish` } },
      invitees: {
        create: { category: "ADULT", displayOrder: 0, fullName: "Guest" },
      },
      rsvp: {
        create: { status: RSVPStatus.ACCEPTED, submittedAt: new Date() },
      },
    },
  });
}

async function seedMessage(
  invitationId: string,
  message: string,
  isHidden = false,
) {
  return prisma.guestMessage.create({
    data: {
      authorName: `Author of ${message}`,
      invitationId,
      isHidden,
      message,
    },
  });
}

async function snapshot() {
  const [invitations, messages, rsvps, activity] = await Promise.all([
    prisma.invitation.findMany({
      orderBy: { id: "asc" },
      select: { id: true, status: true, archivedAt: true, updatedAt: true },
    }),
    prisma.guestMessage.findMany({
      orderBy: { id: "asc" },
      select: { id: true },
    }),
    prisma.rSVP.count(),
    prisma.adminActivityEvent.count(),
  ]);
  return { activity, invitations, messages, rsvps };
}

describe("OWNER bulk actions for invitations and Ucapan", () => {
  let app: NestFastifyApplication;

  const send = (
    session: Session,
    method: "POST" | "DELETE",
    url: string,
    payload?: unknown,
    headers: Record<string, string> = {},
  ) =>
    app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: {
          cookie: session.cookie,
          origin: ADMIN_ORIGIN,
          "x-csrf-token": session.csrfToken,
          ...headers,
        },
        method,
        payload: payload as object,
        url,
      });

  beforeAll(async () => {
    process.env.ADMIN_ORIGIN = ADMIN_ORIGIN;
    process.env.CREDENTIAL_SECRET = CREDENTIAL_SECRET;
    process.env.NODE_ENV = "test";
    process.env.PUBLIC_INVITATION_BASE_URL = PUBLIC_ORIGIN;
    app = await NestFactory.create<NestFastifyApplication>(
      AppModule,
      new FastifyAdapter(),
      { bufferLogs: true },
    );
    configureApp(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  beforeEach(async () => {
    process.env.ADMIN_ORIGIN = ADMIN_ORIGIN;
    process.env.NODE_ENV = "test";
    process.env.PUBLIC_INVITATION_BASE_URL = PUBLIC_ORIGIN;
    await cleanDatabase();
  });

  afterAll(async () => {
    await cleanDatabase();
    await app.close();
    await prisma.$disconnect();
  });

  it("rejects malformed, duplicate, empty, oversized, and foreign-key bodies with 400 and changes nothing", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const archived = await seedInvitation(InvitationStatus.ARCHIVED, "Kept");
    await seedMessage(archived.id, "kept message");
    const before = await snapshot();
    const tooMany = Array.from({ length: 101 }, () => randomUUID());
    const bodies: unknown[] = [
      undefined,
      [],
      {},
      { ids: [] },
      { ids: "not-an-array" },
      { ids: ["not-a-uuid"] },
      { ids: [1] },
      { ids: [archived.id, archived.id] },
      { ids: [archived.id, archived.id.toUpperCase()] },
      { ids: tooMany },
      { ids: [archived.id], extra: true },
    ];
    for (const url of [ARCHIVE, INVITATIONS, MESSAGES]) {
      for (const body of bodies) {
        const response = await send(owner, "POST", url, body);
        expect(response.statusCode, `${url} ${JSON.stringify(body)}`).toBe(400);
        expect(response.json()).toMatchObject({
          error: { code: "VALIDATION_ERROR" },
        });
      }
    }
    // A full page of 100 is accepted (here it 404s: the IDs do not exist).
    expect(
      (await send(owner, "POST", MESSAGES, { ids: tooMany.slice(1) }))
        .statusCode,
    ).toBe(404);
    expect(await snapshot()).toEqual(before);
  });

  it("is OWNER-only and keeps the Origin and CSRF guards", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const archived = await seedInvitation(InvitationStatus.ARCHIVED, "Guarded");
    const message = await seedMessage(archived.id, "guarded message");
    const before = await snapshot();
    const routes: [string, string[]][] = [
      [ARCHIVE, [archived.id]],
      [INVITATIONS, [archived.id]],
      [MESSAGES, [message.id]],
    ];
    for (const role of [
      AdminRole.INVITATION_MANAGER,
      AdminRole.CHECKIN_STAFF,
      AdminRole.GUEST_MANAGER,
    ]) {
      const session = await createSession(role);
      for (const [url, ids] of routes) {
        expect(
          (await send(session, "POST", url, { ids })).statusCode,
          `${role} ${url}`,
        ).toBe(403);
      }
      expect(
        (await send(session, "DELETE", `/api/admin/invitations/${archived.id}`))
          .statusCode,
        `${role} single delete`,
      ).toBe(403);
    }
    for (const [url, ids] of routes) {
      const forged: Record<string, string>[] = [
        { origin: "http://localhost:3001.evil.test" },
        { "x-csrf-token": "wrong" },
      ];
      for (const headers of forged) {
        const response = await send(owner, "POST", url, { ids }, headers);
        expect(response.statusCode).toBe(403);
        expect(response.json()).toMatchObject({
          error: { code: "CSRF_INVALID" },
        });
      }
      const noOrigin = await app
        .getHttpAdapter()
        .getInstance()
        .inject({
          headers: { cookie: owner.cookie, "x-csrf-token": owner.csrfToken },
          method: "POST",
          payload: { ids },
          url,
        });
      expect(noOrigin.statusCode).toBe(403);
    }
    expect(await snapshot()).toEqual(before);
  });

  it("archives only selected active invitations atomically, retaining guests, RSVPs and wishes", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const first = await seedInvitation(InvitationStatus.ACTIVE, "First");
    const second = await seedInvitation(InvitationStatus.ACTIVE, "Second");
    const other = await seedInvitation(InvitationStatus.ACTIVE, "Unselected");
    const old = await seedInvitation(InvitationStatus.ARCHIVED, "Archived");
    const before = await snapshot();
    const archive = (...ids: string[]) => send(owner, "POST", ARCHIVE, { ids });
    expect((await archive(first.id, old.id)).statusCode).toBe(409);
    expect((await archive(first.id, randomUUID())).statusCode).toBe(404);
    expect(await snapshot()).toEqual(before);
    const result = await archive(second.id, first.id);
    expect(result.statusCode).toBe(200);
    expect(result.json()).toEqual({ archivedCount: 2 });
    for (const item of [first, second]) {
      const row = await prisma.invitation.findUniqueOrThrow({
        where: { id: item.id },
      });
      expect(row.status).toBe("ARCHIVED");
      expect(row.archivedAt).toBeInstanceOf(Date);
      expect(row.updatedAt.getTime()).toBeGreaterThan(item.updatedAt.getTime());
    }
    for (const item of [old, other])
      expect(
        await prisma.invitation.findUnique({ where: { id: item.id } }),
      ).toEqual(item);
    expect(await prisma.invitee.count()).toBe(4);
    expect(await prisma.rSVP.count()).toBe(4);
    expect(await prisma.guestMessage.count()).toBe(4);
    expect((await archive(first.id, second.id)).statusCode).toBe(409);
    const activity = await prisma.adminActivityEvent.findMany();
    expect(
      activity
        .map((row) => [row.action, row.invitationId, row.actorAdminUserId])
        .sort(),
    ).toEqual(
      [first.id, second.id]
        .sort()
        .map((id) => ["INVITATION_ARCHIVED", id, owner.user.id]),
    );
  });

  it("deletes only archived invitations, all or nothing, with one activity row each", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const first = await seedInvitation(
      InvitationStatus.ARCHIVED,
      "First Archived",
    );
    const second = await seedInvitation(
      InvitationStatus.ARCHIVED,
      "Second Archived",
    );
    const untouched = await seedInvitation(
      InvitationStatus.ARCHIVED,
      "Not Selected",
    );
    const active = await seedInvitation(
      InvitationStatus.ACTIVE,
      "Still Active",
    );
    const before = await snapshot();

    const mixed = await send(owner, "POST", INVITATIONS, {
      ids: [first.id, active.id],
    });
    expect(mixed.statusCode).toBe(409);
    expect(mixed.json()).toMatchObject({ error: { code: "CONFLICT" } });
    const missing = await send(owner, "POST", INVITATIONS, {
      ids: [first.id, randomUUID()],
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
    expect(await snapshot()).toEqual(before);

    const ok = await send(owner, "POST", INVITATIONS, {
      ids: [second.id.toUpperCase(), first.id],
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toEqual({ deletedCount: 2 });
    const remaining = await prisma.invitation.findMany({
      select: { id: true },
    });
    expect(remaining.map((row) => row.id).sort()).toEqual(
      [untouched.id, active.id].sort(),
    );
    // Related rows went with them; the others kept theirs.
    expect(await prisma.guestMessage.count()).toBe(2);
    expect(await prisma.rSVP.count()).toBe(2);
    const activity = await prisma.adminActivityEvent.findMany();
    expect(
      activity
        .map((row) => [row.action, row.invitationId, row.actorAdminUserId])
        .sort(),
    ).toEqual(
      [
        ["INVITATION_DELETED", first.id, owner.user.id],
        ["INVITATION_DELETED", second.id, owner.user.id],
      ].sort(),
    );

    // A repeat finds nothing to delete.
    expect(
      (await send(owner, "POST", INVITATIONS, { ids: [first.id] })).statusCode,
    ).toBe(404);
    // Single delete still takes any status.
    expect(
      (await send(owner, "DELETE", `/api/admin/invitations/${active.id}`))
        .statusCode,
    ).toBe(204);
    expect(await prisma.invitation.count({ where: { id: active.id } })).toBe(0);
  });

  it.each([
    [INVITATIONS, InvitationStatus.ARCHIVED],
    [ARCHIVE, InvitationStatus.ACTIVE],
  ] as const)(
    "rolls the whole batch back when one row is locked by another transaction for %s",
    async (url, status) => {
      const owner = await createSession(AdminRole.OWNER);
      const first = await seedInvitation(status, "Lock First");
      const second = await seedInvitation(status, "Lock Second");
      const before = await snapshot();
      const holder = new Client({ connectionString: getDatabaseUrl() });
      await holder.connect();
      try {
        await holder.query("BEGIN");
        await holder.query(
          "SELECT id FROM invitations WHERE id = $1 FOR UPDATE",
          [second.id],
        );
        const busy = await send(owner, "POST", url, {
          ids: [first.id, second.id],
        });
        expect(busy.statusCode).toBe(409);
        expect(busy.json()).toMatchObject({ error: { code: "CONFLICT" } });
        expect(await snapshot()).toEqual(before);
      } finally {
        await holder.query("ROLLBACK");
        await holder.end();
      }
      expect(
        (await send(owner, "POST", url, { ids: [first.id, second.id] }))
          .statusCode,
      ).toBe(200);
    },
  );

  it("deletes visible and hidden Ucapan in one batch and records only the count", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const invitation = await seedInvitation(
      InvitationStatus.ACTIVE,
      "Message Family",
    );
    const visible = await seedMessage(invitation.id, "SECRET-VISIBLE");
    const hidden = await seedMessage(invitation.id, "SECRET-HIDDEN", true);
    const kept = await seedMessage(invitation.id, "KEPT-MESSAGE");
    const before = await snapshot();

    const missing = await send(owner, "POST", MESSAGES, {
      ids: [visible.id, randomUUID()],
    });
    expect(missing.statusCode).toBe(404);
    expect(await snapshot()).toEqual(before);

    const ok = await send(owner, "POST", MESSAGES, {
      ids: [visible.id, hidden.id],
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toEqual({ deletedCount: 2 });
    const left = await prisma.guestMessage.findMany({ select: { id: true } });
    expect(left.map((row) => row.id).sort()).toEqual(
      before.messages
        .map((row) => row.id)
        .filter((id) => id !== visible.id && id !== hidden.id)
        .sort(),
    );
    expect(left.map((row) => row.id)).toContain(kept.id);
    const activity = await prisma.adminActivityEvent.findMany();
    expect(activity).toHaveLength(1);
    expect(activity[0]).toMatchObject({
      action: "GUEST_MESSAGES_DELETED",
      actorAdminUserId: owner.user.id,
      changedFields: [],
      deletedCount: 2,
      importBatchId: null,
      invitationId: null,
    });

    const feed = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie: owner.cookie },
        method: "GET",
        url: "/api/admin/activity",
      });
    expect(feed.statusCode).toBe(200);
    expect(feed.json().items[0]).toMatchObject({
      action: "GUEST_MESSAGES_DELETED",
      deletedCount: 2,
      importBatch: null,
      invitationId: null,
    });
    for (const secret of [
      "SECRET-VISIBLE",
      "SECRET-HIDDEN",
      "Author of",
      visible.id,
      hidden.id,
    ]) {
      expect(feed.body).not.toContain(secret);
    }
  });

  it("rolls bulk actions back when the activity insert fails", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const archived = await seedInvitation(
      InvitationStatus.ARCHIVED,
      "Audit Archived",
    );
    const message = await seedMessage(archived.id, "audit message");
    const active = await seedInvitation(
      InvitationStatus.ACTIVE,
      "Audit active",
    );
    await prisma.$executeRawUnsafe(
      "CREATE FUNCTION test_reject_bulk_activity() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'activity rejected'; END $$",
    );
    await prisma.$executeRawUnsafe(
      "CREATE TRIGGER test_reject_bulk_activity BEFORE INSERT ON admin_activity_events FOR EACH ROW EXECUTE FUNCTION test_reject_bulk_activity()",
    );
    try {
      const before = await snapshot();
      expect(
        (await send(owner, "POST", ARCHIVE, { ids: [active.id] })).statusCode,
      ).toBe(500);
      expect(
        (await send(owner, "POST", MESSAGES, { ids: [message.id] })).statusCode,
      ).toBe(500);
      expect(
        (await send(owner, "POST", INVITATIONS, { ids: [archived.id] }))
          .statusCode,
      ).toBe(500);
      expect(await snapshot()).toEqual(before);
    } finally {
      await prisma.$executeRawUnsafe(
        "DROP TRIGGER test_reject_bulk_activity ON admin_activity_events",
      );
      await prisma.$executeRawUnsafe(
        "DROP FUNCTION test_reject_bulk_activity()",
      );
    }
  });

  it("refuses an activity row whose target does not match its action", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const base = {
      actorAdminUserId: owner.user.id,
      actorRole: AdminRole.OWNER,
    };
    for (const data of [
      { ...base, action: "GUEST_MESSAGES_DELETED" as const },
      { ...base, action: "GUEST_MESSAGES_DELETED" as const, deletedCount: 0 },
      {
        ...base,
        action: "GUEST_MESSAGES_DELETED" as const,
        deletedCount: 1,
        invitationId: randomUUID(),
      },
      {
        ...base,
        action: "INVITATION_DELETED" as const,
        deletedCount: 1,
        invitationId: randomUUID(),
      },
    ]) {
      await expect(
        prisma.adminActivityEvent.create({ data }),
      ).rejects.toThrow();
    }
  });
});
