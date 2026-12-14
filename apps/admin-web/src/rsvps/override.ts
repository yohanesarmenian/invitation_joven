"use client";
import { latestCsrf } from "../auth/csrf";
import {
  createInvitationApiClient,
  type AdminRsvpDetailResponse,
  type OverrideAdminRsvpRequest,
} from "@wedding-invitation/api-client/src/index";
import { currentSession } from "../auth/browser-client";
import { errorCode, FORBIDDEN } from "../auth/auth-state";
import { isRsvpDetail } from "./contract";

export const UNCERTAIN_RSVP_OVERRIDE =
  "Perubahan RSVP belum terkonfirmasi. Muat ulang detail RSVP sebelum memutuskan untuk mengubahnya lagi.";

export type OverrideRsvpResult =
  | { kind: "overridden"; data: AdminRsvpDetailResponse }
  | {
      kind:
        "conflict" | "validation" | "not-found" | "session-ended" | "uncertain";
    }
  | { kind: "csrf"; csrfToken: string; message: string }
  | { kind: "rejected"; message: string; reload?: boolean };
type RetrySession =
  | { kind: "csrf"; csrfToken: string; message: string }
  | { kind: "session-ended" }
  | { kind: "rejected"; message: string; reload?: boolean };

function client() {
  return createInvitationApiClient({
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
  });
}

const overridePath = (invitationId: string) =>
  `/api/admin/invitations/${encodeURIComponent(invitationId)}/rsvp` as "/api/admin/invitations/{invitationId}/rsvp";

async function csrfRecovery(): Promise<RetrySession> {
  const session = await currentSession();
  if (session.kind === "unauthenticated") return { kind: "session-ended" };
  if (session.kind === "authenticated")
    return {
      kind: "csrf",
      csrfToken: session.auth.csrfToken,
      message:
        "Halaman diperbarui. Perubahan RSVP belum disimpan; periksa formulir, lalu kirim sekali lagi.",
    };
  return {
    kind: "rejected",
    message:
      session.kind === "forbidden"
        ? FORBIDDEN
        : "Belum dapat memperbarui halaman. Muat ulang halaman, lalu coba lagi.",
    reload: true,
  };
}

export async function overrideRsvp(
  invitationId: string,
  body: OverrideAdminRsvpRequest,
  csrfToken: string,
): Promise<OverrideRsvpResult> {
  try {
    const { data, error, response } = await client().PUT(
      overridePath(invitationId),
      {
        body,
        headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
      },
    );
    if (response.status === 200)
      return isRsvpDetail(data)
        ? { kind: "overridden", data }
        : { kind: "uncertain" };
    if (response.status === 401) return { kind: "session-ended" };
    if (response.status === 403 && errorCode(error) === "CSRF_INVALID")
      return csrfRecovery();
    if (response.status === 403)
      return { kind: "rejected", message: FORBIDDEN };
    if (response.status === 404) return { kind: "not-found" };
    if (response.status === 409) return { kind: "conflict" };
    if (response.status === 400 && errorCode(error) === "VALIDATION_ERROR")
      return { kind: "validation" };
    return { kind: "uncertain" };
  } catch {
    return { kind: "uncertain" };
  }
}
