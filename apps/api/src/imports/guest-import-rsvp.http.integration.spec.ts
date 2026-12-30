import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import ExcelJS from "exceljs";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import {
  afterAll,
  afterEach,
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
import { AdminRole, PrismaClient } from "../generated/prisma/client.js";
import { PublicRsvpService } from "../invitations/public-rsvp.service.js";
import {
  fillMessageTemplate,
  TANPA_RSVP_MESSAGE,
} from "../admin/message-template.js";

const ADMIN_ORIGIN = "http://localhost:3001";
const CREDENTIAL_SECRET = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
const XLSX =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const BLESSING = "Pemberkatan Uji";
const RECEPTION = "Resepsi Uji";
const DINNER = "Makan Malam Uji";

const prisma = new PrismaClient({
  adapter: new PrismaPg(getDatabaseUrl()),
});
const passwordService = new AdminPasswordService();
const tokenService = new AdminSessionTokenService();

type Headers = Record<string, string>;
// A Nama di undangan, B Nama tamu, C Sesi, D Sesi kedua, E Pendamping,
// F Jumlah anak, H Templat Pesan, K Kehadiran, L Pasangan hadir, M Anak hadir,
// N Tanpa RSVP.
type Line = {
  name: string;
  template?: string;
  sessions: [string, string?];
  partner?: string;
  children?: string | number;
  rsvp?: [string, string?, (string | number)?, string?];
};
type PreviewRow = {
  errors: { column: string; message: string }[];
  parsed?: {
    displayName: string;
    rsvp?: {
      childrenAttending: number;
      eventNames?: string[];
      eventSlugs: string[];
      guestSelfServiceDisabled?: boolean;
      partnerAttending: boolean;
      status: string;
      totalGuests: number;
    };
  };
  rowNumber: number;
  status: string;
  warnings: { code: string }[];
};

async function cleanDatabase() {
  await prisma.guestImportPreview.deleteMany();
  await prisma.adminActivityEvent.deleteMany();
  await prisma.guestImportBatch.deleteMany();
  await prisma.rsvpChangeEvent.deleteMany();
  await prisma.rSVPEventSelection.deleteMany();
  await prisma.rSVPAttendee.deleteMany();
  await prisma.rSVP.deleteMany();
  await prisma.invitationEvent.deleteMany();
  await prisma.invitee.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.event.deleteMany();
  await prisma.messageTemplateSideDefault.deleteMany();
  await prisma.messageTemplate.deleteMany();
  await prisma.adminSession.deleteMany();
  await prisma.adminUser.deleteMany();
}

async function createSession(role: AdminRole): Promise<Headers> {
  const user = await prisma.adminUser.create({
    data: {
      email: `${role.toLowerCase()}-${randomUUID()}@example.com`,
      passwordHash: await passwordService.hashPassword("synthetic password"),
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
    cookie: `admin_session=${tokens.sessionToken}`,
    origin: ADMIN_ORIGIN,
    "x-csrf-token": tokens.csrfToken,
  };
}

function multipart(file: Buffer) {
  const boundary = `----rsvp-${randomUUID()}`;
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="tamu.xlsx"\r\nContent-Type: ${XLSX}\r\n\r\n`,
    ),
    file,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return {
    headers: {
      "content-length": String(payload.length),
      "content-type": `multipart/form-data; boundary=${boundary}`,
    },
    payload,
  };
}

describe("guest import with OWNER RSVP answers", () => {
  let app: NestFastifyApplication;
  let owner: Headers;
  let manager: Headers;

  const server = () => app.getHttpAdapter().getInstance();

  async function workbook(lines: Line[], headers: Headers = owner) {
    const response = await server().inject({
      headers: { cookie: headers.cookie! },
      method: "GET",
      url: "/api/admin/imports/guest/template?layout=simple",
    });
    expect(response.statusCode).toBe(200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(response.rawPayload as unknown as ExcelJS.Buffer);
    const sheet = book.getWorksheet("Daftar tamu")!;
    lines.forEach((line, i) => {
      const rsvp = line.rsvp ?? [];
      const cells = [
        line.name,
        line.name.replace("Keluarga ", ""),
        line.sessions[0],
        line.sessions[1] ?? "",
        line.partner ?? "",
        line.children ?? "",
        "",
        line.template ?? "",
        "",
        "",
        rsvp[0] ?? "",
        rsvp[1] ?? "",
        rsvp[2] ?? "",
        rsvp[3] ?? "",
      ];
      // Blank trailing cells would still count against a manager file's width.
      while (cells.at(-1) === "") cells.pop();
      sheet.getRow(i + 2).values = cells;
    });
    return Buffer.from(await book.xlsx.writeBuffer());
  }

  async function validate(file: Buffer, headers: Headers = owner) {
    const body = multipart(file);
    return server().inject({
      headers: { ...headers, ...body.headers },
      method: "POST",
      payload: body.payload,
      url: "/api/admin/imports/guest/validate",
    });
  }

  async function commit(
    previewId: string,
    rows: number[],
    headers: Headers = owner,
    acknowledged: number[] = [],
  ) {
    return server().inject({
      headers,
      method: "POST",
      payload: {
        acknowledgedWarningRowNumbers: acknowledged,
        includeRowNumbers: rows,
        previewId,
      },
      url: "/api/admin/imports/guest/commit",
    });
  }

  async function stored() {
    const invitations = await prisma.invitation.findMany({
      include: {
        rsvp: {
          include: {
            attendees: true,
            changes: true,
            eventSelections: { include: { event: true } },
          },
        },
      },
      orderBy: { displayName: "asc" },
    });
    return Object.fromEntries(
      invitations.map((invitation) => [
        invitation.displayName,
        invitation.rsvp && {
          action: invitation.rsvp.changes.map((c) => c.action),
          admin: invitation.rsvp.submittedByAdminUserId !== null,
          reason: invitation.rsvp.adminOverrideReason,
          sessions: Object.fromEntries(
            invitation.rsvp.eventSelections.map((s) => [
              s.event.name,
              s.expectedAttendeeCount,
            ]),
          ),
          status: invitation.rsvp.status,
        },
      ]),
    );
  }

  async function counts() {
    return {
      activities: await prisma.adminActivityEvent.count(),
      batches: await prisma.guestImportBatch.count(),
      changes: await prisma.rsvpChangeEvent.count(),
      invitations: await prisma.invitation.count(),
      passes: await prisma.checkinPass.count(),
      rsvps: await prisma.rSVP.count(),
    };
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
    await server().ready();
  });

  beforeEach(async () => {
    await cleanDatabase();
    await prisma.event.createMany({
      data: [
        { displayOrder: 1, name: BLESSING, slug: "pemberkatan-uji" },
        { displayOrder: 2, name: RECEPTION, slug: "resepsi-uji" },
        {
          displayOrder: 3,
          name: DINNER,
          rsvpRequired: false,
          slug: "makan-malam-uji",
        },
      ],
    });
    owner = await createSession(AdminRole.OWNER);
    manager = await createSession(AdminRole.INVITATION_MANAGER);
  });

  afterEach(() => vi.restoreAllMocks());

  afterAll(async () => {
    await cleanDatabase();
    await app.close();
    await prisma.$disconnect();
  });

  const lines: Line[] = [
    {
      name: "Keluarga Satu",
      rsvp: ["Hadir", "Tidak", 0],
      sessions: [BLESSING],
    },
    {
      children: 1,
      name: "Keluarga Tiga Pasangan",
      partner: "Ya",
      rsvp: ["Hadir", "Ya", 1],
      sessions: [RECEPTION],
    },
    {
      children: 2,
      name: "Keluarga Tiga Sendiri",
      partner: "Tidak",
      rsvp: ["Hadir", "Tidak", 2],
      sessions: [RECEPTION],
    },
    {
      children: 2,
      name: "Keluarga Empat",
      partner: "Ya",
      rsvp: ["Hadir", "Ya", 2],
      sessions: [BLESSING, RECEPTION],
    },
    {
      name: "Keluarga Campur",
      rsvp: ["Tidak hadir"],
      sessions: [RECEPTION, DINNER],
    },
    { name: "Keluarga Belum", sessions: [BLESSING] },
  ];

  it("previews and commits 1, 3, 3 and 4 guests and a decline as canonical RSVPs, once", async () => {
    const preview = await validate(await workbook(lines));
    expect(preview.statusCode, preview.body).toBe(201);
    const rows: PreviewRow[] = preview.json().rows;
    expect(rows.map((row) => [row.status, row.parsed?.rsvp])).toEqual([
      [
        "VALID",
        expect.objectContaining({
          eventNames: [BLESSING],
          status: "ACCEPTED",
          totalGuests: 1,
        }),
      ],
      [
        "VALID",
        expect.objectContaining({ partnerAttending: true, totalGuests: 3 }),
      ],
      [
        "VALID",
        expect.objectContaining({ partnerAttending: false, totalGuests: 3 }),
      ],
      [
        "VALID",
        expect.objectContaining({
          eventNames: [BLESSING, RECEPTION],
          totalGuests: 4,
        }),
      ],
      [
        "VALID",
        // The no-RSVP dinner is not an RSVP session.
        expect.objectContaining({
          eventNames: [RECEPTION],
          status: "DECLINED",
          totalGuests: 0,
        }),
      ],
      ["VALID", undefined],
    ]);

    const all = rows.map((row) => row.rowNumber);
    const first = await commit(preview.json().previewId, all);
    expect(first.statusCode, first.body).toBe(200);
    const after = await counts();
    expect(after).toMatchObject({
      activities: 1,
      batches: 1,
      invitations: 6,
      passes: 0,
      rsvps: 5,
    });
    const excel = {
      action: ["EXCEL_IMPORT"],
      admin: true,
      reason: "Diisi dari impor Excel",
      status: "ACCEPTED",
    };
    expect(await stored()).toEqual({
      "Keluarga Belum": null,
      "Keluarga Campur": {
        ...excel,
        sessions: {},
        status: "DECLINED",
      },
      "Keluarga Empat": {
        ...excel,
        sessions: { [BLESSING]: 4, [RECEPTION]: 4 },
      },
      "Keluarga Satu": { ...excel, sessions: { [BLESSING]: 1 } },
      "Keluarga Tiga Pasangan": { ...excel, sessions: { [RECEPTION]: 3 } },
      "Keluarga Tiga Sendiri": { ...excel, sessions: { [RECEPTION]: 3 } },
    });

    const filtered = await server().inject({
      headers: { cookie: owner.cookie! },
      method: "GET",
      url: "/api/admin/rsvps?status=ADMIN_CONFIRMED",
    });
    expect(filtered.json().page.totalItems).toBe(5);

    // A retry or double click returns the same receipt and writes nothing.
    const [retry, doubleClick] = await Promise.all([
      commit(preview.json().previewId, all),
      commit(preview.json().previewId, all),
    ]);
    expect(retry.json()).toEqual(first.json());
    expect(doubleClick.json()).toEqual(first.json());
    expect(await counts()).toEqual(after);
    // An altered selection on a committed preview is refused.
    expect(
      (await commit(preview.json().previewId, all.slice(1))).statusCode,
    ).toBe(409);

    // Uploading the same file again flags every name instead of silently duplicating.
    const repeat = await validate(await workbook(lines));
    const repeatRows: PreviewRow[] = repeat.json().rows;
    expect(repeatRows.map((row) => row.warnings.map((w) => w.code))).toEqual(
      lines.map(() => ["POSSIBLE_DUPLICATE"]),
    );
    expect(
      (await commit(repeat.json().previewId, all)).statusCode,
    ).toBeGreaterThanOrEqual(400);
    expect(await counts()).toEqual(after);
  });

  it("rejects attendance for sessions without RSVP and partial or contradictory answers", async () => {
    const preview = await validate(
      await workbook([
        {
          name: "Keluarga Makan",
          rsvp: ["Hadir", "Tidak", 0, "Ya"],
          sessions: [DINNER],
        },
        { name: "Keluarga Sebagian", rsvp: ["Hadir"], sessions: [BLESSING] },
        {
          name: "Keluarga Bertentangan",
          rsvp: ["Tidak hadir", "Ya"],
          sessions: [BLESSING],
        },
        {
          name: "Keluarga Tanpa Izin",
          partner: "Tidak",
          rsvp: ["Hadir", "Ya", 0],
          sessions: [BLESSING],
        },
      ]),
    );
    expect(preview.statusCode, preview.body).toBe(201);
    const rows: PreviewRow[] = preview.json().rows;
    expect(rows.map((row) => row.status)).toEqual([
      "ERROR",
      "ERROR",
      "ERROR",
      "ERROR",
    ]);
    expect(rows[0]!.errors.map((error) => error.message)).toEqual([
      "Sesi undangan ini tidak memerlukan RSVP. Kosongkan Kehadiran, Pasangan hadir, Anak hadir, dan Tanpa RSVP, atau pilih sesi yang perlu RSVP.",
    ]);
    expect(rows.map((row) => row.errors[0]!.column)).toEqual([
      "Kehadiran",
      "Pasangan hadir",
      "Kehadiran",
      "Pasangan hadir",
    ]);
  });

  it("enforces OWNER-only RSVP input at preview and commit", async () => {
    // A manager's workbook has no RSVP columns, and still imports normally.
    const plain = await validate(
      await workbook(
        [{ name: "Keluarga Staf", sessions: [BLESSING] }],
        manager,
      ),
      manager,
    );
    expect(plain.statusCode, plain.body).toBe(201);
    expect(
      (await commit(plain.json().previewId, [2], manager)).statusCode,
    ).toBe(200);

    // A manager uploading an owner workbook with answers gets a row error.
    const crafted = await validate(await workbook(lines.slice(0, 1)), manager);
    expect(crafted.statusCode, crafted.body).toBe(201);
    expect(crafted.json().rows[0].status).toBe("ERROR");
    expect(crafted.json().rows[0].errors[0].message).toContain("Hanya pemilik");

    // A manager cannot commit an owner's preview.
    const ownerPreview = await validate(await workbook(lines.slice(0, 1)));
    expect(
      (await commit(ownerPreview.json().previewId, [2], manager)).statusCode,
    ).toBe(404);

    // A stored manager preview carrying an answer is refused at commit.
    const tampered = await validate(
      await workbook(
        [{ name: "Keluarga Sisip", sessions: [BLESSING] }],
        manager,
      ),
      manager,
    );
    const record = await prisma.guestImportPreview.findUniqueOrThrow({
      where: { id: tampered.json().previewId },
    });
    const normalizedRows = (
      record.normalizedRows as Record<string, unknown>[]
    ).map((row) => ({
      ...row,
      rsvp: {
        childrenAttending: 0,
        eventSlugs: ["pemberkatan-uji"],
        partnerAttending: false,
        status: "ACCEPTED",
      },
    }));
    await prisma.guestImportPreview.update({
      data: { normalizedRows },
      where: { id: record.id },
    });
    const refused = await commit(tampered.json().previewId, [2], manager);
    expect(refused.statusCode).toBe(403);
    expect(await prisma.rSVP.count()).toBe(0);

    const sender = await createSession(AdminRole.INVITATION_SENDER);
    expect(
      (await validate(await workbook(lines.slice(0, 1)), sender)).statusCode,
    ).toBe(403);
  });

  it("imports Tanpa RSVP = Ya as a Hadir answer the guest cannot change", async () => {
    const preview = await validate(
      await workbook([
        {
          children: 1,
          name: "Keluarga Tanpa",
          partner: "Ya",
          rsvp: ["Hadir", "Ya", 1, "Ya"],
          sessions: [BLESSING, RECEPTION],
        },
        {
          name: "Keluarga Biasa",
          rsvp: ["Hadir", "Tidak", 0, "Tidak"],
          sessions: [BLESSING],
        },
        {
          name: "Keluarga Kosong",
          rsvp: ["", "", "", "Ya"],
          sessions: [BLESSING],
        },
        {
          name: "Keluarga Aneh",
          rsvp: ["Hadir", "Tidak", 0, "Mungkin"],
          sessions: [BLESSING],
        },
      ]),
    );
    expect(preview.statusCode, preview.body).toBe(201);
    const rows: PreviewRow[] = preview.json().rows;
    expect(rows.map((row) => row.status)).toEqual([
      "VALID",
      "VALID",
      "ERROR",
      "ERROR",
    ]);
    expect(rows[0]!.parsed?.rsvp).toMatchObject({
      guestSelfServiceDisabled: true,
      status: "ACCEPTED",
      totalGuests: 3,
    });
    expect(rows[1]!.parsed?.rsvp).not.toHaveProperty(
      "guestSelfServiceDisabled",
    );
    expect(rows.slice(2).map((row) => row.errors.map((e) => e.column))).toEqual(
      [["Tanpa RSVP"], ["Tanpa RSVP"]],
    );

    const committed = await commit(preview.json().previewId, [2, 3]);
    expect(committed.statusCode, committed.body).toBe(200);
    const saved = await prisma.invitation.findMany({
      include: { rsvp: { include: { changes: true } } },
      orderBy: { displayName: "asc" },
    });
    expect(
      saved.map((invitation) => [
        invitation.displayName,
        invitation.rsvp?.guestSelfServiceDisabled,
        invitation.rsvp?.changes.map((change) => [
          change.action,
          (change.updatedValues as Record<string, unknown>)
            .guestSelfServiceDisabled,
        ]),
      ]),
    ).toEqual([
      ["Keluarga Biasa", false, [["EXCEL_IMPORT", undefined]]],
      ["Keluarga Tanpa", true, [["EXCEL_IMPORT", true]]],
    ]);

    const tanpa = saved.find((i) => i.displayName === "Keluarga Tanpa")!;
    const stored = await prisma.rSVP.findUniqueOrThrow({
      include: {
        attendees: true,
        eventSelections: { include: { event: true } },
      },
      where: { invitationId: tanpa.id },
    });
    expect(
      stored.eventSelections
        .map((selection) => [
          selection.event.name,
          selection.attending,
          selection.expectedAttendeeCount,
        ])
        .sort(),
    ).toEqual([
      [BLESSING, true, 3],
      [RECEPTION, true, 3],
    ]);
    expect(
      stored.attendees
        .map((attendee) => [attendee.attendeeType, attendee.quantity])
        .sort(),
    ).toEqual([
      ["ADDITIONAL_CHILD", 1],
      ["NAMED_INVITEE", 1],
      ["PLUS_ONE", 1],
    ]);
    const get = (url: string) =>
      server().inject({
        headers: { cookie: owner.cookie! },
        method: "GET",
        url,
      });
    const publicUrl = (
      await get(`/api/admin/invitations/${tanpa.id}/public-url`)
    ).json().publicUrl as string;
    const credential = publicUrl.split("/").at(-1)!;
    expect(
      (await get(`/api/admin/distribution/${tanpa.id}/prepared`)).json()
        .message,
    ).toBe(
      fillMessageTemplate(TANPA_RSVP_MESSAGE, {
        link: publicUrl,
        name: "Keluarga Tanpa",
      }),
    );
    const exported = await get("/api/admin/message-template/export.xlsx");
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(exported.rawPayload as unknown as ExcelJS.Buffer);
    const exportRows: unknown[][] = [];
    book
      .getWorksheet("Daftar undangan")!
      .eachRow((row) => exportRows.push(row.values as unknown[]));
    expect(exportRows.find((row) => row.includes("Keluarga Tanpa"))).toContain(
      "Undangan tanpa RSVP",
    );
    const catering = (await get("/api/admin/reports/catering/live")).json()
      .totals.events as { name: string; rsvpExpected: number }[];
    expect(catering.find(({ name }) => name === RECEPTION)?.rsvpExpected).toBe(
      3,
    );
    const publicRsvp = await server().inject({
      method: "GET",
      url: `/api/public/invitations/${credential}/rsvp`,
    });
    expect(publicRsvp.statusCode).toBe(422);
    expect(publicRsvp.json().error.code).toBe("RSVP_NOT_REQUIRED");
    const guestWrite = await server().inject({
      headers: { origin: "http://localhost:3000" },
      method: "PUT",
      payload: {
        attendees: stored.attendees.map((attendee) => ({
          inviteeId: attendee.inviteeId,
          quantity: attendee.quantity,
          type: attendee.attendeeType,
        })),
        eventSelections: stored.eventSelections.map((selection) => ({
          attending: true,
          eventId: selection.eventId,
          expectedAttendeeCount: 1,
        })),
        expectedVersion: stored.version,
        status: "ACCEPTED",
      },
      url: `/api/public/invitations/${credential}/rsvp`,
    });
    expect(guestWrite.statusCode, guestWrite.body).toBe(422);
    expect(guestWrite.json().error.code).toBe("RSVP_NOT_REQUIRED");
    const biasa = saved.find((i) => i.displayName === "Keluarga Biasa")!;
    const biasaUrl = (
      await get(`/api/admin/invitations/${biasa.id}/public-url`)
    ).json().publicUrl as string;
    expect(
      (
        await server().inject({
          method: "GET",
          url: `/api/public/invitations/${biasaUrl.split("/").at(-1)!}/rsvp`,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await server().inject({
          method: "GET",
          url: `/api/public/invitations/${credential}`,
        })
      ).json().invitation.rsvpRequired,
    ).toBe(false);
    expect(
      (await get(`/api/admin/invitations/${tanpa.id}/reminders`)).statusCode,
    ).toBe(409);
  });

  it("sends a Tanpa RSVP row its Excel-assigned template without the RSVP ask", async () => {
    const created = await server().inject({
      headers: owner,
      method: "POST",
      payload: {
        body: "Dear [nama],\n\nKami sekeluarga mengundang Anda.\n\nMohon konfirmasi kehadiran sebelum [batas rsvp].\n\n[link undangan]\n\nPengirim Keluarga Contoh",
        name: "Pengirim Keluarga Contoh",
      },
      url: "/api/admin/message-templates",
    });
    expect(created.statusCode, created.body).toBe(201);
    const preview = await validate(
      await workbook([
        {
          name: "Keluarga Templat",
          rsvp: ["Hadir", "Tidak", 0, "Ya"],
          sessions: [BLESSING],
          template: "Pengirim Keluarga Contoh",
        },
        {
          name: "Keluarga Menunggu",
          sessions: [BLESSING],
          template: "Pengirim Keluarga Contoh",
        },
      ]),
    );
    expect(preview.statusCode, preview.body).toBe(201);
    expect(
      (preview.json().rows as PreviewRow[]).map((row) => row.status),
    ).toEqual(["VALID", "VALID"]);
    const committed = await commit(preview.json().previewId, [2, 3]);
    expect(committed.statusCode, committed.body).toBe(200);

    const get = (url: string) =>
      server().inject({
        headers: { cookie: owner.cookie! },
        method: "GET",
        url,
      });
    const prepared = async (displayName: string) => {
      const { id, messageTemplateId } =
        await prisma.invitation.findFirstOrThrow({ where: { displayName } });
      expect(messageTemplateId).toBe(created.json().id);
      return (await get(`/api/admin/distribution/${id}/prepared`)).json() as {
        message: string;
        messageLabel: string;
      };
    };
    const tanpa = await prepared("Keluarga Templat");
    expect(tanpa.messageLabel).toBe("Pengirim Keluarga Contoh (tanpa RSVP)");
    expect(tanpa.message).toMatch(
      /^Dear Keluarga Templat,\n\nKami sekeluarga mengundang Anda\.\n\nhttp:\/\/localhost:3000\/\S+\n\nPengirim Keluarga Contoh$/,
    );
    const pending = await prepared("Keluarga Menunggu");
    expect(pending.messageLabel).toBe("Pengirim Keluarga Contoh");
    expect(pending.message).toContain("Mohon konfirmasi kehadiran sebelum");

    const exported = await get("/api/admin/message-template/export.xlsx");
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(exported.rawPayload as unknown as ExcelJS.Buffer);
    const exportRows: unknown[][] = [];
    book
      .getWorksheet("Daftar undangan")!
      .eachRow((row) => exportRows.push(row.values as unknown[]));
    const row = exportRows.find((r) => r.includes("Keluarga Templat"))!;
    expect(row).toContain("Pengirim Keluarga Contoh (tanpa RSVP)");
    expect(row).toContain(tanpa.message);
  });

  it("refuses a manager preview that carries a stored Tanpa RSVP answer", async () => {
    const crafted = await validate(
      await workbook(
        [
          {
            name: "Keluarga Staf",
            rsvp: ["", "", "", "Ya"],
            sessions: [BLESSING],
          },
        ],
        owner,
      ),
      manager,
    );
    expect(crafted.json().rows[0].errors[0].message).toContain("Tanpa RSVP");

    const plain = await validate(
      await workbook(
        [{ name: "Keluarga Sisip", sessions: [BLESSING] }],
        manager,
      ),
      manager,
    );
    const record = await prisma.guestImportPreview.findUniqueOrThrow({
      where: { id: plain.json().previewId },
    });
    await prisma.guestImportPreview.update({
      data: {
        normalizedRows: (
          record.normalizedRows as Record<string, unknown>[]
        ).map((row) => ({
          ...row,
          rsvp: {
            childrenAttending: 0,
            eventSlugs: ["pemberkatan-uji"],
            guestSelfServiceDisabled: true,
            partnerAttending: false,
            status: "ACCEPTED",
          },
        })),
      },
      where: { id: record.id },
    });
    expect(
      (await commit(plain.json().previewId, [2], manager)).statusCode,
    ).toBe(403);
    expect(await prisma.rSVP.count()).toBe(0);
  });

  it("rejects a preview whose sessions stopped asking for RSVP before commit", async () => {
    const preview = await validate(await workbook(lines.slice(0, 1)));
    await prisma.event.update({
      data: { rsvpRequired: false },
      where: { slug: "pemberkatan-uji" },
    });
    const stale = await commit(preview.json().previewId, [2]);
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe("IMPORT_PREVIEW_STALE");
    expect(await counts()).toMatchObject({ invitations: 0, rsvps: 0 });
  });

  it("rolls back every invitation, RSVP, receipt and audit row when a later RSVP write fails", async () => {
    const rsvp = app.get(PublicRsvpService);
    const real = rsvp.submitImportInTransaction.bind(rsvp);
    let calls = 0;
    vi.spyOn(rsvp, "submitImportInTransaction").mockImplementation(
      async (...args) => {
        calls += 1;
        if (calls === 2) throw new Error("synthetic failure after creation");
        return real(...args);
      },
    );
    const preview = await validate(await workbook(lines.slice(0, 3)));
    const failed = await commit(preview.json().previewId, [2, 3, 4]);
    expect(failed.statusCode).toBe(500);
    expect(await counts()).toEqual({
      activities: 0,
      batches: 0,
      changes: 0,
      invitations: 0,
      passes: 0,
      rsvps: 0,
    });

    vi.restoreAllMocks();
    const retried = await commit(preview.json().previewId, [2, 3, 4]);
    expect(retried.statusCode, retried.body).toBe(200);
    expect(await counts()).toMatchObject({ invitations: 3, rsvps: 3 });
  });
});
