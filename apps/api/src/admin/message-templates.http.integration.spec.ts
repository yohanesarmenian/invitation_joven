import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import ExcelJS from "exceljs";
import { Client } from "pg";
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
  InviteeCategory,
  PrismaClient,
  RSVPStatus,
} from "../generated/prisma/client.js";
import { CredentialService } from "../security/credential.service.js";
import { fillMessageTemplate } from "./message-template.js";

const ADMIN_ORIGIN = "http://localhost:3001";
const PUBLIC_ORIGIN = "http://localhost:3000";
const CREDENTIAL_SECRET = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
const LIBRARY = "/api/admin/message-templates";
const ASSIGN = "/api/admin/invitations/message-template";
const EXPORT = "/api/admin/message-template/export";

const prisma = new PrismaClient({
  adapter: new PrismaPg(getDatabaseUrl()),
});
const passwordService = new AdminPasswordService();
const tokenService = new AdminSessionTokenService();

type Headers = Record<string, string>;
type Template = {
  archivedAt: string | null;
  id: string;
  name: string;
  side: InvitationSide | null;
  version: number;
};

async function cleanDatabase() {
  await prisma.adminActivityEvent.deleteMany();
  await prisma.rSVP.deleteMany();
  await prisma.invitationEvent.deleteMany();
  await prisma.invitee.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.event.deleteMany();
  await prisma.messageTemplateSideDefault.deleteMany();
  await prisma.messageTemplate.deleteMany();
  await prisma.invitationMessageTemplate.deleteMany();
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

describe("message template library HTTP integration", () => {
  let app: NestFastifyApplication;
  let credentialService: CredentialService;
  let owner: Headers;

  function inject(
    method: "GET" | "PATCH" | "POST" | "PUT",
    url: string,
    headers: Headers,
    payload?: unknown,
  ) {
    return app
      .getHttpAdapter()
      .getInstance()
      .inject({ headers, method, payload: payload as object, url });
  }

  async function createTemplate(input: {
    body?: string;
    name: string;
    side?: InvitationSide | null;
  }): Promise<Template> {
    const response = await inject("POST", LIBRARY, owner, {
      body: input.body ?? `Halo [nama], ${input.name}: [Link Undangan]`,
      name: input.name,
      side: input.side ?? null,
    });
    expect(response.statusCode, response.body).toBe(201);
    return response.json();
  }

  function patchTemplate(template: Template, changes: Record<string, unknown>) {
    return inject("PATCH", `${LIBRARY}/${template.id}`, owner, {
      expectedVersion: template.version,
      ...changes,
    });
  }

  async function createInvitation(input: {
    displayName: string;
    greetingName?: string;
    messageTemplateId?: string;
    side?: InvitationSide;
    status?: InvitationStatus;
  }) {
    const id = randomUUID();
    const credential = credentialService.deriveCredential({
      namespace: "invitation",
      stableId: id,
      version: 1,
    });
    return prisma.invitation.create({
      data: {
        archivedAt:
          input.status === InvitationStatus.ARCHIVED ? new Date() : null,
        displayName: input.displayName,
        greetingName: input.greetingName ?? null,
        id,
        messageTemplateId: input.messageTemplateId ?? null,
        publicTokenHash: credentialService.hashCredential(credential),
        publicTokenVersion: 1,
        side: input.side ?? null,
        status: input.status ?? InvitationStatus.ACTIVE,
      },
    });
  }

  function assign(
    invitations: { id: string; updatedAt: Date }[],
    messageTemplateId: string | null,
  ) {
    return inject("POST", ASSIGN, owner, {
      invitations: invitations.map((invitation) => ({
        expectedUpdatedAt: invitation.updatedAt.toISOString(),
        id: invitation.id,
      })),
      messageTemplateId,
    });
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
    owner = await createSession(AdminRole.OWNER);
  });

  afterAll(async () => {
    await cleanDatabase();
    await app.close();
    await prisma.$disconnect();
  });

  it("keeps many named templates per side with versioned edits, archive and restore", async () => {
    const formal = await createTemplate({ name: "Formal", side: "GROOM" });
    const casual = await createTemplate({ name: "Santai", side: "GROOM" });
    await createTemplate({ name: "Umum keluarga" });
    const library = await inject("GET", LIBRARY, owner);
    expect(library.statusCode).toBe(200);
    expect(library.headers["cache-control"]).toBe("no-store");
    expect(library.json().templates.map((t: Template) => t.name)).toEqual([
      "Formal",
      "Santai",
      "Umum keluarga",
    ]);
    expect(library.json().sideDefaults).toEqual({
      BRIDE: null,
      GROOM: null,
      SHARED: null,
    });

    for (const name of [
      "  formal ",
      "FORMAL",
      "Ｆｏｒｍａｌ",
      "Umum   Keluarga",
    ]) {
      const taken = await inject("POST", LIBRARY, owner, {
        body: "Halo",
        name,
        side: "BRIDE",
      });
      expect(taken.statusCode, name).toBe(409);
      expect(taken.json().error.code).toBe("MESSAGE_TEMPLATE_NAME_TAKEN");
    }
    for (const payload of [
      { body: "Halo", name: "" },
      { body: "Halo", name: "x".repeat(81) },
      { body: " ", name: "Kosong" },
      { body: "x".repeat(4001), name: "Panjang" },
      { body: "Halo", name: "Sisi", side: "NOPE" },
      { body: "Halo", extra: true, name: "Ekstra" },
    ]) {
      expect((await inject("POST", LIBRARY, owner, payload)).statusCode).toBe(
        400,
      );
    }

    const invitation = await createInvitation({
      displayName: "Keluarga Formal",
      messageTemplateId: formal.id,
      side: "GROOM",
    });
    const renamed = await patchTemplate(formal, { name: "Formal Keluarga" });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({
      assignedCount: 1,
      name: "Formal Keluarga",
      version: 2,
    });
    expect(
      (
        await prisma.invitation.findUniqueOrThrow({
          where: { id: invitation.id },
        })
      ).messageTemplateId,
    ).toBe(formal.id);

    const stale = await patchTemplate(formal, { body: "Lama" });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe("MESSAGE_TEMPLATE_CHANGED");
    const takenRename = await patchTemplate(casual, {
      name: "formal keluarga",
    });
    expect(takenRename.json().error.code).toBe("MESSAGE_TEMPLATE_NAME_TAKEN");

    const archived = await patchTemplate(renamed.json(), { archived: true });
    expect(archived.statusCode).toBe(200);
    expect(archived.json()).toMatchObject({ assignedCount: 1, version: 3 });
    expect(archived.json().archivedAt).not.toBeNull();
    const editArchived = await patchTemplate(archived.json(), { body: "Baru" });
    expect(editArchived.json().error.code).toBe("MESSAGE_TEMPLATE_ARCHIVED");
    const archivedName = await inject("POST", LIBRARY, owner, {
      body: "Halo",
      name: "FORMAL KELUARGA",
    });
    expect(archivedName.json().error.code).toBe("MESSAGE_TEMPLATE_NAME_TAKEN");

    const restored = await patchTemplate(archived.json(), { archived: false });
    expect(restored.statusCode).toBe(200);
    expect(restored.json()).toMatchObject({ archivedAt: null, version: 4 });
    const edited = await patchTemplate(restored.json(), {
      body: "Baru [nama]",
    });
    expect(edited.json()).toMatchObject({ body: "Baru [nama]", version: 5 });
    expect((await patchTemplate(edited.json(), {})).statusCode).toBe(400);
    expect(
      (
        await inject("PATCH", `${LIBRARY}/${formal.id}`, owner, {
          name: "Tanpa versi",
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await inject("PATCH", `${LIBRARY}/${randomUUID()}`, owner, {
          expectedVersion: 1,
          name: "Hilang",
        })
      ).statusCode,
    ).toBe(404);
  });

  it("rejects side changes that would break assignments, defaults or invitation edits", async () => {
    const flexible = await createTemplate({ name: "Fleksibel" });
    const groom = await createInvitation({
      displayName: "Keluarga Pria",
      messageTemplateId: flexible.id,
      side: "GROOM",
    });
    await createInvitation({
      displayName: "Tanpa pihak",
      messageTemplateId: flexible.id,
    });
    const toBride = await patchTemplate(flexible, { side: "BRIDE" });
    expect(toBride.statusCode).toBe(409);
    expect(toBride.json().error.code).toBe("MESSAGE_TEMPLATE_SIDE_IN_USE");
    const toGroom = await patchTemplate(flexible, { side: "GROOM" });
    expect(toGroom.statusCode).toBe(200);
    expect(toGroom.json().side).toBe("GROOM");

    const shared = await createTemplate({ name: "Bersama" });
    expect(
      (
        await inject("PUT", `${LIBRARY}/side-defaults/BRIDE`, owner, {
          messageTemplateId: shared.id,
        })
      ).statusCode,
    ).toBe(200);
    const defaultInUse = await patchTemplate(shared, { side: "GROOM" });
    expect(defaultInUse.json().error.code).toBe("MESSAGE_TEMPLATE_SIDE_IN_USE");

    const detail = await inject(
      "GET",
      `/api/admin/invitations/${groom.id}`,
      owner,
    );
    const sideEdit = await inject(
      "PATCH",
      `/api/admin/invitations/${groom.id}`,
      owner,
      { expectedUpdatedAt: detail.json().invitation.updatedAt, side: "BRIDE" },
    );
    expect(sideEdit.statusCode).toBe(409);
    expect(sideEdit.json().error.code).toBe("MESSAGE_TEMPLATE_INCOMPATIBLE");
    expect(
      await prisma.invitation.findUniqueOrThrow({ where: { id: groom.id } }),
    ).toEqual(groom);
  });

  it("sets and clears side defaults and clears them when the template is archived", async () => {
    const groom = await createTemplate({ name: "Pria", side: "GROOM" });
    const url = (side: string) => `${LIBRARY}/side-defaults/${side}`;
    const set = await inject("PUT", url("GROOM"), owner, {
      messageTemplateId: groom.id.toUpperCase(),
    });
    expect(set.statusCode).toBe(200);
    expect(set.json()).toEqual({ BRIDE: null, GROOM: groom.id, SHARED: null });
    const incompatible = await inject("PUT", url("BRIDE"), owner, {
      messageTemplateId: groom.id,
    });
    expect(incompatible.json().error.code).toBe(
      "MESSAGE_TEMPLATE_INCOMPATIBLE",
    );
    expect(
      (await inject("PUT", url("NOPE"), owner, { messageTemplateId: null }))
        .statusCode,
    ).toBe(400);
    expect((await inject("PUT", url("GROOM"), owner, {})).statusCode).toBe(400);
    expect(
      (
        await inject("PUT", url("GROOM"), owner, {
          messageTemplateId: randomUUID(),
        })
      ).statusCode,
    ).toBe(404);

    const cleared = await inject("PUT", url("GROOM"), owner, {
      messageTemplateId: null,
    });
    expect(cleared.json()).toEqual({ BRIDE: null, GROOM: null, SHARED: null });

    await inject("PUT", url("GROOM"), owner, { messageTemplateId: groom.id });
    const library = await inject("GET", LIBRARY, owner);
    expect(library.json().templates[0].isDefaultFor).toEqual(["GROOM"]);
    const archived = await patchTemplate(library.json().templates[0], {
      archived: true,
    });
    expect(archived.json().clearedDefaultSides).toEqual(["GROOM"]);
    expect(
      (await inject("GET", LIBRARY, owner)).json().sideDefaults.GROOM,
    ).toBeNull();
    const archivedDefault = await inject("PUT", url("GROOM"), owner, {
      messageTemplateId: groom.id,
    });
    expect(archivedDefault.json().error.code).toBe("MESSAGE_TEMPLATE_ARCHIVED");
  });

  it("assigns, replaces and clears templates on the listed invitations only", async () => {
    const event = await prisma.event.create({
      data: { displayOrder: 1, name: "Akad", slug: `akad-${randomUUID()}` },
    });
    const a = await createTemplate({ name: "A", side: "GROOM" });
    const b = await createTemplate({ name: "B" });
    const rows = [];
    for (const name of ["Satu", "Dua", "Tiga"]) {
      const invitation = await createInvitation({
        displayName: name,
        side: "GROOM",
      });
      await prisma.invitee.create({
        data: {
          category: InviteeCategory.ADULT,
          displayOrder: 1,
          fullName: `Tamu ${name}`,
          invitationId: invitation.id,
        },
      });
      await prisma.invitationEvent.create({
        data: { eventId: event.id, invitationId: invitation.id },
      });
      await prisma.rSVP.create({
        data: {
          invitationId: invitation.id,
          status: RSVPStatus.ACCEPTED,
          submittedAt: new Date("2026-11-01T00:00:00.000Z"),
        },
      });
      rows.push(invitation);
    }
    const [one, two, three] = rows as [
      (typeof rows)[0],
      (typeof rows)[0],
      (typeof rows)[0],
    ];
    const snapshot = async () => ({
      events: await prisma.invitationEvent.findMany({
        orderBy: { invitationId: "asc" },
      }),
      invitations: await prisma.invitation.findMany({
        omit: { messageTemplateId: true, updatedAt: true },
        orderBy: { id: "asc" },
      }),
      invitees: await prisma.invitee.findMany({ orderBy: { id: "asc" } }),
      rsvps: await prisma.rSVP.findMany({ orderBy: { id: "asc" } }),
    });
    const before = await snapshot();

    const assigned = await assign([one, two], a.id);
    expect(assigned.statusCode, assigned.body).toBe(200);
    expect(assigned.json()).toEqual({ updatedCount: 2 });
    const afterAssign = await prisma.invitation.findMany({
      orderBy: { displayName: "asc" },
    });
    const byName = new Map(afterAssign.map((row) => [row.displayName, row]));
    expect(byName.get("Satu")!.messageTemplateId).toBe(a.id);
    expect(byName.get("Dua")!.messageTemplateId).toBe(a.id);
    expect(byName.get("Tiga")).toEqual(three);

    const replaced = await assign([byName.get("Satu")!], b.id);
    expect(replaced.json()).toEqual({ updatedCount: 1 });
    const clearedResponse = await assign([byName.get("Dua")!], null);
    expect(clearedResponse.json()).toEqual({ updatedCount: 1 });
    const unchanged = await assign([byName.get("Tiga")!], null);
    expect(unchanged.json()).toEqual({ updatedCount: 0 });
    expect(await snapshot()).toEqual(before);

    const current = new Map(
      (await prisma.invitation.findMany()).map((row) => [row.displayName, row]),
    );
    expect(current.get("Satu")!.messageTemplateId).toBe(b.id);
    expect(current.get("Dua")!.messageTemplateId).toBeNull();

    const stale = await assign([current.get("Tiga")!, one], a.id);
    expect(stale.statusCode).toBe(409);
    expect(
      (await prisma.invitation.findUniqueOrThrow({ where: { id: three.id } }))
        .messageTemplateId,
    ).toBeNull();

    const bride = await createInvitation({
      displayName: "Wanita",
      side: "BRIDE",
    });
    const incompatible = await assign([current.get("Tiga")!, bride], a.id);
    expect(incompatible.json().error.code).toBe(
      "MESSAGE_TEMPLATE_INCOMPATIBLE",
    );
    const gone = await createInvitation({
      displayName: "Diarsipkan",
      status: InvitationStatus.ARCHIVED,
    });
    expect((await assign([gone], b.id)).statusCode).toBe(409);
    expect(
      (await assign([{ id: randomUUID(), updatedAt: new Date() }], b.id))
        .statusCode,
    ).toBe(404);
    expect((await assign([bride], randomUUID())).statusCode).toBe(404);
    expect((await assign([bride, bride], b.id)).statusCode).toBe(400);
    expect((await assign([], b.id)).statusCode).toBe(400);
    expect(
      (
        await assign(
          Array.from({ length: 101 }, () => ({
            id: randomUUID(),
            updatedAt: new Date(),
          })),
          b.id,
        )
      ).statusCode,
    ).toBe(400);
    const archivedTemplate = await patchTemplate(
      (await inject("GET", LIBRARY, owner)).json().templates[1],
      { archived: true },
    );
    expect(archivedTemplate.statusCode).toBe(200);
    expect((await assign([bride], b.id)).json().error.code).toBe(
      "MESSAGE_TEMPLATE_ARCHIVED",
    );
    // A row locked by another transaction answers 409 at once instead of waiting.
    const holder = new Client({ connectionString: getDatabaseUrl() });
    await holder.connect();
    try {
      await holder.query("BEGIN");
      await holder.query(
        "SELECT id FROM invitations WHERE id = $1 FOR UPDATE",
        [bride.id],
      );
      const busy = await assign([bride], null);
      expect(busy.statusCode).toBe(409);
      expect(busy.json()).toMatchObject({ error: { code: "CONFLICT" } });
    } finally {
      await holder.query("ROLLBACK");
      await holder.end();
    }

    const activity = await prisma.adminActivityEvent.findMany({
      where: { action: "INVITATION_UPDATED" },
    });
    expect(activity).toHaveLength(4);
    expect(new Set(activity.map((row) => row.changedFields.join()))).toEqual(
      new Set(["messageTemplateId"]),
    );
  });

  it("creates and updates single invitations with a template and filters the list", async () => {
    const event = await prisma.event.create({
      data: {
        displayOrder: 1,
        name: "Resepsi",
        slug: `resepsi-${randomUUID()}`,
      },
    });
    const template = await createTemplate({
      name: "Undangan VIP",
      side: "BRIDE",
    });
    const create = (messageTemplateId: string | null, side: InvitationSide) =>
      inject("POST", "/api/admin/invitations", owner, {
        allowPlusOne: false,
        displayName: `Keluarga ${side}`,
        eventIds: [event.id],
        greetingName: null,
        invitees: [{ category: "ADULT", fullName: "Tamu", label: null }],
        maxAdditionalChildren: 0,
        messageTemplateId,
        notes: null,
        rsvpDeadlineAt: null,
        side,
      });
    const incompatible = await create(template.id, "GROOM");
    expect(incompatible.json().error.code).toBe(
      "MESSAGE_TEMPLATE_INCOMPATIBLE",
    );
    const created = await create(template.id, "BRIDE");
    expect(created.statusCode, created.body).toBe(201);
    const id = created.json().invitation.id as string;
    const detail = await inject("GET", `/api/admin/invitations/${id}`, owner);
    expect(detail.json().invitation.messageTemplate).toEqual({
      archived: false,
      id: template.id,
      name: "Undangan VIP",
      side: "BRIDE",
    });
    const list = await inject(
      "GET",
      `/api/admin/invitations?messageTemplate=${template.id}`,
      owner,
    );
    expect(list.json().items.map((item: { id: string }) => item.id)).toEqual([
      id,
    ]);
    const unassigned = await inject(
      "GET",
      "/api/admin/invitations?messageTemplate=UNASSIGNED",
      owner,
    );
    expect(unassigned.json().items).toEqual([]);

    const cleared = await inject(
      "PATCH",
      `/api/admin/invitations/${id}`,
      owner,
      {
        expectedUpdatedAt: detail.json().invitation.updatedAt,
        messageTemplateId: null,
      },
    );
    expect(cleared.statusCode, cleared.body).toBe(200);
    const after = await inject("GET", `/api/admin/invitations/${id}`, owner);
    expect(after.json().invitation.messageTemplate).toBeNull();
    const stale = await inject("PATCH", `/api/admin/invitations/${id}`, owner, {
      expectedUpdatedAt: detail.json().invitation.updatedAt,
      messageTemplateId: template.id,
    });
    expect(stale.statusCode).toBe(409);
    expect(
      (await prisma.invitation.findUniqueOrThrow({ where: { id } }))
        .messageTemplateId,
    ).toBeNull();
  });

  it("exports per side and template with summaries that match the rows", async () => {
    await inject("PUT", "/api/admin/message-template", owner, {
      template: "Umum [nama] [Link Undangan]",
    });
    const groom = await createTemplate({
      body: "Pria [nama] [Link Undangan]",
      name: "Pria",
      side: "GROOM",
    });
    const bride = await createTemplate({
      body: "Wanita [nama] [Link Undangan]",
      name: "Wanita",
      side: "BRIDE",
    });
    const all = await createTemplate({
      body: "Semua [nama] [Link Undangan]",
      name: "Semua",
    });
    const fixtures = [
      await createInvitation({
        displayName: "G1",
        greetingName: "Bapak G1",
        messageTemplateId: groom.id,
        side: "GROOM",
      }),
      await createInvitation({ displayName: "G2", side: "GROOM" }),
      await createInvitation({
        displayName: "B1",
        messageTemplateId: bride.id,
        side: "BRIDE",
      }),
      await createInvitation({
        displayName: "S1",
        messageTemplateId: all.id,
        side: "SHARED",
      }),
      await createInvitation({ displayName: "N1", messageTemplateId: all.id }),
    ];
    await createInvitation({
      displayName: "Arsip",
      messageTemplateId: groom.id,
      side: "GROOM",
      status: InvitationStatus.ARCHIVED,
    });
    expect((await patchTemplate(all, { archived: true })).statusCode).toBe(200);

    const bodies = new Map([
      [groom.id, "Pria [nama] [Link Undangan]"],
      [bride.id, "Wanita [nama] [Link Undangan]"],
      [all.id, "Semua [nama] [Link Undangan]"],
    ]);
    const labels = new Map([
      [groom.id, "Pria"],
      [bride.id, "Wanita"],
      [all.id, "Semua (diarsipkan)"],
    ]);
    const expected = new Map<string, unknown[]>();
    for (const invitation of fixtures) {
      const link = (
        await inject(
          "GET",
          `/api/admin/invitations/${invitation.id}/public-url`,
          owner,
        )
      ).json().publicUrl as string;
      const name = invitation.greetingName ?? invitation.displayName;
      const sideLabel = { BRIDE: "Wanita", GROOM: "Pria", SHARED: "Bersama" };
      expected.set(invitation.displayName, [
        name,
        invitation.side ? sideLabel[invitation.side] : "",
        invitation.messageTemplateId
          ? labels.get(invitation.messageTemplateId)
          : "Templat umum",
        link,
        fillMessageTemplate(
          invitation.messageTemplateId
            ? bodies.get(invitation.messageTemplateId)!
            : "Umum [nama] [Link Undangan]",
          { link, name },
        ),
      ]);
    }

    const cases: [string, string[]][] = [
      ["", ["G1", "G2", "B1", "S1", "N1"]],
      ["side=GROOM", ["G1", "G2"]],
      ["side=UNASSIGNED", ["N1"]],
      [`messageTemplate=${groom.id}`, ["G1"]],
      [`messageTemplate=${all.id.toUpperCase()}`, ["S1", "N1"]],
      ["messageTemplate=UNASSIGNED", ["G2"]],
      ["side=GROOM&messageTemplate=UNASSIGNED", ["G2"]],
      [`side=SHARED&messageTemplate=${all.id}`, ["S1"]],
      [`side=BRIDE&messageTemplate=${groom.id}`, []],
    ];
    for (const [query, names] of cases) {
      const summary = await inject("GET", `${EXPORT}/summary?${query}`, owner);
      expect(summary.statusCode, query).toBe(200);
      expect(summary.headers["cache-control"]).toBe("no-store");
      const file = await inject("GET", `${EXPORT}.xlsx?${query}`, owner);
      expect(file.statusCode, query).toBe(200);
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(file.rawPayload as unknown as ExcelJS.Buffer);
      const rows = book
        .getWorksheet("Daftar undangan")!
        .getSheetValues()
        .slice(2)
        .map((row) => (row as unknown[]).slice(1));
      expect(summary.json(), query).toEqual({ count: rows.length });
      expect(rows, query).toEqual(
        expect.arrayContaining(names.map((name) => expected.get(name))),
      );
      expect(rows, query).toHaveLength(names.length);
    }

    for (const query of [
      "side=NOPE",
      "messageTemplate=abc",
      "other=1",
      "side=GROOM&side=BRIDE",
    ]) {
      expect(
        (await inject("GET", `${EXPORT}/summary?${query}`, owner)).statusCode,
        query,
      ).toBe(400);
      expect(
        (await inject("GET", `${EXPORT}.xlsx?${query}`, owner)).statusCode,
        query,
      ).toBe(400);
    }
  });

  it("keeps every new route, field and filter OWNER-only", async () => {
    const manager = await createSession(AdminRole.INVITATION_MANAGER);
    const template = await createTemplate({ name: "Rahasia" });
    const invitation = await createInvitation({
      displayName: "Keluarga Manajer",
      messageTemplateId: template.id,
    });
    const forbidden: [Parameters<typeof inject>[0], string, unknown?][] = [
      ["GET", LIBRARY],
      ["POST", LIBRARY, { body: "Halo", name: "Baru" }],
      ["PATCH", `${LIBRARY}/${template.id}`, { expectedVersion: 1, name: "X" }],
      ["PUT", `${LIBRARY}/side-defaults/GROOM`, { messageTemplateId: null }],
      [
        "POST",
        ASSIGN,
        {
          invitations: [
            {
              expectedUpdatedAt: invitation.updatedAt.toISOString(),
              id: invitation.id,
            },
          ],
          messageTemplateId: null,
        },
      ],
      ["GET", `${EXPORT}/summary`],
      ["GET", `${EXPORT}.xlsx`],
      ["GET", "/api/admin/invitations?messageTemplate=UNASSIGNED"],
      ["POST", "/api/admin/invitations", { messageTemplateId: null }],
      [
        "PATCH",
        `/api/admin/invitations/${invitation.id}`,
        {
          expectedUpdatedAt: invitation.updatedAt.toISOString(),
          messageTemplateId: null,
        },
      ],
    ];
    for (const [method, url, payload] of forbidden) {
      const response = await inject(method, url, manager, payload);
      expect(response.statusCode, `${method} ${url}`).toBe(403);
    }
    expect(
      (
        await prisma.invitation.findUniqueOrThrow({
          where: { id: invitation.id },
        })
      ).messageTemplateId,
    ).toBe(template.id);

    const list = await inject("GET", "/api/admin/invitations", manager);
    expect(list.statusCode).toBe(200);
    expect(list.json().items[0]).not.toHaveProperty("messageTemplate");
    const detail = await inject(
      "GET",
      `/api/admin/invitations/${invitation.id}`,
      manager,
    );
    expect(detail.statusCode).toBe(200);
    expect(detail.json().invitation).not.toHaveProperty("messageTemplate");
    expect(detail.body).not.toContain("Rahasia");
  });

  it("records template activity without bodies, guest names or links", async () => {
    const body = "Rahasia isi [nama] [Link Undangan]";
    const template = await createTemplate({
      body,
      name: "Aktivitas",
      side: "SHARED",
    });
    const invitation = await createInvitation({
      displayName: "Keluarga Rahasia",
      side: "SHARED",
    });
    await inject("PUT", `${LIBRARY}/side-defaults/SHARED`, owner, {
      messageTemplateId: template.id,
    });
    const edited = await patchTemplate(template, {
      body: "Isi kedua [nama]",
      name: "Aktivitas 2",
    });
    const archived = await patchTemplate(edited.json(), { archived: true });
    await patchTemplate(archived.json(), { archived: false });
    await assign([invitation], null);

    const rows = await prisma.adminActivityEvent.findMany({
      orderBy: { occurredAt: "asc" },
      where: { messageTemplateId: template.id },
    });
    expect(rows.map((row) => [row.action, row.changedFields])).toEqual([
      ["MESSAGE_TEMPLATE_CREATED", []],
      ["MESSAGE_TEMPLATE_UPDATED", ["sideDefault"]],
      ["MESSAGE_TEMPLATE_UPDATED", ["body", "name"]],
      ["MESSAGE_TEMPLATE_ARCHIVED", ["sideDefault"]],
      ["MESSAGE_TEMPLATE_RESTORED", []],
    ]);
    const feed = await inject("GET", "/api/admin/activity", owner);
    expect(feed.statusCode).toBe(200);
    const stored = JSON.stringify(await prisma.adminActivityEvent.findMany());
    for (const text of [stored, feed.body]) {
      expect(text).not.toContain("Rahasia isi");
      expect(text).not.toContain("Isi kedua");
      expect(text).not.toContain("Keluarga Rahasia");
      expect(text).not.toContain(PUBLIC_ORIGIN);
    }
  });
});
