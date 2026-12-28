import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { AppModule } from "../app.module.js";
import { configureApp } from "../app.setup.js";
import { AdminPasswordService } from "../auth/password.service.js";
import { AdminSessionTokenService } from "../auth/session-token.service.js";
import { getDatabaseUrl } from "../database/database-url.js";
import {
  AdminRole,
  AdminUserStatus,
  InvitationStatus,
  PrismaClient,
  RSVPStatus,
} from "../generated/prisma/client.js";
import { AppLogger } from "../logging/app-logger.js";
import { CredentialService } from "../security/credential.service.js";

const ADMIN_ORIGIN = "http://localhost:3001";
const PUBLIC_ORIGIN = "http://localhost:3000";
const CREDENTIAL_SECRET = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
const GENERAL_DEADLINE = new Date("2099-01-09T07:00:00.000Z"); // 9 Januari 2099 pukul 14.00 WIB
const OWN_DEADLINE = new Date("2099-01-05T03:00:00.000Z"); // 5 Januari 2099 pukul 10.00 WIB
// Synthetic number; no digit run of it may reach a log line.
const PHONE = "6281234567890";

const prisma = new PrismaClient({ adapter: new PrismaPg(getDatabaseUrl()) });
const tokenService = new AdminSessionTokenService();
const logLines: string[] = [];

type Session = Awaited<ReturnType<typeof createSession>>;

async function cleanDatabase() {
  await prisma.invitationReminder.deleteMany();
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
  await prisma.invitationDistribution.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.messageTemplateSideDefault.deleteMany();
  await prisma.messageTemplate.deleteMany();
  await prisma.invitationMessageTemplate.deleteMany();
  await prisma.event.deleteMany();
  await prisma.adminSession.deleteMany();
  await prisma.adminUser.deleteMany();
}

