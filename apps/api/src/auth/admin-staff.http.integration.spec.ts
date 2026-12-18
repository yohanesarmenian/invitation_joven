import "reflect-metadata";
import { PrismaPg } from "@prisma/adapter-pg";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AppModule } from "../app.module.js";
import { configureApp } from "../app.setup.js";
import { getDatabaseUrl } from "../database/database-url.js";
import {
  AdminRole,
  AdminUserStatus,
  PrismaClient,
} from "../generated/prisma/client.js";
import { AdminPasswordService } from "./password.service.js";
import { AdminSessionTokenService } from "./session-token.service.js";

const ADMIN_ORIGIN = "http://localhost:3001";
const OWNER_EMAIL = "owner-staff@example.com";
const OWNER_PASSWORD = "correct horse battery staple";
const STAFF_EMAIL = "checkin.staff@example.com";
const STAFF_PASSWORD = "staff correct horse battery";

const prisma = new PrismaClient({
  adapter: new PrismaPg(getDatabaseUrl()),
});
const passwordService = new AdminPasswordService();
const tokenService = new AdminSessionTokenService();

async function cleanAdminAuth() {
  await prisma.checkinRecord.deleteMany();
  await prisma.guestImportPreview.deleteMany();
  await prisma.adminActivityEvent.deleteMany();
  await prisma.guestImportBatch.deleteMany();
  await prisma.rSVP.updateMany({
    data: { submittedByAdminUserId: null },
    where: { submittedByAdminUserId: { not: null } },
  });
  await prisma.adminSession.deleteMany();
  await prisma.adminUser.deleteMany();
}

