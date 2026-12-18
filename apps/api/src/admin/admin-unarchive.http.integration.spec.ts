import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AppModule } from "../app.module.js";
import { configureApp } from "../app.setup.js";
import { AdminSessionTokenService } from "../auth/session-token.service.js";
import { getDatabaseUrl } from "../database/database-url.js";
import {
  AdminRole,
  InvitationStatus,
  PrismaClient,
  RSVPStatus,
} from "../generated/prisma/client.js";
import { CredentialService } from "../security/credential.service.js";

const ADMIN_ORIGIN = "http://localhost:3001";
const CREDENTIAL_SECRET = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
const ARCHIVED_AT = new Date("2026-10-01T01:00:00.000Z");

const prisma = new PrismaClient({
  adapter: new PrismaPg(getDatabaseUrl()),
});
const tokenService = new AdminSessionTokenService();

async function cleanDatabase() {
  await prisma.adminActivityEvent.deleteMany();
  await prisma.guestMessage.deleteMany();
  await prisma.rSVP.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.adminSession.deleteMany();
  await prisma.adminUser.deleteMany();
}

async function createSession(role: AdminRole) {
  const user = await prisma.adminUser.create({
    data: {
      email: `${role.toLowerCase()}-${randomUUID()}@example.com`,
      passwordHash: "unused",
      roles: [role],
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
    headers: {
      cookie: `admin_session=${tokens.sessionToken}`,
      origin: ADMIN_ORIGIN,
      "x-csrf-token": tokens.csrfToken,
    },
    user,
  };
}

async function createInvitation(
  credentialService: CredentialService,
  status: InvitationStatus,
) {
  const id = randomUUID();
  const publicCredential = credentialService.deriveCredential({
    namespace: "invitation",
    stableId: id,
    version: 1,
  });
  const invitation = await prisma.invitation.create({
    data: {
      archivedAt: status === InvitationStatus.ARCHIVED ? ARCHIVED_AT : null,
      displayName: `Restore Household ${id}`,
      id,
      publicTokenHash: credentialService.hashCredential(publicCredential),
      publicTokenVersion: 1,
      status,
    },
  });

  return { invitation, publicCredential };
}

describe("POST /api/admin/invitations/:invitationId/unarchive", () => {
  let app: NestFastifyApplication;
  let credentialService: CredentialService;

  function inject(options: {
    headers?: Record<string, string>;
    method: "GET" | "POST";
    payload?: object;
    url: string;
  }) {
    return app.getHttpAdapter().getInstance().inject(options);
  }

  function unarchive(
    headers: Record<string, string>,
    invitationId: string,
    payload: object = {},
  ) {
    return inject({
      headers,
      method: "POST",
      payload,
      url: `/api/admin/invitations/${invitationId}/unarchive`,
    });
  }

  function restoredEvents(invitationId: string) {
    return prisma.adminActivityEvent.findMany({
      where: { action: "INVITATION_RESTORED", invitationId },
    });
  }

  beforeAll(async () => {
    process.env.ADMIN_ORIGIN = ADMIN_ORIGIN;
    process.env.CREDENTIAL_SECRET = CREDENTIAL_SECRET;
    process.env.NODE_ENV = "test";
    process.env.PUBLIC_INVITATION_BASE_URL = "http://localhost:3000";

    app = await NestFactory.create<NestFastifyApplication>(
      AppModule,
      new FastifyAdapter(),
      { bufferLogs: true },
    );
    configureApp(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    credentialService = app.get(CredentialService);
  });

  beforeEach(async () => {
    process.env.ADMIN_ORIGIN = ADMIN_ORIGIN;
    await cleanDatabase();
  });

  afterAll(async () => {
    await cleanDatabase();
    await app.close();
    await prisma.$disconnect();
  });

  it("restores an archived invitation once, keeps its history, and revives the old public link", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const { invitation, publicCredential } = await createInvitation(
      credentialService,
      InvitationStatus.ARCHIVED,
    );
    await prisma.rSVP.create({
      data: {
        invitationId: invitation.id,
        status: RSVPStatus.ACCEPTED,
        submittedAt: ARCHIVED_AT,
      },
    });
    await prisma.guestMessage.create({
      data: { invitationId: invitation.id, message: "history" },
    });
    const archivedPublic = await inject({
      method: "GET",
      url: `/api/public/invitations/${publicCredential}`,
    });

    const first = await unarchive(owner.headers, invitation.id);
    const afterFirst = await prisma.invitation.findUniqueOrThrow({
      where: { id: invitation.id },
    });
    const second = await unarchive(owner.headers, invitation.id);
    const afterSecond = await prisma.invitation.findUniqueOrThrow({
      where: { id: invitation.id },
    });
    const events = await restoredEvents(invitation.id);
    const publicInvitation = await inject({
      method: "GET",
      url: `/api/public/invitations/${publicCredential}`,
    });
    const detail = await inject({
      headers: { cookie: owner.headers.cookie },
      method: "GET",
      url: `/api/admin/invitations/${invitation.id}`,
    });

    expect(archivedPublic.statusCode).toBe(404);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({
      invitation: { id: invitation.id, status: "ACTIVE" },
    });
    expect(afterFirst.status).toBe(InvitationStatus.ACTIVE);
    expect(afterFirst.archivedAt).toBeNull();
    expect(afterFirst.publicTokenVersion).toBe(1);
    expect(afterFirst.updatedAt.getTime()).toBeGreaterThan(
      invitation.updatedAt.getTime(),
    );
    expect(second.statusCode).toBe(200);
    expect(second.json()).toEqual(first.json());
    expect(afterSecond.updatedAt).toEqual(afterFirst.updatedAt);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actorAdminUserId: owner.user.id,
      actorRole: AdminRole.OWNER,
    });
    expect(publicInvitation.statusCode).toBe(200);
    expect(detail.json().invitation).toMatchObject({
      archivedAt: null,
      messages: { hidden: 0, total: 1 },
      status: "ACTIVE",
    });
    expect(detail.json().invitation.rsvp).toMatchObject({ status: "ACCEPTED" });
  });

  it("returns an active invitation unchanged without recording activity", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const { invitation } = await createInvitation(
      credentialService,
      InvitationStatus.ACTIVE,
    );

    const response = await unarchive(owner.headers, invitation.id);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      invitation: { id: invitation.id, status: "ACTIVE" },
    });
    expect(
      await prisma.invitation.findUniqueOrThrow({
        where: { id: invitation.id },
      }),
    ).toEqual(invitation);
    expect(await prisma.adminActivityEvent.count()).toBe(0);
  });

  it("lets a restored invitation be archived again", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const { invitation } = await createInvitation(
      credentialService,
      InvitationStatus.ARCHIVED,
    );

    await unarchive(owner.headers, invitation.id);
    const archived = await inject({
      headers: owner.headers,
      method: "POST",
      payload: {},
      url: `/api/admin/invitations/${invitation.id}/archive`,
    });

    expect(archived.statusCode).toBe(200);
    expect(archived.json().invitation.status).toBe("ARCHIVED");
    expect(archived.json().invitation.archivedAt).not.toBe(
      ARCHIVED_AT.toISOString(),
    );
  });

  it("serializes concurrent restores into one activity row", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const { invitation } = await createInvitation(
      credentialService,
      InvitationStatus.ARCHIVED,
    );

    const responses = await Promise.all([
      unarchive(owner.headers, invitation.id),
      unarchive(owner.headers, invitation.id),
    ]);

    expect(responses.map((response) => response.statusCode)).toEqual([
      200, 200,
    ]);
    expect(await restoredEvents(invitation.id)).toHaveLength(1);
  });

  it("rejects bad input, missing invitations, non-OWNER roles, and missing CSRF without writing", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const manager = await createSession(AdminRole.INVITATION_MANAGER);
    const { invitation } = await createInvitation(
      credentialService,
      InvitationStatus.ARCHIVED,
    );

    const badId = await unarchive(owner.headers, "not-a-uuid");
    const badBody = await unarchive(owner.headers, invitation.id, {
      reason: "x",
    });
    const missing = await unarchive(owner.headers, randomUUID());
    const forbidden = await unarchive(manager.headers, invitation.id);
    const noCsrf = await unarchive(
      { cookie: owner.headers.cookie, origin: ADMIN_ORIGIN },
      invitation.id,
    );
    const noSession = await unarchive({ origin: ADMIN_ORIGIN }, invitation.id);

    expect(badId.statusCode).toBe(400);
    expect(badBody.statusCode).toBe(400);
    expect(missing.statusCode).toBe(404);
    expect(forbidden.statusCode).toBe(403);
    expect(noCsrf.statusCode).toBe(403);
    expect(noSession.statusCode).toBe(401);
    expect(
      await prisma.invitation.findUniqueOrThrow({
        where: { id: invitation.id },
      }),
    ).toEqual(invitation);
    expect(await prisma.adminActivityEvent.count()).toBe(0);
  });
});
