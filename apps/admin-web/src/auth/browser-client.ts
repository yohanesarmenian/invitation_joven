"use client";
import { latestCsrf } from "./csrf";
import {
  createInvitationApiClient,
  type AdminAuthResponse,
  type AdminChangePasswordRequest,
  type AdminLoginRequest,
} from "@wedding-invitation/api-client/src/index";
import {
  errorCode,
  FORBIDDEN,
  loginFailure,
  readAuth,
  SESSION_ENDED,
  type SessionResult,
} from "./auth-state";

// No shared mutable auth state: credentials remain browser-managed HttpOnly cookies.
function client() {
  return createInvitationApiClient({
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
  });
}
export async function signIn(
  body: AdminLoginRequest,
): Promise<
  { ok: true; auth: AdminAuthResponse } | { ok: false; message: string }
> {
  try {
    const { data, error, response } = await client().POST(
      "/api/admin/auth/login",
      { body },
    );
    const auth = response.status === 200 ? readAuth(data) : null;
    if (auth) return { ok: true, auth };
    return {
      ok: false,
      message: loginFailure(response.status, errorCode(error)),
    };
  } catch {
    return { ok: false, message: loginFailure(0) };
  }
}
export async function changeOwnPassword(
  csrfToken: string,
  body: AdminChangePasswordRequest,
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const { error, response } = await client().POST(
      "/api/admin/auth/change-password",
      {
        body,
        headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
      },
    );
    if (response.status === 204) return { ok: true };
    if (response.status === 401 && errorCode(error) === "UNAUTHENTICATED")
      return { ok: false, message: SESSION_ENDED };
    if (response.status === 403)
      return {
        ok: false,
        message:
          errorCode(error) === "CSRF_INVALID"
            ? "Muat ulang halaman sebelum mencoba lagi."
            : FORBIDDEN,
      };
    if (response.status === 400 || response.status === 401)
      return { ok: false, message: "Periksa kedua kata sandi lalu coba lagi." };
    if (response.status === 429)
      return {
        ok: false,
        message: "Terlalu banyak percobaan kata sandi. Coba lagi nanti.",
      };
    return { ok: false, message: "Kata sandi belum dapat diubah. Coba lagi." };
  } catch {
    return { ok: false, message: "Kata sandi belum dapat diubah. Coba lagi." };
  }
}
export async function currentSession(): Promise<SessionResult> {
  try {
    const { data, response } = await client().GET("/api/admin/auth/me");
    if (response.status === 401) return { kind: "unauthenticated" };
    if (response.status === 403) return { kind: "forbidden" };
    const auth = response.status === 200 ? readAuth(data) : null;
    return auth ? { kind: "authenticated", auth } : { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}
export type ActivityResult =
  | { kind: "ok"; auth: AdminAuthResponse }
  | { kind: "unauthenticated" | "csrf" | "forbidden" | "unavailable" };
/** Records genuine user activity; only this request moves the idle deadline. */
export async function recordActivity(
  csrfToken: string,
): Promise<ActivityResult> {
  try {
    const { data, error, response } = await client().POST(
      "/api/admin/auth/activity",
      {
        headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (response.status === 401) return { kind: "unauthenticated" };
    if (response.status === 403)
      return {
        kind: errorCode(error) === "CSRF_INVALID" ? "csrf" : "forbidden",
      };
    const auth = response.status === 200 ? readAuth(data) : null;
    return auth ? { kind: "ok", auth } : { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}
export type LogoutResult =
  | { kind: "signed-out" | "session-ended" }
  | { kind: "retry"; csrfToken: string }
  | { kind: "failure"; message: string; reload?: boolean };
export async function signOut(csrfToken: string): Promise<LogoutResult> {
  try {
    const { error, response } = await client().POST("/api/admin/auth/logout", {
      headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
    });
    if (response.status === 204) return { kind: "signed-out" };
    if (response.status === 401) return { kind: "session-ended" };
    if (response.status === 403 && errorCode(error) === "CSRF_INVALID") {
      // Exactly one fresh read; the next POST must come from another user action.
      const session = await currentSession();
      if (session.kind === "unauthenticated") return { kind: "session-ended" };
      if (session.kind === "authenticated")
        return { kind: "retry", csrfToken: session.auth.csrfToken };
      return {
        kind: "failure",
        message:
          session.kind === "forbidden"
            ? FORBIDDEN
            : "Belum dapat memperbarui halaman. Muat ulang halaman, lalu coba lagi.",
        reload: true,
      };
    }
    return {
      kind: "failure",
      message:
        // Someone who only wants to leave needs a way out, not an access rule.
        response.status === 403
          ? "Belum dapat keluar. Tutup browser ini untuk mengakhiri akses, atau coba lagi."
          : "Keluar belum dapat dipastikan. Pilih Keluar sekali lagi.",
    };
  } catch {
    return {
      kind: "failure",
      message: "Keluar belum dapat dipastikan. Pilih Keluar sekali lagi.",
    };
  }
}
