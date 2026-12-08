import { isIPv6 } from "node:net";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { loginClientAddress } from "../auth/login-throttle.service.js";
import { ensureRequestId } from "../common/request-id.js";

// Design: docs/superpowers/specs/2026-12-09-public-link-rate-limit-design.md
const WINDOW_MS = 15 * 60 * 1000;
const FAILURE_LIMIT = 30;
const MAX_CLIENTS = 10_000;
const PUBLIC_PATH = /^\/api\/public\//;

export class PublicLinkThrottle {
  private readonly clients = new Map<
    string,
    { failures: number; resetAt: number }
  >();

  constructor(private readonly now: () => number = Date.now) {}

  isBlocked(client: string): boolean {
    const entry = this.clients.get(client);
    return (
      entry !== undefined &&
      entry.resetAt > this.now() &&
      entry.failures >= FAILURE_LIMIT
    );
  }

  recordFailure(client: string): void {
    const now = this.now();
    const entry = this.clients.get(client);
    if (entry && entry.resetAt > now) {
      entry.failures += 1;
      return;
    }
    // Re-insert so Map order stays oldest-window-first for eviction.
    this.clients.delete(client);
    this.clients.set(client, { failures: 1, resetAt: now + WINDOW_MS });
    if (this.clients.size > MAX_CLIENTS) {
      this.clients.delete(this.clients.keys().next().value!);
    }
  }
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

/** Caps failed guest-link lookups per client; see the design doc above. */
export function registerPublicLinkThrottle(
  app: NestFastifyApplication,
  throttle = new PublicLinkThrottle(),
): void {
  const fastify = app.getHttpAdapter().getInstance() as unknown as {
    addHook: (name: "onRequest" | "onResponse", hook: Hook) => void;
  };
  // Without a forwarded address every guest would share invitation-web's bucket.
  const client = (request: HookRequest) => {
    if (!PUBLIC_PATH.test(request.url)) return undefined;
    const address = loginClientAddress(request.headers, undefined);
    return address ? publicLinkClientBucket(address) : undefined;
  };

  fastify.addHook("onRequest", (request, reply, done) => {
    const key = client(request);
    if (key && throttle.isBlocked(key)) {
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
    done();
  });

  fastify.addHook("onResponse", (request, reply, done) => {
    const key = client(request);
    if (key && reply.statusCode === 404) throttle.recordFailure(key);
    done();
  });
}
