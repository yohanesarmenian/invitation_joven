"use client";
import { latestCsrf } from "../auth/csrf";
import {
  createInvitationApiClient,
  type CreateAdminInvitationRequest,
} from "@wedding-invitation/api-client/src/index";
import { currentSession } from "../auth/browser-client";
import { errorCode, errorField, FORBIDDEN } from "../auth/auth-state";
import { safeInvitationUrl } from "./create-workflow";
import { invitationTemplateRefusals } from "./message-templates";

export const UNCERTAIN_CREATE =
  "Hasil pembuatan undangan belum terkonfirmasi. Periksa daftar undangan sebelum membuat lagi karena undangan mungkin sudah tersimpan.";
export type CreateResult =
  | { kind: "created"; invitationId: string; publicUrl: string }
  | { kind: "session-ended" }
  | { kind: "uncertain" }
  | { kind: "rejected"; message: string; field?: string }
  | { kind: "csrf"; csrfToken: string }
  | { kind: "reload"; message: string };
export async function createInvitation(
  body: CreateAdminInvitationRequest,
  csrfToken: string,
): Promise<CreateResult> {
  try {
    const client = createInvitationApiClient({
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
    });
    const { data, error, response } = await client.POST(
      "/api/admin/invitations",
      { body, headers: { "X-CSRF-Token": latestCsrf(csrfToken) } },
    );
    if (response.status === 201) {
      // Keep only the verified acknowledgement in this mounted OWNER form.
      // Never persist the bearer URL or copy it into the admin router.
      return data &&
        typeof data.invitation?.id === "string" &&
        /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(data.invitation.id) &&
        data.publicTokenVersion === 1 &&
        safeInvitationUrl(data.publicUrl)
        ? {
            kind: "created",
            invitationId: data.invitation.id,
            publicUrl: data.publicUrl,
          }
        : { kind: "uncertain" };
    }
    if (response.status === 401) return { kind: "session-ended" };
    const code = errorCode(error);
    if (response.status === 403 && code === "CSRF_INVALID") {
      const session = await currentSession();
      if (session.kind === "unauthenticated") return { kind: "session-ended" };
      if (session.kind === "authenticated")
        return { kind: "csrf", csrfToken: session.auth.csrfToken };
      return {
        kind: "reload",
        message:
          session.kind === "forbidden"
            ? FORBIDDEN
            : "Belum dapat memperbarui halaman. Muat ulang halaman, lalu coba lagi.",
      };
    }
    if (response.status === 403)
      return { kind: "rejected", message: FORBIDDEN };
    if (response.status === 400 && code === "VALIDATION_ERROR")
      return {
        kind: "rejected",
        message:
          "Undangan ditolak. Periksa isian dan acara yang dipilih, lalu kirim kembali.",
        field: errorField(error),
      };
    const refusal = invitationTemplateRefusals[code ?? ""];
    if (response.status === 409 && refusal)
      return { kind: "rejected", message: refusal };
    if (response.status === 409 && code === "CONFLICT")
      return {
        kind: "rejected",
        message:
          "Undangan belum dapat dibuat karena ada data yang bertentangan. Periksa isian dan muat ulang pilihan acara sebelum mengirim kembali.",
      };
    // The backend can commit before response serialization fails. Any unknown
    // outcome, including 5xx, must block another POST from this form.
    return { kind: "uncertain" };
  } catch {
    return { kind: "uncertain" };
  }
}
