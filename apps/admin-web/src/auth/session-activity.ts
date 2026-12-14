// Pure session-timing rules shared by the session guard and its unit tests.

/** Warn this long before whichever deadline (idle or absolute) comes first. */
export const SESSION_WARNING_MS = 5 * 60 * 1000;
/** At most one activity write per browser in this window (leading + trailing). */
export const ACTIVITY_INTERVAL_MS = 60 * 1000;
/** Only these trusted events are genuine interaction; scroll, focus and visibility are not. */
export const ACTIVITY_EVENTS = [
  "pointerdown",
  "keydown",
  "wheel",
  "touchstart",
  "input",
] as const;

export type SessionDeadlines = { idleExpiresAt: number; expiresAt: number };

export type SessionPhase =
  | { kind: "active"; nextCheckMs: number }
  | { kind: "warning"; reason: "idle" | "absolute"; remainingMs: number }
  | { kind: "due" };

export function readDeadlines(session: {
  expiresAt: string;
  idleExpiresAt: string;
}): SessionDeadlines | null {
  const expiresAt = Date.parse(session.expiresAt);
  const idleExpiresAt = Date.parse(session.idleExpiresAt);
  return Number.isFinite(expiresAt) && Number.isFinite(idleExpiresAt)
    ? { expiresAt, idleExpiresAt }
    : null;
}

export function sessionPhase(
  deadlines: SessionDeadlines,
  now: number,
): SessionPhase {
  const absoluteFirst = deadlines.expiresAt <= deadlines.idleExpiresAt;
  const remainingMs =
    Math.min(deadlines.expiresAt, deadlines.idleExpiresAt) - now;
  if (remainingMs <= 0) return { kind: "due" };
  if (remainingMs <= SESSION_WARNING_MS)
    return {
      kind: "warning",
      reason: absoluteFirst ? "absolute" : "idle",
      remainingMs,
    };
  return { kind: "active", nextCheckMs: remainingMs - SESSION_WARNING_MS };
}

/** Whole minutes left, never 0 while time remains. */
export function minutesLeft(remainingMs: number) {
  return Math.max(1, Math.ceil(remainingMs / 60_000));
}

/**
 * Leading + trailing throttle for activity writes. The trailing write happens
 * after the last input it covers, so the recorded time is never earlier than
 * genuine activity and the idle window is never shortened. `lastSentAt` is
 * shared across tabs; a write by another tab after an input also covers it.
 */
export function createActivityThrottle(options: {
  intervalMs: number;
  now: () => number;
  lastSentAt: () => number;
  send: () => void;
  setTimer: (run: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
}) {
  let timer: unknown = null;
  let inputAt = 0;
  const flush = () => {
    timer = null;
    // Another tab already wrote after the latest input here.
    if (options.lastSentAt() >= inputAt) return;
    const wait = options.lastSentAt() + options.intervalMs - options.now();
    if (wait <= 0) options.send();
    else timer = options.setTimer(flush, wait);
  };
  return {
    activity() {
      inputAt = options.now();
      if (timer === null) flush();
    },
    cancel() {
      if (timer !== null) options.clearTimer(timer);
      timer = null;
    },
  };
}
