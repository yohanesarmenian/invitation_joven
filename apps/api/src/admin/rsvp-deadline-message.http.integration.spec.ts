import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AppModule } from "../app.module.js";
import { configureApp } from "../app.setup.js";
import { AdminPasswordService } from "../auth/password.service.js";
import { AdminSessionTokenService } from "../auth/session-token.service.js";
import { getDatabaseUrl } from "../database/database-url.js";
import {
  AdminRole,
  AdminUserStatus,
  PrismaClient,
} from "../generated/prisma/client.js";
import { CredentialService } from "../security/credential.service.js";
import { fillMessageTemplate, TANPA_RSVP_MESSAGE } from "./message-template.js";

const ADMIN_ORIGIN = "http://localhost:3001";
const PUBLIC_ORIGIN = "http://localhost:3000";
const CREDENTIAL_SECRET = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
const GENERAL_TEMPLATE = "[Nama], balas sebelum [BATAS RSVP]: [LINK UNDANGAN]";
const GENERAL_DEADLINE = "2027-01-09T07:00:00.000Z"; // 9 Januari 2027 pukul 14.00 WIB
const OWN_DEADLINE = "2027-01-05T03:00:00.000Z"; // 5 Januari 2027 pukul 10.00 WIB

const prisma = new PrismaClient({ adapter: new PrismaPg(getDatabaseUrl()) });
const tokenService = new AdminSessionTokenService();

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
  await prisma.invitationDistribution.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.messageTemplateSideDefault.deleteMany();
  await prisma.messageTemplate.deleteMany();
  await prisma.invitationMessageTemplate.deleteMany();
  await prisma.event.deleteMany();
  await prisma.adminSession.deleteMany();
  await prisma.adminUser.deleteMany();
}

