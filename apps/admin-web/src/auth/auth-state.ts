import type {
  AdminAuthResponse,
  AdminLoginRequest,
} from "@wedding-invitation/api-client/src/index";
import { isAdminRole } from "./roles";

export const SESSION_ENDED = "Anda perlu masuk lagi.";
export const SESSION_ENDED_PATH = "/login?session=ended";
/** A same-origin path to return to after sign-in, or undefined for anything else. */
export function returnPath(value: unknown): string | undefined {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  )
    return undefined;
  const base = "http://admin.invalid";
  const url = new URL(value, base);
  if (url.origin !== base || url.pathname.startsWith("/login"))
    return undefined;
  return url.pathname + url.search;
}
export const AUTH_UNAVAILABLE = "Belum dapat memeriksa akun Anda. Coba lagi.";
export const SESSION_EXPIRED =
  "Sesi Anda telah berakhir. Masuk kembali untuk melanjutkan pekerjaan.";
/** A save was refused because the session ended; the draft is still on the page. */
export const SAVE_AFTER_SIGN_IN =
  "Perubahan belum tersimpan karena Anda perlu masuk lagi. Masuk kembali, lalu simpan lagi.";
/** A stale CSRF token was refused; nothing was saved and the page has the new token. */
export const SAVE_AGAIN = "Halaman diperbarui. Simpan sekali lagi.";
export const CONNECTION_LOST = "Koneksi internet terputus.";
export const UNSAVED_KEPT = "Perubahan Anda belum tersimpan.";
export const FORBIDDEN =
  "Anda tidak memiliki akses untuk melakukan tindakan ini.";
export type SessionResult =
  | { kind: "authenticated"; auth: AdminAuthResponse }
  | { kind: "unauthenticated" | "forbidden" | "unavailable" };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
// Pick only the generated safe contract, never pass arbitrary upstream fields to React.
export function readAuth(value: unknown): AdminAuthResponse | null {
  if (
    !record(value) ||
    !record(value.user) ||
    !record(value.session) ||
    typeof value.user.id !== "string" ||
    typeof value.user.email !== "string" ||
    !isAdminRole(value.user.role) ||
    !Array.isArray(value.user.roles) ||
    value.user.roles.length === 0 ||
    !value.user.roles.every(isAdminRole) ||
    typeof value.user.isPrimaryOwner !== "boolean" ||
    typeof value.user.mustChangePassword !== "boolean" ||
    typeof value.session.expiresAt !== "string" ||
    typeof value.session.idleExpiresAt !== "string" ||
    typeof value.csrfToken !== "string"
  )
    return null;
  return {
    user: {
      id: value.user.id,
      email: value.user.email,
      mustChangePassword: value.user.mustChangePassword,
      role: value.user.role,
      roles: [...value.user.roles],
      isPrimaryOwner: value.user.isPrimaryOwner,
    },
    session: {
      expiresAt: value.session.expiresAt,
      idleExpiresAt: value.session.idleExpiresAt,
    },
    csrfToken: value.csrfToken,
  };
}
export function errorCode(value: unknown): string | undefined {
  return record(value) &&
    record(value.error) &&
    typeof value.error.code === "string"
    ? value.error.code
    : undefined;
}
/** The request field a VALIDATION_ERROR names, when the API names one. */
export function errorField(value: unknown): string | undefined {
  return record(value) &&
    record(value.error) &&
    record(value.error.details) &&
    typeof value.error.details.field === "string"
    ? value.error.details.field
    : undefined;
}
export function validateLogin(
  email: string,
  password: string,
): {
  fields: Partial<Record<"email" | "password", string>>;
  body: AdminLoginRequest;
} {
  const normalized = email.trim().toLowerCase();
  const fields: Partial<Record<"email" | "password", string>> = {};
  if (!normalized) fields.email = "Masukkan alamat email Anda.";
  else if (
    [...normalized].length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)
  )
    fields.email = "Masukkan email dengan format nama@domain.com.";
  if (!password) fields.password = "Masukkan kata sandi Anda.";
  // Sign-in names the problem; the 15–128 creation rule belongs to the password form.
  else if ([...password].length < 15)
    fields.password =
      "Kata sandi terlalu pendek. Periksa lagi kata sandi Anda.";
  else if ([...password].length > 128)
    fields.password =
      "Kata sandi terlalu panjang. Periksa lagi kata sandi Anda.";
  return { fields, body: { email: normalized, password } };
}
export function loginFailure(status: number, code?: string): string {
  if (status === 401 && code === "INVALID_CREDENTIALS")
    return "Email atau kata sandi salah.";
  if (status === 429 && code === "TOO_MANY_LOGIN_ATTEMPTS")
    return "Terlalu banyak percobaan masuk. Coba lagi nanti.";
  if (status === 400 && code === "VALIDATION_ERROR")
    return "Periksa email dan kata sandi, lalu coba lagi.";
  if (status === 403) return FORBIDDEN;
  return "Belum dapat masuk. Coba lagi.";
}
