import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AppModule } from "../app.module.js";
import { configureApp } from "../app.setup.js";
import { AdminPasswordService } from "../auth/password.service.js";
import { AdminSessionTokenService } from "../auth/session-token.service.js";
import { getDatabaseUrl } from "../database/database-url.js";
import {
  AdminRole,
  GuestImportPreviewStatus,
  PrismaClient,
  RSVPStatus,
} from "../generated/prisma/client.js";
import { CredentialService } from "../security/credential.service.js";

const ADMIN_ORIGIN = "http://localhost:3001";
const PUBLIC_ORIGIN = "http://localhost:3000";
const PASSWORD = "correct horse battery staple";
const CREDENTIAL_SECRET = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
const IMPORT_FILENAME = "secret-guest-list-2027.csv";
const CSV_HEADER =
  "displayName,greetingName,allowPlusOne,maxAdditionalChildren,rsvpDeadlineLocal,notes,invitees,event:ceremony";

const prisma = new PrismaClient({ adapter: new PrismaPg(getDatabaseUrl()) });
const passwordService = new AdminPasswordService();
const tokenService = new AdminSessionTokenService();

type Session = Awaited<ReturnType<typeof createSession>>;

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

async function createSession(role: AdminRole, email?: string) {
  const user = await prisma.adminUser.create({
    data: {
      email: email ?? `${role.toLowerCase()}-${randomUUID()}@example.com`,
      passwordHash: await passwordService.hashPassword(PASSWORD),
      role,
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

function csvRow(displayName: string) {
  const invitees = JSON.stringify([
    { fullName: `${displayName} Guest`, label: null },
  ]).replaceAll('"', '""');
  return `"${displayName}",Guests,false,0,2027-01-16 18:30,"import note","${invitees}",true`;
}

function multipart(names: string[]) {
  const boundary = `----manager-${randomUUID()}`;
  const file = [CSV_HEADER, ...names.map(csvRow)].join("\n");
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${IMPORT_FILENAME}"\r\nContent-Type: text/csv\r\n\r\n`,
    ),
    Buffer.from(file, "utf8"),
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

async function counts() {
  const [invitations, invitees, batches, activity] = await Promise.all([
    prisma.invitation.count(),
    prisma.invitee.count(),
    prisma.guestImportBatch.count(),
    prisma.adminActivityEvent.count(),
  ]);
  return { activity, batches, invitations, invitees };
}

describe("INVITATION_MANAGER role and OWNER activity history", () => {
  let app: NestFastifyApplication;
  let credentialService: CredentialService;
  let ceremonyId: string;

  const send = (
    session: Session | undefined,
    method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
    url: string,
    payload?: object,
  ) =>
    app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: session
          ? {
              cookie: session.cookie,
              origin: ADMIN_ORIGIN,
              "x-csrf-token": session.csrfToken,
            }
          : { origin: ADMIN_ORIGIN },
        method,
        payload,
        url,
      });

  const upload = async (session: Session, names: string[]) => {
    const body = multipart(names);
    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: {
          cookie: session.cookie,
          origin: ADMIN_ORIGIN,
          "x-csrf-token": session.csrfToken,
          ...body.headers,
        },
        method: "POST",
        payload: body.payload,
        url: "/api/admin/imports/guest/validate",
      });
    expect(response.statusCode, response.body).toBe(201);
    return response.json() as {
      previewId: string;
      rows: { rowNumber: number; warnings: { code: string }[] }[];
    };
  };

  const commit = (
    session: Session,
    previewId: string,
    includeRowNumbers: number[],
    acknowledgedWarningRowNumbers: number[] = [],
  ) =>
    send(session, "POST", "/api/admin/imports/guest/commit", {
      acknowledgedWarningRowNumbers,
      includeRowNumbers,
      previewId,
    });

  const createBody = (displayName: string) => ({
    allowPlusOne: false,
    displayName,
    eventIds: [ceremonyId],
    greetingName: "Guests",
    invitees: [{ fullName: "Named Guest", label: null }],
    maxAdditionalChildren: 0,
    notes: "manager note",
    rsvpDeadlineAt: null,
  });

  async function seedInvitation(displayName: string) {
    const id = randomUUID();
    const credential = credentialService.deriveCredential({
      namespace: "invitation",
      stableId: id,
      version: 1,
    });
    const invitation = await prisma.invitation.create({
      data: {
        displayName,
        id,
        lastOpenedAt: new Date("2026-12-01T00:00:00.000Z"),
        openCount: 3,
        publicTokenHash: credentialService.hashCredential(credential),
        publicTokenVersion: 1,
      },
    });
    await prisma.invitationEvent.create({
      data: { eventId: ceremonyId, invitationId: id },
    });
    await prisma.invitee.create({
      data: {
        category: "ADULT",
        displayOrder: 0,
        fullName: `${displayName} Guest`,
        invitationId: id,
      },
    });
    return { credential, invitation };
  }

  async function updatedAt(session: Session, id: string): Promise<string> {
    const detail = await send(session, "GET", `/api/admin/invitations/${id}`);
    expect(detail.statusCode).toBe(200);
    return detail.json().invitation.updatedAt;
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
    process.env.ADMIN_ORIGIN = ADMIN_ORIGIN;
    process.env.NODE_ENV = "test";
    process.env.PUBLIC_INVITATION_BASE_URL = PUBLIC_ORIGIN;
    await cleanDatabase();
    ceremonyId = (
      await prisma.event.create({
        data: { displayOrder: 1, name: "Ceremony", slug: "ceremony" },
      })
    ).id;
  });

  afterAll(async () => {
    await cleanDatabase();
    await app.close();
    await prisma.$disconnect();
  });

  it("enforces the server-side route allowlist per role, including legacy staff and retired routes", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const manager = await createSession(AdminRole.INVITATION_MANAGER);
    const checkin = await createSession(AdminRole.CHECKIN_STAFF);
    const guest = await createSession(AdminRole.GUEST_MANAGER);
    const { invitation } = await seedInvitation("Matrix Family");
    const inviteeId = (await prisma.invitee.findFirstOrThrow()).id;
    const id = invitation.id;

    // [method, url, payload, OWNER, INVITATION_MANAGER, CHECKIN_STAFF, GUEST_MANAGER]
    const reads: [string, number, number, number, number][] = [
      ["/api/admin/auth/me", 200, 200, 200, 200],
      ["/api/admin/events", 200, 200, 403, 403],
      ["/api/admin/invitations", 200, 200, 403, 403],
      [`/api/admin/invitations/${id}`, 200, 200, 403, 403],
      [`/api/admin/invitations/${id}/public-url`, 200, 200, 403, 403],
      ["/api/admin/imports/guest/template", 200, 200, 403, 403],
      ["/api/admin/activity", 200, 403, 403, 403],
      ["/api/admin/staff", 200, 403, 403, 403],
      ["/api/admin/dashboard", 200, 403, 403, 403],
      ["/api/admin/rsvps", 200, 403, 403, 403],
      ["/api/admin/messages", 200, 403, 403, 403],
      [`/api/admin/invitations/${id}/messages`, 200, 403, 403, 403],
      ["/api/admin/message-template", 200, 403, 403, 403],
      ["/api/admin/reports/summary", 200, 403, 403, 403],
      ["/api/admin/event-management", 200, 403, 403, 403],
      ["/api/admin/checkin/events", 410, 403, 410, 410],
      ["/api/admin/reception/statistics", 410, 403, 403, 410],
    ];
    const sessions = [owner, manager, checkin, guest];
    const actual: string[] = [];
    const expected: string[] = [];
    for (const [url, ...codes] of reads) {
      for (const [index, session] of sessions.entries()) {
        const response = await send(session, "GET", url);
        actual.push(`${index} GET ${url} ${response.statusCode}`);
        expected.push(`${index} GET ${url} ${codes[index]}`);
      }
    }
    expect(actual).toEqual(expected);

    const before = await prisma.invitation.findUniqueOrThrow({ where: { id } });
    const ownerOnlyWrites: [
      "POST" | "PUT" | "PATCH" | "DELETE",
      string,
      object | undefined,
    ][] = [
      ["DELETE", `/api/admin/invitations/${id}`, undefined],
      ["POST", `/api/admin/invitations/${id}/archive`, {}],
      [
        "POST",
        `/api/admin/invitations/${id}/regenerate-token`,
        { expectedTokenVersion: 1 },
      ],
      ["PUT", `/api/admin/invitations/${id}/events`, { eventIds: [] }],
      ["PUT", `/api/admin/invitations/${id}/rsvp`, {}],
      ["PATCH", `/api/admin/invitees/${inviteeId}`, { fullName: "Renamed" }],
      ["PATCH", `/api/admin/messages/${randomUUID()}`, { isHidden: true }],
      ["DELETE", `/api/admin/messages/${randomUUID()}`, undefined],
      ["POST", "/api/admin/invitations/bulk-archive", { ids: [id] }],
      ["POST", "/api/admin/invitations/bulk-delete", { ids: [id] }],
      ["POST", "/api/admin/messages/bulk-delete", { ids: [randomUUID()] }],
      ["POST", "/api/admin/staff", { email: "x@example.com" }],
      ["PATCH", `/api/admin/staff/${owner.user.id}`, { status: "DISABLED" }],
      ["POST", `/api/admin/staff/${owner.user.id}/reset-password`, {}],
      ["POST", `/api/admin/invitations/${id}/unarchive`, {}],
    ];
    for (const [method, url, payload] of ownerOnlyWrites) {
      for (const session of [manager, checkin, guest]) {
        const response = await send(session, method, url, payload);
        expect(
          response.statusCode,
          `${session.user.role} ${method} ${url}`,
        ).toBe(403);
      }
    }
    for (const session of [checkin, guest]) {
      expect(
        (
          await send(
            session,
            "POST",
            "/api/admin/invitations",
            createBody("No"),
          )
        ).statusCode,
      ).toBe(403);
      expect(
        (
          await send(session, "PATCH", `/api/admin/invitations/${id}`, {
            notes: "x",
            expectedUpdatedAt: before.updatedAt.toISOString(),
          })
        ).statusCode,
      ).toBe(403);
    }
    expect(
      await prisma.invitation.findUniqueOrThrow({ where: { id } }),
    ).toEqual(before);
    expect(await prisma.invitee.count()).toBe(1);
    expect(await prisma.adminActivityEvent.count()).toBe(0);
  });

  it("returns managers only workflow fields and rejects filters that would reveal hidden data", async () => {
    const manager = await createSession(AdminRole.INVITATION_MANAGER);
    const owner = await createSession(AdminRole.OWNER);
    const { invitation } = await seedInvitation("Private Summary Family");
    await prisma.rSVP.create({
      data: {
        invitationId: invitation.id,
        status: RSVPStatus.ACCEPTED,
        submittedAt: new Date("2026-12-02T00:00:00.000Z"),
      },
    });
    await prisma.guestMessage.create({
      data: { invitationId: invitation.id, message: "SECRET-WISH-TEXT" },
    });
    await prisma.invitationDistribution.create({
      data: {
        invitationId: invitation.id,
        sentAt: new Date("2026-12-03T00:00:00.000Z"),
        sentByAdminUserId: owner.user.id,
        sentLinkVersion: 1,
        status: "SENT",
      },
    });

    const list = await send(manager, "GET", "/api/admin/invitations");
    expect(list.statusCode).toBe(200);
    expect(Object.keys(list.json().items[0]).sort()).toEqual([
      "archivedAt",
      "createdAt",
      "displayName",
      "eligibleEvents",
      "greetingName",
      "id",
      "inviteeCount",
      "inviter",
      "recipientPhone",
      "rsvpDeadlineAt",
      "side",
      "status",
      "updatedAt",
    ]);
    expect(Object.keys(list.json().overview).sort()).toEqual([
      "events",
      "households",
      "namedGuests",
    ]);

    const detail = await send(
      manager,
      "GET",
      `/api/admin/invitations/${invitation.id}`,
    );
    expect(detail.statusCode).toBe(200);
    expect(Object.keys(detail.json().invitation).sort()).toEqual([
      "allowPlusOne",
      "archivedAt",
      "createdAt",
      "displayName",
      "eligibility",
      "greetingName",
      "id",
      "invitees",
      "inviter",
      "maxAdditionalChildren",
      "notes",
      "publicTokenVersion",
      "recipientPhone",
      "rsvpDeadlineAt",
      "side",
      "status",
      "updatedAt",
    ]);
    for (const body of [list.body, detail.body]) {
      expect(body).not.toMatch(
        /ACCEPTED|SECRET-WISH-TEXT|openCount|lastOpenedAt|sentAt|checkin|rsvp"|messages/i,
      );
    }
    // The OWNER still gets the full detail.
    const ownerDetail = (
      await send(owner, "GET", `/api/admin/invitations/${invitation.id}`)
    ).json().invitation;
    expect(ownerDetail.rsvp.status).toBe("ACCEPTED");
    expect(ownerDetail.messages.total).toBe(1);
    expect(ownerDetail.openCount).toBe(3);

    for (const query of [
      "rsvpStatus=ACCEPTED",
      "opening=opened",
      "sortBy=lastOpenedAt",
    ]) {
      expect(
        (await send(owner, "GET", `/api/admin/invitations?${query}`))
          .statusCode,
        query,
      ).toBe(200);
      expect(
        (await send(manager, "GET", `/api/admin/invitations?${query}`))
          .statusCode,
        query,
      ).toBe(400);
    }
    // Sessions on existing invitations are OWNER-only, so PATCH cannot carry them.
    const patchEvents = await send(
      manager,
      "PATCH",
      `/api/admin/invitations/${invitation.id}`,
      {
        eventIds: [],
        expectedUpdatedAt: detail.json().invitation.updatedAt,
      },
    );
    expect(patchEvents.statusCode).toBe(400);
    expect(
      await prisma.invitationEvent.count({
        where: { invitationId: invitation.id },
      }),
    ).toBe(1);

    const created = await send(
      manager,
      "POST",
      "/api/admin/invitations",
      createBody("Manager Created"),
    );
    expect(created.statusCode, created.body).toBe(201);
    expect(
      created
        .json()
        .invitation.eligibility.map(
          (row: { event: { id: string } }) => row.event.id,
        ),
    ).toEqual([ceremonyId]);
    expect(created.json().invitation).not.toHaveProperty("rsvp");
    expect(created.json().invitation).not.toHaveProperty("messages");
    expect(created.json().invitation).not.toHaveProperty("checkinPasses");
  });

  it("lets the OWNER provision, disable, and reset a named manager through the staff flow", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const email = "admin-undangan@example.com";
    const created = await send(owner, "POST", "/api/admin/staff", {
      email,
      roles: ["INVITATION_MANAGER"],
    });
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json().staff).toMatchObject({
      email,
      roles: ["INVITATION_MANAGER"],
      mustChangePassword: true,
    });
    const staffId = created.json().staff.id;
    const listed = (await send(owner, "GET", "/api/admin/staff")).json().items;
    expect(
      listed
        .filter((row: { email: string }) => row.email === email)
        .map((row: { roles: string[] }) => row.roles),
    ).toEqual([["INVITATION_MANAGER"]]);
    const version = async () =>
      (
        await prisma.adminUser.findUniqueOrThrow({
          select: { accessVersion: true },
          where: { id: staffId },
        })
      ).accessVersion;

    const login = async (password: string) => {
      const response = await app
        .getHttpAdapter()
        .getInstance()
        .inject({
          headers: { origin: ADMIN_ORIGIN },
          method: "POST",
          payload: { email, password },
          url: "/api/admin/auth/login",
        });
      const raw = response.headers["set-cookie"];
      const cookie = String(Array.isArray(raw) ? raw[0] : raw).split(";")[0]!;
      return {
        response,
        session: {
          cookie,
          csrfToken: response.json().csrfToken as string,
          user: { role: AdminRole.INVITATION_MANAGER },
        } as unknown as Session,
      };
    };

    const first = await login(created.json().temporaryPassword);
    expect(first.response.statusCode).toBe(200);
    expect(
      (await send(first.session, "GET", "/api/admin/auth/me")).json().user.role,
    ).toBe("INVITATION_MANAGER");
    // A temporary password unlocks only the password change.
    expect(
      (await send(first.session, "GET", "/api/admin/invitations")).statusCode,
    ).toBe(403);
    const changed = await send(
      first.session,
      "POST",
      "/api/admin/auth/change-password",
      {
        currentPassword: created.json().temporaryPassword,
        newPassword: "manager chosen passphrase",
      },
    );
    expect(changed.statusCode, changed.body).toBe(204);
    const working = await login("manager chosen passphrase");
    expect(
      (await send(working.session, "GET", "/api/admin/invitations")).statusCode,
    ).toBe(200);

    const disabled = await send(owner, "PATCH", `/api/admin/staff/${staffId}`, {
      expectedAccessVersion: await version(),
      status: "DISABLED",
    });
    expect(disabled.statusCode).toBe(200);
    expect(
      (await send(working.session, "GET", "/api/admin/invitations")).statusCode,
    ).toBe(401);
    expect((await login("manager chosen passphrase")).response.statusCode).toBe(
      401,
    );

    expect(
      (
        await send(owner, "PATCH", `/api/admin/staff/${staffId}`, {
          expectedAccessVersion: await version(),
          status: "ACTIVE",
        })
      ).statusCode,
    ).toBe(200);
    const reset = await send(
      owner,
      "POST",
      `/api/admin/staff/${staffId}/reset-password`,
      { expectedAccessVersion: await version() },
    );
    expect(reset.statusCode).toBe(200);
    const afterReset = await login(reset.json().temporaryPassword);
    expect(afterReset.response.statusCode).toBe(200);
    expect(
      (await send(afterReset.session, "POST", "/api/admin/auth/logout"))
        .statusCode,
    ).toBeLessThan(300);
    expect(
      (await send(afterReset.session, "GET", "/api/admin/auth/me")).statusCode,
    ).toBe(401);
    expect(
      await prisma.adminUser.count({ where: { role: AdminRole.OWNER } }),
    ).toBe(1);
  });

  it("commits non-overlapping imports from two accounts concurrently", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const manager = await createSession(AdminRole.INVITATION_MANAGER);
    const a = await upload(owner, ["Alpha Family", "Beta Family"]);
    const b = await upload(manager, ["Gamma Family"]);

    const [ra, rb] = await Promise.all([
      commit(owner, a.previewId, [2, 3]),
      commit(manager, b.previewId, [2]),
    ]);
    expect([ra.statusCode, rb.statusCode]).toEqual([200, 200]);
    expect(await counts()).toEqual({
      activity: 2,
      batches: 2,
      invitations: 3,
      invitees: 3,
    });
    const activity = await prisma.adminActivityEvent.findMany({
      orderBy: { actorRole: "asc" },
    });
    expect(
      activity.map((row) => [
        row.action,
        row.actorAdminUserId,
        row.importBatchId,
      ]),
    ).toEqual([
      ["IMPORT_COMMITTED", owner.user.id, ra.json().importBatch.id],
      ["IMPORT_COMMITTED", manager.user.id, rb.json().importBatch.id],
    ]);
  });

  it("serializes overlapping imports: the second commit of the same new name goes stale and writes nothing", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const manager = await createSession(AdminRole.INVITATION_MANAGER);
    const attempts = [
      { session: owner, names: ["Shared Family"] },
      { session: manager, names: ["shared  FAMILY", "Solo Family"] },
    ];
    const previews = [
      await upload(owner, attempts[0]!.names),
      await upload(manager, attempts[1]!.names),
    ];

    // Either commit may win the race; the loser must go stale and write nothing.
    const results = await Promise.all(
      attempts.map((x, i) =>
        commit(
          x.session,
          previews[i]!.previewId,
          x.names.map((_, row) => row + 2),
        ),
      ),
    );
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const winner = results.findIndex((r) => r.statusCode === 200);
    const loser = 1 - winner;
    expect(results[loser]!.json().error.code).toBe("IMPORT_PREVIEW_STALE");
    const rows = attempts[winner]!.names.length; // one invitee per CSV row
    expect(await counts()).toEqual({
      activity: 1,
      batches: 1,
      invitations: rows,
      invitees: rows,
    });
    const activity = await prisma.adminActivityEvent.findFirstOrThrow();
    expect([
      activity.action,
      activity.actorAdminUserId,
      activity.importBatchId,
    ]).toEqual([
      "IMPORT_COMMITTED",
      attempts[winner]!.session.user.id,
      results[winner]!.json().importBatch.id,
    ]);
    const rejected = await prisma.guestImportPreview.findUniqueOrThrow({
      where: { id: previews[loser]!.previewId },
    });
    expect(rejected.status).toBe(GuestImportPreviewStatus.PENDING);
  });

  it("rejects an acknowledged duplicate preview once the matching invitations change, and accepts it after an unrelated edit", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const manager = await createSession(AdminRole.INVITATION_MANAGER);
    const existing = await seedInvitation("Bima Family");
    const other = await seedInvitation("Sari Family");

    const acknowledgedPreview = async () => {
      const preview = await upload(manager, ["bima   family"]);
      expect(preview.rows[0]!.warnings.map((w) => w.code)).toContain(
        "POSSIBLE_DUPLICATE",
      );
      return preview.previewId;
    };
    const expectStale = async (previewId: string) => {
      const before = await counts();
      const response = await commit(manager, previewId, [2], [2]);
      expect(response.statusCode, response.body).toBe(409);
      expect(response.json().error.code).toBe("IMPORT_PREVIEW_STALE");
      expect(await counts()).toEqual(before);
    };

    // Another invitation with the same name appears.
    let previewId = await acknowledgedPreview();
    const added = await send(
      owner,
      "POST",
      "/api/admin/invitations",
      createBody("BIMA FAMILY"),
    );
    expect(added.statusCode).toBe(201);
    await expectStale(previewId);

    // A different invitation is renamed into the match set.
    previewId = await acknowledgedPreview();
    const renamed = await send(
      manager,
      "PATCH",
      `/api/admin/invitations/${other.invitation.id}`,
      {
        displayName: "Bima  Family",
        expectedUpdatedAt: await updatedAt(manager, other.invitation.id),
      },
    );
    expect(renamed.statusCode, renamed.body).toBe(200);
    await expectStale(previewId);

    // A matching invitation is deleted.
    previewId = await acknowledgedPreview();
    expect(
      (
        await send(
          owner,
          "DELETE",
          `/api/admin/invitations/${added.json().invitation.id}`,
        )
      ).statusCode,
    ).toBe(204);
    await expectStale(previewId);

    // Control: a notes-only edit leaves the match set unchanged.
    previewId = await acknowledgedPreview();
    const notes = await send(
      manager,
      "PATCH",
      `/api/admin/invitations/${existing.invitation.id}`,
      {
        notes: "changed note",
        expectedUpdatedAt: await updatedAt(manager, existing.invitation.id),
      },
    );
    expect(notes.statusCode).toBe(200);
    const ok = await commit(manager, previewId, [2], [2]);
    expect(ok.statusCode, ok.body).toBe(200);
    // Without acknowledgement the duplicate is still refused.
    const unacknowledged = await commit(
      manager,
      await acknowledgedPreview(),
      [2],
      [],
    );
    expect(unacknowledged.statusCode).toBe(400);
  });

  it("returns 409 HOUSEHOLD_LOCK_BUSY, not 500, when the household lock is held past the wait", async () => {
    const manager = await createSession(AdminRole.INVITATION_MANAGER);
    const owner = await createSession(AdminRole.OWNER);
    const { invitation } = await seedInvitation("Locked Family");
    const preview = await upload(manager, ["Waiting Family"]);
    const expectedUpdatedAt = await updatedAt(manager, invitation.id);
    const holder = new Client({ connectionString: getDatabaseUrl() });
    await holder.connect();
    try {
      await holder.query("BEGIN");
      await holder.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('household-names', 0))",
      );
      const before = await counts();

      const started = Date.now();
      const busy = [
        await send(
          manager,
          "POST",
          "/api/admin/invitations",
          createBody("Blocked Family"),
        ),
        await send(
          manager,
          "PATCH",
          `/api/admin/invitations/${invitation.id}`,
          { displayName: "Blocked Rename", expectedUpdatedAt },
        ),
        await send(owner, "DELETE", `/api/admin/invitations/${invitation.id}`),
        await commit(manager, preview.previewId, [2]),
      ];
      const elapsed = Date.now() - started;
      expect(busy.map((r) => [r.statusCode, r.json().error?.code])).toEqual(
        Array(4).fill([409, "HOUSEHOLD_LOCK_BUSY"]),
      );
      // Each request waited about the 2 s lock wait, well under the 5 s transaction timeout.
      expect(elapsed).toBeGreaterThanOrEqual(4 * 1900);
      expect(elapsed).toBeLessThan(4 * 4500);
      expect(await counts()).toEqual(before);
      expect(
        (
          await prisma.guestImportPreview.findUniqueOrThrow({
            where: { id: preview.previewId },
          })
        ).status,
      ).toBe(GuestImportPreviewStatus.PENDING);

      // Edits that cannot change the match set do not wait for the lock.
      const notes = await send(
        manager,
        "PATCH",
        `/api/admin/invitations/${invitation.id}`,
        { notes: "free", expectedUpdatedAt },
      );
      expect(notes.statusCode).toBe(200);
    } finally {
      await holder.query("ROLLBACK");
      await holder.end();
    }
    // The connection's lock_timeout was restored: an ordinary retry succeeds.
    expect((await commit(manager, preview.previewId, [2])).statusCode).toBe(
      200,
    );
  }, 60_000);

  it("keeps concurrent manual writes from two accounts consistent", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const manager = await createSession(AdminRole.INVITATION_MANAGER);
    const { invitation } = await seedInvitation("Shared Edit Family");
    const expectedUpdatedAt = await updatedAt(owner, invitation.id);

    const edits = await Promise.all([
      send(owner, "PATCH", `/api/admin/invitations/${invitation.id}`, {
        displayName: "Owner Name",
        expectedUpdatedAt,
      }),
      send(manager, "PATCH", `/api/admin/invitations/${invitation.id}`, {
        displayName: "Manager Name",
        expectedUpdatedAt,
      }),
    ]);
    expect(edits.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const winner = edits.findIndex((r) => r.statusCode === 200);
    expect(
      (
        await prisma.invitation.findUniqueOrThrow({
          where: { id: invitation.id },
        })
      ).displayName,
    ).toBe(winner === 0 ? "Owner Name" : "Manager Name");

    const preview = await upload(manager, ["Race Family"]);
    const mixed = await Promise.all([
      send(owner, "POST", "/api/admin/invitations", createBody("Race Family")),
      commit(manager, preview.previewId, [2]),
      send(
        manager,
        "POST",
        "/api/admin/invitations",
        createBody("Other Race Family"),
      ),
    ]);
    const [create, imported, other] = mixed.map((r) => r.statusCode);
    expect(create).toBe(201);
    expect(other).toBe(201);
    expect([200, 409]).toContain(imported);
    expect(
      await prisma.invitation.count({
        where: { displayName: { in: ["Race Family"] } },
      }),
    ).toBe(imported === 200 ? 2 : 1);
    // One activity row per successful mutation and nothing for the rejected ones.
    expect(await prisma.adminActivityEvent.count()).toBe(
      1 + 2 + (imported === 200 ? 1 : 0),
    );
  });

  it("replays an exact retry to the same batch, keeps preview ownership, and audits once", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const manager = await createSession(AdminRole.INVITATION_MANAGER);
    const preview = await upload(manager, ["Retry Family"]);

    expect((await commit(owner, preview.previewId, [2])).statusCode).toBe(404);
    const [first, second] = await Promise.all([
      commit(manager, preview.previewId, [2]),
      commit(manager, preview.previewId, [2]),
    ]);
    const third = await commit(manager, preview.previewId, [2]);
    expect([first.statusCode, second.statusCode, third.statusCode]).toEqual([
      200, 200, 200,
    ]);
    expect(
      new Set([first, second, third].map((r) => r.json().importBatch.id)).size,
    ).toBe(1);
    expect((await commit(manager, preview.previewId, [])).statusCode).toBe(400);
    expect(await counts()).toEqual({
      activity: 1,
      batches: 1,
      invitations: 1,
      invitees: 1,
    });
  });

  it("rolls the mutation back when the activity insert fails", async () => {
    const manager = await createSession(AdminRole.INVITATION_MANAGER);
    const { invitation } = await seedInvitation("Audit Family");
    const preview = await upload(manager, ["Audit Import Family"]);
    const expectedUpdatedAt = await updatedAt(manager, invitation.id);
    await prisma.$executeRawUnsafe(
      "CREATE FUNCTION test_reject_activity() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'activity rejected'; END $$",
    );
    await prisma.$executeRawUnsafe(
      "CREATE TRIGGER test_reject_activity BEFORE INSERT ON admin_activity_events FOR EACH ROW EXECUTE FUNCTION test_reject_activity()",
    );
    try {
      const before = await counts();
      const created = await send(
        manager,
        "POST",
        "/api/admin/invitations",
        createBody("Never Created"),
      );
      const renamed = await send(
        manager,
        "PATCH",
        `/api/admin/invitations/${invitation.id}`,
        { displayName: "Never Renamed", expectedUpdatedAt },
      );
      const imported = await commit(manager, preview.previewId, [2]);
      expect([
        created.statusCode,
        renamed.statusCode,
        imported.statusCode,
      ]).toEqual([500, 500, 500]);
      expect(await counts()).toEqual(before);
      expect(
        (
          await prisma.invitation.findUniqueOrThrow({
            where: { id: invitation.id },
          })
        ).displayName,
      ).toBe("Audit Family");
      expect(
        (
          await prisma.guestImportPreview.findUniqueOrThrow({
            where: { id: preview.previewId },
          })
        ).status,
      ).toBe(GuestImportPreviewStatus.PENDING);
    } finally {
      await prisma.$executeRawUnsafe(
        "DROP TRIGGER test_reject_activity ON admin_activity_events",
      );
      await prisma.$executeRawUnsafe("DROP FUNCTION test_reject_activity()");
    }
  });

  it("shows the OWNER an activity feed of opaque IDs and counts only, and keeps public links working", async () => {
    const owner = await createSession(AdminRole.OWNER);
    const manager = await createSession(
      AdminRole.INVITATION_MANAGER,
      "named-manager@example.com",
    );
    const { credential, invitation } =
      await seedInvitation("Public Link Family");
    const publicGet = (value: string) =>
      app
        .getHttpAdapter()
        .getInstance()
        .inject({ method: "GET", url: `/api/public/invitations/${value}` });
    expect((await publicGet(credential)).statusCode).toBe(200);

    const created = await send(
      manager,
      "POST",
      "/api/admin/invitations",
      createBody("Feed Family"),
    );
    expect(created.statusCode).toBe(201);
    const edited = await send(
      manager,
      "PATCH",
      `/api/admin/invitations/${invitation.id}`,
      {
        displayName: "Public Link Family Renamed",
        notes: "SECRET-NOTE",
        expectedUpdatedAt: await updatedAt(manager, invitation.id),
      },
    );
    expect(edited.statusCode).toBe(200);
    const preview = await upload(manager, [
      "Imported Feed Family",
      "Second Feed Family",
    ]);
    const imported = await commit(manager, preview.previewId, [2, 3]);
    expect(imported.statusCode).toBe(200);
    expect(
      (
        await send(
          owner,
          "POST",
          `/api/admin/invitations/${invitation.id}/archive`,
          {},
        )
      ).statusCode,
    ).toBe(200);

    // Manager edits keep the existing link; the copied link resolves.
    const stored = await prisma.invitation.findUniqueOrThrow({
      where: { id: invitation.id },
    });
    expect([stored.publicTokenVersion, stored.publicTokenHash]).toEqual([
      1,
      credentialService.hashCredential(credential),
    ]);
    const copied = await send(
      manager,
      "GET",
      `/api/admin/invitations/${created.json().invitation.id}/public-url`,
    );
    expect(copied.statusCode).toBe(200);
    expect(
      (await publicGet(copied.json().publicUrl.split("/i/")[1])).statusCode,
    ).toBe(200);

    const feed = await send(
      owner,
      "GET",
      "/api/admin/activity?page=1&pageSize=10",
    );
    expect(feed.statusCode).toBe(200);
    const items: { action: string; actor: { id: string } }[] =
      feed.json().items;
    expect(items.map((item) => item.action)).toEqual([
      "INVITATION_ARCHIVED",
      "IMPORT_COMMITTED",
      "INVITATION_UPDATED",
      "INVITATION_CREATED",
    ]);
    for (const item of items) {
      expect(Object.keys(item).sort()).toEqual([
        "action",
        "actor",
        "actorRole",
        "changedFields",
        "deletedCount",
        "id",
        "importBatch",
        "invitationId",
        "messageTemplate",
        "newRoles",
        "occurredAt",
        "previousRoles",
        "targetAdminUser",
      ]);
    }
    expect(items[2]).toMatchObject({
      actor: {
        email: "named-manager@example.com",
        id: manager.user.id,
        role: "INVITATION_MANAGER",
      },
      actorRole: "INVITATION_MANAGER",
      changedFields: ["displayName", "notes"],
      importBatch: null,
      invitationId: invitation.id,
    });
    expect(items[1]).toMatchObject({
      importBatch: {
        createdInvitationCount: 2,
        createdInviteeCount: 2,
        id: imported.json().importBatch.id,
        rowCount: 2,
        warningCount: 0,
      },
      invitationId: null,
    });
    expect(items[0]!.actor.id).toBe(owner.user.id);
    for (const secret of [
      IMPORT_FILENAME,
      "Feed Family",
      "Public Link Family",
      "Guest",
      "SECRET-NOTE",
      credential,
      stored.publicTokenHash,
      "/i/",
      "passwordHash",
      "Hash",
    ]) {
      expect(feed.body).not.toContain(secret);
    }
    expect(feed.json().page).toMatchObject({
      number: 1,
      pageSize: 10,
      totalItems: 4,
    });
    expect(
      (await send(owner, "GET", "/api/admin/activity?actor=x")).statusCode,
    ).toBe(400);
    expect((await send(manager, "GET", "/api/admin/activity")).statusCode).toBe(
      403,
    );
  });
});
