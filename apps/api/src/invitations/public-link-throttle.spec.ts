import { describe, expect, it, vi } from "vitest";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import {
  publicLinkClientBucket,
  PublicLinkThrottle,
  registerPublicLinkThrottle,
} from "./public-link-throttle.js";

type Hook = (
  request: { url: string; headers: Record<string, string | undefined> },
  reply: FakeReply,
  done: () => void,
) => void;
type FakeReply = {
  statusCode: number;
  sent?: unknown;
  code: (status: number) => FakeReply;
  send: (body: unknown) => FakeReply;
};

function fakeApp(throttle: PublicLinkThrottle) {
  const hooks: Record<string, Hook> = {};
  const app = {
    getHttpAdapter: () => ({
      getInstance: () => ({
        addHook: (name: string, hook: Hook) => (hooks[name] = hook),
      }),
    }),
  } as unknown as NestFastifyApplication;
  registerPublicLinkThrottle(app, throttle);
  return hooks;
}

function call(
  hooks: Record<string, Hook>,
  url: string,
  status: number,
  forwardedFor?: string,
) {
  const request = {
    url,
    headers: forwardedFor ? { "x-forwarded-for": forwardedFor } : {},
  };
  const reply: FakeReply = {
    statusCode: 200,
    code(code) {
      this.statusCode = code;
      return this;
    },
    send(body) {
      this.sent = body;
      return this;
    },
  };
  const done = vi.fn();
  hooks.onRequest!(request, reply, done);
  if (!done.mock.calls.length) return reply;
  reply.statusCode = status;
  hooks.onResponse!(request, reply, vi.fn());
  return reply;
}

describe("PublicLinkThrottle", () => {
  it("blocks a client after 30 failures until the 15-minute window ends", () => {
    let now = 0;
    const throttle = new PublicLinkThrottle(() => now);
    for (let i = 0; i < 29; i++) throttle.recordFailure("a");
    expect(throttle.isBlocked("a")).toBe(false);
    throttle.recordFailure("a");
    expect(throttle.isBlocked("a")).toBe(true);
    expect(throttle.isBlocked("b")).toBe(false);
    now = 15 * 60 * 1000;
    expect(throttle.isBlocked("a")).toBe(false);
    throttle.recordFailure("a");
    expect(throttle.isBlocked("a")).toBe(false);
  });
});

describe("publicLinkClientBucket", () => {
  it("keys IPv4 by address and IPv6 by /64", () => {
    expect(publicLinkClientBucket("203.0.113.9")).toBe("203.0.113.9");
    expect(publicLinkClientBucket("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(publicLinkClientBucket("2001:db8:0:7::1")).toBe(
      publicLinkClientBucket("2001:0db8:0000:0007:ffff:1:2:3"),
    );
    expect(publicLinkClientBucket("2001:db8:0:7::1")).not.toBe(
      publicLinkClientBucket("2001:db8:0:8::1"),
    );
  });
});

describe("registerPublicLinkThrottle", () => {
  it("counts 404s per right-most forwarded address and answers 429 when blocked", () => {
    const hooks = fakeApp(new PublicLinkThrottle());
    const path = "/api/public/invitations/guest-1abcdefgh";
    for (let i = 0; i < 30; i++) {
      // A client-supplied left entry must not create a fresh bucket.
      call(hooks, path, 404, `10.0.0.${i}, 198.51.100.7`);
    }
    const blocked = call(hooks, `${path}/rsvp`, 200, "198.51.100.7");
    expect(blocked.statusCode).toBe(429);
    expect(blocked.sent).toMatchObject({
      error: { code: "TOO_MANY_REQUESTS", details: null },
    });
    expect(call(hooks, path, 200, "198.51.100.8").statusCode).toBe(200);
  });

  it("ignores successes, admin routes and requests without a client address", () => {
    const hooks = fakeApp(new PublicLinkThrottle());
    const path = "/api/public/invitations/guest-1abcdefgh";
    for (let i = 0; i < 40; i++) {
      call(hooks, path, 200, "198.51.100.7");
      call(hooks, "/api/admin/invitations/x", 404, "198.51.100.7");
      call(hooks, path, 404);
    }
    expect(call(hooks, path, 200, "198.51.100.7").statusCode).toBe(200);
    expect(call(hooks, path, 200).statusCode).toBe(200);
  });
});
