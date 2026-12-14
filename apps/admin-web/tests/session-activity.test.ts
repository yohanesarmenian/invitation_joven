import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createActivityThrottle,
  minutesLeft,
  readDeadlines,
  sessionPhase,
} from "../src/auth/session-activity";
import { recordActivity } from "../src/auth/browser-client";
import { authFailure } from "../src/auth/session-expiry";
import { auth, failure, json } from "./fixtures";

const MIN = 60_000;
const at = (idle: number, absolute: number) => ({
  idleExpiresAt: idle,
  expiresAt: absolute,
});

it("stays quiet until 5 minutes before the first deadline", () => {
  expect(sessionPhase(at(60 * MIN, 600 * MIN), 0)).toEqual({
    kind: "active",
    nextCheckMs: 55 * MIN,
  });
  expect(sessionPhase(at(60 * MIN, 600 * MIN), 55 * MIN - 1).kind).toBe(
    "active",
  );
  expect(sessionPhase(at(60 * MIN, 600 * MIN), 55 * MIN)).toEqual({
    kind: "warning",
    reason: "idle",
    remainingMs: 5 * MIN,
  });
  expect(sessionPhase(at(60 * MIN, 600 * MIN), 60 * MIN - 1).kind).toBe(
    "warning",
  );
  expect(sessionPhase(at(60 * MIN, 600 * MIN), 60 * MIN)).toEqual({
    kind: "due",
  });
});

it("warns about the absolute end when it comes first, even with recent activity", () => {
  expect(sessionPhase(at(60 * MIN, 3 * MIN), 0)).toMatchObject({
    kind: "warning",
    reason: "absolute",
  });
  // A tie is the absolute end: continuing cannot extend it.
  expect(sessionPhase(at(4 * MIN, 4 * MIN), 0)).toMatchObject({
    reason: "absolute",
  });
});

it("never shows 0 minutes while time remains", () => {
  expect(minutesLeft(1)).toBe(1);
  expect(minutesLeft(60_001)).toBe(2);
  expect(minutesLeft(5 * MIN)).toBe(5);
});

it("rejects unreadable deadlines", () => {
  expect(readDeadlines({ expiresAt: "x", idleExpiresAt: "y" })).toBeNull();
  expect(readDeadlines(auth.session)).toEqual({
    expiresAt: Date.parse(auth.session.expiresAt),
    idleExpiresAt: Date.parse(auth.session.idleExpiresAt),
  });
});

function harness() {
  let now = 1_000_000;
  let lastSentAt = 0;
  const sends: number[] = [];
  let pending: { run: () => void; at: number } | null = null;
  const throttle = createActivityThrottle({
    intervalMs: MIN,
    now: () => now,
    lastSentAt: () => lastSentAt,
    send: () => {
      lastSentAt = now;
      sends.push(now);
    },
    setTimer: (run, ms) => (pending = { run, at: now + ms }),
    clearTimer: () => (pending = null),
  });
  return {
    throttle,
    sends,
    tick(ms: number) {
      now += ms;
      if (pending && pending.at <= now) {
        const { run } = pending;
        pending = null;
        run();
      }
    },
    otherTabSent() {
      lastSentAt = now;
    },
    get pending() {
      return pending;
    },
  };
}

it("writes on the first input, then at most once a minute, trailing the last input", () => {
  const h = harness();
  h.throttle.activity();
  expect(h.sends).toEqual([1_000_000]);
  for (let i = 0; i < 20; i++) {
    h.tick(2_000);
    h.throttle.activity();
  }
  expect(h.sends).toHaveLength(1);
  h.tick(20_000);
  // The trailing write lands after the last input it covers, never before it.
  expect(h.sends).toEqual([1_000_000, 1_060_000]);
  h.tick(10 * MIN);
  expect(h.sends).toHaveLength(2);
});

it("does not write while nothing happens", () => {
  const h = harness();
  h.tick(30 * MIN);
  expect(h.sends).toEqual([]);
  expect(h.pending).toBeNull();
});

it("skips its own write when another tab already wrote after the input", () => {
  const h = harness();
  h.throttle.activity();
  h.tick(10_000);
  h.throttle.activity();
  h.tick(5_000);
  h.otherTabSent();
  h.tick(MIN);
  expect(h.sends).toHaveLength(1);
});

it("cancel drops a pending trailing write", () => {
  const h = harness();
  h.throttle.activity();
  h.tick(1_000);
  h.throttle.activity();
  h.throttle.cancel();
  h.tick(2 * MIN);
  expect(h.sends).toHaveLength(1);
});

const NativeRequest = Request;
const fetchMock = vi.fn();
beforeEach(() => {
  vi.stubGlobal(
    "Request",
    class extends NativeRequest {
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        super(
          typeof input === "string"
            ? new URL(input, "http://localhost:3001")
            : input,
          init,
        );
      }
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

it("records activity with the CSRF token and reads both deadlines", async () => {
  fetchMock.mockResolvedValue(json(auth));
  expect(await recordActivity("csrf-1")).toEqual({ kind: "ok", auth });
  const request = fetchMock.mock.calls[0]![0] as Request;
  expect(request.method).toBe("POST");
  expect(request.url).toBe("http://localhost:3001/api/admin/auth/activity");
  expect(request.headers.get("x-csrf-token")).toBe("csrf-1");
});

it.each([
  ["401 ends the session", failure("UNAUTHENTICATED", 401), "unauthenticated"],
  [
    "stale CSRF is refreshed, never a logout",
    failure("CSRF_INVALID", 403),
    "csrf",
  ],
  ["other 403 is never a logout", failure("FORBIDDEN", 403), "forbidden"],
  [
    "5xx is a connection problem",
    failure("INTERNAL_ERROR", 503),
    "unavailable",
  ],
  ["a malformed body is a connection problem", json({}), "unavailable"],
])("classifies activity failures: %s", async (_, response, kind) => {
  fetchMock.mockResolvedValue(response);
  expect(await recordActivity("csrf-1")).toEqual({ kind });
});

it("treats a network failure as unavailable, not as a logout", async () => {
  fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
  expect(await recordActivity("csrf-1")).toEqual({ kind: "unavailable" });
});

it.each([
  [failure("UNAUTHENTICATED", 401), "session-ended"],
  [failure("CSRF_INVALID", 403), "csrf"],
  [failure("FORBIDDEN", 403), "forbidden"],
  [failure("INTERNAL_ERROR", 500), null],
  [json({ ok: true }), null],
])("splits raw save failures by status and code", async (response, kind) => {
  expect(await authFailure(response)).toBe(kind);
});
