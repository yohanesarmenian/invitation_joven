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
  type Prisma,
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
    method: "DELETE" | "GET" | "PATCH" | "POST" | "PUT",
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

  function remove(template: { id: string; version: number }) {
    return inject("DELETE", `${LIBRARY}/${template.id}`, owner, {
      expectedVersion: template.version,
    });
  }

  async function archive(template: Template): Promise<Template> {
    const response = await patchTemplate(template, { archived: true });
    expect(response.statusCode, response.body).toBe(200);
    return response.json();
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
      const sideLabel = {
        BRIDE: "Mempelai Wanita",
        GROOM: "Mempelai Pria",
        SHARED: "Bersama",
      };
      expected.set(invitation.displayName, [
        name,
        invitation.side ? sideLabel[invitation.side] : "",
        invitation.messageTemplateId
          ? labels.get(invitation.messageTemplateId)
          : "Pesan umum",
        link,
        fillMessageTemplate(
          invitation.messageTemplateId
            ? bodies.get(invitation.messageTemplateId)!
            : "Umum [nama] [Link Undangan]",
          { link, name },
        ),
        "",
        "",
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

  it("updates only selected active sides, preserves inviters and exports the exact intersection", async () => {
    const template = await createTemplate({ name: "Umum" });
    const first = await createInvitation({
      displayName: "A",
      side: "BRIDE",
      messageTemplateId: template.id,
    });
    const second = await createInvitation({
      displayName: "B",
      messageTemplateId: template.id,
    });
    const other = await createInvitation({
      displayName: "C",
      side: "BRIDE",
      messageTemplateId: template.id,
    });
    const unrelated = await createInvitation({
      displayName: "D",
      side: "GROOM",
    });
    await prisma.invitation.updateMany({
      where: { id: { in: [first.id, other.id, unrelated.id] } },
      data: { inviter: "FATHER" },
    });
    const rows = await prisma.invitation.findMany({
      where: { id: { in: [first.id, second.id] } },
    });
    const invitations = rows.map(({ id, updatedAt }) => ({
      id,
      expectedUpdatedAt: updatedAt.toISOString(),
    }));
    const path = "/api/admin/invitations/side";
    const body = { invitations, side: "GROOM" };
    expect(
      (
        await inject(
          "POST",
          path,
          await createSession(AdminRole.INVITATION_MANAGER),
          body,
        )
      ).statusCode,
    ).toBe(403);
    for (const bad of [
      { invitations },
      { ...body, side: "invalid" },
      { ...body, inviter: null },
      { ...body, invitations: [...invitations, ...invitations] },
    ]) {
      expect((await inject("POST", path, owner, bad)).statusCode).toBe(400);
    }
    expect((await inject("POST", path, owner, body)).json()).toEqual({
      updatedCount: 2,
    });
    expect((await inject("POST", path, owner, body)).statusCode).toBe(409);
    const query = `?side=GROOM&inviter=FATHER&messageTemplate=${template.id}`;
    const activity = await prisma.adminActivityEvent.findMany({
      where: { action: "INVITATION_UPDATED" },
      select: { changedFields: true },
    });
    expect(activity.map((row) => row.changedFields)).toEqual([
      ["side"],
      ["side"],
    ]);
    expect(
      (await inject("GET", EXPORT + "/summary" + query, owner)).json(),
    ).toEqual({ count: 1 });
    const result = await inject("GET", EXPORT + ".xlsx" + query, owner);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(result.rawPayload as unknown as ExcelJS.Buffer);
    const sheet = book.getWorksheet("Daftar undangan")!;
    expect(sheet.rowCount).toBe(2);
    expect(sheet.getCell("A2").value).toBe("A");
    expect(sheet.getCell("B2").value).toBe("Mempelai Pria");
    expect(sheet.getCell("G2").value).toBe("Ayah");
    const current = await prisma.invitation.findUniqueOrThrow({
      where: { id: second.id },
    });
    expect(current).toMatchObject({
      side: "GROOM",
      inviter: null,
      messageTemplateId: template.id,
    });
    const one = [
      { id: second.id, expectedUpdatedAt: current.updatedAt.toISOString() },
    ];
    expect(
      (
        await inject("POST", path, owner, { invitations: one, side: "GROOM" })
      ).json(),
    ).toEqual({ updatedCount: 0 });
    expect(
      (
        await inject("POST", path, owner, { invitations: one, side: null })
      ).json(),
    ).toEqual({ updatedCount: 1 });
  });

  it("updates both fields once per invitation and audits only actual changes", async () => {
    const path = "/api/admin/invitations/side-and-inviter";
    const template = await createTemplate({ name: "Family" });
    const first = await createInvitation({
      displayName: "A",
      side: "BRIDE",
      messageTemplateId: template.id,
    });
    const second = await createInvitation({ displayName: "B", side: "GROOM" });
    const invitations = [first, second].map(({ id, updatedAt }) => ({
      id,
      expectedUpdatedAt: updatedAt.toISOString(),
    }));
    const body = { invitations, side: "GROOM", inviter: "FATHER" };
    const manager = await createSession(AdminRole.INVITATION_MANAGER);
    expect((await inject("POST", path, manager, body)).statusCode).toBe(403);
    for (const bad of [
      { invitations, side: null },
      { invitations, inviter: null },
      { ...body, side: "invalid" },
      { ...body, inviter: "invalid" },
      { ...body, messageTemplateId: null },
    ]) {
      expect((await inject("POST", path, owner, bad)).statusCode).toBe(400);
    }
    const assign = (input: unknown) => inject("POST", path, owner, input);
    expect((await assign(body)).json()).toEqual({ updatedCount: 2 });
    const rows = await prisma.invitation.findMany({
      orderBy: { displayName: "asc" },
    });
    expect(rows).toMatchObject([
      {
        id: first.id,
        side: "GROOM",
        inviter: "FATHER",
        messageTemplateId: template.id,
      },
      {
        id: second.id,
        side: "GROOM",
        inviter: "FATHER",
        messageTemplateId: null,
      },
    ]);
    const current = rows.map(({ id, updatedAt }) => ({
      id,
      expectedUpdatedAt: updatedAt.toISOString(),
    }));
    expect((await assign({ ...body, invitations: current })).json()).toEqual({
      updatedCount: 0,
    });
    const clear = { invitations: current, side: null, inviter: null };
    const stale = await assign({
      ...clear,
      invitations: [current[0], invitations[1]],
    });
    expect(stale.statusCode).toBe(409);
    expect(
      await prisma.invitation.findMany({ orderBy: { displayName: "asc" } }),
    ).toEqual(rows);
    const activity = await prisma.adminActivityEvent.findMany({
      where: { action: "INVITATION_UPDATED" },
      select: { invitationId: true, changedFields: true },
    });
    expect(activity).toHaveLength(2);
    expect(activity).toEqual(
      expect.arrayContaining([
        { invitationId: first.id, changedFields: ["inviter", "side"] },
        { invitationId: second.id, changedFields: ["inviter"] },
      ]),
    );
    expect((await assign(clear)).json()).toEqual({ updatedCount: 2 });
    expect(
      await prisma.invitation.count({ where: { side: null, inviter: null } }),
    ).toBe(2);
  });

  it("rejects the whole side change for incompatible active or archived templates", async () => {
    const template = await createTemplate({ name: "Keluarga", side: "BRIDE" });
    const free = await createInvitation({ displayName: "Free" });
    const fixed = await createInvitation({
      displayName: "Fixed",
      side: "BRIDE",
      messageTemplateId: template.id,
    });
    const invitations = [free, fixed].map(({ id, updatedAt }) => ({
      id,
      expectedUpdatedAt: updatedAt.toISOString(),
    }));
    const path = "/api/admin/invitations/side";
    const archived = await createInvitation({
      displayName: "Archived",
      status: InvitationStatus.ARCHIVED,
    });
    const refused = await inject("POST", path, owner, {
      invitations: [
        ...invitations,
        {
          id: archived.id,
          expectedUpdatedAt: archived.updatedAt.toISOString(),
        },
      ],
      side: "BRIDE",
    });
    expect(refused.statusCode).toBe(409);
    for (const side of ["GROOM", "SHARED"]) {
      if (side === "SHARED") await archive(template);
      const result = await inject("POST", path, owner, { invitations, side });
      expect(result.statusCode).toBe(409);
      expect(result.json().error.code).toBe("MESSAGE_TEMPLATE_INCOMPATIBLE");
      const combined = await inject("POST", path + "-and-inviter", owner, {
        invitations,
        side,
        inviter: "MOTHER",
      });
      expect(combined.statusCode).toBe(409);
      expect(combined.json().error.code).toBe("MESSAGE_TEMPLATE_INCOMPATIBLE");
      for (const row of [free, fixed]) {
        expect(
          await prisma.invitation.findUniqueOrThrow({ where: { id: row.id } }),
        ).toEqual(row);
      }
    }
  });

  it("narrows a side and inviter to one template in the count and Excel file", async () => {
    const formal = await createTemplate({ name: "Formal" });
    const family = await createTemplate({ name: "Keluarga" });
    const first = await createInvitation({
      displayName: "Tamu A",
      side: "BRIDE",
      messageTemplateId: formal.id,
    });
    const second = await createInvitation({
      displayName: "Tamu B",
      side: "BRIDE",
      messageTemplateId: family.id,
    });
    const third = await createInvitation({
      displayName: "Tamu C",
      side: "GROOM",
      messageTemplateId: family.id,
    });
    await createInvitation({
      displayName: "Tamu D",
      side: "BRIDE",
      messageTemplateId: family.id,
    });
    await prisma.invitation.updateMany({
      where: { id: { in: [first.id, second.id, third.id] } },
      data: { inviter: "MOTHER" },
    });
    const query = `?side=BRIDE&inviter=MOTHER&messageTemplate=${family.id}`;
    expect(
      (await inject("GET", EXPORT + "/summary" + query, owner)).json(),
    ).toEqual({ count: 1 });
    const response = await inject("GET", EXPORT + ".xlsx" + query, owner);
    expect(response.statusCode).toBe(200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(response.rawPayload as unknown as ExcelJS.Buffer);
    const sheet = book.getWorksheet("Daftar undangan")!;
    expect(sheet.rowCount).toBe(2);
    expect(sheet.getCell("A2").value).toBe("Tamu B");
    expect(sheet.getCell("C2").value).toBe("Keluarga");
    expect(sheet.getCell("G2").value).toBe("Ibu");
  });

  it("assigns inviters atomically and filters active Excel rows by side and inviter independently", async () => {
    const bride = await createInvitation({
      displayName: "Wanita A",
      side: "BRIDE",
    });
    const groom = await createInvitation({
      displayName: "Pria A",
      side: "GROOM",
    });
    await createInvitation({ displayName: "Wanita B", side: "BRIDE" });
    const url = "/api/admin/invitations/inviter";
    const invitations = [bride, groom].map((row) => ({
      id: row.id,
      expectedUpdatedAt: row.updatedAt.toISOString(),
    }));
    const assign = (inviter: string | null) =>
      inject("POST", url, owner, { inviter, invitations });
    expect((await assign("invalid")).statusCode).toBe(400);
    expect(
      (
        await inject(
          "POST",
          url,
          await createSession(AdminRole.INVITATION_MANAGER),
          { inviter: "FATHER", invitations },
        )
      ).statusCode,
    ).toBe(403);
    expect((await assign("FATHER")).json()).toEqual({ updatedCount: 2 });
    expect((await assign("MOTHER")).statusCode).toBe(409);
    const q = "?side=BRIDE&inviter=FATHER";
    expect(
      (await inject("GET", "/api/admin/invitations" + q, owner))
        .json()
        .items.map((r: { id: string }) => r.id),
    ).toEqual([bride.id]);
    expect(
      (await inject("GET", EXPORT + "/summary" + q, owner)).json(),
    ).toEqual({ count: 1 });
    expect(
      (
        await inject("GET", EXPORT + "/summary?inviter=UNASSIGNED", owner)
      ).json(),
    ).toEqual({ count: 1 });
    expect(
      (await inject("GET", EXPORT + ".xlsx?inviter=bad", owner)).statusCode,
    ).toBe(400);
    const result = await inject("GET", EXPORT + ".xlsx" + q, owner);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(result.rawPayload as unknown as ExcelJS.Buffer);
    const sheet = book.getWorksheet("Daftar undangan")!;
    expect(sheet.rowCount).toBe(2);
    expect(sheet.getCell("A2").value).toBe("Wanita A");
    expect(
      (
        await inject(
          "GET",
          EXPORT + "/summary" + q + "&messageTemplate=UNASSIGNED",
          owner,
        )
      ).json(),
    ).toEqual({ count: 1 });
    const current = await prisma.invitation.findUniqueOrThrow({
      where: { id: bride.id },
    });
    expect(
      (
        await inject("POST", url, owner, {
          invitations: [
            {
              id: bride.id,
              expectedUpdatedAt: current.updatedAt.toISOString(),
            },
          ],
          inviter: null,
        })
      ).json(),
    ).toEqual({ updatedCount: 1 });
    expect(
      (await inject("GET", EXPORT + "/summary" + q, owner)).json(),
    ).toEqual({ count: 0 });
    expect(sheet.getCell("G2").value).toBe("Ayah");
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
      ["DELETE", `${LIBRARY}/${template.id}`, { expectedVersion: 1 }],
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

  it("deletes only archived templates nothing uses, and refuses the rest without changing anything", async () => {
    const manager = await createSession(AdminRole.INVITATION_MANAGER);
    const active = await createTemplate({ name: "Masih Aktif" });
    const used = await archive(
      await createTemplate({ name: "Dipakai Arsip", side: "BRIDE" }),
    );
    await createInvitation({
      displayName: "Undangan Arsip",
      messageTemplateId: used.id,
      side: "BRIDE",
      status: InvitationStatus.ARCHIVED,
    });
    const preset = await archive(
      await createTemplate({ name: "Bawaan Lama", side: "GROOM" }),
    );
    // Archiving clears defaults, so only a stray row (or a future path) leaves one behind.
    await prisma.messageTemplateSideDefault.create({
      data: { messageTemplateId: preset.id, side: "GROOM" },
    });
    const snapshot = async () =>
      JSON.stringify([
        await prisma.messageTemplate.findMany({ orderBy: { name: "asc" } }),
        await prisma.invitation.findMany({
          select: { id: true, messageTemplateId: true, updatedAt: true },
        }),
        await prisma.messageTemplateSideDefault.findMany(),
        await prisma.adminActivityEvent.count(),
      ]);
    const before = await snapshot();

    const refusals: [
      string,
      () => ReturnType<typeof inject>,
      number,
      string,
    ][] = [
      ["active", () => remove(active), 409, "MESSAGE_TEMPLATE_NOT_ARCHIVED"],
      ["assigned", () => remove(used), 409, "MESSAGE_TEMPLATE_IN_USE"],
      ["side default", () => remove(preset), 409, "MESSAGE_TEMPLATE_IN_USE"],
      [
        "old version",
        () => remove({ id: used.id, version: used.version - 1 }),
        409,
        "MESSAGE_TEMPLATE_CHANGED",
      ],
      [
        "manager",
        () =>
          inject("DELETE", `${LIBRARY}/${used.id}`, manager, {
            expectedVersion: used.version,
          }),
        403,
        "FORBIDDEN",
      ],
      [
        "no csrf",
        () =>
          inject(
            "DELETE",
            `${LIBRARY}/${used.id}`,
            { cookie: owner.cookie!, origin: ADMIN_ORIGIN },
            { expectedVersion: used.version },
          ),
        403,
        "CSRF_INVALID",
      ],
      [
        "unknown",
        () => remove({ id: randomUUID(), version: 1 }),
        404,
        "NOT_FOUND",
      ],
      [
        "bad id",
        () =>
          inject("DELETE", `${LIBRARY}/nope`, owner, { expectedVersion: 1 }),
        400,
        "VALIDATION_ERROR",
      ],
      [
        "no version",
        () => inject("DELETE", `${LIBRARY}/${used.id}`, owner, {}),
        400,
        "VALIDATION_ERROR",
      ],
    ];
    for (const [label, send, status, code] of refusals) {
      const response = await send();
      expect(response.statusCode, `${label}: ${response.body}`).toBe(status);
      expect(response.json().error.code, label).toBe(code);
    }
    const inUse = await remove(used);
    expect(inUse.json().error.details).toEqual({
      assignedCount: 1,
      defaultSides: [],
    });
    expect((await remove(preset)).json().error.details).toEqual({
      assignedCount: 0,
      defaultSides: ["GROOM"],
    });
    expect(await snapshot()).toBe(before);
    // The database refuses too: a referenced template can never be detached by a delete.
    await expect(
      prisma.messageTemplate.delete({ where: { id: used.id } }),
    ).rejects.toThrow();
  });

  it("a deleted template frees its name and slot and its history stays readable", async () => {
    const body = "Rahasia hapus [nama] [Link Undangan]";
    const first = await createTemplate({ body, name: "Sekali Pakai" });
    const edited = await patchTemplate(first, { name: "Sekali Pakai Akhir" });
    expect(edited.statusCode, edited.body).toBe(200);
    const archived = await archive(edited.json());
    // Fill every remaining slot so the freed one is observable.
    await prisma.messageTemplate.createMany({
      data: Array.from({ length: 199 }, (_, i) => ({
        body: "Isi [Link Undangan]",
        name: `Isi ${i}`,
        nameKey: `isi ${i}`,
      })),
    });
    const full = await inject("POST", LIBRARY, owner, {
      body: "Halo [Link Undangan]",
      name: "Sekali Pakai Akhir",
    });
    expect(full.json().error.code).toBe("MESSAGE_TEMPLATE_LIMIT");

    const deleted = await remove(archived);
    expect(deleted.statusCode, deleted.body).toBe(204);
    expect(deleted.body).toBe("");
    expect((await remove(archived)).statusCode).toBe(404);
    const library = (await inject("GET", LIBRARY, owner)).json();
    expect(library.templates).toHaveLength(199);
    expect(library.templates.some((t: Template) => t.id === archived.id)).toBe(
      false,
    );
    const again = await createTemplate({ name: "sekali pakai akhir" });
    expect(again.id).not.toBe(archived.id);

    const rows = await prisma.adminActivityEvent.findMany({
      orderBy: { occurredAt: "asc" },
      where: { messageTemplateId: archived.id },
    });
    expect(
      rows.map((row) => [
        row.action,
        row.changedFields,
        row.messageTemplateName,
      ]),
    ).toEqual([
      ["MESSAGE_TEMPLATE_CREATED", [], null],
      ["MESSAGE_TEMPLATE_UPDATED", ["name"], null],
      ["MESSAGE_TEMPLATE_ARCHIVED", [], null],
      ["MESSAGE_TEMPLATE_DELETED", [], "Sekali Pakai Akhir"],
    ]);
    const feed = await inject("GET", "/api/admin/activity", owner);
    expect(feed.statusCode).toBe(200);
    const history = feed
      .json()
      .items.filter(
        (item: { messageTemplate: { id: string } | null }) =>
          item.messageTemplate?.id === archived.id,
      );
    expect(history).toHaveLength(4);
    for (const item of history)
      expect(item.messageTemplate).toEqual({
        deleted: true,
        id: archived.id,
        name: "Sekali Pakai Akhir",
      });
    const live = feed
      .json()
      .items.find(
        (item: { messageTemplate: { id: string } | null }) =>
          item.messageTemplate?.id === again.id,
      );
    expect(live.messageTemplate).toEqual({
      deleted: false,
      id: again.id,
      name: "sekali pakai akhir",
    });
    expect(
      JSON.stringify(await prisma.adminActivityEvent.findMany()),
    ).not.toContain("Rahasia hapus");
  });

  /** "204" on success, else status and error code, so a 500 or a wrong code never matches an outcome. */
  function reply(response: Awaited<ReturnType<typeof inject>>) {
    return response.statusCode < 300
      ? String(response.statusCode)
      : `${response.statusCode} ${response.json().error?.code}`;
  }

  function outcomeOf<K extends string>(
    outcomes: Record<K, readonly string[]>,
    observed: string[],
  ): K {
    const match = (Object.keys(outcomes) as K[]).find(
      (key) => JSON.stringify(outcomes[key]) === JSON.stringify(observed),
    );
    expect(match, `unexpected replies ${observed.join(" | ")}`).toBeDefined();
    return match!;
  }

  async function activityActions(where: Prisma.AdminActivityEventWhereInput) {
    const rows = await prisma.adminActivityEvent.findMany({ where });
    return rows.map((row) => row.action).sort();
  }

  // The edit lock admits one of these at a time: the first in wins, the others see its result.
  const lifecycleOutcomes = {
    firstDelete: ["204", "404 NOT_FOUND", "404 NOT_FOUND"],
    restore: [
      "409 MESSAGE_TEMPLATE_CHANGED",
      "200",
      "409 MESSAGE_TEMPLATE_CHANGED",
    ],
    secondDelete: ["404 NOT_FOUND", "404 NOT_FOUND", "204"],
  } as const;

  /** Delete, restore and delete an archived template, together or in `order`; the stored state must match the winner. */
  async function raceLifecycle(name: string, order?: number[]) {
    const template = await archive(await createTemplate({ name }));
    const replies: string[] = [];
    const steps = [
      async () => (replies[0] = reply(await remove(template))),
      async () =>
        (replies[1] = reply(
          await patchTemplate(template, { archived: false }),
        )),
      async () => (replies[2] = reply(await remove(template))),
    ];
    if (order) for (const index of order) await steps[index]!();
    else await Promise.all(steps.map((step) => step()));

    const outcome = outcomeOf(lifecycleOutcomes, replies);
    const row = await prisma.messageTemplate.findUnique({
      where: { id: template.id },
    });
    const actions = await activityActions({ messageTemplateId: template.id });
    if (outcome === "restore") {
      expect(row).toMatchObject({
        archivedAt: null,
        version: template.version + 1,
      });
      expect(actions).toEqual([
        "MESSAGE_TEMPLATE_ARCHIVED",
        "MESSAGE_TEMPLATE_CREATED",
        "MESSAGE_TEMPLATE_RESTORED",
      ]);
    } else {
      expect(row).toBeNull();
      expect(actions).toEqual([
        "MESSAGE_TEMPLATE_ARCHIVED",
        "MESSAGE_TEMPLATE_CREATED",
        "MESSAGE_TEMPLATE_DELETED",
      ]);
    }
    return outcome;
  }

  // Assignment holds the shared assign lock, archive and delete the exclusive edit lock: three orders are possible.
  const assignmentOutcomes = {
    assignmentFirst: ["200", "409 MESSAGE_TEMPLATE_IN_USE"],
    archivedFirst: ["409 MESSAGE_TEMPLATE_ARCHIVED", "204"],
    deletedFirst: ["404 NOT_FOUND", "204"],
  } as const;
  type AssignmentStep = "assign" | "archive" | "remove";

  /** Assign a template while it is archived then deleted, together or in `order`; the stored state must match the winner. */
  async function raceAssignment(name: string, order?: AssignmentStep[]) {
    const template = await createTemplate({ name });
    const invitation = await createInvitation({ displayName: `Rumah ${name}` });
    let archived: Template | undefined;
    const replies: string[] = [];
    let deleted: Awaited<ReturnType<typeof inject>> | undefined;
    const steps: Record<AssignmentStep, () => Promise<unknown>> = {
      assign: async () =>
        (replies[0] = reply(await assign([invitation], template.id))),
      archive: async () => (archived = await archive(template)),
      remove: async () => {
        deleted = await remove(archived!);
        replies[1] = reply(deleted);
      },
    };
    if (order) for (const step of order) await steps[step]();
    else
      await Promise.all([steps.assign(), steps.archive().then(steps.remove)]);

    const outcome = outcomeOf(assignmentOutcomes, replies);
    const { messageTemplateId } = await prisma.invitation.findUniqueOrThrow({
      where: { id: invitation.id },
    });
    const row = await prisma.messageTemplate.findUnique({
      where: { id: template.id },
    });
    const actions = await activityActions({
      OR: [{ invitationId: invitation.id }, { messageTemplateId: template.id }],
    });
    if (outcome === "assignmentFirst") {
      expect(deleted!.json().error.details).toEqual({
        assignedCount: 1,
        defaultSides: [],
      });
      expect(messageTemplateId).toBe(template.id);
      expect(row?.archivedAt).not.toBeNull();
      expect(actions).toEqual([
        "INVITATION_UPDATED",
        "MESSAGE_TEMPLATE_ARCHIVED",
        "MESSAGE_TEMPLATE_CREATED",
      ]);
    } else {
      expect([messageTemplateId, row]).toEqual([null, null]);
      expect(actions).toEqual([
        "MESSAGE_TEMPLATE_ARCHIVED",
        "MESSAGE_TEMPLATE_CREATED",
        "MESSAGE_TEMPLATE_DELETED",
      ]);
    }
    return outcome;
  }

  it("serializes a delete against a restore, a second delete and an assignment", async () => {
    for (let round = 0; round < 10; round += 1) {
      await raceLifecycle(`Balapan ${round}`);
      await raceAssignment(`Rebutan ${round}`);
    }
  });

  it("settles every delete ordering the same way when the steps run one after another", async () => {
    const winners = ["firstDelete", "restore", "secondDelete"] as const;
    const orders = [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ];
    for (const [n, order] of orders.entries()) {
      expect(await raceLifecycle(`Urutan ${n}`, order)).toBe(
        winners[order[0]!],
      );
    }
    expect(
      await raceAssignment("Urutan A", ["assign", "archive", "remove"]),
    ).toBe("assignmentFirst");
    expect(
      await raceAssignment("Urutan B", ["archive", "assign", "remove"]),
    ).toBe("archivedFirst");
    expect(
      await raceAssignment("Urutan C", ["archive", "remove", "assign"]),
    ).toBe("deletedFirst");
  });
});
