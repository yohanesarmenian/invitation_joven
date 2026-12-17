import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import ExcelJS from "exceljs";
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
  type InvitationSide,
  PrismaClient,
} from "../generated/prisma/client.js";

const ADMIN_ORIGIN = "http://localhost:3001";
const CREDENTIAL_SECRET = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
const EVENT_NAME = "Resepsi Templat";
const XLSX =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const prisma = new PrismaClient({
  adapter: new PrismaPg(getDatabaseUrl()),
});
const passwordService = new AdminPasswordService();
const tokenService = new AdminSessionTokenService();

type Headers = Record<string, string>;
type Template = { id: string; name: string; version: number };
type PreviewRow = {
  errors: { code: string; column: string; message: string }[];
  parsed?: {
    messageTemplate?: { id: string; name: string } | null;
    messageTemplateSource?: string | null;
    side?: string;
  };
  rowNumber: number;
  status: string;
  warnings: { code: string; column: string; message: string }[];
};
// [Nama di undangan, Nama tamu, Pihak, Templat Pesan]
type GuestLine = [string, string, string?, string?];

async function cleanDatabase() {
  await prisma.guestImportPreview.deleteMany();
  await prisma.adminActivityEvent.deleteMany();
  await prisma.guestImportBatch.deleteMany();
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

function multipart(
  file: Buffer,
  filename: string,
  fields: [string, string][] = [],
) {
  const boundary = `----templates-${randomUUID()}`;
  const parts = fields.map(([name, value]) =>
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
    ),
  );
  const payload = Buffer.concat([
    ...parts,
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${filename.endsWith(".csv") ? "text/csv" : XLSX}\r\n\r\n`,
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

describe("guest import with message templates", () => {
  let app: NestFastifyApplication;
  let owner: Headers;

  const server = () => app.getHttpAdapter().getInstance();

  async function createTemplate(
    name: string,
    side: InvitationSide | null = null,
  ): Promise<Template> {
    const response = await server().inject({
      headers: owner,
      method: "POST",
      payload: { body: `${name} [nama] [Link Undangan]`, name, side },
      url: "/api/admin/message-templates",
    });
    expect(response.statusCode, response.body).toBe(201);
    return response.json();
  }

  async function patchTemplate(id: string, changes: Record<string, unknown>) {
    const current = await prisma.messageTemplate.findUniqueOrThrow({
      where: { id },
    });
    const response = await server().inject({
      headers: owner,
      method: "PATCH",
      payload: { expectedVersion: current.version, ...changes },
      url: `/api/admin/message-templates/${id}`,
    });
    expect(response.statusCode, response.body).toBe(200);
  }

  async function setSideDefault(side: InvitationSide, id: string | null) {
    const response = await server().inject({
      headers: owner,
      method: "PUT",
      payload: { messageTemplateId: id },
      url: `/api/admin/message-templates/side-defaults/${side}`,
    });
    expect(response.statusCode, response.body).toBe(200);
  }

  async function download(headers: Headers = owner) {
    const response = await server().inject({
      headers: { cookie: headers.cookie! },
      method: "GET",
      url: "/api/admin/imports/guest/template?layout=simple",
    });
    expect(response.statusCode).toBe(200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(response.rawPayload as unknown as ExcelJS.Buffer);
    return book;
  }

  /** Fills a downloaded workbook; `width` 7, 8 or 9 imitates downloads made before Pihak, Templat Pesan or Nomor WhatsApp existed. */
  async function fill(
    book: ExcelJS.Workbook,
    lines: GuestLine[],
    width = 10,
  ): Promise<Buffer> {
    const sheet = book.getWorksheet("Daftar tamu")!;
    // Guests start on row 2, as an admin would type them.
    lines.forEach(([household, guest, side = "", template = ""], i) => {
      sheet.getRow(i + 2).values = [
        household,
        guest,
        household ? EVENT_NAME : "",
        "",
        "",
        "",
        "",
        side,
        template,
      ].slice(0, width);
    });
    if (width < 11) sheet.spliceColumns(width + 1, 11 - width);
    if (width < 9)
      book.removeWorksheet(book.getWorksheet("Pilihan templat")!.id);
    return Buffer.from(await book.xlsx.writeBuffer());
  }

  async function validate(
    file: Buffer,
    fields: [string, string][] = [],
    headers: Headers = owner,
    filename = "tamu.xlsx",
  ) {
    const body = multipart(file, filename, fields);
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
    acknowledged: number[] = [],
    headers: Headers = owner,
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

  async function assignments() {
    const rows = await prisma.invitation.findMany({
      select: {
        displayName: true,
        messageTemplate: { select: { name: true } },
        side: true,
      },
    });
    return Object.fromEntries(
      rows.map((row) => [
        row.displayName,
        [row.side, row.messageTemplate?.name ?? null],
      ]),
    );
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
    process.env.PUBLIC_INVITATION_BASE_URL = "http://localhost:3000";
    await cleanDatabase();
    await prisma.event.create({
      data: { displayOrder: 1, name: EVENT_NAME, slug: "resepsi-templat" },
    });
    owner = await createSession(AdminRole.OWNER);
  });

  afterAll(async () => {
    await cleanDatabase();
    await app.close();
    await prisma.$disconnect();
  });

  it("commits the inviter from column K independently of the message template", async () => {
    const book = await download();
    const sheet = book.getWorksheet("Daftar tamu")!;
    expect(sheet.getCell("K2").dataValidation?.type).toBe("list");
    sheet.getRow(2).values = [
      "Keluarga Uji",
      "Uji",
      EVENT_NAME,
      "",
      "",
      "",
      "",
      "Wanita",
      "",
      "",
      "Ibu",
    ];
    const response = await validate(Buffer.from(await book.xlsx.writeBuffer()));
    expect(response.statusCode, response.body).toBe(201);
    expect(response.json().rows[0].parsed).toMatchObject({
      inviter: "MOTHER",
      side: "BRIDE",
    });
    expect((await commit(response.json().previewId, [2])).statusCode).toBe(200);
    expect(
      await prisma.invitation.findFirst({
        where: { displayName: "Keluarga Uji" },
      }),
    ).toMatchObject({ inviter: "MOTHER", messageTemplateId: null });
  });
  it("imports workbooks downloaded before templates existed, older 7-, 8- and 9-column ones, and CSV", async () => {
    const fresh = await download();
    expect(fresh.worksheets.map((sheet) => sheet.name)).toEqual([
      "Daftar tamu",
      "Pilihan sesi",
      "Pilihan templat",
    ]);
    expect(
      fresh.getWorksheet("Daftar tamu")!.getCell("I2").dataValidation?.type,
    ).toBeUndefined();
    const beforeTemplates = await fill(fresh, [
      ["Keluarga Lama", "Lama", "Pria"],
      ["Keluarga Kosong", "Kosong"],
    ]);
    const seven = await fill(await download(), [["Tujuh Kolom", "Tujuh"]], 7);
    const eight = await fill(
      await download(),
      [["Delapan Kolom", "Delapan", "Wanita"]],
      8,
    );

    const nine = await fill(
      await download(),
      [["Sembilan Kolom", "Sembilan", "Wanita"]],
      9,
    );

    for (const file of [seven, eight, nine]) {
      const response = await validate(file);
      expect(response.statusCode, response.body).toBe(201);
      expect(response.json().rows.map((row: PreviewRow) => row.status)).toEqual(
        ["VALID"],
      );
      expect(response.json().unresolvedMessageTemplates).toEqual([]);
      expect((await commit(response.json().previewId, [2])).statusCode).toBe(
        200,
      );
    }

    const groom = await createTemplate("Pria Formal", "GROOM");
    await setSideDefault("GROOM", groom.id);
    const preview = await validate(beforeTemplates);
    expect(preview.statusCode, preview.body).toBe(201);
    const rows: PreviewRow[] = preview.json().rows;
    expect(rows.map((row) => row.status)).toEqual(["VALID", "VALID"]);
    expect(rows.map((row) => row.parsed?.messageTemplateSource)).toEqual([
      "SIDE_DEFAULT",
      null,
    ]);
    expect(rows[0]!.parsed?.messageTemplate).toEqual({
      id: groom.id,
      name: "Pria Formal",
    });
    expect((await commit(preview.json().previewId, [2, 3])).statusCode).toBe(
      200,
    );

    const csv = Buffer.from(
      "Nama di undangan,Nama tamu,Sesi,Sesi kedua,Kategori,Pendamping,Tambahan anak,Pihak,Templat Pesan\r\n" +
        `Keluarga CSV,Csv,${EVENT_NAME},,,,,Pria,pria formal\r\n` +
        `Keluarga CSV Lama,Csv Lama,${EVENT_NAME},,,,,,`,
    );
    const csvPreview = await validate(csv, [], owner, "tamu.csv");
    expect(csvPreview.statusCode, csvPreview.body).toBe(201);
    expect(
      csvPreview
        .json()
        .rows.map((row: PreviewRow) => row.parsed?.messageTemplateSource),
    ).toEqual(["ROW", null]);
    expect((await commit(csvPreview.json().previewId, [2, 3])).statusCode).toBe(
      200,
    );

    expect(await assignments()).toEqual({
      "Delapan Kolom": ["BRIDE", null],
      "Sembilan Kolom": ["BRIDE", null],
      "Keluarga CSV": ["GROOM", "Pria Formal"],
      "Keluarga CSV Lama": [null, null],
      "Keluarga Kosong": [null, null],
      "Keluarga Lama": ["GROOM", "Pria Formal"],
      "Tujuh Kolom": [null, null],
    });
  });

  it("resolves each household of a mixed-template workbook", async () => {
    await createTemplate("Formal", "GROOM");
    await createTemplate("Santai");
    await createTemplate("Untuk Wanita", "BRIDE");
    const book = await download();
    expect(
      book
        .getWorksheet("Pilihan templat")!
        .getSheetValues()
        .slice(1)
        .map((row) => (row as unknown[])[1]),
    ).toEqual(["Formal", "Santai", "Untuk Wanita"]);
    expect(
      book.getWorksheet("Daftar tamu")!.getCell("I2").dataValidation,
    ).toMatchObject({
      errorStyle: "warning",
      formulae: ["PilihanTemplat"],
      type: "list",
    });
    const file = await fill(book, [
      ["Keluarga A", "Andi", "Pria", "Formal"],
      ["Keluarga B", "Budi", "Wanita", " SANTAI "],
      ["", "Bunga", "", "santai"],
      ["Keluarga C", "Cici", "Wanita", "Untuk Wanita"],
      ["Keluarga D", "Dodi", "Bersama"],
      ["Keluarga E", "Eko", "Pria", "Formal"],
      ["", "Ema", "", "Santai"],
    ]);
    const preview = await validate(file);
    expect(preview.statusCode, preview.body).toBe(201);
    const rows: PreviewRow[] = preview.json().rows;
    expect(
      rows.map((row) => [
        row.rowNumber,
        row.status,
        row.status === "VALID"
          ? (row.parsed?.messageTemplate?.name ?? null)
          : "-",
      ]),
    ).toEqual([
      [2, "VALID", "Formal"],
      [3, "VALID", "Santai"],
      [5, "VALID", "Untuk Wanita"],
      [6, "VALID", null],
      [7, "ERROR", "-"],
    ]);
    expect(rows[4]!.errors[0]).toMatchObject({ column: "Templat Pesan" });
    expect(
      (await commit(preview.json().previewId, [2, 3, 5, 6])).statusCode,
    ).toBe(200);
    expect(await assignments()).toEqual({
      "Keluarga A": ["GROOM", "Formal"],
      "Keluarga B": ["BRIDE", "Santai"],
      "Keluarga C": ["BRIDE", "Untuk Wanita"],
      "Keluarga D": ["SHARED", null],
    });
  });

  it("applies import-level defaults to a 200-household workbook in precedence order", async () => {
    const rowTemplate = await createTemplate("Baris");
    const sideDefault = await createTemplate("Bawaan Pria", "GROOM");
    const importDefault = await createTemplate("Impor Wanita", "BRIDE");
    await setSideDefault("GROOM", sideDefault.id);
    const lines: GuestLine[] = Array.from({ length: 200 }, (_, i) => {
      const name = `Rumah ${String(i).padStart(3, "0")}`;
      return [
        [name, "Tamu", "Pria", "Baris"],
        [name, "Tamu", "Pria"],
        [name, "Tamu", "Wanita"],
        [name, "Tamu"],
      ][i % 4] as GuestLine;
    });
    const preview = await validate(await fill(await download(), lines), [
      ["defaultSide", "SHARED"],
      ["defaultMessageTemplateId", importDefault.id.toUpperCase()],
    ]);
    expect(preview.statusCode, preview.body).toBe(201);
    const rows: PreviewRow[] = preview.json().rows;
    expect(rows).toHaveLength(200);
    rows.forEach((row, i) => {
      expect(row.status).toBe("VALID");
      expect([
        row.parsed?.side,
        row.parsed?.messageTemplateSource,
        row.parsed?.messageTemplate?.id ?? null,
      ]).toEqual(
        [
          ["GROOM", "ROW", rowTemplate.id],
          ["GROOM", "SIDE_DEFAULT", sideDefault.id],
          ["BRIDE", "IMPORT_DEFAULT", importDefault.id],
          ["SHARED", null, null],
        ][i % 4],
      );
    });
    const committed = await commit(
      preview.json().previewId,
      rows.map((row) => row.rowNumber),
    );
    expect(committed.statusCode, committed.body).toBe(200);
    const grouped = await prisma.invitation.groupBy({
      _count: { _all: true },
      by: ["side", "messageTemplateId"],
      orderBy: [{ side: "asc" }],
    });
    expect(
      grouped.map((group) => [
        group.side,
        group.messageTemplateId,
        group._count._all,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ["GROOM", rowTemplate.id, 50],
        ["GROOM", sideDefault.id, 50],
        ["BRIDE", importDefault.id, 50],
        ["SHARED", null, 50],
      ]),
    );
    expect(grouped).toHaveLength(4);
  });

  it("reports unknown, renamed, ambiguous, archived and incompatible names without fallback until mapped", async () => {
    const renamed = await createTemplate("Lama");
    const archived = await createTemplate("Arsip");
    const groomOnly = await createTemplate("Khusus Pria", "GROOM");
    const swapped = await createTemplate("Tukar");
    await setSideDefault("GROOM", groomOnly.id);
    const book = await download();
    await patchTemplate(renamed.id, { name: "Baru" });
    await patchTemplate(archived.id, { archived: true });
    await patchTemplate(swapped.id, { name: "Tukar Lama" });
    const replacement = await createTemplate("Tukar");
    const general = await createTemplate("Umum");
    const file = await fill(book, [
      ["Rumah 1", "Satu", "Pria", "Tidak Ada"],
      ["Rumah 2", "Dua", "Pria", "tidak  ada"],
      ["Rumah 3", "Tiga", "Pria", "Lama"],
      ["Rumah 4", "Empat", "Pria", "Tukar"],
      ["Rumah 5", "Lima", "Pria", "Arsip"],
      ["Rumah 6", "Enam", "Wanita", "Khusus Pria"],
    ]);
    const fields: [string, string][] = [
      ["defaultMessageTemplateId", general.id],
    ];
    const preview = await validate(file, fields);
    expect(preview.statusCode, preview.body).toBe(201);
    const rows: PreviewRow[] = preview.json().rows;
    for (const row of rows) {
      expect(row.status).toBe("ERROR");
      expect(row.errors).toEqual([
        expect.objectContaining({
          code: "UNRESOLVED_MESSAGE_TEMPLATE",
          column: "Templat Pesan",
        }),
      ]);
      expect(row.parsed?.messageTemplate).toBeUndefined();
    }
    expect(preview.json().unresolvedMessageTemplates).toEqual([
      { rawName: "Tidak Ada", reason: "NOT_FOUND", rowNumbers: [2, 3] },
      {
        rawName: "Lama",
        reason: "RENAMED",
        rowNumbers: [4],
        suggestion: { id: renamed.id, name: "Baru" },
      },
      { rawName: "Tukar", reason: "AMBIGUOUS", rowNumbers: [5] },
      { rawName: "Arsip", reason: "ARCHIVED", rowNumbers: [6] },
      { rawName: "Khusus Pria", reason: "INCOMPATIBLE", rowNumbers: [7] },
    ]);

    const groomToo = await createTemplate("Pria Saja", "GROOM");
    const badMapping = await validate(file, [
      [
        "messageTemplateMappings",
        JSON.stringify({ Lama: archived.id, "Khusus Pria": groomToo.id }),
      ],
    ]);
    // A refused mapping names the template it points at, not the file's text.
    const badRows: PreviewRow[] = badMapping.json().rows;
    expect(badRows[2]!.errors[0]!.message).toBe('Template "Arsip" diarsipkan.');
    expect(badRows[5]!.errors[0]!.message).toBe(
      'Template "Pria Saja" khusus pihak Mempelai Pria, sedangkan undangan ini pihak Mempelai Wanita.',
    );
    expect(
      badMapping
        .json()
        .unresolvedMessageTemplates.map(
          (item: { rawName: string; reason: string }) => [
            item.rawName,
            item.reason,
          ],
        ),
    ).toEqual([
      ["Tidak Ada", "NOT_FOUND"],
      ["Lama", "ARCHIVED"],
      ["Tukar", "AMBIGUOUS"],
      ["Arsip", "ARCHIVED"],
      ["Khusus Pria", "INCOMPATIBLE"],
    ]);

    const mapped = await validate(file, [
      ...fields,
      [
        "messageTemplateMappings",
        JSON.stringify({
          Arsip: general.id,
          "khusus pria": null,
          Lama: renamed.id,
          "TIDAK ADA": groomOnly.id,
          Tukar: replacement.id,
        }),
      ],
    ]);
    expect(mapped.statusCode, mapped.body).toBe(201);
    expect(mapped.json().unresolvedMessageTemplates).toEqual([]);
    expect(
      mapped
        .json()
        .rows.map((row: PreviewRow) => [
          row.status,
          row.parsed?.messageTemplateSource,
          row.parsed?.messageTemplate?.name ?? null,
        ]),
    ).toEqual([
      ["VALID", "MAPPING", "Khusus Pria"],
      ["VALID", "MAPPING", "Khusus Pria"],
      ["VALID", "MAPPING", "Baru"],
      ["VALID", "MAPPING", "Tukar"],
      ["VALID", "MAPPING", "Umum"],
      ["VALID", "MAPPING", null],
    ]);
    expect(
      (await commit(mapped.json().previewId, [2, 3, 4, 5, 6, 7])).statusCode,
    ).toBe(200);
    expect((await assignments())["Rumah 6"]).toEqual(["BRIDE", null]);

    for (const [extra, status] of [
      [[["defaultMessageTemplateId", randomUUID()]], 404],
      [[["defaultMessageTemplateId", archived.id]], 409],
      [[["defaultMessageTemplateId", "not-a-uuid"]], 400],
      [
        [["messageTemplateMappings", JSON.stringify({ Lama: randomUUID() })]],
        404,
      ],
      [[["messageTemplateMappings", "{not json"]], 400],
      [[["messageTemplateMappings", "[]"]], 400],
      [[["messageTemplateMappings", JSON.stringify({ Lama: "x" })]], 400],
      [[["defaultSide", "NOPE"]], 400],
      [[["unknownField", "x"]], 400],
      [
        [
          ["defaultSide", "GROOM"],
          ["defaultSide", "BRIDE"],
        ],
        400,
      ],
    ] as [[string, string][], number][]) {
      const response = await validate(file, extra);
      expect(response.statusCode, JSON.stringify(extra)).toBe(status);
    }
  });

  it("rejects a commit after a template is renamed or archived or a side default changes", async () => {
    const named = await createTemplate("Dipilih");
    const groomDefault = await createTemplate("Bawaan Pria", "GROOM");
    const otherGroom = await createTemplate("Pria Lain", "GROOM");
    const brideDefault = await createTemplate("Bawaan Wanita", "BRIDE");
    const importDefault = await createTemplate("Impor Wanita", "BRIDE");
    await setSideDefault("GROOM", groomDefault.id);
    const file = await fill(await download(), [
      ["Rumah Nama", "Satu", "Pria", "Dipilih"],
      ["Rumah Bawaan", "Dua", "Pria"],
      ["Rumah Kosong", "Tiga", "Wanita"],
    ]);
    const stale = async (
      row: number,
      change: () => Promise<void>,
      fields: [string, string][] = [],
    ) => {
      const preview = await validate(file, fields);
      expect(preview.statusCode, preview.body).toBe(201);
      await change();
      const before = await prisma.invitation.count();
      const response = await commit(preview.json().previewId, [row]);
      expect(response.statusCode, response.body).toBe(409);
      expect(response.json().error.code).toBe("IMPORT_PREVIEW_STALE");
      expect(await prisma.invitation.count()).toBe(before);
    };

    await stale(2, () => patchTemplate(named.id, { name: "Dipilih Baru" }));
    await patchTemplate(named.id, { name: "Dipilih" });
    await stale(2, () => patchTemplate(named.id, { archived: true }));
    await patchTemplate(named.id, { archived: false });
    await stale(3, () => setSideDefault("GROOM", otherGroom.id));
    await setSideDefault("GROOM", groomDefault.id);
    await stale(4, () => setSideDefault("BRIDE", brideDefault.id));
    await setSideDefault("BRIDE", null);
    await stale(3, () => patchTemplate(groomDefault.id, { archived: true }));
    await patchTemplate(groomDefault.id, { archived: false });
    await setSideDefault("GROOM", groomDefault.id);
    // The import default skipped for a groom row as incompatible would now win over the side default.
    await stale(3, () => patchTemplate(importDefault.id, { side: null }), [
      ["defaultMessageTemplateId", importDefault.id],
    ]);
    await patchTemplate(importDefault.id, { side: "BRIDE" });

    // A body edit does not change which template a household gets.
    const preview = await validate(file);
    await patchTemplate(named.id, { body: "Isi baru [nama]" });
    const committed = await commit(preview.json().previewId, [2, 3, 4]);
    expect(committed.statusCode, committed.body).toBe(200);
    expect(await assignments()).toEqual({
      "Rumah Bawaan": ["GROOM", "Bawaan Pria"],
      "Rumah Kosong": ["BRIDE", null],
      "Rumah Nama": ["GROOM", "Dipilih"],
    });

    // Deleted and recreated under the same name: the preview's template is gone, so nothing commits.
    const doomed = await createTemplate("Akan Dihapus", "GROOM");
    const doomedFile = await fill(await download(), [
      ["Rumah Hapus", "Empat", "Pria", "Akan Dihapus"],
    ]);
    const doomedPreview = await validate(doomedFile);
    expect(doomedPreview.statusCode, doomedPreview.body).toBe(201);
    await patchTemplate(doomed.id, { archived: true });
    const removed = await server().inject({
      headers: owner,
      method: "DELETE",
      payload: { expectedVersion: doomed.version + 1 },
      url: `/api/admin/message-templates/${doomed.id}`,
    });
    expect(removed.statusCode, removed.body).toBe(204);
    await createTemplate("Akan Dihapus", "GROOM");
    const before = await prisma.invitation.count();
    const late = await commit(doomedPreview.json().previewId, [2]);
    expect(late.statusCode, late.body).toBe(409);
    expect(late.json().error.code).toBe("IMPORT_PREVIEW_STALE");
    expect(await prisma.invitation.count()).toBe(before);
    // A re-check that still maps to the deleted id is refused, never assigned.
    const remapped = await validate(doomedFile, [
      [
        "messageTemplateMappings",
        JSON.stringify({ "Akan Dihapus": doomed.id }),
      ],
    ]);
    expect(remapped.statusCode, remapped.body).toBe(404);
  });

  it("never lets an INVITATION_MANAGER choose templates, yet applies the owner's side default unseen", async () => {
    const manager = await createSession(AdminRole.INVITATION_MANAGER);
    const template = await createTemplate("Formal", "GROOM");
    await setSideDefault("GROOM", template.id);
    const book = await download(manager);
    expect(book.getWorksheet("Pilihan templat")!.rowCount).toBe(0);
    const file = await fill(book, [
      ["Rumah Manajer", "Satu", "Pria", "Formal"],
      ["Rumah Tanpa", "Dua", "Pria"],
      ["Rumah Wanita", "Tiga"],
    ]);

    for (const field of [
      "defaultMessageTemplateId",
      "messageTemplateMappings",
    ]) {
      const value = field === "defaultMessageTemplateId" ? template.id : "{}";
      const response = await validate(file, [[field, value]], manager);
      expect(response.statusCode, field).toBe(403);
    }
    const preview = await validate(file, [["defaultSide", "BRIDE"]], manager);
    expect(preview.statusCode, preview.body).toBe(201);
    expect(preview.json().unresolvedMessageTemplates).toEqual([]);
    const rows: PreviewRow[] = preview.json().rows;
    expect(rows[0]).toMatchObject({ status: "VALID_WITH_WARNINGS" });
    expect(rows[0]!.warnings).toEqual([
      expect.objectContaining({
        code: "MESSAGE_TEMPLATE_IGNORED",
        column: "Templat Pesan",
        message: expect.stringContaining(
          "diabaikan. Hanya pemilik yang dapat menetapkan template",
        ),
      }),
    ]);
    expect(rows[1]).toMatchObject({ status: "VALID", warnings: [] });
    for (const row of rows) {
      expect(row.parsed).not.toHaveProperty("messageTemplate");
      expect(row.parsed).not.toHaveProperty("messageTemplateSource");
    }
    expect(preview.body).not.toContain(template.id);

    // The side default is part of the preview: changing it before commit makes the preview stale.
    const other = await createTemplate("Formal Lain", "GROOM");
    await setSideDefault("GROOM", other.id);
    const stale = await commit(preview.json().previewId, [3], [], manager);
    expect(stale.statusCode, stale.body).toBe(409);
    expect(stale.json().error.code).toBe("IMPORT_PREVIEW_STALE");
    expect(await prisma.invitation.count()).toBe(0);
    await setSideDefault("GROOM", template.id);

    const fresh = await validate(file, [["defaultSide", "BRIDE"]], manager);
    const committed = await commit(
      fresh.json().previewId,
      [2, 3, 4],
      [2],
      manager,
    );
    expect(committed.statusCode, committed.body).toBe(200);
    expect(committed.body).not.toContain(template.id);
    // The typed name is ignored; the GROOM side default covers both groom rows, none is set for BRIDE.
    expect(await assignments()).toEqual({
      "Rumah Manajer": ["GROOM", "Formal"],
      "Rumah Tanpa": ["GROOM", "Formal"],
      "Rumah Wanita": ["BRIDE", null],
    });
  });
});
