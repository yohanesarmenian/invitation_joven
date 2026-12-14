"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type { AdminAuthResponse } from "@wedding-invitation/api-client/src/index";
import {
  CONNECTION_LOST,
  SESSION_EXPIRED,
  UNSAVED_KEPT,
  validateLogin,
} from "../src/auth/auth-state";
import {
  currentSession,
  recordActivity,
  signIn,
} from "../src/auth/browser-client";
import { accountHome } from "../src/auth/navigation";
import {
  ACTIVITY_EVENTS,
  ACTIVITY_INTERVAL_MS,
  createActivityThrottle,
  minutesLeft,
  readDeadlines,
  sessionPhase,
  type SessionDeadlines,
} from "../src/auth/session-activity";
import { renewCsrf } from "../src/auth/csrf";
import {
  CSRF_STALE_EVENT,
  SESSION_LOST_EVENT,
} from "../src/auth/session-expiry";
import { isSignoutPending } from "../src/auth/signout-state";
import { leaveDiscardingDrafts } from "../src/auth/draft-protection";
import { ActionFeedback } from "./action-feedback";
import { useUnsavedChanges } from "./unsaved-changes";
import { Button } from "./ui/button";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "./ui/field";
import { Input } from "./ui/input";

type Status =
  | { kind: "active" }
  | { kind: "warning"; reason: "idle" | "absolute"; remainingMs: number }
  // retry: signed in again, but the server could not confirm it yet.
  | { kind: "expired"; retry: boolean };

// Timestamps only: no tokens, ids or form content cross tabs.
type TabMessage =
  | { type: "activity"; sentAt: number; deadlines?: SessionDeadlines }
  | { type: "signed-in" };

const CHECK_EVERY_MS = 15_000;
const SIGNED_IN_UNCONFIRMED =
  "Anda sudah masuk kembali, tetapi server belum dapat dihubungi. Periksa koneksi internet, lalu coba lagi.";
const RETRY_AFTER_MS = 10_000;

/**
 * Tracks genuine activity, warns before expiry, survives connection drops and
 * signs the admin in again without unmounting the page (so unsaved work stays
 * in memory). Mounted once per authenticated page.
 */
