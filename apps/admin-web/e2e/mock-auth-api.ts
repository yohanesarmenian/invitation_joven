// Isolated test server for the locked auth and implemented admin operations.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { assignedSides, mockInvitations } from "./mock-invitations";
import { mockMessageTemplates } from "./mock-message-templates";
import { mockMessages } from "./mock-messages";
import { mockRsvps } from "./mock-rsvps";
import { mockImports } from "./mock-imports";
import { mockStaff } from "./mock-staff";
import { mockEvents } from "./mock-events";
import { mockReports } from "./mock-reports";
import { mockSettings } from "./mock-settings";
import { mockDistribution } from "./mock-distribution";
import { mockSession, sessionTimes } from "./mock-session";
import type { AdminAuthResponse } from "@wedding-invitation/api-client/src/index";
type TestSession = {
  id: string;
  email: string;
  csrf: string;
  rejected: boolean;
  /** Legacy projection; the other mocks still gate on it. */
  role: AdminAuthResponse["user"]["role"];
  roles: AdminAuthResponse["user"]["roles"];
  isPrimaryOwner: boolean;
  mustChangePassword: boolean;
};
const sessions = new Map<string, TestSession>();
const origin = "http://localhost:3001";
createServer(async (request, response) => {
  response.setHeader("Content-Type", "application/json");
  response.setHeader("Cache-Control", "no-store");
  function fail(status: number, code: string) {
    response.statusCode = status;
    response.end(
      JSON.stringify({
        error: { code, message: "Private backend diagnostic", details: null },
      }),
    );
  }
  type Profile = Omit<TestSession, "email" | "csrf" | "rejected">;
  // One id per kind of account, as before, so session checks still tell accounts apart.
  const account = (
    n: number,
    roles: Profile["roles"],
    mustChangePassword = false,
    isPrimaryOwner = false,
  ): Profile => ({
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    // The API projects role sets onto the legacy role; sender-only reads as CHECKIN_STAFF.
    role: roles.includes("OWNER")
      ? "OWNER"
      : roles.includes("INVITATION_MANAGER")
        ? "INVITATION_MANAGER"
        : roles[0] === "INVITATION_SENDER"
          ? "CHECKIN_STAFF"
          : roles[0]!,
    roles,
    isPrimaryOwner,
    mustChangePassword,
  });
  function profile(email: string): Profile {
    if (email === "staff@example.com") return account(5, ["CHECKIN_STAFF"]);
    if (email === "staff-change@example.com")
      return account(5, ["CHECKIN_STAFF"], true);
    if (email.startsWith("msgtpl-manager"))
      return account(3, ["INVITATION_MANAGER"]);
    if (email === "owner-change@example.com")
      return account(1, ["OWNER"], true, true);
    if (email === "invitation-manager@example.com")
      return account(3, ["INVITATION_MANAGER"]);
    if (email === "guest-manager@example.com")
      return account(4, ["GUEST_MANAGER"]);
    // sender-<hook>@example.com: a sender whose queue scripts one failure (see mock-distribution).
    if (email === "sender@example.com" || email.startsWith("sender-"))
      return account(6, ["INVITATION_SENDER"]);
    if (email.startsWith("manager-sender"))
      return account(7, ["INVITATION_MANAGER", "INVITATION_SENDER"]);
    if (email.includes("additional-owner")) return account(2, ["OWNER"]);
    return account(1, ["OWNER"], false, true);
  }
  function safeAuth(session: TestSession): AdminAuthResponse {
    return {
      user: {
        id: session.id,
        email: session.email,
        mustChangePassword: session.mustChangePassword,
        role: session.role,
        roles: session.roles,
        isPrimaryOwner: session.isPrimaryOwner,
      },
      session: sessionTimes(session),
      csrfToken: session.csrf,
    };
  }
  if (request.url === "/api/admin/auth/login" && request.method === "POST") {
    if (request.headers.origin !== origin) {
      fail(403, "CSRF_INVALID");
      return;
    }
    let raw = "";
    for await (const chunk of request) raw += String(chunk);
    const body = JSON.parse(raw) as { email: string; password: string };
    if (
      body.email !== body.email.trim().toLowerCase() ||
      [...body.password].length < 15 ||
      [...body.password].length > 128
    ) {
      fail(400, "VALIDATION_ERROR");
      return;
    }
    if (
      [
        "unknown@example.com",
        "disabled@example.com",
        "wrong@example.com",
      ].includes(body.email)
    ) {
      fail(401, "INVALID_CREDENTIALS");
      return;
    }
    if (body.email === "throttled@example.com") {
      fail(429, "TOO_MANY_LOGIN_ATTEMPTS");
      return;
    }
    if (body.email === "validation@example.com") {
      fail(400, "VALIDATION_ERROR");
      return;
    }
    if (body.email === "unexpected@example.com") {
      fail(500, "INTERNAL_ERROR");
      return;
    }
    const session = randomBytes(32).toString("base64url");
    const csrf = randomBytes(32).toString("base64url");
    const state: TestSession = {
      email: body.email,
      csrf,
      rejected: false,
      ...profile(body.email),
    };
    sessions.set(session, state);
    response.setHeader(
      "Set-Cookie",
      `admin_session=${session}; HttpOnly; SameSite=Strict; Path=/; Expires=${new Date(Date.now() + 43_200_000).toUTCString()}`,
    );
    response.end(JSON.stringify(safeAuth(state)));
    return;
  }
  const cookie = request.headers.cookie
    ?.split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith("admin_session="))
    ?.slice("admin_session=".length);
  const session = cookie ? sessions.get(cookie) : undefined;
  if (
    mockSession(
      request,
      response,
      session,
      () => cookie && sessions.delete(cookie),
      safeAuth,
    )
  )
    return;
  if (await mockStaff(request, response, session)) return;
  if (await mockEvents(request, response, session)) return;
  if (await mockReports(request, response, session)) return;
  if (await mockSettings(request, response, session)) return;
  if (await mockDistribution(request, response, session)) return;
  if (session?.role === "INVITATION_MANAGER") {
    // INVITATION_MANAGER responses omit RSVP, message, check-in, and open-tracking data.
    const hidden = new Set([
      "rsvpStatus",
      "rsvpRequired",
      "rsvp",
      "messages",
      "checkinPasses",
      "openCount",
      "firstOpenedAt",
      "lastOpenedAt",
      "sentAt",
      "opened",
      "unopened",
    ]);
    const end = response.end.bind(response) as (body?: unknown) => void;
    response.end = ((body?: unknown) =>
      end(
        typeof body === "string" && body.startsWith("{")
          ? JSON.stringify(JSON.parse(body), (key, value) =>
              hidden.has(key) ? undefined : value,
            )
          : body,
      )) as typeof response.end;
  }
  if (await mockImports(request, response, session)) return;
  if (await mockMessageTemplates(request, response, session, assignedSides))
    return;
  if (await mockMessages(request, response, session)) {
    if (session?.email.startsWith("message-ended") && cookie)
      sessions.delete(cookie);
    return;
  }
  if (await mockRsvps(request, response, session)) {
    if (session?.email.startsWith("rsvp-ended") && cookie)
      sessions.delete(cookie);
    return;
  }
  if (await mockInvitations(request, response, session)) {
    if (session?.email.startsWith("list-ended") && cookie)
      sessions.delete(cookie);
    return;
  }
  if (request.url === "/api/admin/dashboard" && request.method === "GET") {
    if (!session) {
      fail(401, "UNAUTHENTICATED");
      return;
    }
    if (session.email === "dashboard-ended@example.com") {
      sessions.delete(cookie!);
      fail(401, "UNAUTHENTICATED");
      return;
    }
    if (session.email === "dashboard-forbidden@example.com") {
      fail(403, "FORBIDDEN");
      return;
    }
    if (session.email === "dashboard-error@example.com") {
      fail(500, "INTERNAL_ERROR");
      return;
    }
    if (session.email === "dashboard-malformed@example.com") {
      response.end(JSON.stringify({ invitations: {} }));
      return;
    }
    if (session.email === "dashboard-slow@example.com")
      await new Promise((resolve) => setTimeout(resolve, 1800));
    const empty = session.email === "dashboard-empty@example.com";
    const noRsvp = session.email.startsWith("no-rsvp");
    response.end(
      JSON.stringify({
        invitations: {
          // One RSVP per active invitation: 9 + 4 + 3 below.
          active: empty ? 0 : 16,
          archived: empty ? 0 : 2,
          openedActive: empty ? 0 : 12,
        },
        // no-rsvp-*: one unanswered invitation is invited only to the ceremony, which asks for no RSVP.
        rsvp: {
          pending: empty ? 0 : noRsvp ? 2 : 3,
          accepted: empty ? 0 : 9,
          declined: empty ? 0 : 4,
          notRequired: noRsvp ? 1 : 0,
        },
        expectedByEvent: empty
          ? []
          : [
              {
                event: {
                  id: "22222222-2222-4222-8222-222222222222",
                  slug: "ceremony",
                  name: "Wedding ceremony",
                },
                rsvpRequired: !noRsvp,
                expectedAttendeeCount: 11,
                acceptedInvitations: 5,
                pendingInvitations: noRsvp ? 0 : 3,
                pendingEstimate: noRsvp ? 0 : 7,
                estimatedTotal: noRsvp ? 11 : 18,
              },
              {
                event: {
                  id: "11111111-1111-4111-8111-111111111111",
                  slug: "reception",
                  name: "Reception",
                },
                rsvpRequired: true,
                expectedAttendeeCount: 6,
                acceptedInvitations: 4,
                pendingInvitations: 0,
                pendingEstimate: 0,
                estimatedTotal: 6,
              },
            ],
      }),
    );
    return;
  }
  if (request.url === "/api/admin/auth/me" && request.method === "GET") {
    if (!session) {
      fail(401, "UNAUTHENTICATED");
      return;
    }
    response.end(
      JSON.stringify(
        session.email === "malformed@example.com"
          ? { user: {} }
          : safeAuth(session),
      ),
    );
    return;
  }
  if (
    request.url === "/api/admin/auth/change-password" &&
    request.method === "POST"
  ) {
    if (!session) {
      fail(401, "UNAUTHENTICATED");
      return;
    }
    if (
      request.headers.origin !== origin ||
      request.headers["x-csrf-token"] !== session.csrf
    ) {
      fail(403, "CSRF_INVALID");
      return;
    }
    let raw = "";
    for await (const chunk of request) raw += String(chunk);
    const body = JSON.parse(raw) as {
      currentPassword?: string;
      newPassword?: string;
    };
    if (
      typeof body.currentPassword !== "string" ||
      typeof body.newPassword !== "string" ||
      [...body.currentPassword].length < 15 ||
      [...body.newPassword].length < 15
    ) {
      fail(400, "VALIDATION_ERROR");
      return;
    }
    session.mustChangePassword = false;
    session.csrf = randomBytes(32).toString("base64url");
    response.statusCode = 204;
    response.end();
    return;
  }
  if (request.url === "/api/admin/auth/logout" && request.method === "POST") {
    if (!session) {
      fail(401, "UNAUTHENTICATED");
      return;
    }
    if (session.email === "ended@example.com") {
      sessions.delete(cookie!);
      fail(401, "UNAUTHENTICATED");
      return;
    }
    if (session.email === "forbidden@example.com") {
      fail(403, "FORBIDDEN");
      return;
    }
    if (session.email === "csrf@example.com" && !session.rejected) {
      session.rejected = true;
      session.csrf = randomBytes(32).toString("base64url");
      fail(403, "CSRF_INVALID");
      return;
    }
    if (
      request.headers.origin !== origin ||
      request.headers["x-csrf-token"] !== session.csrf
    ) {
      fail(403, "CSRF_INVALID");
      return;
    }
    sessions.delete(cookie!);
    response.setHeader(
      "Set-Cookie",
      "admin_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    );
    response.statusCode = 204;
    response.end();
    return;
  }
  fail(404, "NOT_FOUND");
}).listen(4011, "127.0.0.1");
