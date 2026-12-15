import type { IncomingMessage, ServerResponse } from "node:http";
import type { AdminStaffListResponse } from "@wedding-invitation/api-client/src/index";

type StaffDto = AdminStaffListResponse["items"][number];

type Role = StaffDto["roles"][number];
type Staff = Map<string, StaffDto>;
const assignableRoles: Role[] = ["INVITATION_MANAGER", "INVITATION_SENDER"];
// Only this password passes the ownership confirmation, like the login mock.
const ACTOR_PASSWORD = "synthetic test password";

// Per owner login, so one spec's staff never shows up in another spec's list.
const staffByOwner = new Map<string, Staff>();
let created = 0;

function account(
  id: string,
  email: string,
  roles: Role[],
  isPrimaryOwner = false,
): StaffDto {
  return {
    id,
    email,
    roles,
    isPrimaryOwner,
    status: "ACTIVE",
    mustChangePassword: false,
    accessVersion: 1,
    createdAt: "2026-12-01T03:00:00.000Z",
    lastLoginAt: "2026-12-10T03:00:00.000Z",
  };
}

function seed(viewer: { id: string; email: string; isPrimaryOwner: boolean }) {
  const self = account(
    viewer.id,
    viewer.email,
    ["OWNER"],
    viewer.isPrimaryOwner,
  );
  const other = (n: number, email: string, roles: Role[], primary = false) =>
    account(
      `22222222-2222-4222-8222-${String(n).padStart(12, "0")}`,
      email,
      roles,
      primary,
    );
  const items = viewer.isPrimaryOwner
    ? [
        self,
        other(1, "co-owner@example.com", ["OWNER"]),
        other(2, "eligible-manager@example.com", ["INVITATION_MANAGER"]),
        other(3, "retired-guest@example.com", ["GUEST_MANAGER"]),
      ]
    : [
        other(4, "primary-owner@example.com", ["OWNER"], true),
        self,
        other(2, "eligible-manager@example.com", ["INVITATION_MANAGER"]),
      ];
  return new Map(items.map((item) => [item.id, item]));
}

export async function mockStaff(
  request: IncomingMessage,
  response: ServerResponse,
  session?: {
    id: string;
    email: string;
    csrf: string;
    role: string;
    isPrimaryOwner: boolean;
    mustChangePassword: boolean;
  },
) {
  if (!request.url?.startsWith("/api/admin/staff")) return false;
  const fail = (status: number, code: string) => {
    response.statusCode = status;
    response.end(
      JSON.stringify({
        error: { code, message: "Private diagnostic", details: null },
      }),
    );
  };
  if (!session) {
    fail(401, "UNAUTHENTICATED");
    return true;
  }
  if (session.role !== "OWNER" || session.mustChangePassword) {
    fail(403, "FORBIDDEN");
    return true;
  }
  const staff = staffByOwner.get(session.email) ?? seed(session);
  staffByOwner.set(session.email, staff);
  const url = new URL(request.url, "http://mock");
  if (request.method === "GET") {
    const role = url.searchParams.get("role");
    const status = url.searchParams.get("status");
    const items = [...staff.values()].filter(
      (item) =>
        (!role || item.roles.includes(role as Role)) &&
        (!status || item.status === status),
    );
    response.end(
      JSON.stringify({
        items,
        page: {
          number: 1,
          pageSize: 25,
          totalItems: items.length,
          totalPages: items.length ? 1 : 0,
        },
        assignableRoles,
      }),
    );
    return true;
  }
  if (
    request.headers.origin !== "http://localhost:3001" ||
    request.headers["x-csrf-token"] !== session.csrf
  ) {
    fail(403, "CSRF_INVALID");
    return true;
  }
  let raw = "";
  for await (const chunk of request) raw += String(chunk);
  const body = raw ? JSON.parse(raw) : {};
  if (url.pathname === "/api/admin/staff") {
    const roles: Role[] = body.roles ?? ["INVITATION_MANAGER"];
    if (
      !roles.length ||
      roles.some((role) => !assignableRoles.includes(role))
    ) {
      fail(400, "VALIDATION_ERROR");
      return true;
    }
    if ([...staff.values()].some((item) => item.email === body.email)) {
      fail(409, "CONFLICT");
      return true;
    }
    created++;
    const item: StaffDto = {
      ...account(
        `11111111-1111-4111-8111-${String(created).padStart(12, "0")}`,
        body.email,
        roles,
      ),
      mustChangePassword: true,
      createdAt: new Date().toISOString(),
      lastLoginAt: null,
    };
    staff.set(item.id, item);
    if (body.email.includes("lost-response")) {
      response.destroy();
      return true;
    }
    response.statusCode = 201;
    response.end(
      JSON.stringify({
        staff: item,
        temporaryPassword: "synthetic temporary password",
      }),
    );
    return true;
  }
  const item = staff.get(url.pathname.split("/")[4] ?? "");
  if (!item) {
    fail(404, "NOT_FOUND");
    return true;
  }
  if (item.id === session.id || item.isPrimaryOwner) {
    fail(403, "FORBIDDEN");
    return true;
  }
  if (body.expectedAccessVersion !== item.accessVersion) {
    fail(409, "STAFF_STALE");
    return true;
  }
  const roles: Role[] | undefined =
    request.method === "PUT" ? body.roles : undefined;
  const ownership =
    item.roles.includes("OWNER") || (roles?.includes("OWNER") ?? false);
  if (ownership) {
    if (!session.isPrimaryOwner) {
      fail(403, "FORBIDDEN");
      return true;
    }
    if (typeof body.confirmationPassword !== "string") {
      fail(400, "VALIDATION_ERROR");
      return true;
    }
    if (body.confirmationPassword !== ACTOR_PASSWORD) {
      fail(422, "REAUTH_FAILED");
      return true;
    }
  }
  if (request.method === "PATCH") {
    item.status = body.status;
  } else if (roles) {
    const promoting = roles.includes("OWNER") && !item.roles.includes("OWNER");
    if (promoting && (item.status !== "ACTIVE" || item.mustChangePassword)) {
      fail(409, "CONFLICT");
      return true;
    }
    item.roles = roles;
  } else {
    item.mustChangePassword = true;
  }
  item.accessVersion++;
  if (request.method === "POST") {
    response.end(
      JSON.stringify({
        staff: item,
        temporaryPassword: "synthetic replacement password",
      }),
    );
    return true;
  }
  response.end(JSON.stringify(item));
  return true;
}