export function SessionGuard({ auth }: { auth: AdminAuthResponse }) {
  const { isDirty } = useUnsavedChanges();
  const [status, setStatus] = useState<Status>({ kind: "active" });
  const [offline, setOffline] = useState(false);
  const [dismissedAbsolute, setDismissedAbsolute] = useState(false);
  const [dirtyNotice, setDirtyNotice] = useState(false);
  const state = useRef({
    deadlines: readDeadlines(auth.session),
    csrfToken: auth.csrfToken,
    lastSentAt: 0,
    expired: false,
    // A server confirmation that disagrees with this clock; recheck later, never sign out on it.
    skewUntil: 0,
  });
  const actions = useRef<{
    check: () => Promise<void>;
    ping: () => void;
    resume: () => Promise<void>;
  }>(null);
  const channel = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    const live = state.current;
    const tabs =
      typeof BroadcastChannel === "undefined"
        ? null
        : new BroadcastChannel("admin-session");
    channel.current = tabs;
    let checking = false;
    // Bumped on each confirmed sign-in, so a check started before it cannot expire the new session.
    let signIns = 0;

    const evaluate = () => {
      if (live.expired || !live.deadlines) return;
      const phase = sessionPhase(live.deadlines, Date.now());
      if (phase.kind === "due") {
        if (Date.now() >= live.skewUntil) void check();
        return;
      }
      setStatus(
        phase.kind === "warning"
          ? {
              kind: "warning",
              reason: phase.reason,
              remainingMs: phase.remainingMs,
            }
          : { kind: "active" },
      );
    };

    const expire = () => {
      if (live.expired) return;
      live.expired = true;
      throttle.cancel();
      setDirtyNotice(isDirty());
      setStatus({ kind: "expired", retry: false });
    };

    const adopt = (next: AdminAuthResponse) => {
      if (
        next.user.id !== auth.user.id ||
        next.user.role !== auth.user.role ||
        // A newly required password change; the password page itself starts with one.
        (next.user.mustChangePassword && !auth.user.mustChangePassword)
      )
        return false;
      renewCsrf(live.csrfToken, next.csrfToken);
      live.csrfToken = next.csrfToken;
      live.deadlines = readDeadlines(next.session);
      return true;
    };

    // Asks the server, which is authoritative; only a 401 ends the session.
    const check = async () => {
      if (checking || live.expired) return;
      checking = true;
      const started = signIns;
      const result = await currentSession();
      checking = false;
      if (started !== signIns) return;
      if (result.kind === "unauthenticated") return expire();
      if (result.kind !== "authenticated") {
        // A 403 is an authorization answer, not a lost connection.
        if (result.kind === "unavailable") setOffline(true);
        return;
      }
      // A reply sent before the connection dropped must not hide the offline banner.
      if (navigator.onLine) setOffline(false);
      // Another account signed in from another tab: never keep this page's data on screen.
      if (!adopt(result.auth)) {
        expire(); // cover the page while leaving
        return leaveDiscardingDrafts("/");
      }
      if (
        live.deadlines &&
        sessionPhase(live.deadlines, Date.now()).kind === "due"
      )
        live.skewUntil = Date.now() + ACTIVITY_INTERVAL_MS;
      evaluate();
    };

    const send = () => {
      live.lastSentAt = Date.now();
      const started = signIns;
      void recordActivity(live.csrfToken).then((result) => {
        if (started !== signIns) return; // sent with the previous sign-in's cookie
        if (result.kind === "ok") {
          if (!adopt(result.auth)) return void check(); // another account: check() leaves
          if (navigator.onLine) setOffline(false);
          tabs?.postMessage({
            type: "activity",
            sentAt: live.lastSentAt,
            deadlines: live.deadlines ?? undefined,
          } satisfies TabMessage);
          evaluate();
        } else if (result.kind === "unauthenticated") expire();
        else {
          // Retry on input after a short pause, not per keystroke; a stale CSRF token comes back with /me.
          live.lastSentAt = Date.now() - ACTIVITY_INTERVAL_MS + RETRY_AFTER_MS;
          if (result.kind === "csrf") void check();
          else if (result.kind === "unavailable") setOffline(true);
        }
      });
    };

    const throttle = createActivityThrottle({
      intervalMs: ACTIVITY_INTERVAL_MS,
      now: Date.now,
      lastSentAt: () => live.lastSentAt,
      send,
      setTimer: (run, ms) => window.setTimeout(run, ms),
      clearTimer: (timer) => window.clearTimeout(timer as number),
    });

    const onActivity = (event: Event) => {
      if (!event.isTrusted || live.expired || isSignoutPending()) return;
      throttle.activity();
    };

    const onEnded = (event: Event) => {
      event.preventDefault();
      expire();
    };

    const onMessage = (event: MessageEvent<TabMessage>) => {
      const message = event.data;
      if (message.type === "signed-in") {
        if (live.expired) void resume();
        return;
      }
      live.lastSentAt = Math.max(live.lastSentAt, message.sentAt);
      if (message.deadlines && !live.expired) {
        live.deadlines = message.deadlines;
        evaluate();
      }
    };

    // After signing in again (here or in another tab): the server must confirm the same
    // account before the page is shown. No re-render, so drafts stay mounted; a failed
    // check keeps the page covered and offers a retry instead.
    const resume = async () => {
      const result = await currentSession();
      if (!live.expired) return;
      if (result.kind === "unauthenticated")
        return setStatus({ kind: "expired", retry: false });
      if (result.kind !== "authenticated")
        return setStatus({ kind: "expired", retry: true });
      if (!adopt(result.auth)) return leaveDiscardingDrafts("/");
      signIns++;
      live.expired = false;
      live.lastSentAt = Date.now();
      setOffline(false);
      setDismissedAbsolute(false);
      setStatus({ kind: "active" });
      evaluate();
    };

    const recheck = () => {
      void (live.expired ? resume() : check());
    };
    const onOffline = () => setOffline(true);
    const onVisible = () => {
      if (document.visibilityState === "visible") evaluate();
    };

    actions.current = { check, ping: () => throttle.activity(), resume };

    for (const type of ACTIVITY_EVENTS)
      window.addEventListener(type, onActivity, {
        capture: true,
        passive: true,
      });
    window.addEventListener(SESSION_LOST_EVENT, onEnded);
    window.addEventListener(CSRF_STALE_EVENT, recheck);
    window.addEventListener("online", recheck);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);
    tabs?.addEventListener("message", onMessage);
    evaluate();
    const timer = window.setInterval(evaluate, CHECK_EVERY_MS);
    return () => {
      throttle.cancel();
      for (const type of ACTIVITY_EVENTS)
        window.removeEventListener(type, onActivity, { capture: true });
      window.removeEventListener(SESSION_LOST_EVENT, onEnded);
      window.removeEventListener(CSRF_STALE_EVENT, recheck);
      window.removeEventListener("online", recheck);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
      tabs?.close();
      channel.current = null;
      window.clearInterval(timer);
    };
  }, [auth.user.id, auth.user.role, auth.user.mustChangePassword, isDirty]);

  async function signedIn(next: AdminAuthResponse) {
    if (
      next.user.id !== auth.user.id ||
      next.user.role !== auth.user.role ||
      (next.user.mustChangePassword && !auth.user.mustChangePassword)
    ) {
      // Different account, changed role or forced password change: drop everything in memory.
      leaveDiscardingDrafts(
        next.user.mustChangePassword
          ? "/account/password"
          : accountHome(next.user.role),
      );
      return;
    }
    channel.current?.postMessage({ type: "signed-in" } satisfies TabMessage);
    await actions.current?.resume();
  }

  const warning = status.kind === "warning" ? status : null;
  const showWarning =
    warning !== null && !(warning.reason === "absolute" && dismissedAbsolute);

  return (
    <>
      {offline && status.kind !== "expired" && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-0 bottom-4 z-40 mx-auto flex w-[min(100%-2rem,32rem)] flex-wrap items-center justify-between gap-2 rounded-lg border bg-background p-3 text-sm shadow-lg"
        >
          <p className="min-w-0 flex-1">
            {CONNECTION_LOST} {isDirty() ? UNSAVED_KEPT : null}
          </p>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => void actions.current?.check()}
          >
            Coba lagi
          </Button>
        </div>
      )}
      <AlertDialog open={showWarning}>
        <AlertDialogContent aria-describedby="session-warning-description">
          {warning?.reason === "absolute" ? (
            <>
              <AlertDialogTitle>Akses akan segera berakhir</AlertDialogTitle>
              <AlertDialogDescription id="session-warning-description">
                Demi keamanan, akses berakhir 12 jam setelah masuk. Dalam{" "}
                {minutesLeft(warning.remainingMs)} menit Anda perlu masuk
                kembali. Simpan perubahan Anda sekarang.
              </AlertDialogDescription>
              <div className="mt-6 flex justify-end">
                <Button
                  type="button"
                  onClick={() => setDismissedAbsolute(true)}
                >
                  Mengerti
                </Button>
              </div>
            </>
          ) : (
            <>
              <AlertDialogTitle>Anda akan segera keluar</AlertDialogTitle>
              <AlertDialogDescription id="session-warning-description">
                Anda tidak aktif cukup lama dan akan keluar dalam{" "}
                {warning ? minutesLeft(warning.remainingMs) : 0} menit.
                Perubahan yang belum disimpan tetap ada di halaman ini.
              </AlertDialogDescription>
              <div className="mt-6 flex justify-end">
                <Button type="button" onClick={() => actions.current?.ping()}>
                  Lanjutkan sesi
                </Button>
              </div>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
      {status.kind === "expired" && (
        <ReauthDialog
          email={auth.user.email}
          dirty={dirtyNotice}
          retry={status.retry}
          onRetry={() => actions.current?.resume() ?? Promise.resolve()}
          onSignedIn={signedIn}
        />
      )}
    </>
  );
}

