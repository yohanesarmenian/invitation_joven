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
  InvitationStatus,
  PrismaClient,
} from "../generated/prisma/client.js";
import { CredentialService } from "../security/credential.service.js";

const ADMIN_ORIGIN = "http://localhost:3001";
const PUBLIC_ORIGIN = "http://localhost:3000";
const OWNER_EMAIL = "owner-8d5@example.com";
const OWNER_PASSWORD = "correct horse battery staple";
const CREDENTIAL_SECRET = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";

const prisma = new PrismaClient({
  adapter: new PrismaPg(getDatabaseUrl()),
});
const passwordService = new AdminPasswordService();
const tokenService = new AdminSessionTokenService();

type OwnerSession = Awaited<ReturnType<typeof createOwnerAndSession>>;

async function cleanDatabase() {
  await prisma.checkinRecord.deleteMany();
  await prisma.guestImportPreview.deleteMany();
  await prisma.adminActivityEvent.deleteMany();
  await prisma.guestImportBatch.deleteMany();
  await prisma.checkinPass.deleteMany();
  await prisma.rSVPEventSelection.deleteMany();
  await prisma.rSVPAttendee.deleteMany();
  await prisma.rSVP.deleteMany();
  await prisma.guestMessage.deleteMany();
  await prisma.invitationEvent.deleteMany();
  await prisma.invitee.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.event.deleteMany();
  await prisma.adminSession.deleteMany();
  await prisma.adminUser.deleteMany();
}

async function createOwnerAndSession(role: AdminRole = AdminRole.OWNER) {
  const owner = await prisma.adminUser.create({
    data: {
      email:
        role === AdminRole.OWNER
          ? OWNER_EMAIL
          : `${role.toLowerCase()}@example.com`,
      passwordHash: await passwordService.hashPassword(OWNER_PASSWORD),
      role,
    },
  });
  const tokens = tokenService.generateSessionTokens();

  await prisma.adminSession.create({
    data: {
      adminUserId: owner.id,
      csrfTokenHash: tokens.csrfTokenHash,
      expiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000),
      sessionTokenHash: tokens.sessionTokenHash,
    },
  });

  return {
    cookie: `admin_session=${tokens.sessionToken}`,
    csrfToken: tokens.csrfToken,
    owner,
  };
}

async function createInvitation(
  credentialService: CredentialService,
  input: {
    displayName: string;
    openCount?: number;
    status?: InvitationStatus;
  },
) {
  const id = randomUUID();
  const publicCredential = credentialService.deriveCredential({
    namespace: "invitation",
    stableId: id,
    version: 1,
  });
  const invitation = await prisma.invitation.create({
    data: {
      archivedAt:
        input.status === InvitationStatus.ARCHIVED
          ? new Date("2026-10-01T01:00:00.000Z")
          : null,
      displayName: input.displayName,
      id,
      lastOpenedAt:
        input.openCount !== undefined && input.openCount > 0
          ? new Date("2026-10-01T00:00:00.000Z")
          : null,
      openCount: input.openCount ?? 0,
      publicTokenHash: credentialService.hashCredential(publicCredential),
      publicTokenVersion: 1,
      status: input.status ?? InvitationStatus.ACTIVE,
    },
  });

  return { invitation, publicCredential };
}

async function createMessage(input: {
  authorName?: string | null;
  nameMode?: "INVITATION" | "CUSTOM" | "ANONYMOUS" | null;
  createdAt?: Date;
  id?: string;
  invitationId: string;
  isHidden?: boolean;
  message?: string;
}) {
  return prisma.guestMessage.create({
    data: {
      authorName: input.authorName ?? null,
      nameMode: input.nameMode ?? null,
      createdAt: input.createdAt ?? new Date("2026-10-01T02:00:00.000Z"),
      id: input.id ?? randomUUID(),
      invitationId: input.invitationId,
      isHidden: input.isHidden ?? false,
      message: input.message ?? "Best wishes",
    },
  });
}