async function createSession(roles: AdminRole[]) {
  const user = await prisma.adminUser.create({
    data: {
      email: `${roles.join("-").toLowerCase()}-${randomUUID()}@example.com`,
      passwordHash: await new AdminPasswordService().hashPassword(
        "correct horse battery staple",
      ),
      roles,
      status: AdminUserStatus.ACTIVE,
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

describe("invitation RSVP reminders", () => {
  let app: NestFastifyApplication;
  let credentialService: CredentialService;
  let original: {
    allowLateEdits: boolean;
    finalEditDeadlineAt: Date | null;
    initialDeadlineAt: Date | null;
  };
  let owner: Session;

  const inject = (
    session: Session,
    method: "GET" | "POST",
    id: string,
    payload?: object,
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
        payload: payload as never,
        url: `/api/admin/invitations/${id}/reminders`,
      });
  const prepared = (id: string, session = owner) => inject(session, "GET", id);
  const confirm = (id: string, operationId: string, session = owner) =>
    inject(session, "POST", id, { operationId });

  const setGeneralDeadline = (initialDeadlineAt: Date | null) =>
    prisma.weddingRsvpPolicy.update({
      data: {
        allowLateEdits: false,
        finalEditDeadlineAt: null,
        initialDeadlineAt,
      },
      where: { id: 1 },
    });

  async function seed(
    displayName: string,
    data: {
      greetingName?: string;
      recipientPhone?: string;
      rsvpDeadlineAt?: Date;
      status?: InvitationStatus;
    } = {},
  ) {
    const id = randomUUID();
    const credential = credentialService.deriveCredential({
      namespace: "invitation",
      stableId: id,
      version: 1,
    });
    await prisma.invitation.create({
      data: {
        ...data,
        displayName,
        id,
        publicTokenHash: credentialService.hashCredential(credential),
        publicTokenVersion: 1,
      },
    });
    return id;
  }

  const answer = (invitationId: string, status: RSVPStatus) =>
    prisma.rSVP.create({
      data: {
        invitationId,
        status,
        submittedAt: status === RSVPStatus.PENDING ? null : new Date(),
      },
    });

  beforeAll(async () => {
    process.env.ADMIN_ORIGIN = ADMIN_ORIGIN;
    process.env.CREDENTIAL_SECRET = CREDENTIAL_SECRET;
    process.env.NODE_ENV = "test";
    process.env.PUBLIC_INVITATION_BASE_URL = PUBLIC_ORIGIN;
    for (const level of [
      "debug",
      "error",
      "fatal",
      "info",
      "log",
      "verbose",
      "warn",
    ] as const)
      vi.spyOn(AppLogger.prototype, level).mockImplementation(
        (...args: unknown[]) => {
          logLines.push(JSON.stringify(args));
        },
      );
    app = await NestFactory.create<NestFastifyApplication>(
      AppModule,
      new FastifyAdapter(),
      { bufferLogs: true },
    );
    configureApp(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    credentialService = app.get(CredentialService);
    original = await prisma.weddingRsvpPolicy.findUniqueOrThrow({
      select: {
        allowLateEdits: true,
        finalEditDeadlineAt: true,
        initialDeadlineAt: true,
      },
      where: { id: 1 },
    });
  });

  beforeEach(async () => {
    await cleanDatabase();
    await setGeneralDeadline(GENERAL_DEADLINE);
    owner = await createSession([AdminRole.OWNER]);
  });

  afterAll(async () => {
    const logs = logLines.join("\n");
    for (const secret of [PHONE, "81234567890", "Halo ", `${PUBLIC_ORIGIN}/i/`])
      expect(logs.includes(secret), secret).toBe(false);
    vi.restoreAllMocks();
    await cleanDatabase();
    await prisma.weddingRsvpPolicy.update({ data: original, where: { id: 1 } });
    await app.close();
    await prisma.$disconnect();
  });

  it("admits only OWNER on both routes", async () => {
    const id = await seed("Keluarga Matriks");
    for (const roles of [
      [AdminRole.INVITATION_MANAGER],
      [AdminRole.INVITATION_SENDER],
      [AdminRole.GUEST_MANAGER],
      [AdminRole.CHECKIN_STAFF],
    ]) {
      const session = await createSession(roles);
      expect((await prepared(id, session)).statusCode).toBe(403);
      expect((await confirm(id, randomUUID(), session)).statusCode).toBe(403);
    }
    expect(await prisma.invitationReminder.count()).toBe(0);
  });

  it("prepares the fixed message with the greeting, link and effective WIB deadline", async () => {
    const own = await seed("Keluarga Sendiri", {
      greetingName: "Bapak Budi",
      recipientPhone: PHONE,
      rsvpDeadlineAt: OWN_DEADLINE,
    });
    const general = await seed("Keluarga Umum");

    const response = await prepared(own);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    const body = response.json();
    expect(body.publicUrl.startsWith(`${PUBLIC_ORIGIN}/i/`)).toBe(true);
    expect(body).toEqual({
      history: [],
      message: expect.stringMatching(/^Halo Bapak Budi,\n/),
      publicUrl: body.publicUrl,
      recipientPhone: PHONE,
    });
    expect(body.message).toContain(
      `sebelum 5 Januari 2099 pukul 10.00 WIB melalui tautan berikut:\n${body.publicUrl}`,
    );

    const fallback = (await prepared(general)).json();
    expect(fallback.recipientPhone).toBeNull();
    expect(fallback.message).toMatch(/^Halo Keluarga Umum,\n/);
    expect(fallback.message).toContain(
      "sebelum 9 Januari 2099 pukul 14.00 WIB",
    );

    await setGeneralDeadline(null);
    const open = (await prepared(general)).json();
    expect(open.message).toContain(open.publicUrl);
    expect(open.message).not.toContain("WIB");
  });

  it("records once per operationId, lists history newest first and leaves distribution alone", async () => {
    const id = await seed("Keluarga Riwayat");
    const first = randomUUID();
    const second = randomUUID();

    const created = await confirm(id, first.toUpperCase());
    expect(created.statusCode, created.body).toBe(200);
    expect(created.json()).toEqual({ id: first, sentAt: expect.any(String) });
    // A retry with the same id returns the same record and writes nothing.
    const replay = await confirm(id, first);
    expect(replay.json()).toEqual(created.json());
    await confirm(id, second);

    expect(await prisma.invitationReminder.count()).toBe(2);
    expect(await prisma.invitationDistribution.count()).toBe(0);
    expect(await prisma.adminActivityEvent.count()).toBe(0);
    expect(
      (
        await prisma.invitationReminder.findUniqueOrThrow({
          where: { id: first },
        })
      ).actorId,
    ).toBe(owner.user.id);

    const history = (await prepared(id)).json().history;
    expect(history.map((item: { id: string }) => item.id)).toEqual([
      second,
      first,
    ]);
    expect(Date.parse(history[0].sentAt)).toBeGreaterThanOrEqual(
      Date.parse(history[1].sentAt),
    );

    // The guest answers; the earlier operation still replays, a new one is refused.
    await answer(id, RSVPStatus.ACCEPTED);
    expect((await confirm(id, first)).json()).toEqual(created.json());
    expect((await confirm(id, randomUUID())).statusCode).toBe(409);
    expect(await prisma.invitationReminder.count()).toBe(2);
  });

  it("retains reminder times only for the owner after the deadline", async () => {
    const id = await seed("Keluarga Arsip Pengingat");
    const sent = (await confirm(id, randomUUID())).json();
    await prisma.invitation.update({
      where: { id },
      data: { rsvpDeadlineAt: new Date("2000-01-01T00:00:00Z") },
    });
    expect((await prepared(id)).statusCode).toBe(409);
    const detail = async (session: Session) => {
      const result = await app
        .getHttpAdapter()
        .getInstance()
        .inject({
          method: "GET",
          url: `/api/admin/invitations/${id}`,
          headers: { cookie: session.cookie, origin: ADMIN_ORIGIN },
        });
      expect(result.statusCode).toBe(200);
      return result.json().invitation;
    };
    expect((await detail(owner)).reminderSentAt).toEqual([sent.sentAt]);
    const manager = await createSession([AdminRole.INVITATION_MANAGER]);
    expect(await detail(manager)).not.toHaveProperty("reminderSentAt");
  });

  it("scopes an operationId to its invitation and admin", async () => {
    const id = await seed("Keluarga Satu");
    const other = await seed("Keluarga Dua");
    const operationId = randomUUID();
    expect((await confirm(id, operationId)).statusCode).toBe(200);

    expect((await confirm(other, operationId)).statusCode).toBe(409);
    const secondOwner = await createSession([AdminRole.OWNER]);
    expect((await confirm(id, operationId, secondOwner)).statusCode).toBe(409);
    expect(await prisma.invitationReminder.count()).toBe(1);
  });

  it("refuses archived, answered and past-deadline invitations", async () => {
    const archived = await seed("Keluarga Arsip", {
      status: InvitationStatus.ARCHIVED,
    });
    const accepted = await seed("Keluarga Hadir");
    await answer(accepted, RSVPStatus.ACCEPTED);
    const declined = await seed("Keluarga Absen");
    await answer(declined, RSVPStatus.DECLINED);
    const known = await seed("Keluarga Dikenal");
    await prisma.rSVP.create({
      data: {
        guestSelfServiceDisabled: true,
        invitationId: known,
        status: RSVPStatus.ACCEPTED,
        submittedAt: new Date(),
      },
    });
    const pending = await seed("Keluarga Menunggu");
    await answer(pending, RSVPStatus.PENDING);
    const ownPast = await seed("Keluarga Lewat", {
      rsvpDeadlineAt: new Date("2020-01-01T00:00:00.000Z"),
    });

    for (const id of [archived, accepted, declined, known, ownPast]) {
      expect((await prepared(id)).statusCode).toBe(409);
      expect((await confirm(id, randomUUID())).statusCode).toBe(409);
    }
    expect((await prepared(pending)).statusCode).toBe(200);

    await setGeneralDeadline(new Date("2020-01-01T00:00:00.000Z"));
    expect((await prepared(pending)).statusCode).toBe(409);
    expect((await confirm(pending, randomUUID())).statusCode).toBe(409);
    expect(await prisma.invitationReminder.count()).toBe(0);
  });

  it("drops an invitation the OWNER answers after its reminder was prepared", async () => {
    const event = await prisma.event.create({
      data: {
        displayOrder: 1,
        name: "Resepsi Pengingat",
        slug: "resepsi-pengingat",
      },
    });
    const ids = [await seed("Keluarga Telepon"), await seed("Keluarga Tetap")];
    for (const id of ids)
      await prisma.invitationEvent.create({
        data: { eventId: event.id, invitationId: id },
      });
    expect((await prepared(ids[0]!)).statusCode).toBe(200);
    const answered = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: {
          cookie: owner.cookie,
          origin: ADMIN_ORIGIN,
          "x-csrf-token": owner.csrfToken,
        },
        method: "PUT",
        payload: {
          attendees: [],
          eventSelections: [],
          expectedVersion: null,
          overrideReason: "Dijawab lewat telepon",
          status: "DECLINED",
        },
        url: `/api/admin/invitations/${ids[0]}/rsvp`,
      });
    expect(answered.statusCode, answered.body).toBe(200);
    // The preview read before the answer can no longer be recorded.
    expect((await confirm(ids[0]!, randomUUID())).statusCode).toBe(409);
    expect((await prepared(ids[0]!)).statusCode).toBe(409);
    // The unanswered neighbour still qualifies.
    expect((await prepared(ids[1]!)).statusCode).toBe(200);
    expect((await confirm(ids[1]!, randomUUID())).statusCode).toBe(200);
    expect(await prisma.invitationReminder.count()).toBe(1);
  });

  it("rejects bad input, unknown invitations and missing CSRF", async () => {
    const id = await seed("Keluarga Validasi");
    for (const payload of [
      {},
      { operationId: "not-a-uuid" },
      { operationId: randomUUID(), extra: true },
    ])
      expect((await inject(owner, "POST", id, payload)).statusCode).toBe(400);

    expect((await prepared(randomUUID())).statusCode).toBe(404);
    expect((await prepared("not-a-uuid")).statusCode).toBe(404);
    expect((await confirm(randomUUID(), randomUUID())).statusCode).toBe(404);

    const noCsrf = await inject(
      owner,
      "POST",
      id,
      { operationId: randomUUID() },
      { "x-csrf-token": "" },
    );
    expect(noCsrf.statusCode).toBe(403);
    expect(await prisma.invitationReminder.count()).toBe(0);
  });
});