function ReauthDialog({
  email,
  dirty,
  retry,
  onRetry,
  onSignedIn,
}: {
  email: string;
  dirty: boolean;
  retry: boolean;
  onRetry: () => Promise<void>;
  onSignedIn: (auth: AdminAuthResponse) => Promise<void>;
}) {
  const password = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const validation = validateLogin(email, password.current?.value ?? "");
    setError(validation.fields.password ?? "");
    setMessage("");
    if (validation.fields.password) {
      password.current?.focus();
      return;
    }
    setPending(true);
    const result = await signIn(validation.body);
    if (password.current) password.current.value = "";
    if (result.ok) await onSignedIn(result.auth);
    else {
      setMessage(result.message);
      password.current?.focus();
    }
    setPending(false);
  }

  async function retryCheck() {
    if (pending) return;
    setPending(true);
    await onRetry();
    setPending(false);
  }

  const kept = dirty
    ? " Perubahan yang belum disimpan tetap ada di halaman ini."
    : null;

  return (
    <AlertDialog open>
      {/* Opaque backdrop, portalled after any open page dialog so it covers that too;
          toasts sit above every layer, so they are hidden until the page is shown again. */}
      {createPortal(
        <div aria-hidden className="fixed inset-0 z-50 bg-muted">
          <style>{"[data-sonner-toaster]{display:none!important}"}</style>
        </div>,
        document.body,
      )}
      <AlertDialogContent
        aria-describedby="session-expired-description"
        onEscapeKeyDown={(event) => event.preventDefault()}
      >
        <AlertDialogTitle>Masuk kembali</AlertDialogTitle>
        <AlertDialogDescription id="session-expired-description">
          {retry ? SIGNED_IN_UNCONFIRMED : SESSION_EXPIRED}
          {kept}
        </AlertDialogDescription>
        {retry ? (
          <div className="mt-4 flex flex-col gap-4" aria-busy={pending}>
            <div aria-live="polite" aria-atomic="true">
              {pending && <p role="status">Memeriksa…</p>}
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                autoFocus
                disabled={pending}
                onClick={() => void retryCheck()}
              >
                Coba lagi
              </Button>
            </div>
          </div>
        ) : (
          <form
            className="mt-4"
            onSubmit={submit}
            noValidate
            aria-busy={pending}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="reauth-email">Email</FieldLabel>
                <Input
                  id="reauth-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  readOnly
                />
              </Field>
              <Field data-invalid={!!error || undefined}>
                <FieldLabel htmlFor="reauth-password">Kata sandi</FieldLabel>
                <Input
                  ref={password}
                  id="reauth-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  autoFocus
                  required
                  disabled={pending}
                  aria-invalid={!!error}
                  aria-describedby={error ? "reauth-password-error" : undefined}
                />
                {error && (
                  <FieldError id="reauth-password-error">{error}</FieldError>
                )}
              </Field>
              <div aria-live="polite" aria-atomic="true">
                {message && (
                  <ActionFeedback tone="error">{message}</ActionFeedback>
                )}
                {pending && <p role="status">Sedang masuk…</p>}
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button asChild variant="secondary">
                  <a href="/login">Masuk dengan akun lain</a>
                </Button>
                <Button type="submit" disabled={pending}>
                  {pending ? "Sedang masuk…" : "Masuk"}
                </Button>
              </div>
            </FieldGroup>
          </form>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