describe("effective RSVP deadline in personal messages", () => {
  let app: NestFastifyApplication;
  let credentialService: CredentialService;
  let original: {
    allowLateEdits: boolean;
    finalEditDeadlineAt: Date | null;
    initialDeadlineAt: Date | null;
  };
  let cookie: string;

  const get = (url: string) =>
    app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie, origin: ADMIN_ORIGIN },
        method: "GET",
        url,
      });

  const setGeneralDeadline = (initialDeadlineAt: Date | null) =>
    prisma.weddingRsvpPolicy.update({
      data: {
        allowLateEdits: false,
        finalEditDeadlineAt: null,
        initialDeadlineAt,
      },
      where: { id: 1 },
    });

  async function seed(displayName: string, rsvpDeadlineAt: Date | null) {
    const id = randomUUID();
    const credential = credentialService.deriveCredential({
      namespace: "invitation",
      stableId: id,
      version: 1,
    });
    await prisma.invitation.create({
      data: {
        displayName,
        id,
        publicTokenHash: credentialService.hashCredential(credential),
        publicTokenVersion: 1,
        rsvpDeadlineAt,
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
      { logger: false },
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
    await setGeneralDeadline(new Date(GENERAL_DEADLINE));
    await prisma.invitationMessageTemplate.create({
      data: { id: 1, template: GENERAL_TEMPLATE },
    });
    const user = await prisma.adminUser.create({
      data: {
        email: `owner-${randomUUID()}@example.com`,
        passwordHash: await new AdminPasswordService().hashPassword(
          "correct horse battery staple",
        ),
        roles: [AdminRole.OWNER],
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
    cookie = `admin_session=${tokens.sessionToken}`;
  });

  afterAll(async () => {
    await cleanDatabase();
    await prisma.weddingRsvpPolicy.update({ data: original, where: { id: 1 } });
    await app.close();
    await prisma.$disconnect();
  });

  it("uses the invitation's own deadline, else the general one, in every message source", async () => {
    const own = await seed("Keluarga Sendiri", new Date(OWN_DEADLINE));
    const general = await seed("Keluarga Umum", null);

    const link = async (id: string, deadline: string) => {
      const response = await get(`/api/admin/invitations/${id}/public-url`);
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json().effectiveRsvpDeadlineAt).toBe(deadline);
      return response.json().publicUrl as string;
    };
    const ownUrl = await link(own, OWN_DEADLINE);
    const generalUrl = await link(general, GENERAL_DEADLINE);

    const prepared = async (id: string) => {
      const response = await get(`/api/admin/distribution/${id}/prepared`);
      expect(response.statusCode, response.body).toBe(200);
      return response.json();
    };
    expect(await prepared(own)).toMatchObject({
      effectiveRsvpDeadlineAt: OWN_DEADLINE,
      message: `Keluarga Sendiri, balas sebelum 5 Januari 2027 pukul 10.00 WIB: ${ownUrl}`,
    });
    expect(await prepared(general)).toMatchObject({
      effectiveRsvpDeadlineAt: GENERAL_DEADLINE,
      message: `Keluarga Umum, balas sebelum 9 Januari 2027 pukul 14.00 WIB: ${generalUrl}`,
    });

    const exported = await get("/api/admin/message-template/export.xlsx");
    expect(exported.statusCode).toBe(200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(exported.rawPayload as unknown as ExcelJS.Buffer);
    const rows = book
      .getWorksheet("Daftar undangan")!
      .getSheetValues()
      .slice(2)
      .map((row) => (row as unknown[]).slice(1));
    expect(rows.map((row) => [row[0], row[4]])).toEqual([
      [
        "Keluarga Sendiri",
        `Keluarga Sendiri, balas sebelum 5 Januari 2027 pukul 10.00 WIB: ${ownUrl}`,
      ],
      [
        "Keluarga Umum",
        `Keluarga Umum, balas sebelum 9 Januari 2027 pukul 14.00 WIB: ${generalUrl}`,
      ],
    ]);
  });

  it("reports a recorded answer per session instead of asking an answered family to RSVP again", async () => {
    const event = (
      slug: string,
      name: string,
      displayOrder: number,
      data: { isActive?: boolean; rsvpRequired?: boolean } = {},
    ) => prisma.event.create({ data: { ...data, displayOrder, name, slug } });
    const blessing = await event("pemberkatan-pesan", "Pemberkatan", 1);
    const reception = await event("resepsi-pesan", "Resepsi", 2);
    const retired = await event("sesi-lama", "Sesi Lama", 3, {
      isActive: false,
    });
    const noRsvp = await event("makan-malam", "Makan Malam", 4, {
      rsvpRequired: false,
    });
    const accepted = await seed("Keluarga Hadir", null);
    const stale = await seed("Keluarga Sesi Lama", null);
    const declined = await seed("Keluarga Absen", null);
    const pending = await seed("Keluarga Belum", null);
    const known = await seed("Keluarga Dikenal", null);
    const answer = (
      invitationId: string,
      status: "ACCEPTED" | "DECLINED" | "PENDING",
      selections: [eventId: string, count: number][] = [],
      guestSelfServiceDisabled = false,
    ) =>
      prisma.rSVP.create({
        data: {
          guestSelfServiceDisabled,
          eventSelections: {
            create: selections.map(([eventId, expectedAttendeeCount]) => ({
              attending: true,
              eventId,
              expectedAttendeeCount,
            })),
          },
          invitationId,
          status,
          submittedAt: status === "PENDING" ? null : new Date(),
        },
      });
    await answer(accepted, "ACCEPTED", [
      [reception.id, 4],
      [retired.id, 3],
      [noRsvp.id, 4],
      [blessing.id, 2],
    ]);
    await answer(stale, "ACCEPTED", [[retired.id, 2]]);
    await answer(declined, "DECLINED");
    await answer(pending, "PENDING");
    await answer(known, "ACCEPTED", [[blessing.id, 2]], true);
    const url = async (id: string) =>
      (await get(`/api/admin/invitations/${id}/public-url`)).json()
        .publicUrl as string;
    const recorded = (answer: string, link: string) =>
      `Halo [nama],\n\n${answer}\n\nJawaban Anda dapat dilihat lewat tautan undangan berikut. Bila perlu mengubahnya dan perubahan sudah tidak tersedia di sana, silakan hubungi kami.\n${link}`;
    const expected = {
      [accepted]: recorded(
        "Terima kasih, konfirmasi kehadiran Anda sudah kami catat:\n- Pemberkatan: 2 orang\n- Resepsi: 4 orang",
        await url(accepted),
      ).replace("[nama]", "Keluarga Hadir"),
      [stale]: recorded(
        "Terima kasih, konfirmasi kehadiran Anda sudah kami catat.",
        await url(stale),
      ).replace("[nama]", "Keluarga Sesi Lama"),
      [declined]: recorded(
        "Terima kasih sudah memberi kabar. Kami mencatat Anda berhalangan hadir.",
        await url(declined),
      ).replace("[nama]", "Keluarga Absen"),
      [pending]: `Keluarga Belum, balas sebelum 9 Januari 2027 pukul 14.00 WIB: ${await url(pending)}`,
      [known]: fillMessageTemplate(TANPA_RSVP_MESSAGE, {
        link: await url(known),
        name: "Keluarga Dikenal",
      }),
    };
    for (const [id, message] of Object.entries(expected)) {
      const response = await get(`/api/admin/distribution/${id}/prepared`);
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json().message).toBe(message);
    }

    const detail = await get(`/api/admin/invitations/${accepted}`);
    expect(
      detail
        .json()
        .invitation.rsvp.attendingEvents.map(
          (event: { name: string; expectedAttendeeCount: number }) => [
            event.name,
            event.expectedAttendeeCount,
          ],
        ),
    ).toEqual([
      ["Pemberkatan", 2],
      ["Resepsi", 4],
      ["Sesi Lama", 3],
      ["Makan Malam", 4],
    ]);

    const exported = await get("/api/admin/message-template/export.xlsx");
    expect(exported.statusCode).toBe(200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(exported.rawPayload as unknown as ExcelJS.Buffer);
    const rows = book
      .getWorksheet("Daftar undangan")!
      .getSheetValues()
      .slice(2)
      .map((row) => (row as unknown[]).slice(1));
    expect(rows.map((row) => [row[0], row[2], row[4]])).toEqual([
      ["Keluarga Absen", "Konfirmasi kehadiran", expected[declined]],
      ["Keluarga Belum", "Pesan umum", expected[pending]],
      ["Keluarga Dikenal", "Undangan tanpa RSVP", expected[known]],
      ["Keluarga Hadir", "Konfirmasi kehadiran", expected[accepted]],
      ["Keluarga Sesi Lama", "Konfirmasi kehadiran", expected[stale]],
    ]);
  });

  it("says tanpa batas waktu when neither deadline is set", async () => {
    await setGeneralDeadline(null);
    const id = await seed("Keluarga Bebas", null);
    const url = await get(`/api/admin/invitations/${id}/public-url`);
    expect(url.json().effectiveRsvpDeadlineAt).toBeNull();
    expect(
      (await get(`/api/admin/distribution/${id}/prepared`)).json(),
    ).toMatchObject({
      effectiveRsvpDeadlineAt: null,
      message: `Keluarga Bebas, balas sebelum tanpa batas waktu: ${url.json().publicUrl}`,
    });
  });
});
