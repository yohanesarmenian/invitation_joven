import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../app.module.js";
import { configureApp } from "../app.setup.js";
import { AdminPasswordService } from "../auth/password.service.js";
import { AdminSessionTokenService } from "../auth/session-token.service.js";
import { getDatabaseUrl } from "../database/database-url.js";
import {
  AdminRole,
  InvitationStatus,
  PrismaClient,
} from "../generated/prisma/client.js";
import { CredentialService } from "../security/credential.service.js";

// A guest opening an invitation is not an admin edit, so it must not make an
// admin's pending save (single edit or bulk template assignment) look stale.

const ADMIN_ORIGIN = "http://localhost:3001";
const CREDENTIAL_SECRET = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";

const prisma = new PrismaClient({
  adapter: new PrismaPg(getDatabaseUrl()),
});

describe("guest opens and admin edit-conflict tokens", () => {
  let app: NestFastifyApplication;
  let credentialService: CredentialService;
  let owner: Record<string, string>;
  let ownerId: string;
  const invitationIds: string[] = [];
  const templateIds: string[] = [];

  function inject(
    method: "GET" | "PATCH" | "POST",
    url: string,
    headers: Record<string, string>,
    payload?: object,
  ) {
    return app
      .getHttpAdapter()
      .getInstance()
      .inject({ headers, method, payload, url });
  }

  async function createInvitation() {
    const id = randomUUID();
    const credential = credentialService.deriveCredential({
      namespace: "invitation",
      stableId: id,
      version: 1,
    });
    await prisma.invitation.create({
      data: {
        displayName: `Open Conflict ${id}`,
        id,
        publicTokenHash: credentialService.hashCredential(credential),
        publicTokenVersion: 1,
        status: InvitationStatus.ACTIVE,
      },
    });
    invitationIds.push(id);
    return { credential, id };
  }

  // What the admin UI holds after reading a row: its conflict token.
  async function adminToken(id: string): Promise<string> {
    const detail = await inject("GET", `/api/admin/invitations/${id}`, {
      cookie: owner.cookie!,
    });
    expect(detail.statusCode, detail.body).toBe(200);
    return detail.json().invitation.updatedAt;
  }

  async function guestOpen(credential: string) {
    const response = await inject(
      "GET",
      `/api/public/invitations/${credential}`,
      { "x-invitation-open": "1" },
    );
    expect(response.statusCode, response.body).toBe(200);
  }

  function editName(id: string, expectedUpdatedAt: string, name: string) {
    return inject("PATCH", `/api/admin/invitations/${id}`, owner, {
      displayName: name,
      expectedUpdatedAt,
    });
  }

  function assignTemplate(
    selection: { id: string; expectedUpdatedAt: string }[],
    messageTemplateId: string,
  ) {
    return inject("POST", "/api/admin/invitations/message-template", owner, {
      invitations: selection,
      messageTemplateId,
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

    const user = await prisma.adminUser.create({
      data: {
        email: `open-conflict-${randomUUID()}@example.com`,
        passwordHash: await new AdminPasswordService().hashPassword(
          "synthetic password",
        ),
        role: AdminRole.OWNER,
      },
    });
    ownerId = user.id;
    const tokens = new AdminSessionTokenService().generateSessionTokens();
    await prisma.adminSession.create({
      data: {
        adminUserId: user.id,
        csrfTokenHash: tokens.csrfTokenHash,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        sessionTokenHash: tokens.sessionTokenHash,
      },
    });
    owner = {
      cookie: `admin_session=${tokens.sessionToken}`,
      origin: ADMIN_ORIGIN,
      "x-csrf-token": tokens.csrfToken,
    };
  });

  afterAll(async () => {
    await prisma.adminActivityEvent.deleteMany({
      where: { actorAdminUserId: ownerId },
    });
    await prisma.invitation.deleteMany({
      where: { id: { in: invitationIds } },
    });
    await prisma.messageTemplate.deleteMany({
      where: { id: { in: templateIds } },
    });
    await prisma.adminSession.deleteMany({ where: { adminUserId: ownerId } });
    await prisma.adminUser.deleteMany({ where: { id: ownerId } });
    await app.close();
    await prisma.$disconnect();
  });

  it("saves an edit read before a guest open, and still rejects a stale admin write", async () => {
    const { credential, id } = await createInvitation();
    const token = await adminToken(id);

    await guestOpen(credential);
    await guestOpen(credential);
    const saved = await editName(id, token, "Saved After Guest Open");
    const stale = await editName(id, token, "Stale Admin Write");

    expect(saved.statusCode, saved.body).toBe(200);
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe("CONFLICT");
    expect(
      await prisma.invitation.findUniqueOrThrow({
        where: { id },
        select: { displayName: true, openCount: true },
      }),
    ).toEqual({ displayName: "Saved After Guest Open", openCount: 2 });
  });

  it("assigns a template to a selection made before guest opens, and still rejects a selection an admin edit made stale", async () => {
    const template = await inject(
      "POST",
      "/api/admin/message-templates",
      owner,
      {
        body: "Halo [nama]: [Link Undangan]",
        name: `Open Conflict ${randomUUID()}`,
        side: null,
      },
    );
    expect(template.statusCode, template.body).toBe(201);
    const templateId: string = template.json().id;
    templateIds.push(templateId);
    const first = await createInvitation();
    const second = await createInvitation();
    const selection = [
      { expectedUpdatedAt: await adminToken(first.id), id: first.id },
      { expectedUpdatedAt: await adminToken(second.id), id: second.id },
    ];

    await guestOpen(first.credential);
    await guestOpen(second.credential);
    const assigned = await assignTemplate(selection, templateId);

    expect(assigned.statusCode, assigned.body).toBe(200);
    expect(assigned.json()).toEqual({ updatedCount: 2 });

    const edited = await createInvitation();
    const editedToken = await adminToken(edited.id);
    expect(
      (await editName(edited.id, editedToken, "Edited Elsewhere")).statusCode,
    ).toBe(200);
    const stale = await assignTemplate(
      [{ expectedUpdatedAt: editedToken, id: edited.id }],
      templateId,
    );

    expect(stale.statusCode).toBe(409);
    expect(
      (
        await prisma.invitation.findUniqueOrThrow({
          where: { id: edited.id },
          select: { messageTemplateId: true },
        })
      ).messageTemplateId,
    ).toBeNull();
  });
});
