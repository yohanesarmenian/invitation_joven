import { AsyncLocalStorage } from "node:async_hooks";
import { isIPv6 } from "node:net";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { loginClientAddress } from "../auth/login-throttle.service.js";
import { ensureRequestId } from "../common/request-id.js";

// Design: docs/superpowers/specs/2026-12-09-public-link-rate-limit-design.md
const WINDOW_MS = 15 * 60 * 1000;
const FAILURE_LIMIT = 30;
const MAX_CLIENTS = 100_000;
const PUBLIC_PATH = /^\/api\/public\//;

type Window = { failures: number; resetAt: number };

export class PublicLinkThrottle {
  private readonly clients = new Map<string, Window>();

  constructor(private readonly now: () => number = Date.now) {}

  isBlocked(client: string): boolean {
    const entry = this.clients.get(client);
    return (
      entry !== undefined &&
      entry.resetAt > this.now() &&
      entry.failures >= FAILURE_LIMIT
    );
  }

  /**
   * Counts a failure up front so parallel requests cannot all pass the check;
   * the caller refunds it through the returned window once the link resolves.
   */
  charge(client: string): Window {
    const now = this.now();
    const entry = this.clients.get(client);
    if (entry && entry.resetAt > now) {
      entry.failures += 1;
      return entry;
    }
    // Re-insert so Map order is expiry order and eviction drops expired windows first.
    this.clients.delete(client);
    const fresh = { failures: 1, resetAt: now + WINDOW_MS };
    this.clients.set(client, fresh);
    if (this.clients.size > MAX_CLIENTS) {
      // shortcut: >100k clients inside one window evict live ones; move to a shared store if that ever happens.
      this.clients.delete(this.clients.keys().next().value!);
    }
    return fresh;
  }
}

type LinkLookup = { window: Window; failed: boolean };
const lookups = new AsyncLocalStorage<LinkLookup>();

/** The resolver calls this when a short link matches no invitation. */
export function markPublicLinkFailure(): void {
  const lookup = lookups.getStore();
  if (lookup) lookup.failed = true;
}

// One IPv6 host usually owns a whole /64, so it must not get one bucket per address.
export function publicLinkClientBucket(address: string): string {
  const mappedIpv4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (mappedIpv4) return mappedIpv4;
  if (!isIPv6(address)) return address;
  const [head = "", tail = ""] = address.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = [
    ...left,
    ...Array<string>(8 - left.length - right.length).fill("0"),
    ...right,
  ];
  return `${groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(":")}::/64`;
}

type HookRequest = {
  url: string;
  headers: Record<string, string | string[] | undefined>;
};
type HookReply = {
  statusCode: number;
  code: (status: number) => HookReply;
  send: (body: unknown) => unknown;
};
type Hook = (request: HookRequest, reply: HookReply, done: () => void) => void;
type SendHook = (
  request: HookRequest,
  reply: HookReply,
  payload: unknown,
  done: (error: null, payload: unknown) => void,
) => void;

/** Caps failed guest-link lookups per client; see the design doc above. */
export function registerPublicLinkThrottle(
  app: NestFastifyApplication,
  throttle = new PublicLinkThrottle(),
): void {
  const fastify = app.getHttpAdapter().getInstance() as unknown as {
    addHook(name: "onRequest" | "preValidation", hook: Hook): void;
    addHook(name: "onSend", hook: SendHook): void;
  };
  const pending = new WeakMap<HookRequest, LinkLookup>();

  fastify.addHook("onRequest", (request, reply, done) => {
    // Without a forwarded address every guest would share invitation-web's bucket.
    const address = PUBLIC_PATH.test(request.url)
      ? loginClientAddress(request.headers, undefined)
      : undefined;
    if (!address) return done();
    const key = publicLinkClientBucket(address);
    if (throttle.isBlocked(key)) {
      reply.code(429).send({
        error: {
          code: "TOO_MANY_REQUESTS",
          details: null,
          message: "Too many requests",
        },
        requestId: ensureRequestId(request),
        timestamp: new Date().toISOString(),
      });
      return;
    }
    pending.set(request, { window: throttle.charge(key), failed: false });
    done();
  });

  // After body parsing: a store opened in onRequest can be lost while a streamed body is read.
  fastify.addHook("preValidation", (request, _reply, done) => {
    const lookup = pending.get(request);
    if (lookup) lookups.run(lookup, done);
    else done();
  });

  // onSend, not onResponse: a streamed track must not hold its charge until the guest finishes downloading.
  fastify.addHook("onSend", (request, _reply, payload, done) => {
    const lookup = pending.get(request);
    pending.delete(request);
    if (lookup && !lookup.failed) lookup.window.failures -= 1;
    done(null, payload);
  });
}
