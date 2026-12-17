import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import ExcelJS from "exceljs";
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
} from "../generated/prisma/client.js";
import { AppLogger } from "../logging/app-logger.js";
import { CredentialService } from "../security/credential.service.js";
import { fillMessageTemplate } from "./message-template.js";

const ADMIN_ORIGIN = "http://localhost:3001";
const PUBLIC_ORIGIN = "http://localhost:3000";
const PASSWORD = "correct horse battery staple";
const CREDENTIAL_SECRET = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
const GENERAL_TEMPLATE = "Salam [Nama], buka [LINK UNDANGAN]";
// Synthetic numbers; none of their digit runs may ever reach a log or activity row.
const PHONE = "6281234567890";
const OTHER_PHONE = "442079460958";

const prisma = new PrismaClient({ adapter: new PrismaPg(getDatabaseUrl()) });
const passwordService = new AdminPasswordService();
const tokenService = new AdminSessionTokenService();
const logLines: string[] = [];

type Session = Awaited<ReturnType<typeof createSession>>;
type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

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
  // RESTRICT on admin_users: distribution rows go before their accounts.
  await prisma.invitationDistribution.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.messageTemplateSideDefault.deleteMany();
  await prisma.messageTemplate.deleteMany();
  await prisma.invitationMessageTemplate.deleteMany();
  await prisma.event.deleteMany();
  await prisma.adminSession.deleteMany();
  await prisma.adminUser.deleteMany();
}

async function createSession(
  roles: AdminRole[],
  options: { primary?: boolean; status?: AdminUserStatus } = {},
) {
  const user = await prisma.adminUser.create({
    data: {
      email: `${roles.join("-").toLowerCase()}-${randomUUID()}@example.com`,
      isPrimaryOwner: options.primary ?? false,
      passwordHash: await passwordService.hashPassword(PASSWORD),
      roles,
      status: options.status ?? AdminUserStatus.ACTIVE,
    },
  });
  const tokens = tokenService.generateSessionTokens();
  await prisma.adminSession.create({
    data: {
      adminUserId: user.id,
      csrfTokenHash: tokens.csrfTokenHash,
      expiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000),
      sessionTokenHash: tokens.sessionTokenHash,
    },
  });
  return {
    cookie: `admin_session=${tokens.sessionToken}`,
    csrfToken: tokens.csrfToken,
    user,
  };
}

