import "reflect-metadata";
import { randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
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
import { fillMessageTemplate, TANPA_RSVP_MESSAGE } from "./message-template.js";

const ADMIN_ORIGIN = "http://localhost:3001";
const CREDENTIAL_SECRET = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
const PREVIEW_URL = "/api/admin/invitations/rsvp-without-guest/preview";
const APPLY_URL = "/api/admin/invitations/rsvp-without-guest";

const prisma = new PrismaClient({ adapter: new PrismaPg(getDatabaseUrl()) });
const tokenService = new AdminSessionTokenService();

async function cleanDatabase() {
  await prisma.walkinRegistration.deleteMany();
  await prisma.receptionAction.deleteMany();
  await prisma.checkinRecord.deleteMany();
  await prisma.guestImportPreview.deleteMany();
  await prisma.adminActivityEvent.deleteMany();
  await prisma.guestImportBatch.deleteMany();
  await prisma.checkinPass.deleteMany();
  await prisma.invitationReminder.deleteMany();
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
  await prisma.event.deleteMany();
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

describe("bulk Tanpa RSVP (rsvp-without-guest)", () => {
  let app: NestFastifyApplication;
  let credentialService: CredentialService;
  let owner: Awaited<ReturnType<typeof createSession>>;
  let reception: { id: string };
  let blessing: { id: string };
  let dinner: { id: string };

  const inject = (options: {
    headers: Record<string, string>;
    method: "GET" | "POST" | "PUT";
    payload?: object;
    url: string;
  }) => app.getHttpAdapter().getInstance().inject(options);
  const preview = (invitationIds: string[], headers = owner.headers) =>
    inject({
      headers,
      method: "POST",
      payload: { invitationIds },
      url: PREVIEW_URL,
    });
  const apply = (items: object[], headers = owner.headers) =>
    inject({ headers, method: "POST", payload: { items }, url: APPLY_URL });
  const get = (url: string) =>
    inject({ headers: { cookie: owner.headers.cookie }, method: "GET", url });

  async function seed(
    displayName: string,
    options: {
      events?: string[];
      status?: InvitationStatus;
      allowPlusOne?: boolean;
      maxAdditionalChildren?: number;
      messageTemplateId?: string;
    } = {},
  ) {
    const id = randomUUID();
    const credential = credentialService.deriveCredential({
      namespace: "invitation",
      stableId: id,
      version: 1,
    });
    const invitation = await prisma.invitation.create({
      data: {
        allowPlusOne: options.allowPlusOne ?? true,
        archivedAt:
          options.status === InvitationStatus.ARCHIVED ? new Date() : null,
        displayName,
        id,
        invitationEvents: {
          create: (options.events ?? [reception.id, blessing.id]).map(
            (eventId) => ({ eventId }),
          ),
        },
        invitees: {
          create: { category: "ADULT", displayOrder: 1, fullName: displayName },
        },
        maxAdditionalChildren: options.maxAdditionalChildren ?? 2,
        messageTemplateId: options.messageTemplateId ?? null,
        publicTokenHash: credentialService.hashCredential(credential),
        publicTokenVersion: 1,
        status: options.status ?? InvitationStatus.ACTIVE,
      },
      include: { invitees: true },
    });
    return { credential, id, inviteeId: invitation.invitees[0]!.id };
  }

  function item(
    household: { id: string; inviteeId: string },
    expectedVersion: number | null,
    party = { partner: true, children: 2 },
    eventIds = [reception.id, blessing.id],
  ) {
    const total = 1 + Number(party.partner) + party.children;
    return {
      attendees: [
        { inviteeId: household.inviteeId, quantity: 1, type: "NAMED_INVITEE" },
        ...(party.partner ? [{ quantity: 1, type: "PLUS_ONE" }] : []),
        ...(party.children
          ? [{ quantity: party.children, type: "ADDITIONAL_CHILD" }]
          : []),
      ],
      eventSelections: eventIds.map((eventId) => ({
        attending: true,
        eventId,
        expectedAttendeeCount: total,
      })),
      expectedVersion,
      invitationId: household.id,
    };
  }

  async function walkIn(invitationId: string) {
    const operationId = randomUUID();
    await prisma.receptionAction.create({
      data: {
        actorRole: "OWNER",
        eventId: reception.id,
        invitationId,
        kind: "WALKIN",
        operationId,
        operatorId: owner.user.id,
        payloadHash: "synthetic",
        reason: "synthetic",
        receipt: {},
        verificationMethod: "MANUAL",
      },
    });
    await prisma.walkinRegistration.create({
      data: {
        affiliation: "synthetic",
        arrivingCount: 1,
        companionCount: 0,
        expectedCount: 1,
        invitationId,
        leadName: "Synthetic Walk-in",
        operationId,
        reviewedMatchIds: [],
      },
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
      { logger: false },
    );
    configureApp(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    credentialService = app.get(CredentialService);
  });

  beforeEach(async () => {
    process.env.ADMIN_ORIGIN = ADMIN_ORIGIN;
    await cleanDatabase();
    owner = await createSession(AdminRole.OWNER);
    const event = (name: string, displayOrder: number, rsvpRequired = true) =>
      prisma.event.create({
        data: {
          displayOrder,
          name,
          rsvpRequired,
          slug: `${name.toLowerCase().replaceAll(" ", "-")}-${randomUUID()}`,
          startsAt: new Date(`2027-01-1${displayOrder}T03:00:00.000Z`),
        },
      });
    blessing = await event("Pemberkatan", 1);
    reception = await event("Resepsi", 2);
    dinner = await event("Makan Malam", 3, false);
  });

  afterAll(async () => {
    await cleanDatabase();
    await app.close();
    await prisma.$disconnect();
  });

  it("previews eligible households with their sessions and party, and skips the rest with a reason", async () => {
    const fresh = await seed("Keluarga Baru", { maxAdditionalChildren: 1 });
    const pending = await seed("Keluarga Menunggu", { allowPlusOne: false });
    await prisma.rSVP.create({
      data: { invitationId: pending.id, status: RSVPStatus.PENDING },
    });
    const answered = await seed("Keluarga Jawab");
    await prisma.rSVP.create({
      data: {
        invitationId: answered.id,
        status: RSVPStatus.DECLINED,
        submittedAt: new Date(),
      },
    });
    const adminAnswered = await seed("Keluarga Admin");
    await prisma.rSVP.create({
      data: {
        invitationId: adminAnswered.id,
        status: RSVPStatus.ACCEPTED,
        submittedAt: new Date(),
        submittedByAdminUserId: owner.user.id,
      },
    });
    const archived = await seed("Keluarga Arsip", {
      status: InvitationStatus.ARCHIVED,
    });
    const noSession = await seed("Keluarga Makan", { events: [dinner.id] });
    const checkedIn = await seed("Keluarga Datang");
    await walkIn(checkedIn.id);
    const missing = randomUUID();

    const response = await preview([
      fresh.id,
      pending.id,
      answered.id,
      adminAnswered.id,
      archived.id,
      noSession.id,
      checkedIn.id,
      missing,
    ]);

    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().items).toEqual([
      {
        childLimit: 5,
        displayName: "Keluarga Baru",
        invitationId: fresh.id,
        inviteeId: fresh.inviteeId,
        outcome: "ELIGIBLE",
        partnerAllowed: true,
        prefill: { childrenAttending: 1, partnerAttending: true },
        rsvpVersion: null,
        sessions: [
          {
            eventId: blessing.id,
            name: "Pemberkatan",
            startsAt: "2027-01-11T03:00:00.000Z",
          },
          {
            eventId: reception.id,
            name: "Resepsi",
            startsAt: "2027-01-12T03:00:00.000Z",
          },
        ],
      },
      expect.objectContaining({
        invitationId: pending.id,
        outcome: "ELIGIBLE",
        partnerAllowed: false,
        prefill: { childrenAttending: 2, partnerAttending: false },
        rsvpVersion: 1,
      }),
      {
        displayName: "Keluarga Jawab",
        invitationId: answered.id,
        outcome: "SKIPPED",
        reason: "ANSWERED",
      },
      {
        displayName: "Keluarga Admin",
        invitationId: adminAnswered.id,
        outcome: "SKIPPED",
        reason: "ANSWERED",
      },
      {
        displayName: "Keluarga Arsip",
        invitationId: archived.id,
        outcome: "SKIPPED",
        reason: "ARCHIVED",
      },
      {
        displayName: "Keluarga Makan",
        invitationId: noSession.id,
        outcome: "SKIPPED",
        reason: "NO_RSVP_SESSION",
      },
      {
        displayName: "Keluarga Datang",
        invitationId: checkedIn.id,
        outcome: "SKIPPED",
        reason: "DISABLED",
      },
      {
        displayName: null,
        invitationId: missing,
        outcome: "SKIPPED",
        reason: "NOT_FOUND",
      },
    ]);
    expect(await prisma.rSVP.count()).toBe(3);
  });

  it("saves each eligible household on its own, never overwrites, and reruns as skipped", async () => {
    const fresh = await seed("Keluarga Baru");
    const pending = await seed("Keluarga Menunggu");
    await prisma.rSVP.create({
      data: { invitationId: pending.id, status: RSVPStatus.PENDING },
    });
    const stale = await seed("Keluarga Basi");
    await prisma.rSVP.create({
      data: { invitationId: stale.id, status: RSVPStatus.PENDING, version: 2 },
    });
    const guest = await seed("Keluarga Tamu");
    const archived = await seed("Keluarga Arsip", {
      status: InvitationStatus.ARCHIVED,
    });
    const tooMany = await seed("Keluarga Ramai");
    const items = [
      {
        ...item(fresh, null),
        eventSelections: [
          { attending: true, eventId: reception.id, expectedAttendeeCount: 4 },
          { attending: true, eventId: blessing.id, expectedAttendeeCount: 2 },
        ],
      },
      item(pending, 1, { children: 0, partner: false }, [reception.id]),
      item(stale, 1),
      item(guest, null),
      item(archived, null),
      item(tooMany, null, { children: 6, partner: true }),
    ];
    // The guest answers between the OWNER's preview and apply.
    await prisma.rSVP.create({
      data: {
        invitationId: guest.id,
        status: RSVPStatus.ACCEPTED,
        submittedAt: new Date(),
      },
    });

    const response = await apply(items);

    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().results).toEqual([
      { invitationId: fresh.id, outcome: "SAVED", rsvpVersion: 1 },
      { invitationId: pending.id, outcome: "SAVED", rsvpVersion: 2 },
      expect.objectContaining({
        code: "RSVP_VERSION_CONFLICT",
        invitationId: stale.id,
        outcome: "CONFLICT",
      }),
      expect.objectContaining({
        code: "ANSWERED",
        invitationId: guest.id,
        outcome: "SKIPPED",
      }),
      expect.objectContaining({
        code: "ARCHIVED",
        invitationId: archived.id,
        outcome: "SKIPPED",
      }),
      expect.objectContaining({
        code: "ADDITIONAL_CHILD_LIMIT_EXCEEDED",
        invitationId: tooMany.id,
        outcome: "INVALID",
      }),
    ]);
    for (const result of response.json().results) {
      expect(typeof (result.message ?? "")).toBe("string");
    }

    const rows = await prisma.rSVP.findMany({
      include: { attendees: true, eventSelections: true },
    });
    const byInvitation = new Map(rows.map((row) => [row.invitationId, row]));
    expect(byInvitation.get(fresh.id)).toMatchObject({
      guestSelfServiceDisabled: true,
      status: RSVPStatus.ACCEPTED,
      submittedByAdminUserId: owner.user.id,
    });
    expect(byInvitation.get(pending.id)).toMatchObject({
      guestSelfServiceDisabled: true,
      status: RSVPStatus.ACCEPTED,
    });
    for (const [household, submitted] of [
      [fresh, items[0]!],
      [pending, items[1]!],
    ] as const) {
      const saved = byInvitation.get(household.id)!;
      expect(
        saved.eventSelections
          .map(({ attending, eventId, expectedAttendeeCount }) => ({
            attending,
            eventId,
            expectedAttendeeCount,
          }))
          .sort((a, b) => a.eventId.localeCompare(b.eventId)),
      ).toEqual(
        [...submitted.eventSelections].sort((a, b) =>
          a.eventId.localeCompare(b.eventId),
        ),
      );
      expect(
        saved.attendees
          .map(({ attendeeType, inviteeId, quantity }) => ({
            ...(inviteeId ? { inviteeId } : {}),
            quantity,
            type: attendeeType,
          }))
          .sort((a, b) => a.type.localeCompare(b.type)),
      ).toEqual(
        [...submitted.attendees].sort((a, b) => a.type.localeCompare(b.type)),
      );
    }
    expect(byInvitation.get(stale.id)).toMatchObject({
      guestSelfServiceDisabled: false,
      status: RSVPStatus.PENDING,
      version: 2,
    });
    expect(byInvitation.get(guest.id)).toMatchObject({
      guestSelfServiceDisabled: false,
      status: RSVPStatus.ACCEPTED,
      version: 1,
    });
    expect(byInvitation.has(archived.id)).toBe(false);
    expect(byInvitation.has(tooMany.id)).toBe(false);

    const audit = await prisma.rsvpChangeEvent.findMany({
      orderBy: { invitationId: "asc" },
    });
    expect(audit).toHaveLength(2);
    for (const event of audit) {
      expect(event).toMatchObject({
        action: "OWNER_OVERRIDE",
        actorAdminUserId: owner.user.id,
        overrideReason: "Tanpa RSVP (massal)",
      });
      expect(event.updatedValues).toMatchObject({
        guestSelfServiceDisabled: true,
        status: "ACCEPTED",
      });
    }

    const rerun = await apply([item(fresh, null), item(pending, 2)]);
    expect(rerun.statusCode).toBe(200);
    expect(rerun.json().results).toEqual([
      expect.objectContaining({
        code: "ANSWERED",
        invitationId: fresh.id,
        outcome: "SKIPPED",
      }),
      expect.objectContaining({
        code: "ANSWERED",
        invitationId: pending.id,
        outcome: "SKIPPED",
      }),
    ]);
    expect(await prisma.rsvpChangeEvent.count()).toBe(2);
  });

  it("is OWNER-only and rejects malformed bodies without writing", async () => {
    const manager = await createSession(AdminRole.INVITATION_MANAGER);
    const fresh = await seed("Keluarga Baru");

    expect((await preview([fresh.id], manager.headers)).statusCode).toBe(403);
    expect((await apply([item(fresh, null)], manager.headers)).statusCode).toBe(
      403,
    );
    expect((await preview([])).statusCode).toBe(400);
    expect((await preview([fresh.id, fresh.id])).statusCode).toBe(400);
    expect(
      (await preview(Array.from({ length: 101 }, () => randomUUID())))
        .statusCode,
    ).toBe(400);
    expect((await apply([])).statusCode).toBe(400);
    expect(
      (await apply([item(fresh, null), item(fresh, null)])).statusCode,
    ).toBe(400);
    expect(
      (await apply([{ ...item(fresh, null), status: "DECLINED" }])).statusCode,
    ).toBe(400);
    expect(await prisma.rSVP.count()).toBe(0);
  });

  it("sends the assigned template without its RSVP ask, single and bulk", async () => {
    const template = (name: string, body: string, archived = false) =>
      prisma.messageTemplate.create({
        data: {
          archivedAt: archived ? new Date() : null,
          body,
          name,
          nameKey: name.toLowerCase(),
        },
      });
    const sender = await template(
      "Pengirim Keluarga Contoh",
      "Dear [Nama],\n\nKami sekeluarga mengundang Anda di pernikahan putra kami.\n\nDetail acara:\n[LINK UNDANGAN]\n\nMohon konfirmasi kehadiran sebelum [BATAS RSVP]. Jawaban dapat diubah lewat tautan di atas.\n\nSalam hangat,\nKeluarga Contoh",
    );
    const tangled = await template(
      "Satu Paragraf",
      "Halo [nama], mohon RSVP lewat [link undangan]",
    );
    const archived = await template(
      "Lama",
      "Halo [nama]\n[link undangan]",
      true,
    );
    const bulk = await seed("Keluarga Massal", {
      messageTemplateId: sender.id,
    });
    const single = await seed("Keluarga Satu", {
      messageTemplateId: sender.id,
    });
    const unsafe = await seed("Keluarga Rumit", {
      messageTemplateId: tangled.id,
    });
    const old = await seed("Keluarga Arsip", {
      messageTemplateId: archived.id,
    });
    const pending = await seed("Keluarga Menunggu", {
      messageTemplateId: sender.id,
    });
    const saved = await apply([
      item(bulk, null),
      item(unsafe, null),
      item(old, null),
    ]);
    expect(
      saved.json().results.map((r: { outcome: string }) => r.outcome),
    ).toEqual(["SAVED", "SAVED", "SAVED"]);
    const put = await inject({
      headers: owner.headers,
      method: "PUT",
      payload: {
        ...item(single, null),
        guestSelfServiceDisabled: true,
        invitationId: undefined,
        overrideReason: "Dikabari lewat telepon",
        status: "ACCEPTED",
      },
      url: `/api/admin/invitations/${single.id}/rsvp`,
    });
    expect(put.statusCode, put.body).toBe(200);

    const adapted = (name: string, link: string) =>
      `Dear ${name},\n\nKami sekeluarga mengundang Anda di pernikahan putra kami.\n\nDetail acara:\n${link}\n\nSalam hangat,\nKeluarga Contoh`;
    const fixed = (name: string, link: string) =>
      fillMessageTemplate(TANPA_RSVP_MESSAGE, { link, name });
    const expected = [
      [
        bulk,
        "Keluarga Massal",
        "Pengirim Keluarga Contoh (tanpa RSVP)",
        adapted,
      ],
      [
        single,
        "Keluarga Satu",
        "Pengirim Keluarga Contoh (tanpa RSVP)",
        adapted,
      ],
      [
        unsafe,
        "Keluarga Rumit",
        "Undangan tanpa RSVP (template Satu Paragraf tidak dapat disesuaikan)",
        fixed,
      ],
      [old, "Keluarga Arsip", "Undangan tanpa RSVP", fixed],
    ] as const;
    const exported = await get("/api/admin/message-template/export.xlsx");
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(exported.rawPayload as unknown as ExcelJS.Buffer);
    const rows: unknown[][] = [];
    book
      .getWorksheet("Daftar undangan")!
      .eachRow((row) => rows.push((row.values as unknown[]).slice(1)));
    for (const [household, name, label, message] of expected) {
      const link = (
        await get(`/api/admin/invitations/${household.id}/public-url`)
      ).json().publicUrl as string;
      const prepared = (
        await get(`/api/admin/distribution/${household.id}/prepared`)
      ).json();
      expect(prepared.messageLabel, name).toBe(label);
      expect(prepared.message, name).toBe(message(name, link));
      expect(prepared.message).not.toMatch(/rsvp|konfirmasi|ubah|WIB|\[/i);
      const row = rows.find((r) => r[0] === name)!;
      expect([row[2], row[4]], name).toEqual([label, prepared.message]);
    }
    const waiting = (
      await get(`/api/admin/distribution/${pending.id}/prepared`)
    ).json();
    expect(waiting.messageLabel).toBe("Pengirim Keluarga Contoh");
    expect(waiting.message).toContain("Mohon konfirmasi kehadiran sebelum ");
    expect(
      await prisma.messageTemplate.findUniqueOrThrow({
        where: { id: sender.id },
      }),
    ).toMatchObject({
      body: sender.body,
      version: 1,
    });
  });

  it("treats a bulk-saved household like a single Tanpa RSVP everywhere", async () => {
    const known = await seed("Keluarga Dikenal");
    const saved = await apply([item(known, null)]);
    expect(saved.json().results[0].outcome).toBe("SAVED");

    const publicUrl = (
      await get(`/api/admin/invitations/${known.id}/public-url`)
    ).json().publicUrl as string;
    const prepared = await get(`/api/admin/distribution/${known.id}/prepared`);
    expect(prepared.statusCode, prepared.body).toBe(200);
    expect(prepared.json().message).toBe(
      fillMessageTemplate(TANPA_RSVP_MESSAGE, {
        link: publicUrl,
        name: "Keluarga Dikenal",
      }),
    );
    const exported = await get("/api/admin/message-template/export.xlsx");
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(exported.rawPayload as unknown as ExcelJS.Buffer);
    const row = book.getWorksheet("Daftar undangan")!.getRow(2)
      .values as unknown[];
    expect(row.slice(1)[2]).toBe("Undangan tanpa RSVP");

    const catering = (await get("/api/admin/reports/catering/live")).json()
      .totals.events as { id: string; rsvpExpected: number }[];
    expect(catering.find(({ id }) => id === reception.id)?.rsvpExpected).toBe(
      4,
    );

    const publicGet = await inject({
      headers: {},
      method: "GET",
      url: `/api/public/invitations/${known.credential}/rsvp`,
    });
    expect(publicGet.statusCode).toBe(422);
    expect(publicGet.json().error.code).toBe("RSVP_NOT_REQUIRED");
    const publicPut = await inject({
      headers: { origin: "http://localhost:3000" },
      method: "PUT",
      payload: {
        ...item(known, 1),
        status: "ACCEPTED",
        invitationId: undefined,
      },
      url: `/api/public/invitations/${known.credential}/rsvp`,
    });
    expect(publicPut.statusCode).toBe(422);
    const projection = await inject({
      headers: {},
      method: "GET",
      url: `/api/public/invitations/${known.credential}`,
    });
    expect(projection.json().invitation.rsvpRequired).toBe(false);

    expect(
      (await get(`/api/admin/invitations/${known.id}/reminders`)).statusCode,
    ).toBe(409);

    const edited = await inject({
      headers: owner.headers,
      method: "PUT",
      payload: {
        ...item(known, 1, { children: 0, partner: false }),
        invitationId: undefined,
        overrideReason: "Koreksi",
        status: "ACCEPTED",
      },
      url: `/api/admin/invitations/${known.id}/rsvp`,
    });
    expect(edited.statusCode, edited.body).toBe(200);
    expect(
      await prisma.rSVP.findUniqueOrThrow({
        where: { invitationId: known.id },
      }),
    ).toMatchObject({ guestSelfServiceDisabled: true, version: 2 });
  });
  it("leaves a guest or single admin answer from between preview and apply untouched", async () => {
    const guest = await seed("Keluarga Tamu");
    const admin = await seed("Keluarga Admin");
    const listed = await preview([guest.id, admin.id]);
    expect(
      listed.json().items.map((entry: { outcome: string }) => entry.outcome),
    ).toEqual(["ELIGIBLE", "ELIGIBLE"]);

    const guestAnswer = await inject({
      headers: { origin: "http://localhost:3000" },
      method: "PUT",
      payload: {
        ...item(guest, null, { children: 0, partner: false }, [reception.id]),
        invitationId: undefined,
        status: "ACCEPTED",
      },
      url: `/api/public/invitations/${guest.credential}/rsvp`,
    });
    expect(guestAnswer.statusCode, guestAnswer.body).toBe(200);
    const adminAnswer = await inject({
      headers: owner.headers,
      method: "PUT",
      payload: {
        ...item(admin, null, { children: 0, partner: true }, [blessing.id]),
        invitationId: undefined,
        overrideReason: "Dijawab lewat telepon",
        status: "ACCEPTED",
      },
      url: `/api/admin/invitations/${admin.id}/rsvp`,
    });
    expect(adminAnswer.statusCode, adminAnswer.body).toBe(200);
    const before = await prisma.rSVP.findMany({
      include: { attendees: true, eventSelections: true },
      orderBy: { invitationId: "asc" },
    });

    const response = await apply([item(guest, null), item(admin, null)]);

    expect(response.statusCode, response.body).toBe(200);
    expect(
      response
        .json()
        .results.map((r: { code: string; outcome: string }) => [
          r.outcome,
          r.code,
        ]),
    ).toEqual([
      ["SKIPPED", "ANSWERED"],
      ["SKIPPED", "ANSWERED"],
    ]);
    const after = await prisma.rSVP.findMany({
      include: { attendees: true, eventSelections: true },
      orderBy: { invitationId: "asc" },
    });
    expect(after).toEqual(before);
    expect(after.map((row) => row.guestSelfServiceDisabled)).toEqual([
      false,
      false,
    ]);
    expect(
      await prisma.rsvpChangeEvent.count({
        where: { overrideReason: "Tanpa RSVP (massal)" },
      }),
    ).toBe(0);
  });

  it("refuses bad counts, sessions the household cannot answer and unknown ids per item", async () => {
    const overCount = await seed("Keluarga Lebih");
    const noRsvpSession = await seed("Keluarga Makan", {
      events: [reception.id, dinner.id],
    });
    const notInvited = await seed("Keluarga Resepsi", {
      events: [reception.id],
    });
    const fine = await seed("Keluarga Baik");
    const missing = { id: randomUUID(), inviteeId: randomUUID() };

    const response = await apply([
      {
        ...item(overCount, null, { children: 0, partner: false }),
        eventSelections: [
          { attending: true, eventId: reception.id, expectedAttendeeCount: 3 },
        ],
      },
      item(noRsvpSession, null, { children: 0, partner: false }, [
        reception.id,
        dinner.id,
      ]),
      item(notInvited, null, { children: 0, partner: false }, [
        reception.id,
        blessing.id,
      ]),
      item(missing, null),
      item(fine, null, { children: 1, partner: false }, [blessing.id]),
    ]);

    expect(response.statusCode, response.body).toBe(200);
    const results = response.json().results as {
      invitationId: string;
      outcome: string;
      code?: string;
    }[];
    expect(results.map(({ outcome }) => outcome)).toEqual([
      "INVALID",
      "INVALID",
      "INVALID",
      "SKIPPED",
      "SAVED",
    ]);
    expect(results[3]).toMatchObject({ code: "NOT_FOUND" });
    expect(
      (await prisma.rSVP.findMany()).map((row) => row.invitationId),
    ).toEqual([fine.id]);
    expect(
      (await apply([{ ...item(fine, null), expectedVersion: 0 }])).statusCode,
    ).toBe(400);
    const zero = await seed("Keluarga Nol");
    const zeroCount = await apply([
      {
        ...item(zero, null),
        eventSelections: [
          { attending: true, eventId: reception.id, expectedAttendeeCount: 0 },
        ],
      },
    ]);
    expect(zeroCount.statusCode, zeroCount.body).toBe(200);
    expect(zeroCount.json().results[0].outcome).toBe("INVALID");
    expect(await prisma.rSVP.count({ where: { invitationId: zero.id } })).toBe(
      0,
    );
  });

  it("saves once when the response is lost and retried; an ordinary invitation keeps its RSVP", async () => {
    const known = await seed("Keluarga Dikenal");
    const control = await seed("Keluarga Biasa");
    const guestAnswer = await inject({
      headers: { origin: "http://localhost:3000" },
      method: "PUT",
      payload: {
        ...item(control, null, { children: 0, partner: true }, [reception.id]),
        invitationId: undefined,
        status: "ACCEPTED",
      },
      url: `/api/public/invitations/${control.credential}/rsvp`,
    });
    expect(guestAnswer.statusCode, guestAnswer.body).toBe(200);
    const controlMessage = (
      await get(`/api/admin/distribution/${control.id}/prepared`)
    ).json().message;
    const controlBefore = await prisma.rSVP.findUniqueOrThrow({
      include: { attendees: true, eventSelections: true },
      where: { invitationId: control.id },
    });

    // The server commits, but the OWNER's browser never sees this response.
    const listed = await preview([known.id]);
    expect(listed.json().items[0].outcome).toBe("ELIGIBLE");
    const submitted = item(known, null, { children: 1, partner: true });
    expect((await apply([submitted])).statusCode).toBe(200);
    const totals = async () => ({
      catering: (await get("/api/admin/reports/catering/live")).json().totals
        .events,
      dashboard: (await get("/api/admin/dashboard")).json(),
    });
    const afterFirst = await totals();

    const again = await preview([known.id]);
    expect(again.json().items).toEqual([
      expect.objectContaining({ outcome: "SKIPPED", reason: "ANSWERED" }),
    ]);
    const retried = await apply([submitted]);
    expect(retried.json().results).toEqual([
      expect.objectContaining({ code: "ANSWERED", outcome: "SKIPPED" }),
    ]);

    expect(await prisma.rSVP.count({ where: { invitationId: known.id } })).toBe(
      1,
    );
    expect(
      await prisma.rsvpChangeEvent.findMany({
        select: { action: true },
        where: { invitationId: known.id },
      }),
    ).toEqual([{ action: "OWNER_OVERRIDE" }]);
    expect(await totals()).toEqual(afterFirst);
    const reception3 = (
      afterFirst.catering as { id: string; rsvpExpected: number }[]
    ).find(({ id }) => id === reception.id);
    expect(reception3?.rsvpExpected).toBe(3 + 2);

    expect(
      await prisma.rSVP.findUniqueOrThrow({
        include: { attendees: true, eventSelections: true },
        where: { invitationId: control.id },
      }),
    ).toEqual(controlBefore);
    expect(controlBefore.guestSelfServiceDisabled).toBe(false);
    expect(
      (await get(`/api/admin/distribution/${control.id}/prepared`)).json()
        .message,
    ).toBe(controlMessage);
    expect(controlMessage).not.toContain("tanpa RSVP");
    const controlRead = await inject({
      headers: {},
      method: "GET",
      url: `/api/public/invitations/${control.credential}/rsvp`,
    });
    expect(controlRead.statusCode, controlRead.body).toBe(200);
    const controlEdit = await inject({
      headers: { origin: "http://localhost:3000" },
      method: "PUT",
      payload: {
        ...item(control, 1, { children: 1, partner: true }, [reception.id]),
        invitationId: undefined,
        status: "ACCEPTED",
      },
      url: `/api/public/invitations/${control.credential}/rsvp`,
    });
    expect(controlEdit.statusCode, controlEdit.body).toBe(200);
  });
});