function ownerHeaders(session: OwnerSession) {
  return {
    cookie: session.cookie,
    origin: ADMIN_ORIGIN,
    "x-csrf-token": session.csrfToken,
  };
}

function responseKeys(value: unknown): string[] {
  const keys = new Set<string>();

  function visit(input: unknown): void {
    if (Array.isArray(input)) {
      input.forEach(visit);
      return;
    }

    if (typeof input !== "object" || input === null) {
      return;
    }

    for (const [key, nested] of Object.entries(input)) {
      keys.add(key);
      visit(nested);
    }
  }

  visit(value);

  return [...keys].sort();
}

describe("admin guest message HTTP integration", () => {
  let app: NestFastifyApplication;
  let credentialService: CredentialService;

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

  it("enforces admin session security and CSRF only for message moderation", async () => {
    const session = await createOwnerAndSession();
    const { invitation } = await createInvitation(credentialService, {
      displayName: "Security Household",
    });
    const message = await createMessage({ invitationId: invitation.id });

    for (const url of [
      "/api/admin/messages",
      `/api/admin/invitations/${invitation.id}/messages`,
    ]) {
      const noSession = await app.getHttpAdapter().getInstance().inject({
        method: "GET",
        url,
      });
      const owner = await app
        .getHttpAdapter()
        .getInstance()
        .inject({
          headers: { cookie: session.cookie },
          method: "GET",
          url,
        });

      expect(noSession.statusCode, url).toBe(401);
      expect(noSession.json()).toMatchObject({
        error: { code: "UNAUTHENTICATED" },
      });
      expect(owner.statusCode, url).toBe(200);
    }

    const patchUrl = `/api/admin/messages/${message.id}`;
    const noSessionPatch = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "PATCH",
        payload: { isHidden: true },
        url: patchUrl,
      });
    const missingCsrf = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie: session.cookie, origin: ADMIN_ORIGIN },
        method: "PATCH",
        payload: { isHidden: true },
        url: patchUrl,
      });
    const wrongCsrf = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: {
          cookie: session.cookie,
          origin: ADMIN_ORIGIN,
          "x-csrf-token": "wrong",
        },
        method: "PATCH",
        payload: { isHidden: true },
        url: patchUrl,
      });
    const badOrigin = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: {
          cookie: session.cookie,
          origin: "http://localhost:3001.evil.test",
          "x-csrf-token": session.csrfToken,
        },
        method: "PATCH",
        payload: { isHidden: true },
        url: patchUrl,
      });
    const ownerPatch = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: ownerHeaders(session),
        method: "PATCH",
        payload: { isHidden: true },
        url: patchUrl,
      });

    expect(noSessionPatch.statusCode).toBe(401);
    for (const response of [missingCsrf, wrongCsrf, badOrigin]) {
      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({
        error: { code: "CSRF_INVALID" },
      });
    }
    expect(ownerPatch.statusCode).toBe(200);
    expect(ownerPatch.json()).toMatchObject({ isHidden: true });
  });

  it("lists global guest messages with hidden filters, ordering, pagination, archived history, and privacy", async () => {
    const session = await createOwnerAndSession();
    const empty = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie: session.cookie },
        method: "GET",
        url: "/api/admin/messages",
      });
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toEqual({
      items: [],
      page: {
        number: 1,
        pageSize: 25,
        totalItems: 0,
        totalPages: 0,
      },
    });

    const activeA = await createInvitation(credentialService, {
      displayName: "Alpha Household",
      openCount: 2,
    });
    const activeB = await createInvitation(credentialService, {
      displayName: "Beta Household",
    });
    const archived = await createInvitation(credentialService, {
      displayName: "Archived Household",
      status: InvitationStatus.ARCHIVED,
    });
    const sameTimestamp = new Date("2026-10-01T02:00:00.000Z");
    const visibleA = await createMessage({
      authorName: "Visible A",
      createdAt: sameTimestamp,
      id: "00000000-0000-4000-8000-000000000001",
      invitationId: activeA.invitation.id,
      isHidden: false,
      message: "Alpha visible",
    });
    const hiddenA = await createMessage({
      authorName: "Hidden A",
      createdAt: sameTimestamp,
      id: "00000000-0000-4000-8000-000000000002",
      invitationId: activeA.invitation.id,
      isHidden: true,
      message: "Alpha hidden",
    });
    const visibleB = await createMessage({
      authorName: null,
      nameMode: "ANONYMOUS",
      createdAt: new Date("2026-10-01T03:00:00.000Z"),
      id: "00000000-0000-4000-8000-000000000003",
      invitationId: activeB.invitation.id,
      isHidden: false,
      message: "Beta visible",
    });
    const hiddenArchived = await createMessage({
      authorName: "Archived guest",
      createdAt: new Date("2026-10-01T01:00:00.000Z"),
      id: "00000000-0000-4000-8000-000000000004",
      invitationId: archived.invitation.id,
      isHidden: true,
      message: "Archived hidden",
    });

    const all = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie: session.cookie },
        method: "GET",
        url: "/api/admin/messages?pageSize=10",
      });
    const visible = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie: session.cookie },
        method: "GET",
        url: "/api/admin/messages?hidden=visible&sortOrder=asc&pageSize=10",
      });
    const hidden = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie: session.cookie },
        method: "GET",
        url: "/api/admin/messages?hidden=hidden&pageSize=10",
      });
    const activeAOnly = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie: session.cookie },
        method: "GET",
        url: `/api/admin/messages?invitationId=${activeA.invitation.id}&pageSize=10`,
      });
    const beyondEnd = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie: session.cookie },
        method: "GET",
        url: "/api/admin/messages?page=3&pageSize=2",
      });

    expect(all.statusCode).toBe(200);
    expect(all.json().items.map((item: { id: string }) => item.id)).toEqual([
      visibleB.id,
      visibleA.id,
      hiddenA.id,
      hiddenArchived.id,
    ]);
    expect(all.json().items[0]).toEqual({
      authorName: null,
      nameMode: "ANONYMOUS",
      createdAt: visibleB.createdAt.toISOString(),
      id: visibleB.id,
      invitation: {
        displayName: activeB.invitation.displayName,
        id: activeB.invitation.id,
      },
      isHidden: false,
      message: "Beta visible",
    });
    expect(visible.json().items.map((item: { id: string }) => item.id)).toEqual(
      [visibleA.id, visibleB.id],
    );
    expect(hidden.json().items.map((item: { id: string }) => item.id)).toEqual([
      hiddenA.id,
      hiddenArchived.id,
    ]);
    expect(
      activeAOnly.json().items.map((item: { id: string }) => item.id),
    ).toEqual([visibleA.id, hiddenA.id]);
    expect(beyondEnd.statusCode).toBe(200);
    expect(beyondEnd.json()).toEqual({
      items: [],
      page: {
        number: 3,
        pageSize: 2,
        totalItems: 4,
        totalPages: 2,
      },
    });

    const keys = responseKeys(all.json());
    for (const forbiddenKey of [
      "publicTokenHash",
      "publicUrl",
      "qrPayload",
      "tokenHash",
      "passwordHash",
      "sessionToken",
      "sessionTokenHash",
      "csrfTokenHash",
      "dietaryNotes",
      "guestNote",
    ]) {
      expect(keys).not.toContain(forbiddenKey);
    }

    for (const url of [
      "/api/admin/messages?hidden=maybe",
      "/api/admin/messages?pageSize=101",
      "/api/admin/messages?sortBy=message",
      `/api/admin/messages?search=${"x".repeat(101)}`,
      "/api/admin/messages?search=a&search=b",
      "/api/admin/messages?q=Alpha",
    ]) {
      const response = await app
        .getHttpAdapter()
        .getInstance()
        .inject({
          headers: { cookie: session.cookie },
          method: "GET",
          url,
        });

      expect(response.statusCode, url).toBe(400);
      expect(response.json()).toMatchObject({
        error: { code: "VALIDATION_ERROR" },
      });
    }
  });

  it("searches message text, signature and invitation name across pages", async () => {
    const session = await createOwnerAndSession();
    const alpha = await createInvitation(credentialService, {
      displayName: "Alpha Household",
    });
    const beta = await createInvitation(credentialService, {
      displayName: "Beta Household",
    });
    const at = (minute: number) => new Date(Date.UTC(2026, 9, 1, 2, minute, 0));
    // Oldest first: the default (newest first) order puts these on later pages.
    const byText = await createMessage({
      createdAt: at(0),
      invitationId: beta.invitation.id,
      message: "Selamat MENEMPUH hidup baru",
    });
    const bySignature = await createMessage({
      authorName: "Paman Menempuh",
      createdAt: at(1),
      invitationId: beta.invitation.id,
      isHidden: true,
    });
    const byInvitation = await createMessage({
      createdAt: at(2),
      invitationId: alpha.invitation.id,
    });
    for (let minute = 3; minute < 8; minute += 1) {
      await createMessage({
        createdAt: at(minute),
        invitationId: beta.invitation.id,
      });
    }

    const ids = async (query: string, path = "/api/admin/messages") => {
      const response = await app
        .getHttpAdapter()
        .getInstance()
        .inject({
          headers: { cookie: session.cookie },
          method: "GET",
          url: `${path}?${query}`,
        });
      expect(response.statusCode, query).toBe(200);
      const body = response.json();
      return {
        ids: body.items.map((item: { id: string }) => item.id),
        page: body.page,
      };
    };

    // Unsearched, page 1 of 2 holds none of the three.
    expect((await ids("pageSize=5")).ids).not.toContain(byText.id);
    expect(await ids("pageSize=5&search=menempuh")).toEqual({
      ids: [bySignature.id, byText.id],
      page: { number: 1, pageSize: 5, totalItems: 2, totalPages: 1 },
    });
    expect(await ids("pageSize=1&page=2&search=%20menempuh%20")).toEqual({
      ids: [byText.id],
      page: { number: 2, pageSize: 1, totalItems: 2, totalPages: 2 },
    });
    expect((await ids("search=alpha%20house")).ids).toEqual([byInvitation.id]);
    expect((await ids("search=menempuh&hidden=hidden")).ids).toEqual([
      bySignature.id,
    ]);
    expect(
      (await ids(`search=menempuh&invitationId=${alpha.invitation.id}`)).ids,
    ).toEqual([]);
    expect(
      (
        await ids(
          "search=menempuh&hidden=visible",
          `/api/admin/invitations/${beta.invitation.id}/messages`,
        )
      ).ids,
    ).toEqual([byText.id]);
    // A blank search is no search.
    expect((await ids("search=%20")).page.totalItems).toBe(8);
  });

  it("lists invitation-scoped guest messages without open-count side effects", async () => {
    const session = await createOwnerAndSession();
    const activeA = await createInvitation(credentialService, {
      displayName: "Scoped Alpha",
      openCount: 5,
    });
    const activeB = await createInvitation(credentialService, {
      displayName: "Scoped Beta",
    });
    const emptyInvitation = await createInvitation(credentialService, {
      displayName: "Empty Messages",
    });
    const first = await createMessage({
      authorName: "First",
      createdAt: new Date("2026-10-01T02:00:00.000Z"),
      invitationId: activeA.invitation.id,
      isHidden: false,
      message: "First scoped",
    });
    const second = await createMessage({
      authorName: "Second",
      nameMode: "CUSTOM",
      createdAt: new Date("2026-10-01T03:00:00.000Z"),
      invitationId: activeA.invitation.id,
      isHidden: true,
      message: "Second scoped",
    });
    await createMessage({
      invitationId: activeB.invitation.id,
      message: "Other invitation",
    });

    const empty = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie: session.cookie },
        method: "GET",
        url: `/api/admin/invitations/${emptyInvitation.invitation.id}/messages`,
      });
    const scoped = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie: session.cookie },
        method: "GET",
        url: `/api/admin/invitations/${activeA.invitation.id}/messages?pageSize=10`,
      });
    const scopedHidden = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie: session.cookie },
        method: "GET",
        url: `/api/admin/invitations/${activeA.invitation.id}/messages?hidden=hidden`,
      });
    const mismatch = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie: session.cookie },
        method: "GET",
        url: `/api/admin/invitations/${activeA.invitation.id}/messages?invitationId=${activeB.invitation.id}`,
      });
    const malformed = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie: session.cookie },
        method: "GET",
        url: "/api/admin/invitations/not-a-uuid/messages",
      });
    const missing = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie: session.cookie },
        method: "GET",
        url: `/api/admin/invitations/${randomUUID()}/messages`,
      });
    const after = await prisma.invitation.findUniqueOrThrow({
      select: { openCount: true },
      where: { id: activeA.invitation.id },
    });

    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toEqual({
      items: [],
      page: {
        number: 1,
        pageSize: 25,
        totalItems: 0,
        totalPages: 0,
      },
    });
    expect(scoped.statusCode).toBe(200);
    expect(scoped.json().items.map((item: { id: string }) => item.id)).toEqual([
      second.id,
      first.id,
    ]);
    expect(scopedHidden.statusCode).toBe(200);
    expect(scopedHidden.json().items).toHaveLength(1);
    expect(scopedHidden.json().items[0]).toMatchObject({
      id: second.id,
      nameMode: "CUSTOM",
      invitation: {
        displayName: activeA.invitation.displayName,
        id: activeA.invitation.id,
      },
      isHidden: true,
    });
    expect(mismatch.statusCode).toBe(400);
    expect(malformed.statusCode).toBe(400);
    expect(missing.statusCode).toBe(404);
    expect(after.openCount).toBe(5);
  });

  it("keeps an edited hidden wish and an unhidden archived wish out of the gallery", async () => {
    const session = await createOwnerAndSession();
    const sender = await createInvitation(credentialService, {
      displayName: "Sender household",
    });
    const viewer = await createInvitation(credentialService, {
      displayName: "Viewer household",
    });
    const wish = await createMessage({
      invitationId: sender.invitation.id,
      nameMode: "INVITATION",
      authorName: "Sender greeting",
    });
    const http = app.getHttpAdapter().getInstance();
    const moderate = (isHidden: boolean) =>
      http.inject({
        method: "PATCH",
        headers: ownerHeaders(session),
        url: `/api/admin/messages/${wish.id}`,
        payload: { isHidden },
      });
    const cards = async () => {
      const response = await http.inject({
        url: `/api/public/invitations/${viewer.publicCredential}/wishes`,
      });
      expect(response.statusCode).toBe(200);
      return response.json().cards;
    };

    expect(await cards()).toEqual([
      { authorName: "Sender greeting", message: wish.message },
    ]);
    const hidden = await moderate(true);
    expect(hidden.statusCode).toBe(200);
    expect(hidden.json()).toMatchObject({
      nameMode: "INVITATION",
      isHidden: true,
    });
    const edit = await http.inject({
      method: "PUT",
      url: `/api/public/invitations/${sender.publicCredential}/wishes`,
      payload: {
        message: "Edited wish",
        nameMode: "ANONYMOUS",
        expectedRevision: 1,
        submissionId: randomUUID(),
      },
    });
    expect(edit.statusCode).toBe(200);
    expect(edit.json().own).toMatchObject({
      message: "Edited wish",
      published: false,
    });
    expect(await cards()).toEqual([]);
    const list = await http.inject({
      headers: { cookie: session.cookie },
      url: "/api/admin/messages?hidden=hidden",
    });
    expect(list.json().items).toMatchObject([
      {
        id: wish.id,
        invitation: {
          id: sender.invitation.id,
          displayName: "Sender household",
        },
        isHidden: true,
        nameMode: "ANONYMOUS",
        authorName: null,
        message: "Edited wish",
      },
    ]);
    await prisma.invitation.update({
      where: { id: sender.invitation.id },
      data: { status: "ARCHIVED", archivedAt: new Date() },
    });
    const restored = await moderate(false);
    expect(restored.statusCode).toBe(200);
    expect(restored.json()).toMatchObject({
      id: wish.id,
      nameMode: "ANONYMOUS",
      isHidden: false,
    });
    expect(await cards()).toEqual([]);
  });

  it("moderates visibility idempotently while preserving content and public submission behavior", async () => {
    const session = await createOwnerAndSession();
    const { invitation } = await createInvitation(credentialService, {
      displayName: "Moderation Household",
    });
    const message = await createMessage({
      authorName: "Guest Author",
      invitationId: invitation.id,
      message: "Original message",
    });

    const beforeDetail = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie: session.cookie },
        method: "GET",
        url: `/api/admin/invitations/${invitation.id}`,
      });
    expect(beforeDetail.statusCode).toBe(200);
    expect(beforeDetail.json().invitation.messages).toEqual({
      hidden: 0,
      total: 1,
    });

    const hide = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: ownerHeaders(session),
        method: "PATCH",
        payload: { isHidden: true },
        url: `/api/admin/messages/${message.id}`,
      });
    const hideAgain = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: ownerHeaders(session),
        method: "PATCH",
        payload: { isHidden: true },
        url: `/api/admin/messages/${message.id}`,
      });
    const show = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: ownerHeaders(session),
        method: "PATCH",
        payload: { isHidden: false },
        url: `/api/admin/messages/${message.id}`,
      });
    const showAgain = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: ownerHeaders(session),
        method: "PATCH",
        payload: { isHidden: false },
        url: `/api/admin/messages/${message.id}`,
      });
    const afterMessage = await prisma.guestMessage.findUniqueOrThrow({
      where: { id: message.id },
    });
    const afterDetail = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie: session.cookie },
        method: "GET",
        url: `/api/admin/invitations/${invitation.id}`,
      });

    for (const response of [hide, hideAgain, show, showAgain]) {
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        authorName: "Guest Author",
        nameMode: null,
        id: message.id,
        invitation: {
          displayName: invitation.displayName,
          id: invitation.id,
        },
        message: "Original message",
      });
      expect(responseKeys(response.json())).not.toEqual(
        expect.arrayContaining([
          "hiddenAt",
          "hiddenByAdminUserId",
          "moderatedAt",
          "moderationReason",
        ]),
      );
    }
    expect(hide.json().isHidden).toBe(true);
    expect(hideAgain.json().isHidden).toBe(true);
    expect(show.json().isHidden).toBe(false);
    expect(showAgain.json().isHidden).toBe(false);
    expect(afterMessage).toMatchObject({
      authorName: "Guest Author",
      nameMode: null,
      invitationId: invitation.id,
      isHidden: false,
      message: "Original message",
    });
    expect(afterMessage.createdAt.toISOString()).toBe(
      message.createdAt.toISOString(),
    );
    expect(afterDetail.statusCode).toBe(200);
    expect(afterDetail.json().invitation.messages).toEqual({
      hidden: 0,
      total: 1,
    });

    for (const [url, payload, expectedStatus] of [
      [`/api/admin/messages/${randomUUID()}`, { isHidden: true }, 404],
      ["/api/admin/messages/not-a-uuid", { isHidden: true }, 400],
      [`/api/admin/messages/${message.id}`, {}, 400],
      [`/api/admin/messages/${message.id}`, { isHidden: "true" }, 400],
      [
        `/api/admin/messages/${message.id}`,
        { isHidden: true, message: "edit" },
        400,
      ],
    ] as const) {
      const response = await app
        .getHttpAdapter()
        .getInstance()
        .inject({
          headers: ownerHeaders(session),
          method: "PATCH",
          payload,
          url,
        });

      expect(response.statusCode, url).toBe(expectedStatus);
    }

    const fresh = await createInvitation(credentialService, {
      displayName: "Fresh household",
    });
    const gallery = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "GET",
        url: `/api/public/invitations/${fresh.publicCredential}/wishes`,
      });
    expect(gallery.statusCode).toBe(200);
    expect(gallery.json().cards).toEqual([]);

    const publicPost = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "POST",
        payload: {
          authorName: "Fresh Guest",
          message: "Public message still works",
        },
        url: `/api/public/invitations/${fresh.publicCredential}/messages`,
      });
    const messages = await prisma.guestMessage.findMany({
      orderBy: { createdAt: "asc" },
      where: { invitationId: fresh.invitation.id },
    });

    expect(publicPost.statusCode).toBe(201);
    expect(publicPost.json()).toEqual({
      message: {
        createdAt: expect.any(String),
      },
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      authorName: "Fresh Guest",
      isHidden: false,
      message: "Public message still works",
    });

    const archived = await createInvitation(credentialService, {
      displayName: "Archived Public Message Household",
      status: InvitationStatus.ARCHIVED,
    });
    const archivedPost = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "POST",
        payload: { message: "Archived should stay unavailable" },
        url: `/api/public/invitations/${archived.publicCredential}/messages`,
      });

    expect(archivedPost.statusCode).toBe(404);
    await expect(
      prisma.guestMessage.count({
        where: { invitationId: archived.invitation.id },
      }),
    ).resolves.toBe(0);
  });

  it("permanently deletes a guest message for the owner only", async () => {
    const session = await createOwnerAndSession();
    const staff = await createOwnerAndSession(AdminRole.GUEST_MANAGER);
    const { invitation } = await createInvitation(credentialService, {
      displayName: "Delete Household",
    });
    const message = await createMessage({ invitationId: invitation.id });
    const kept = await createMessage({ invitationId: invitation.id });
    await prisma.wishSubmission.create({
      data: {
        messageId: message.id,
        requestHash: "hash",
        submissionId: randomUUID(),
      },
    });
    const url = `/api/admin/messages/${message.id}`;
    const inject = (headers: Record<string, string>, target = url) =>
      app
        .getHttpAdapter()
        .getInstance()
        .inject({ headers, method: "DELETE", url: target });

    expect((await inject({})).statusCode).toBe(401);
    for (const headers of [
      { cookie: session.cookie, origin: ADMIN_ORIGIN },
      { ...ownerHeaders(session), "x-csrf-token": "wrong" },
    ]) {
      const response = await inject(headers);
      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({
        error: { code: "CSRF_INVALID" },
      });
    }
    expect((await inject(ownerHeaders(staff))).statusCode).toBe(403);
    await expect(
      prisma.guestMessage.count({ where: { id: message.id } }),
    ).resolves.toBe(1);

    const deleted = await inject(ownerHeaders(session));
    expect(deleted.statusCode).toBe(204);
    expect(deleted.body).toBe("");
    await expect(
      prisma.guestMessage.findMany({ select: { id: true } }),
    ).resolves.toEqual([{ id: kept.id }]);
    await expect(
      prisma.wishSubmission.count({ where: { messageId: message.id } }),
    ).resolves.toBe(0);

    expect((await inject(ownerHeaders(session))).statusCode).toBe(404);
    expect(
      (await inject(ownerHeaders(session), "/api/admin/messages/not-a-uuid"))
        .statusCode,
    ).toBe(400);
  });
});
