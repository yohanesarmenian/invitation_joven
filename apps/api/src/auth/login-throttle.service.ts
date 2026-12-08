import { Inject, Injectable, Optional } from "@nestjs/common";
import { tooManyLoginAttempts } from "./auth-errors.js";

export const ADMIN_AUTH_CLOCK = Symbol("ADMIN_AUTH_CLOCK");
export type AdminAuthClock = () => Date;

const WINDOW_MS = 15 * 60 * 1000;
const EMAIL_FAILURE_LIMIT = 10;
// One client spraying many emails must not exhaust the process-wide bucket alone.
const CLIENT_FAILURE_LIMIT = 20;
const PROCESS_FAILURE_LIMIT = 100;
const MAX_BUCKETS = 1000;

// The API is only reachable through the edge proxy and the admin-web rewrite, which
// forwards headers unchanged, so the last X-Forwarded-For entry is the one the edge
// proxy appended; earlier entries are client-controlled.
export function loginClientAddress(
  headers: Record<string, string | string[] | undefined>,
  socketAddress: string | undefined,
): string | undefined {
  const forwarded = [headers["x-forwarded-for"]].flat().join(",").split(",");
  return forwarded.at(-1)?.trim() || socketAddress;
}

@Injectable()
export class LoginThrottleService {
  private readonly failures = new Map<string, number[]>();
  private readonly pending = new Map<string, number>();
  private pendingTotal = 0;
  private processFailures: number[] = [];

  constructor(
    @Optional()
    @Inject(ADMIN_AUTH_CLOCK)
    private readonly currentTime: AdminAuthClock = () => new Date(),
  ) {}

  assertAllowed(email: string, client?: string): void {
    this.prune(this.currentTime().getTime());

    if (
      this.keys(email, client).some(
        (key) =>
          (this.failures.get(key)?.length ?? 0) + (this.pending.get(key) ?? 0) >=
          (key.startsWith("client:") ? CLIENT_FAILURE_LIMIT : EMAIL_FAILURE_LIMIT),
      ) ||
      this.processFailures.length + this.pendingTotal >= PROCESS_FAILURE_LIMIT
    ) {
      tooManyLoginAttempts();
    }
  }

  async withAttempt<T>(
    email: string,
    verify: () => Promise<T>,
    client?: string,
  ): Promise<T> {
    this.assertAllowed(email, client);
    const keys = this.keys(email, client);
    for (const key of keys) this.pending.set(key, (this.pending.get(key) ?? 0) + 1);
    this.pendingTotal += 1;
    try {
      return await verify();
    } finally {
      this.pendingTotal -= 1;
      for (const key of keys) {
        const remaining = this.pending.get(key)! - 1;
        if (remaining === 0) this.pending.delete(key);
        else this.pending.set(key, remaining);
      }
    }
  }

  recordFailure(email: string, client?: string): void {
    const now = this.currentTime().getTime();
    this.prune(now);
    for (const key of this.keys(email, client)) {
      const failures = this.failures.get(key) ?? [];
      failures.push(now);
      this.failures.set(key, failures);
    }
    this.processFailures.push(now);
    this.boundBuckets();
  }

  // Clearing the client bucket keeps staff behind one venue NAT from locking each other out;
  // the per-email bucket still caps guesses against any single account.
  recordSuccess(email: string, client?: string): void {
    for (const key of this.keys(email, client)) this.failures.delete(key);
    this.prune(this.currentTime().getTime());
  }

  reset(): void {
    this.failures.clear();
    this.processFailures = [];
  }

  private keys(email: string, client?: string): string[] {
    return client ? [`email:${email}`, `client:${client}`] : [`email:${email}`];
  }

  private prune(now: number): void {
    const cutoff = now - WINDOW_MS;
    this.processFailures = this.processFailures.filter((time) => time > cutoff);

    for (const [key, failures] of this.failures.entries()) {
      const activeFailures = failures.filter((time) => time > cutoff);

      if (activeFailures.length === 0) {
        this.failures.delete(key);
      } else {
        this.failures.set(key, activeFailures);
      }
    }
  }

  private boundBuckets(): void {
    while (this.failures.size > MAX_BUCKETS) {
      const [oldestKey] = this.failures.keys();
      this.failures.delete(oldestKey!);
    }
  }
}
