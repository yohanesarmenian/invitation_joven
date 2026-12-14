// Session deadlines, the activity endpoint and session test hooks for the mock API.
import type { IncomingMessage, ServerResponse } from "node:http";

type Session = { email: string; csrf: string };
type Times = {
  createdAt: number;
  lastActivityAt: number;
  activityCount: number;
};

const MINUTE = 60_000;
const times = new WeakMap<Session, Times>();
const origin = "http://localhost:3001";

function timesFor(session: Session) {
  let entry = times.get(session);
  if (!entry) {
    const now = Date.now();
    entry = { createdAt: now, lastActivityAt: now, activityCount: 0 };
    times.set(session, entry);
  }
  return entry;
}

/**
 * "idle-soon" logins start 4 minutes from idle expiry (inside the 5-minute
 * warning) until their first recorded activity; "absolute-soon" logins end
 * 4 minutes after sign-in. Everyone else gets the real 60 min / 12 h policy.
 */
export function sessionTimes(session: Session) {
  const { createdAt, lastActivityAt, activityCount } = timesFor(session);
  const idle =
    session.email.includes("idle-soon") && activityCount === 0
      ? 4 * MINUTE
      : 60 * MINUTE;
  const absolute = session.email.includes("absolute-soon")
    ? 4 * MINUTE
    : 12 * 60 * MINUTE;
  return {
    expiresAt: new Date(createdAt + absolute).toISOString(),
    idleExpiresAt: new Date(lastActivityAt + idle).toISOString(),
  };
}

export function mockSession<S extends Session>(
  request: IncomingMessage,
  response: ServerResponse,
  session: S | undefined,
  end: () => void,
  auth: (session: S) => unknown,
) {
  const fail = (status: number, code: string) => {
    response.statusCode = status;
    response.end(
      JSON.stringify({ error: { code, message: "", details: null } }),
    );
    return true;
  };
  if (request.url === "/api/admin/auth/activity" && request.method === "POST") {
    if (!session) return fail(401, "UNAUTHENTICATED");
    if (
      request.headers.origin !== origin ||
      request.headers["x-csrf-token"] !== session.csrf
    )
      return fail(403, "CSRF_INVALID");
    const entry = timesFor(session);
    entry.lastActivityAt = Date.now();
    entry.activityCount++;
    response.end(JSON.stringify(auth(session)));
    return true;
  }
  // Test hooks: end the session server-side, and count recorded activity.
  if (
    request.url === "/api/admin/__mock/session/end" &&
    request.method === "POST"
  ) {
    end();
    response.statusCode = 204;
    response.end();
    return true;
  }
  if (
    request.url === "/api/admin/__mock/session/activity" &&
    request.method === "GET"
  ) {
    response.end(
      JSON.stringify({ count: session ? timesFor(session).activityCount : 0 }),
    );
    return true;
  }
  return false;
}