describe("manual WhatsApp distribution", () => {
  let app: NestFastifyApplication;
  let credentialService: CredentialService;
  let ceremonyId: string;
  let primary: Session;

  const inject = (
    session: Session,
    method: Method,
    url: string,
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
        url,
      });

  async function seed(
    displayName: string,
    data: {
      greetingName?: string;
      messageTemplateId?: string;
      recipientPhone?: string;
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

  async function assign(
    session: Session,
    assigneeAdminUserId: string | null,
    invitations: { id: string; expectedVersion: number }[],
  ) {
    return inject(session, "POST", "/api/admin/distribution/assign", {
      assigneeAdminUserId,
      invitations,
    });
  }

  const status = (
    session: Session,
    id: string,
    body: Record<string, unknown>,
  ) =>
    inject(session, "PUT", `/api/admin/distribution/${id}/status`, {
      operationId: randomUUID(),
      ...body,
    });

  const activityCount = (action: string, invitationId?: string) =>
    prisma.adminActivityEvent.count({
      where: { action: action as never, invitationId },
    });

  beforeAll(async () => {
    process.env.ADMIN_ORIGIN = ADMIN_ORIGIN;
    process.env.CREDENTIAL_SECRET = CREDENTIAL_SECRET;
    process.env.NODE_ENV = "test";
    process.env.PUBLIC_INVITATION_BASE_URL = PUBLIC_ORIGIN;
    // Every AppLogger instance (request log, exception filter, Nest) writes here.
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
          logLines.push(
            JSON.stringify(args, (_, value) =>
              value instanceof Error
                ? { message: value.message, stack: value.stack }
                : value,
            ),
          );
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
  });

  beforeEach(async () => {
    await cleanDatabase();
    ceremonyId = (
      await prisma.event.create({
        data: { displayOrder: 1, name: "Ceremony", slug: "ceremony" },
      })
    ).id;
    await prisma.invitationMessageTemplate.create({
      data: { id: 1, template: GENERAL_TEMPLATE },
    });
    primary = await createSession([AdminRole.OWNER], { primary: true });
  });

  afterAll(async () => {
    // Criterion: no phone, rendered message or personal URL in any log line.
    expect(logLines.length).toBeGreaterThan(0);
    const logs = logLines.join("\n");
    for (const secret of [
      PHONE,
      "81234567890",
      OTHER_PHONE,
      "2079460958",
      "Salam ",
      `${PUBLIC_ORIGIN}/i/`,
      "Halo ",
    ])
      expect(logs.includes(secret), secret).toBe(false);
    vi.restoreAllMocks();
    await cleanDatabase();
    await app.close();
    await prisma.$disconnect();
  });

  it("enforces the role matrix on every distribution and invitation route", async () => {
    const sender = await createSession([AdminRole.INVITATION_SENDER]);
    const manager = await createSession([AdminRole.INVITATION_MANAGER]);
    const both = await createSession([
      AdminRole.INVITATION_MANAGER,
      AdminRole.INVITATION_SENDER,
    ]);
    const owner = await createSession([AdminRole.OWNER]);
    const guest = await createSession([AdminRole.GUEST_MANAGER]);
    const checkin = await createSession([AdminRole.CHECKIN_STAFF]);
    const id = await seed("Matrix Family", { recipientPhone: PHONE });
    expect(
      (await assign(primary, sender.user.id, [{ expectedVersion: 0, id }]))
        .statusCode,
    ).toBe(200);

    const sessions = { primary, owner, sender, both, manager, guest, checkin };
    // Status uses a stale version, so a reachable row answers 409 and nothing is written.
    const staleStatus = {
      expectedVersion: 99,
      operationId: randomUUID(),
      status: "SKIPPED",
    };
    const routes: [Method, string, object | undefined, number[]][] = [
      // primary, owner, sender, both, manager, guest, checkin
      [
        "GET",
        "/api/admin/distribution",
        undefined,
        [200, 200, 403, 403, 403, 403, 403],
      ],
      [
        "GET",
        "/api/admin/distribution/summary",
        undefined,
        [200, 200, 403, 403, 403, 403, 403],
      ],
      [
        "GET",
        "/api/admin/distribution/senders",
        undefined,
        [200, 200, 403, 403, 403, 403, 403],
      ],
      [
        "POST",
        "/api/admin/distribution/assign",
        {
          assigneeAdminUserId: sender.user.id,
          invitations: [{ expectedVersion: 1, id }],
        },
        [200, 200, 403, 403, 403, 403, 403],
      ],
      [
        "GET",
        "/api/admin/distribution/queue",
        undefined,
        [200, 200, 200, 200, 403, 403, 403],
      ],
      [
        "GET",
        `/api/admin/distribution/${id}/prepared`,
        undefined,
        [200, 200, 200, 404, 403, 403, 403],
      ],
      [
        "POST",
        `/api/admin/distribution/${id}/opened`,
        {},
        [204, 204, 204, 404, 403, 403, 403],
      ],
      [
        "PUT",
        `/api/admin/distribution/${id}/status`,
        staleStatus,
        [409, 409, 409, 404, 403, 403, 403],
      ],
      [
        "GET",
        "/api/admin/invitations",
        undefined,
        [200, 200, 403, 200, 200, 403, 403],
      ],
      [
        "GET",
        `/api/admin/invitations/${id}`,
        undefined,
        [200, 200, 403, 200, 200, 403, 403],
      ],
      [
        "GET",
        `/api/admin/invitations/${id}/public-url`,
        undefined,
        [200, 200, 403, 200, 200, 403, 403],
      ],
      [
        "GET",
        "/api/admin/imports/guest/template",
        undefined,
        [200, 200, 403, 200, 200, 403, 403],
      ],
      [
        "GET",
        "/api/admin/message-template/export.xlsx",
        undefined,
        [200, 200, 403, 403, 403, 403, 403],
      ],
    ];
    const actual: string[] = [];
    const expected: string[] = [];
    for (const [method, url, payload, codes] of routes)
      for (const [index, [name, session]] of Object.entries(
        sessions,
      ).entries()) {
        const response = await inject(session, method, url, payload);
        actual.push(`${name} ${method} ${url} ${response.statusCode}`);
        expected.push(`${name} ${method} ${url} ${codes[index]}`);
      }
    expect(actual).toEqual(expected);

    // Sender-only writes on invitations: edit and import upload are refused before any parsing.
    for (const [method, url] of [
      ["PATCH", `/api/admin/invitations/${id}`],
      ["POST", "/api/admin/invitations"],
      ["POST", "/api/admin/imports/guest/validate"],
      ["POST", "/api/admin/imports/guest/commit"],
    ] as const)
      expect((await inject(sender, method, url, {})).statusCode, url).toBe(403);
    // The opened markers above never moved the version.
    expect(
      (
        await prisma.invitationDistribution.findUniqueOrThrow({
          where: { invitationId: id },
        })
      ).version,
    ).toBe(1);
  });

  it("assigns 100 rows at once, rejects stale or ineligible requests without writing, and follows reassignment and revocation", async () => {
    const senderA = await createSession([
      AdminRole.INVITATION_MANAGER,
      AdminRole.INVITATION_SENDER,
    ]);
    const senderB = await createSession([AdminRole.INVITATION_SENDER]);
    const ids = await Promise.all(
      Array.from({ length: 100 }, (_, i) =>
        seed(`Bulk ${String(i).padStart(3, "0")}`),
      ),
    );
    const all = await assign(
      primary,
      senderA.user.id,
      ids.map((id) => ({ expectedVersion: 0, id })),
    );
    expect(all.statusCode, all.body).toBe(200);
    expect(all.json()).toEqual({ updatedCount: 100 });
    expect(await activityCount("DISTRIBUTION_ASSIGNED")).toBe(100);
    const queue = await inject(senderA, "GET", "/api/admin/distribution/queue");
    expect(queue.json().items).toHaveLength(100);
    expect(queue.json().counts).toEqual({ pending: 100, sent: 0, skipped: 0 });
    expect(
      (await inject(senderB, "GET", "/api/admin/distribution/queue")).json()
        .items,
    ).toEqual([]);
    // Same assignee again: no write, no activity.
    expect(
      (
        await assign(primary, senderA.user.id, [
          { expectedVersion: 1, id: ids[0]! },
        ])
      ).json(),
    ).toEqual({ updatedCount: 0 });

    const [first, second] = ids as [string, string];
    const before = await prisma.invitationDistribution.findMany({
      orderBy: { invitationId: "asc" },
    });
    const stale = await assign(primary, senderB.user.id, [
      { expectedVersion: 1, id: first },
      { expectedVersion: 0, id: second },
    ]);
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error).toMatchObject({
      code: "DISTRIBUTION_CHANGED",
      details: { invitationIds: [second] },
    });
    const missing = randomUUID();
    const gone = await assign(primary, senderB.user.id, [
      { expectedVersion: 0, id: missing },
    ]);
    expect(gone.json().error.details).toEqual({ invitationIds: [missing] });

    const disabled = await createSession([AdminRole.INVITATION_SENDER], {
      status: AdminUserStatus.DISABLED,
    });
    const managerOnly = await createSession([AdminRole.INVITATION_MANAGER]);
    for (const assignee of [
      disabled.user.id,
      managerOnly.user.id,
      randomUUID(),
    ]) {
      const response = await assign(primary, assignee, [
        { expectedVersion: 1, id: first },
      ]);
      expect(response.statusCode).toBe(400);
      expect(response.json().error.details).toEqual({
        field: "assigneeAdminUserId",
      });
    }
    expect(
      await prisma.invitationDistribution.findMany({
        orderBy: { invitationId: "asc" },
      }),
    ).toEqual(before);
    expect(await activityCount("DISTRIBUTION_ASSIGNED")).toBe(100);

    // Senders list: active owners and senders only.
    const senders = (
      await inject(primary, "GET", "/api/admin/distribution/senders")
    ).json().items;
    expect(senders.map((s: { id: string }) => s.id).sort()).toEqual(
      [primary.user.id, senderA.user.id, senderB.user.id].sort(),
    );

    // Reassignment: the old sender's next call answers 404.
    expect(
      (
        await assign(primary, senderB.user.id, [
          { expectedVersion: 1, id: first },
        ])
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await inject(
          senderA,
          "GET",
          `/api/admin/distribution/${first}/prepared`,
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await status(senderA, first, {
          expectedVersion: 2,
          linkVersion: 1,
          status: "SENT",
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await inject(
          senderB,
          "GET",
          `/api/admin/distribution/${first}/prepared`,
        )
      ).statusCode,
    ).toBe(200);
    expect(
      (await inject(senderA, "GET", "/api/admin/distribution/queue")).json()
        .items,
    ).toHaveLength(99);

    // Owner list and summary see the split.
    const list = await inject(
      primary,
      "GET",
      `/api/admin/distribution?assignee=${senderB.user.id}`,
    );
    expect(list.json().page.totalItems).toBe(1);
    expect(list.json().items[0]).toMatchObject({
      assignee: { eligible: true, id: senderB.user.id },
      id: first,
      status: "PENDING",
      version: 2,
    });
    const summary = (
      await inject(primary, "GET", "/api/admin/distribution/summary")
    ).json();
    expect(summary.totals).toMatchObject({
      pending: 100,
      total: 100,
      unassigned: 0,
    });

    // Revocation through the staff route keeps the session but closes the queue.
    const revoke = await inject(
      primary,
      "PUT",
      `/api/admin/staff/${senderA.user.id}/roles`,
      {
        expectedAccessVersion: senderA.user.accessVersion,
        roles: [AdminRole.INVITATION_MANAGER],
      },
    );
    expect(revoke.statusCode, revoke.body).toBe(200);
    expect(
      (await inject(senderA, "GET", "/api/admin/distribution/queue"))
        .statusCode,
    ).toBe(403);
    expect(
      (await inject(senderA, "GET", "/api/admin/invitations")).statusCode,
    ).toBe(200);
    const rows = (
      await inject(
        primary,
        "GET",
        `/api/admin/distribution?assignee=${senderA.user.id}&pageSize=1`,
      )
    ).json();
    expect(rows.items[0].assignee).toMatchObject({
      eligible: false,
      id: senderA.user.id,
    });
  });

  it("records sends once across tabs and replays, undoes, flags link rotation, and refuses archived rows", async () => {
    const sender = await createSession([AdminRole.INVITATION_SENDER]);
    const id = await seed("Status Family", { recipientPhone: PHONE });
    const other = await seed("Opened Family");
    await assign(primary, sender.user.id, [
      { expectedVersion: 0, id },
      { expectedVersion: 0, id: other },
    ]);

    const operationId = randomUUID();
    const body = {
      expectedVersion: 1,
      linkVersion: 1,
      operationId,
      status: "SENT",
    };
    const tabOne = await inject(
      sender,
      "PUT",
      `/api/admin/distribution/${id}/status`,
      body,
    );
    const tabTwo = await status(primary, id, {
      expectedVersion: 1,
      linkVersion: 1,
      status: "SENT",
    });
    expect(tabOne.statusCode, tabOne.body).toBe(200);
    expect(tabOne.json()).toMatchObject({
      sent: { byEmail: sender.user.email, linkVersion: 1 },
      status: "SENT",
      version: 2,
    });
    expect(tabOne.json()).not.toHaveProperty("message");
    expect(tabOne.json()).not.toHaveProperty("recipientPhone");
    expect(tabTwo.statusCode).toBe(409);
    expect(tabTwo.json().error.code).toBe("DISTRIBUTION_CHANGED");
    expect(Object.keys(tabTwo.json().error.details).sort()).toEqual([
      "sentAt",
      "sentByEmail",
      "status",
      "version",
    ]);
    expect(tabTwo.json().error.details).toMatchObject({
      sentByEmail: sender.user.email,
      status: "SENT",
      version: 2,
    });

    const replay = await inject(
      sender,
      "PUT",
      `/api/admin/distribution/${id}/status`,
      body,
    );
    expect(replay.statusCode).toBe(200);
    expect(replay.json()).toEqual(tabOne.json());
    expect(await activityCount("DISTRIBUTION_MARKED_SENT", id)).toBe(1);

    // SENT cannot jump to SKIPPED; undo goes back to PENDING first.
    const jump = await status(sender, id, {
      expectedVersion: 2,
      status: "SKIPPED",
    });
    expect(jump.statusCode).toBe(409);
    expect(jump.json().error.code).toBe("CONFLICT");
    const undo = await status(sender, id, {
      expectedVersion: 2,
      status: "PENDING",
    });
    expect(undo.json()).toMatchObject({
      sent: null,
      status: "PENDING",
      version: 3,
    });
    expect(await activityCount("DISTRIBUTION_RESET", id)).toBe(1);
    expect(
      (
        await status(sender, id, {
          expectedVersion: 3,
          linkVersion: 2,
          status: "SENT",
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await status(sender, id, {
          expectedVersion: 3,
          linkVersion: 1,
          status: "SENT",
        })
      ).statusCode,
    ).toBe(200);

    const rotate = await inject(
      primary,
      "POST",
      `/api/admin/invitations/${id}/regenerate-token`,
      {
        expectedTokenVersion: 1,
      },
    );
    expect(rotate.statusCode, rotate.body).toBe(200);
    const sentRows = (
      await inject(primary, "GET", "/api/admin/distribution?status=SENT")
    ).json();
    expect(sentRows.items).toEqual([
      expect.objectContaining({
        id,
        linkChangedAfterSend: true,
        recipientPhone: PHONE,
      }),
    ]);

    // The opened marker never changes status or version, only needsCheck.
    const opened = await inject(
      sender,
      "POST",
      `/api/admin/distribution/${other}/opened`,
      {},
    );
    expect(opened.statusCode).toBe(204);
    const state = await prisma.invitationDistribution.findUniqueOrThrow({
      where: { invitationId: other },
    });
    expect(state).toMatchObject({
      openedByAdminUserId: sender.user.id,
      status: "PENDING",
      version: 1,
    });
    const queue = (
      await inject(sender, "GET", "/api/admin/distribution/queue")
    ).json();
    expect(queue.items).toEqual([
      {
        hasPhone: false,
        invitationId: other,
        name: "Opened Family",
        needsCheck: true,
        version: 1,
      },
    ]);
    expect(queue.counts).toEqual({ pending: 1, sent: 1, skipped: 0 });
    const skip = await status(sender, other, {
      expectedVersion: 1,
      status: "SKIPPED",
    });
    expect(skip.json()).toMatchObject({
      needsCheck: false,
      opened: null,
      status: "SKIPPED",
      version: 2,
    });
    expect(
      (await inject(sender, "GET", "/api/admin/distribution/queue")).json()
        .skipped,
    ).toEqual([{ invitationId: other, name: "Opened Family", version: 2 }]);

    await prisma.invitation.update({
      data: { status: InvitationStatus.ARCHIVED },
      where: { id: other },
    });
    expect(
      (await status(sender, other, { expectedVersion: 2, status: "PENDING" }))
        .statusCode,
    ).toBe(409);
    expect(
      (await inject(sender, "GET", `/api/admin/distribution/${other}/prepared`))
        .statusCode,
    ).toBe(409);
    expect(
      (
        await inject(
          sender,
          "POST",
          `/api/admin/distribution/${other}/opened`,
          {},
        )
      ).statusCode,
    ).toBe(409);
    expect(
      (await inject(sender, "GET", "/api/admin/distribution/queue")).json()
        .skipped,
    ).toEqual([]);

    // Activity rows name only the action and the invitation.
    const activity = await prisma.adminActivityEvent.findMany();
    const dump = JSON.stringify(activity);
    for (const secret of [PHONE, "81234567890", "http", "Salam"])
      expect(dump.includes(secret), secret).toBe(false);
  });

  it("prepares the exact message, link and number without caching", async () => {
    const sender = await createSession([AdminRole.INVITATION_SENDER]);
    const template = await prisma.messageTemplate.create({
      data: {
        body: "Halo [Nama] 😊\n[LINK UNDANGAN]",
        name: "Formal",
        nameKey: "formal",
      },
    });
    const withTemplate = await seed("Keluarga Budi", {
      greetingName: "Bapak Budi",
      messageTemplateId: template.id,
      recipientPhone: PHONE,
    });
    const general = await seed("Keluarga Tanpa Nomor");
    await assign(primary, sender.user.id, [
      { expectedVersion: 0, id: withTemplate },
      { expectedVersion: 0, id: general },
    ]);

    const publicUrl = async (id: string) =>
      (
        await inject(primary, "GET", `/api/admin/invitations/${id}/public-url`)
      ).json().publicUrl;
    const one = await inject(
      sender,
      "GET",
      `/api/admin/distribution/${withTemplate}/prepared`,
    );
    expect(one.statusCode).toBe(200);
    expect(one.headers["cache-control"]).toBe("no-store");
    const url = await publicUrl(withTemplate);
    const policy = await prisma.weddingRsvpPolicy.findUniqueOrThrow({
      where: { id: 1 },
    });
    expect(one.json()).toEqual({
      effectiveRsvpDeadlineAt: policy.initialDeadlineAt?.toISOString() ?? null,
      invitationId: withTemplate,
      linkVersion: 1,
      message: fillMessageTemplate(template.body, {
        link: url,
        name: "Bapak Budi",
      }),
      messageTemplate: { id: template.id, name: "Formal" },
      needsCheck: false,
      opened: null,
      publicUrl: url,
      recipientName: "Bapak Budi",
      recipientPhone: PHONE,
      sent: null,
      status: "PENDING",
      version: 1,
    });
    const two = (
      await inject(sender, "GET", `/api/admin/distribution/${general}/prepared`)
    ).json();
    const generalUrl = await publicUrl(general);
    expect(two).toMatchObject({
      message: fillMessageTemplate(GENERAL_TEMPLATE, {
        link: generalUrl,
        name: "Keluarga Tanpa Nomor",
      }),
      messageTemplate: null,
      recipientPhone: null,
    });
    expect(
      (
        await inject(
          sender,
          "GET",
          "/api/admin/distribution/not-a-uuid/prepared",
        )
      ).statusCode,
    ).toBe(404);
  });

  it("accepts, normalizes, clears and rejects recipientPhone on create, edit, import and export", async () => {
    const created = await inject(primary, "POST", "/api/admin/invitations", {
      allowPlusOne: false,
      displayName: "Keluarga Telepon",
      eventIds: [ceremonyId],
      greetingName: null,
      invitees: [{ category: "ADULT", fullName: "Tamu Telepon", label: null }],
      maxAdditionalChildren: 0,
      notes: null,
      recipientPhone: "0812-3456-7890",
      rsvpDeadlineAt: null,
    });
    expect(created.statusCode, created.body).toBe(201);
    const invitation = created.json().invitation;
    expect(invitation.recipientPhone).toBe(PHONE);

    const patch = async (recipientPhone: unknown) => {
      const detail = await inject(
        primary,
        "GET",
        `/api/admin/invitations/${invitation.id}`,
      );
      return inject(
        primary,
        "PATCH",
        `/api/admin/invitations/${invitation.id}`,
        {
          expectedUpdatedAt: detail.json().invitation.updatedAt,
          recipientPhone,
        },
      );
    };
    expect(
      (await patch("+44 20 7946 0958")).json().invitation.recipientPhone,
    ).toBe(OTHER_PHONE);
    expect((await patch("")).json().invitation.recipientPhone).toBeNull();
    for (const bad of ["12ab", "+0812", 81234567890]) {
      const response = await patch(bad);
      expect(response.statusCode).toBe(400);
      expect(response.json().error.details).toEqual({
        field: "recipientPhone",
      });
      expect(response.body.includes(String(bad))).toBe(false);
    }
    expect((await patch(null)).statusCode).toBe(200);
    const badCreate = await inject(primary, "POST", "/api/admin/invitations", {
      allowPlusOne: false,
      displayName: "Keluarga Salah",
      eventIds: [ceremonyId],
      greetingName: null,
      invitees: [{ category: "ADULT", fullName: "Tamu", label: null }],
      maxAdditionalChildren: 0,
      notes: null,
      recipientPhone: "0812",
      rsvpDeadlineAt: null,
    });
    expect(badCreate.statusCode).toBe(400);

    // Import: a numeric cell that lost its 0 warns, a bad number names its row, a member mismatch errors.
    const download = await inject(
      primary,
      "GET",
      "/api/admin/imports/guest/template?layout=simple",
    );
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(download.rawPayload as unknown as ExcelJS.Buffer);
    const sheet = book.getWorksheet("Daftar tamu")!;
    expect(sheet.getCell("J1").value).toBe("Nomor WhatsApp");
    sheet.getRow(2).values = ["Keluarga Excel", "Excel", "Ceremony"];
    sheet.getCell("J2").value = 81234567890;
    sheet.getRow(3).values = ["Keluarga Salah", "Salah", "Ceremony"];
    sheet.getCell("J3").value = "12ab";
    sheet.getRow(4).values = ["Keluarga Beda", "Beda", "Ceremony"];
    sheet.getCell("J4").value = "081234567890";
    sheet.getRow(5).values = ["", "Anggota"];
    sheet.getCell("J5").value = "+442079460958";
    const file = Buffer.from(await book.xlsx.writeBuffer());
    const boundary = `----wa-${randomUUID()}`;
    const payload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="tamu.xlsx"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n`,
      ),
      file,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const preview = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: {
          "content-length": String(payload.length),
          "content-type": `multipart/form-data; boundary=${boundary}`,
          cookie: primary.cookie,
          origin: ADMIN_ORIGIN,
          "x-csrf-token": primary.csrfToken,
        },
        method: "POST",
        payload,
        url: "/api/admin/imports/guest/validate",
      });
    expect(preview.statusCode, preview.body).toBe(201);
    const rows = preview.json().rows;
    expect(rows.map((r: { status: string }) => r.status)).toEqual([
      "VALID_WITH_WARNINGS",
      "ERROR",
      "ERROR",
    ]);
    expect(rows[0].parsed.recipientPhone).toBe(PHONE);
    expect(rows[0].warnings).toEqual([
      expect.objectContaining({
        code: "RECIPIENT_PHONE_REFORMATTED",
        rowNumber: 2,
      }),
    ]);
    expect(rows[1].errors).toEqual([
      expect.objectContaining({ column: "Nomor WhatsApp", rowNumber: 3 }),
    ]);
    expect(rows[2].errors[0].message).toContain("Baris tamu 5");
    expect(preview.body.includes("12ab")).toBe(false);
    const commit = await inject(
      primary,
      "POST",
      "/api/admin/imports/guest/commit",
      {
        acknowledgedWarningRowNumbers: [2],
        includeRowNumbers: [2],
        previewId: preview.json().previewId,
      },
    );
    expect(commit.statusCode, commit.body).toBe(200);
    const imported = await prisma.invitation.findFirstOrThrow({
      where: { displayName: "Keluarga Excel" },
    });
    expect(imported.recipientPhone).toBe(PHONE);

    const exported = await inject(
      primary,
      "GET",
      "/api/admin/message-template/export.xlsx",
    );
    const out = new ExcelJS.Workbook();
    await out.xlsx.load(exported.rawPayload as unknown as ExcelJS.Buffer);
    const values = out
      .getWorksheet("Daftar undangan")!
      .getSheetValues()
      .slice(1)
      .map((row) => (row as unknown[]).slice(1));
    expect(values[0]).toEqual([
      "Nama",
      "Pihak",
      "Template",
      "Link undangan",
      "Pesan",
      "Nomor WhatsApp",
      "Pengundang",
    ]);
    expect(values.find((row) => row[0] === "Keluarga Excel")?.[5]).toBe(
      `+${PHONE}`,
    );
    expect(values.find((row) => row[0] === "Keluarga Telepon")?.[5]).toBe("");

    // Staff can now create a sender-only account.
    const staff = await inject(primary, "POST", "/api/admin/staff", {
      email: `pengirim-${randomUUID()}@example.com`,
      roles: [AdminRole.INVITATION_SENDER],
    });
    expect(staff.statusCode, staff.body).toBe(201);
  });
});
