import { describe, expect, it, vi } from "vitest";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import {
  markPublicLinkFailure,
  publicLinkClientBucket,
  PublicLinkThrottle,
  registerPublicLinkThrottle,
} from "./public-link-throttle.js";

type FakeRequest = { url: string; headers: Record<string, string | undefined> };
type FakeReply = {
  statusCode: number;
  sent?: unknown;
  code: (status: number) => FakeReply;
  send: (body: unknown) => FakeReply;
};
type Hook = (
  request: FakeRequest,
  reply: FakeReply,
  ...rest: unknown[]
) => void;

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

/** Starts a request; the handler (resolver) runs and replies when `finish` is called. */
function start(
  hooks: Record<string, Hook>,
  url: string,
  forwardedFor?: string,
  cfConnectingIp?: string,
) {
  const request: FakeRequest = {
    url,
    headers: {
      ...(forwardedFor ? { "x-forwarded-for": forwardedFor } : {}),
      ...(cfConnectingIp ? { "cf-connecting-ip": cfConnectingIp } : {}),
    },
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
  let passed = false;
  hooks.onRequest!(request, reply, () => (passed = true));
  return {
    reply,
    finish(linkFails: boolean) {
      if (!passed) return reply;
      hooks.preValidation!(request, reply, () => {
        if (linkFails) markPublicLinkFailure();
      });
      hooks.onSend!(request, reply, null, vi.fn());
      return reply;
    },
  };
}

const call = (
  hooks: Record<string, Hook>,
  url: string,
  linkFails: boolean,
  forwardedFor?: string,
  cfConnectingIp?: string,
) => start(hooks, url, forwardedFor, cfConnectingIp).finish(linkFails);

describe("PublicLinkThrottle", () => {
  it("blocks a client after 30 failures until the 15-minute window ends", () => {
    let now = 0;
    const throttle = new PublicLinkThrottle(() => now);
    for (let i = 0; i < 29; i++) throttle.charge("a");
    expect(throttle.isBlocked("a")).toBe(false);
    throttle.charge("a");
    expect(throttle.isBlocked("a")).toBe(true);
    expect(throttle.isBlocked("b")).toBe(false);
    now = 15 * 60 * 1000;
    expect(throttle.isBlocked("a")).toBe(false);
    throttle.charge("a");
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
  const path = "/api/public/invitations/guest-1abcdefgh";

  it("counts failed links per right-most forwarded address and answers 429 when blocked", () => {
    const hooks = fakeApp(new PublicLinkThrottle());
    for (let i = 0; i < 30; i++) {
      // A client-supplied left entry must not create a fresh bucket.
      call(hooks, path, true, `10.0.0.${i}, 198.51.100.7`);
    }
    const blocked = call(hooks, `${path}/rsvp`, false, "198.51.100.7");
    expect(blocked.statusCode).toBe(429);
    expect(blocked.sent).toMatchObject({
      error: { code: "TOO_MANY_REQUESTS", details: null },
    });
    expect(call(hooks, path, false, "198.51.100.8").statusCode).toBe(200);
  });

  it("counts requests still in flight, so a parallel burst cannot outrun the limit", () => {
    const hooks = fakeApp(new PublicLinkThrottle());
    const burst = Array.from({ length: 30 }, () =>
      start(hooks, path, "198.51.100.7"),
    );
    expect(call(hooks, path, false, "198.51.100.7").statusCode).toBe(429);
    for (const request of burst) request.finish(false);
    expect(call(hooks, path, false, "198.51.100.7").statusCode).toBe(200);
  });

  it("ignores resolved links (even 404s), admin routes and requests without a client address", () => {
    const hooks = fakeApp(new PublicLinkThrottle());
    for (let i = 0; i < 40; i++) {
      const missingAsset = start(
        hooks,
        `${path}/venue-assets/x`,
        "198.51.100.7",
      );
      missingAsset.reply.statusCode = 404;
      missingAsset.finish(false);
      call(hooks, "/api/admin/invitations/x", true, "198.51.100.7");
      call(hooks, path, true);
    }
    expect(call(hooks, path, false, "198.51.100.7").statusCode).toBe(200);
    expect(call(hooks, path, false).statusCode).toBe(200);
  });

  it("gives guests behind one Cloudflare edge their own buckets", () => {
    const hooks = fakeApp(new PublicLinkThrottle());
    const edge = "162.158.1.2";
    for (let i = 0; i < 30; i++) {
      call(hooks, path, true, edge, "198.51.100.7");
    }
    expect(call(hooks, path, false, edge, "198.51.100.7").statusCode).toBe(429);
    expect(call(hooks, path, false, edge, "198.51.100.8").statusCode).toBe(200);
  });
});
