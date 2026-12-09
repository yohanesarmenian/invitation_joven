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
import { AdminPasswordService } from "../auth/password.service.js";
import { AdminSessionTokenService } from "../auth/session-token.service.js";
import { getDatabaseUrl } from "../database/database-url.js";
import {
  AdminRole,
  InvitationSide,
  InvitationStatus,
  PrismaClient,
} from "../generated/prisma/client.js";
import { CredentialService } from "../security/credential.service.js";
import { DEFAULT_MESSAGE_TEMPLATE } from "./admin-message-template.controller.js";

const ADMIN_ORIGIN = "http://localhost:3001";
const PUBLIC_ORIGIN = "http://localhost:3000";
const CREDENTIAL_SECRET = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
const ENDPOINT = "/api/admin/message-template";

const prisma = new PrismaClient({
  adapter: new PrismaPg(getDatabaseUrl()),
});
const passwordService = new AdminPasswordService();
const tokenService = new AdminSessionTokenService();

async function cleanDatabase() {
  await prisma.invitationMessageTemplate.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.adminSession.deleteMany();
  await prisma.adminUser.deleteMany();
}

async function createSession(role: AdminRole) {
  const user = await prisma.adminUser.create({
    data: {
      email: `${role.toLowerCase()}-template@example.com`,
      passwordHash: await passwordService.hashPassword("synthetic password"),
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
    origin: ADMIN_ORIGIN,
    "x-csrf-token": tokens.csrfToken,
  };
}

describe("admin message template HTTP integration", () => {
  let app: NestFastifyApplication;
  let credentialService: CredentialService;

  function inject(
    method: "GET" | "PUT",
    url: string,
    headers: Record<string, string> = {},
    payload?: unknown,
  ) {
    return app
      .getHttpAdapter()
      .getInstance()
      .inject({ method, url, headers, payload: payload as object });
  }

  async function createInvitation(input: {
    displayName: string;
    greetingName?: string;
    side?: InvitationSide;
    status?: InvitationStatus;
  }) {
    const id = randomUUID();
    const credential = credentialService.deriveCredential({
      namespace: "invitation",
      stableId: id,
      version: 1,
    });
    await prisma.invitation.create({
      data: {
        id,
        displayName: input.displayName,
        greetingName: input.greetingName ?? null,
        side: input.side ?? null,
        status: input.status ?? InvitationStatus.ACTIVE,
        archivedAt:
          input.status === InvitationStatus.ARCHIVED ? new Date() : null,
        publicTokenHash: credentialService.hashCredential(credential),
        publicTokenVersion: 1,
      },
    });
    return id;
  }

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
    credentialService = app.get(CredentialService);
  });

  beforeEach(async () => {
    process.env.PUBLIC_INVITATION_BASE_URL = PUBLIC_ORIGIN;
    await cleanDatabase();
  });

  afterAll(async () => {
    await cleanDatabase();
    await app.close();
    await prisma.$disconnect();
  });

  it("is OWNER-only for every route", async () => {
    const routes = [
      ["GET", ENDPOINT],
      ["GET", `${ENDPOINT}/export`],
      ["PUT", ENDPOINT],
    ] as const;
    for (const [method, url] of routes) {
      expect(
        (await inject(method, url, {}, { template: "x" })).statusCode,
        `${method} ${url}`,
      ).toBe(401);
    }
    for (const role of [AdminRole.CHECKIN_STAFF, AdminRole.GUEST_MANAGER]) {
      const headers = await createSession(role);
      for (const [method, url] of routes) {
        const response = await inject(method, url, headers, { template: "x" });
        expect(response.statusCode, `${role} ${method} ${url}`).toBe(403);
      }
    }
    expect(await prisma.invitationMessageTemplate.count()).toBe(0);
  });

  it("serves the default, validates and stores a template", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const initial = await inject("GET", ENDPOINT, owner);
    expect(initial.statusCode).toBe(200);
    expect(initial.headers["cache-control"]).toBe("no-store");
    expect(initial.json()).toEqual({ template: DEFAULT_MESSAGE_TEMPLATE });

    for (const payload of [
      {},
      { template: "" },
      { template: " \n\t " },
      { template: "x".repeat(4001) },
      { template: 42 },
      { template: "Halo\u0000" },
      { template: "ok", extra: true },
    ]) {
      const response = await inject("PUT", ENDPOINT, owner, payload);
      expect(response.statusCode, JSON.stringify(payload)).toBe(400);
      expect(response.json()).toMatchObject({
        error: { code: "VALIDATION_ERROR" },
      });
    }
    expect(await prisma.invitationMessageTemplate.count()).toBe(0);

    expect(
      (
        await inject(
          "PUT",
          ENDPOINT,
          { ...owner, "x-csrf-token": "wrong" },
          { template: "Halo" },
        )
      ).statusCode,
    ).toBe(403);

    const longest = "y".repeat(4000);
    const saved = await inject("PUT", ENDPOINT, owner, { template: longest });
    expect(saved.statusCode).toBe(200);
    expect(saved.headers["cache-control"]).toBe("no-store");
    expect(saved.json()).toEqual({ template: longest });

    const template = "Halo [Nama] 😊\n[LINK UNDANGAN]";
    await inject("PUT", ENDPOINT, owner, { template });
    expect((await inject("GET", ENDPOINT, owner)).json()).toEqual({
      template,
    });
    expect(await prisma.invitationMessageTemplate.count()).toBe(1);
  });

  it("exports active invitations with their current public links", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const bride = await createInvitation({
      displayName: "Keluarga Andi",
      greetingName: "Bapak Andi",
      side: InvitationSide.BRIDE,
    });
    const plain = await createInvitation({ displayName: "Budi" });
    await createInvitation({
      displayName: "Archived",
      status: InvitationStatus.ARCHIVED,
    });

    const publicUrl = async (id: string) =>
      (
        await inject("GET", `/api/admin/invitations/${id}/public-url`, owner)
      ).json().publicUrl as string;
    const response = await inject("GET", `${ENDPOINT}/export`, owner);
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.json()).toEqual({
      template: DEFAULT_MESSAGE_TEMPLATE,
      invitations: [
        { name: "Budi", side: null, publicUrl: await publicUrl(plain) },
        {
          name: "Bapak Andi",
          side: "BRIDE",
          publicUrl: await publicUrl(bride),
        },
      ],
    });
  });
});