async function createUserAndSession(input: {
  email: string;
  mustChangePassword?: boolean;
  password: string;
  primary?: boolean;
  roles: AdminRole[];
  status?: AdminUserStatus;
}) {
  const user = await prisma.adminUser.create({
    data: {
      email: input.email,
      mustChangePassword: input.mustChangePassword ?? false,
      passwordHash: await passwordService.hashPassword(input.password),
      isPrimaryOwner: input.primary ?? false,
      roles: input.roles,
      status: input.status ?? AdminUserStatus.ACTIVE,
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

async function login(
  app: NestFastifyApplication,
  payload: {
    email: string;
    password: string;
  },
) {
  return app
    .getHttpAdapter()
    .getInstance()
    .inject({
      headers: { origin: ADMIN_ORIGIN },
      method: "POST",
      payload,
      url: "/api/admin/auth/login",
    });
}

function getSetCookie(response: { headers: Record<string, unknown> }): string {
  const value = response.headers["set-cookie"];

  if (Array.isArray(value)) {
    return String(value[0]);
  }

  return String(value);
}

function getCookieHeader(response: {
  headers: Record<string, unknown>;
}): string {
  return getSetCookie(response).split(";")[0]!;
}

describe("admin staff HTTP integration", () => {
  let app: NestFastifyApplication;
  type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

  const send = (
    session: { cookie: string; csrfToken: string },
    method: Method,
    url: string,
    payload?: object,
  ) =>
    app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers:
          method === "GET"
            ? { cookie: session.cookie }
            : {
                cookie: session.cookie,
                origin: ADMIN_ORIGIN,
                "x-csrf-token": session.csrfToken,
              },
        method,
        payload,
        url,
      });
  const version = async (id: string) =>
    (
      await prisma.adminUser.findUniqueOrThrow({
        select: { accessVersion: true },
        where: { id },
      })
    ).accessVersion;
  const me = (session: { cookie: string; csrfToken: string }) =>
    send(session, "GET", "/api/admin/auth/me");
  const primaryOwner = () =>
    createUserAndSession({
      email: OWNER_EMAIL,
      password: OWNER_PASSWORD,
      primary: true,
      roles: [AdminRole.OWNER],
    });
  const account = (email: string, roles: AdminRole[], extra = {}) =>
    createUserAndSession({ email, password: STAFF_PASSWORD, roles, ...extra });

  beforeAll(async () => {
    process.env.ADMIN_ORIGIN = ADMIN_ORIGIN;
    process.env.NODE_ENV = "test";

    app = await NestFactory.create<NestFastifyApplication>(
      AppModule,
      new FastifyAdapter(),
      { bufferLogs: true },
    );
    configureApp(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  beforeEach(async () => {
    process.env.ADMIN_ORIGIN = ADMIN_ORIGIN;
    process.env.NODE_ENV = "test";
    await cleanAdminAuth();
  });

  afterAll(async () => {
    await cleanAdminAuth();
    await app.close();
    await prisma.$disconnect();
  });

  it("lets an owner provision, list, disable, reactivate, and reset staff", async () => {
    const owner = await primaryOwner();
    const created = await send(owner, "POST", "/api/admin/staff", {
      email: ` ${STAFF_EMAIL.toUpperCase()} `,
    });
    const createdBody = created.json();

    expect(created.statusCode).toBe(201);
    expect(createdBody).toEqual({
      staff: {
        accessVersion: 1,
        email: STAFF_EMAIL,
        id: expect.any(String),
        isPrimaryOwner: false,
        mustChangePassword: true,
        roles: [AdminRole.INVITATION_MANAGER],
        status: AdminUserStatus.ACTIVE,
      },
      temporaryPassword: expect.any(String),
    });
    expect(JSON.stringify(createdBody)).not.toContain("passwordHash");
    const staffId: string = createdBody.staff.id;

    const staffLogin = await login(app, {
      email: STAFF_EMAIL,
      password: createdBody.temporaryPassword,
    });
    expect(staffLogin.statusCode).toBe(200);
    expect(staffLogin.json().user).toMatchObject({
      mustChangePassword: true,
      roles: [AdminRole.INVITATION_MANAGER],
    });
    const staffSession = {
      cookie: getCookieHeader(staffLogin),
      csrfToken: staffLogin.json().csrfToken as string,
    };

    for (const payload of [
      { email: STAFF_EMAIL },
      { email: "forged@example.com", role: AdminRole.OWNER },
      { email: "forged@example.com", roles: [AdminRole.OWNER] },
      { email: "forged@example.com", roles: [AdminRole.GUEST_MANAGER] },
      { email: "forged@example.com", roles: [] },
      {
        email: "forged@example.com",
        roles: [AdminRole.INVITATION_MANAGER, AdminRole.INVITATION_MANAGER],
      },
    ]) {
      const response = await send(owner, "POST", "/api/admin/staff", payload);
      expect(response.statusCode, JSON.stringify(payload)).toBe(
        payload.email === STAFF_EMAIL ? 409 : 400,
      );
    }
    await expect(
      prisma.adminUser.findUnique({ where: { email: "forged@example.com" } }),
    ).resolves.toBeNull();

    const list = await send(owner, "GET", "/api/admin/staff");
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual({
      assignableRoles: [
        AdminRole.INVITATION_MANAGER,
        AdminRole.INVITATION_SENDER,
      ],
      items: [
        expect.objectContaining({
          email: OWNER_EMAIL,
          isPrimaryOwner: true,
          roles: [AdminRole.OWNER],
        }),
        expect.objectContaining({
          email: STAFF_EMAIL,
          id: staffId,
          lastLoginAt: expect.any(String),
          roles: [AdminRole.INVITATION_MANAGER],
        }),
      ],
      page: { number: 1, pageSize: 25, totalItems: 2, totalPages: 1 },
    });
    const filtered = await send(
      owner,
      "GET",
      "/api/admin/staff?role=OWNER&status=ACTIVE",
    );
    expect(
      filtered.json().items.map((row: { email: string }) => row.email),
    ).toEqual([OWNER_EMAIL]);

    const stale = await send(owner, "PATCH", `/api/admin/staff/${staffId}`, {
      expectedAccessVersion: 99,
      status: AdminUserStatus.DISABLED,
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe("STAFF_STALE");
    expect((await me(staffSession)).statusCode).toBe(200);

    const disable = await send(owner, "PATCH", `/api/admin/staff/${staffId}`, {
      expectedAccessVersion: await version(staffId),
      status: AdminUserStatus.DISABLED,
    });
    expect(disable.statusCode).toBe(200);
    expect(disable.json().status).toBe(AdminUserStatus.DISABLED);
    expect((await me(staffSession)).statusCode).toBe(401);
    expect(
      (
        await login(app, {
          email: STAFF_EMAIL,
          password: createdBody.temporaryPassword,
        })
      ).statusCode,
    ).toBe(401);

    const reactivate = await send(
      owner,
      "PATCH",
      `/api/admin/staff/${staffId}`,
      {
        expectedAccessVersion: await version(staffId),
        status: AdminUserStatus.ACTIVE,
      },
    );
    expect(reactivate.statusCode).toBe(200);
    const relogin = await login(app, {
      email: STAFF_EMAIL,
      password: createdBody.temporaryPassword,
    });
    const reset = await send(
      owner,
      "POST",
      `/api/admin/staff/${staffId}/reset-password`,
      { expectedAccessVersion: await version(staffId) },
    );
    expect(reset.statusCode).toBe(200);
    expect(reset.json().staff.mustChangePassword).toBe(true);
    expect(reset.json().temporaryPassword).not.toBe(
      createdBody.temporaryPassword,
    );
    expect(
      (await me({ cookie: getCookieHeader(relogin), csrfToken: "" }))
        .statusCode,
    ).toBe(401);
    expect(
      (
        await login(app, {
          email: STAFF_EMAIL,
          password: reset.json().temporaryPassword,
        })
      ).statusCode,
    ).toBe(200);

    const activity = await prisma.adminActivityEvent.findMany({
      orderBy: { occurredAt: "asc" },
      select: { action: true, newRoles: true, targetAdminUserId: true },
    });
    expect(activity).toEqual([
      {
        action: "STAFF_CREATED",
        newRoles: [AdminRole.INVITATION_MANAGER],
        targetAdminUserId: staffId,
      },
      { action: "STAFF_DISABLED", newRoles: [], targetAdminUserId: staffId },
      { action: "STAFF_ENABLED", newRoles: [], targetAdminUserId: staffId },
      {
        action: "STAFF_PASSWORD_RESET",
        newRoles: [],
        targetAdminUserId: staffId,
      },
    ]);
    const feed = await send(owner, "GET", "/api/admin/activity");
    expect(feed.statusCode).toBe(200);
    expect(feed.body).not.toContain(createdBody.temporaryPassword);
    expect(feed.body).not.toContain(reset.json().temporaryPassword);
    expect(feed.json().items[0]).toMatchObject({
      targetAdminUser: { email: STAFF_EMAIL, id: staffId },
    });
  });

  it("protects the primary owner and reserves ownership actions for it", async () => {
    const primary = await primaryOwner();
    const extra = await account("extra-owner@example.com", [AdminRole.OWNER]);
    const staff = await account("staff@example.com", [
      AdminRole.INVITATION_MANAGER,
    ]);
    const guarded = async (id: string) => ({
      expectedAccessVersion: await version(id),
    });

    // Nobody administers the primary, itself included.
    for (const actor of [primary, extra]) {
      for (const [method, url, payload] of [
        ["PATCH", "", { status: AdminUserStatus.DISABLED }],
        ["PUT", "/roles", { roles: [AdminRole.INVITATION_MANAGER] }],
        ["POST", "/reset-password", {}],
      ] as const) {
        const response = await send(
          actor,
          method,
          `/api/admin/staff/${primary.user.id}${url}`,
          {
            ...payload,
            ...(await guarded(primary.user.id)),
            confirmationPassword: OWNER_PASSWORD,
          },
        );
        expect(response.statusCode, `${method} ${url}`).toBe(403);
      }
    }

    // An additional owner cannot touch ownership or any owner account.
    for (const [method, url, target, payload] of [
      ["PUT", "/roles", staff.user.id, { roles: [AdminRole.OWNER] }],
      [
        "PUT",
        "/roles",
        extra.user.id,
        { roles: [AdminRole.INVITATION_MANAGER] },
      ],
    ] as const) {
      const response = await send(
        extra,
        method,
        `/api/admin/staff/${target}${url}`,
        { ...payload, ...(await guarded(target)) },
      );
      expect(response.statusCode).toBe(403);
    }
    const second = await account("second-owner@example.com", [AdminRole.OWNER]);
    for (const [method, url, payload] of [
      ["PATCH", "", { status: AdminUserStatus.DISABLED }],
      ["POST", "/reset-password", {}],
    ] as const) {
      const response = await send(
        extra,
        method,
        `/api/admin/staff/${second.user.id}${url}`,
        { ...payload, ...(await guarded(second.user.id)) },
      );
      expect(response.statusCode).toBe(403);
    }

    // The primary must confirm its password; a wrong one is recoverable.
    const promote = (confirmationPassword?: string) =>
      guarded(staff.user.id).then((guard) =>
        send(primary, "PUT", `/api/admin/staff/${staff.user.id}/roles`, {
          ...guard,
          confirmationPassword,
          roles: [AdminRole.OWNER],
        }),
      );
    expect((await promote()).statusCode).toBe(400);
    const wrong = await promote("not the owner password at all");
    expect(wrong.statusCode).toBe(422);
    expect(wrong.json().error.code).toBe("REAUTH_FAILED");
    expect((await me(primary)).statusCode).toBe(200);
    await expect(
      prisma.adminActivityEvent.count({ where: { action: "OWNER_GRANTED" } }),
    ).resolves.toBe(0);

    // A staff account that has not changed its first password is not eligible.
    const fresh = await account(
      "fresh@example.com",
      [AdminRole.INVITATION_MANAGER],
      {
        mustChangePassword: true,
      },
    );
    const ineligible = await send(
      primary,
      "PUT",
      `/api/admin/staff/${fresh.user.id}/roles`,
      {
        ...(await guarded(fresh.user.id)),
        confirmationPassword: OWNER_PASSWORD,
        roles: [AdminRole.OWNER],
      },
    );
    expect(ineligible.statusCode).toBe(409);

    // Owner plus staff roles is never valid.
    const mixed = await send(
      primary,
      "PUT",
      `/api/admin/staff/${staff.user.id}/roles`,
      {
        ...(await guarded(staff.user.id)),
        confirmationPassword: OWNER_PASSWORD,
        roles: [AdminRole.OWNER, AdminRole.INVITATION_MANAGER],
      },
    );
    expect(mixed.statusCode).toBe(400);

    const granted = await promote(OWNER_PASSWORD);
    expect(granted.statusCode, granted.body).toBe(200);
    expect(granted.json().roles).toEqual([AdminRole.OWNER]);
    // Promotion keeps the session and takes effect on the next request.
    expect((await send(staff, "GET", "/api/admin/staff")).statusCode).toBe(200);

    const revoked = await send(
      primary,
      "PUT",
      `/api/admin/staff/${extra.user.id}/roles`,
      {
        ...(await guarded(extra.user.id)),
        confirmationPassword: OWNER_PASSWORD,
        roles: [AdminRole.INVITATION_MANAGER],
      },
    );
    expect(revoked.statusCode).toBe(200);
    expect((await me(extra)).statusCode).toBe(401);

    const disabledOwner = await send(
      primary,
      "PATCH",
      `/api/admin/staff/${second.user.id}`,
      {
        ...(await guarded(second.user.id)),
        confirmationPassword: OWNER_PASSWORD,
        status: AdminUserStatus.DISABLED,
      },
    );
    expect(disabledOwner.statusCode).toBe(200);
    expect((await me(second)).statusCode).toBe(401);

    const events = await prisma.adminActivityEvent.findMany({
      orderBy: { occurredAt: "asc" },
      select: {
        action: true,
        actorAdminUserId: true,
        newRoles: true,
        previousRoles: true,
        targetAdminUserId: true,
      },
    });
    expect(events).toEqual([
      {
        action: "OWNER_GRANTED",
        actorAdminUserId: primary.user.id,
        newRoles: [AdminRole.OWNER],
        previousRoles: [AdminRole.INVITATION_MANAGER],
        targetAdminUserId: staff.user.id,
      },
      {
        action: "OWNER_REVOKED",
        actorAdminUserId: primary.user.id,
        newRoles: [AdminRole.INVITATION_MANAGER],
        previousRoles: [AdminRole.OWNER],
        targetAdminUserId: extra.user.id,
      },
      {
        action: "STAFF_DISABLED",
        actorAdminUserId: primary.user.id,
        newRoles: [],
        previousRoles: [],
        targetAdminUserId: second.user.id,
      },
    ]);
    await expect(
      prisma.adminUser.findMany({
        select: { id: true },
        where: { isPrimaryOwner: true },
      }),
    ).resolves.toEqual([{ id: primary.user.id }]);
  });

  it("applies ordinary role edits on the next request without logging the user out", async () => {
    const owner = await account("second-owner@example.com", [AdminRole.OWNER]);
    const legacy = await account("legacy@example.com", [
      AdminRole.CHECKIN_STAFF,
      AdminRole.GUEST_MANAGER,
    ]);
    expect(
      (await send(legacy, "GET", "/api/admin/invitations")).statusCode,
    ).toBe(403);

    const replace = (roles: AdminRole[]) =>
      version(legacy.user.id).then((expectedAccessVersion) =>
        send(owner, "PUT", `/api/admin/staff/${legacy.user.id}/roles`, {
          expectedAccessVersion,
          roles,
        }),
      );
    // Retired roles can be kept or removed, never newly granted.
    expect((await replace([AdminRole.CHECKIN_STAFF])).statusCode).toBe(200);
    expect(
      (await replace([AdminRole.CHECKIN_STAFF, AdminRole.GUEST_MANAGER]))
        .statusCode,
    ).toBe(400);
    const changed = await replace([AdminRole.INVITATION_MANAGER]);
    expect(changed.statusCode).toBe(200);

    expect((await me(legacy)).json().user.roles).toEqual([
      AdminRole.INVITATION_MANAGER,
    ]);
    expect(
      (await send(legacy, "GET", "/api/admin/invitations")).statusCode,
    ).toBe(200);
    expect((await send(legacy, "GET", "/api/admin/staff")).statusCode).toBe(
      403,
    );
    const roleEvents = await prisma.adminActivityEvent.findMany({
      orderBy: { occurredAt: "asc" },
      select: { action: true, newRoles: true, previousRoles: true },
    });
    expect(roleEvents).toEqual([
      {
        action: "STAFF_ROLES_CHANGED",
        newRoles: [AdminRole.CHECKIN_STAFF],
        previousRoles: [AdminRole.CHECKIN_STAFF, AdminRole.GUEST_MANAGER],
      },
      {
        action: "STAFF_ROLES_CHANGED",
        newRoles: [AdminRole.INVITATION_MANAGER],
        previousRoles: [AdminRole.CHECKIN_STAFF],
      },
    ]);
  });

  it("keeps sender-only accounts out of every admin data route", async () => {
    const sender = await account("parent@example.com", [
      AdminRole.INVITATION_SENDER,
    ]);
    const both = await account("both@example.com", [
      AdminRole.INVITATION_MANAGER,
      AdminRole.INVITATION_SENDER,
    ]);
    const routes = [
      "/api/admin/dashboard",
      "/api/admin/invitations",
      "/api/admin/rsvps",
      "/api/admin/messages",
      "/api/admin/events",
      "/api/admin/staff",
      "/api/admin/activity",
      "/api/admin/imports/guest/template",
    ];

    expect((await me(sender)).json().user).toMatchObject({
      role: AdminRole.CHECKIN_STAFF,
      roles: [AdminRole.INVITATION_SENDER],
    });
    for (const url of routes) {
      const response = await send(sender, "GET", url);
      expect(response.statusCode, url).toBe(403);
      expect(response.body).not.toContain("displayName");
    }
    // IM + S keeps the manager view, nothing more.
    expect((await send(both, "GET", "/api/admin/invitations")).statusCode).toBe(
      200,
    );
    expect((await send(both, "GET", "/api/admin/staff")).statusCode).toBe(403);
  });

  it("serializes concurrent writes so a stale duplicate changes nothing", async () => {
    const primary = await primaryOwner();
    const staff = await account("staff@example.com", [
      AdminRole.INVITATION_MANAGER,
    ]);
    const expectedAccessVersion = await version(staff.user.id);
    const attempt = () =>
      send(primary, "PUT", `/api/admin/staff/${staff.user.id}/roles`, {
        confirmationPassword: OWNER_PASSWORD,
        expectedAccessVersion,
        roles: [AdminRole.OWNER],
      });
    const results = await Promise.all([attempt(), attempt(), attempt()]);

    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409, 409]);
    await expect(
      prisma.adminActivityEvent.count({ where: { action: "OWNER_GRANTED" } }),
    ).resolves.toBe(1);
    await expect(version(staff.user.id)).resolves.toBe(
      expectedAccessVersion + 1,
    );
    await expect(
      prisma.adminUser.count({ where: { isPrimaryOwner: true } }),
    ).resolves.toBe(1);
  });

  it("keeps CHECKIN_STAFF out of OWNER-only admin routes", async () => {
    const staffSession = await createUserAndSession({
      email: STAFF_EMAIL,
      password: STAFF_PASSWORD,
      roles: [AdminRole.CHECKIN_STAFF],
    });
    const id = "11111111-1111-4111-8111-111111111111";

    const me = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie: staffSession.cookie },
        method: "GET",
        url: "/api/admin/auth/me",
      });
    const ownerOnlyRoutes = [
      ["GET", "/api/admin/dashboard"],
      ["GET", "/api/admin/events"],
      ["GET", "/api/admin/invitations"],
      ["GET", `/api/admin/invitations/${id}`],
      ["GET", `/api/admin/invitations/${id}/public-url`],
      ["GET", `/api/admin/invitations/${id}/messages`],
      ["POST", "/api/admin/invitations"],
      ["PATCH", `/api/admin/invitations/${id}`],
      ["POST", `/api/admin/invitations/${id}/archive`],
      ["POST", `/api/admin/invitations/${id}/regenerate-token`],
      ["POST", `/api/admin/invitations/${id}/invitees`],
      ["PUT", `/api/admin/invitations/${id}/events`],
      ["PUT", `/api/admin/invitations/${id}/rsvp`],
      ["PATCH", `/api/admin/invitees/${id}`],
      ["DELETE", `/api/admin/invitees/${id}`],
      ["GET", "/api/admin/rsvps"],
      ["GET", `/api/admin/rsvps/${id}`],
      ["GET", "/api/admin/messages"],
      ["PATCH", `/api/admin/messages/${id}`],
      ["GET", "/api/admin/imports/guest/template"],
      ["POST", "/api/admin/imports/guest/validate"],
      ["POST", "/api/admin/imports/guest/commit"],
      ["GET", "/api/admin/staff"],
      ["POST", "/api/admin/staff"],
      ["PATCH", `/api/admin/staff/${id}`],
      ["POST", `/api/admin/staff/${id}/reset-password`],
      ["PUT", `/api/admin/staff/${id}/roles`],
      ["GET", "/api/admin/activity"],
      ["POST", `/api/admin/invitations/${id}/unarchive`],
    ] as const;
    const before = {
      adminUsers: await prisma.adminUser.count(),
      invitations: await prisma.invitation.count(),
      sessions: await prisma.adminSession.count(),
    };

    expect(me.statusCode).toBe(200);
    expect(me.json().user.role).toBe(AdminRole.CHECKIN_STAFF);

    for (const [method, url] of ownerOnlyRoutes) {
      const unsafe = !["GET", "HEAD", "OPTIONS"].includes(method);
      const response = await app
        .getHttpAdapter()
        .getInstance()
        .inject({
          headers: unsafe
            ? {
                cookie: staffSession.cookie,
                origin: ADMIN_ORIGIN,
                "x-csrf-token": staffSession.csrfToken,
              }
            : { cookie: staffSession.cookie },
          method,
          payload: unsafe ? {} : undefined,
          url,
        });

      expect(response.statusCode, `${method} ${url}`).toBe(403);
      expect(response.json()).toMatchObject({
        error: { code: "FORBIDDEN", details: null },
      });
      expect(response.body).not.toContain("displayName");
      expect(response.body).not.toContain("passwordHash");
    }

    await expect(prisma.adminUser.count()).resolves.toBe(before.adminUsers);
    await expect(prisma.invitation.count()).resolves.toBe(before.invitations);
    await expect(prisma.adminSession.count()).resolves.toBe(before.sessions);
  });

  it("restricts must-change-password sessions to session and password routes", async () => {
    const staffSession = await createUserAndSession({
      email: STAFF_EMAIL,
      mustChangePassword: true,
      password: STAFF_PASSWORD,
      roles: [AdminRole.CHECKIN_STAFF],
    });

    const me = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie: staffSession.cookie },
        method: "GET",
        url: "/api/admin/auth/me",
      });
    const dashboard = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { cookie: staffSession.cookie },
        method: "GET",
        url: "/api/admin/dashboard",
      });
    const changePassword = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: {
          cookie: staffSession.cookie,
          origin: ADMIN_ORIGIN,
          "x-csrf-token": staffSession.csrfToken,
        },
        method: "POST",
        payload: {
          currentPassword: STAFF_PASSWORD,
          newPassword: "staff replacement password",
        },
        url: "/api/admin/auth/change-password",
      });

    expect(me.statusCode).toBe(200);
    expect(me.json().user.mustChangePassword).toBe(true);
    expect(dashboard.statusCode).toBe(403);
    expect(changePassword.statusCode).toBe(204);
  });
});
