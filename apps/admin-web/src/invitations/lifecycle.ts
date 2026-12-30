"use client";
import { latestCsrf } from "../auth/csrf";
import {
  createInvitationApiClient,
  type ApiComponents,
  type AdminInviteeMutationResponse,
  type AdminInvitationDetailResponse,
  type AdminInvitationPublicUrlResponse,
  type ArchiveAdminInvitationResponse,
  type ReplaceAdminInvitationEventsRequest,
  type ReplaceAdminInvitationEventsResponse,
  type UpdateAdminInviteeRequest,
  type UpdateAdminInvitationRequest,
} from "@wedding-invitation/api-client/src/index";
import { currentSession } from "../auth/browser-client";
import { errorCode, errorField, FORBIDDEN } from "../auth/auth-state";
import { invitationTemplateRefusals } from "./message-templates";
import {
  isInvitationDetail,
  isInvitationEventsMutation,
  isInviteeMutation,
  isPublicUrl,
} from "./contract";
import { isMessageTemplate, recordedRsvpMessage } from "./message-template";
import {
  isMessageTemplateLibrary,
  type ShareContext,
} from "./message-templates";
import type {
  ApplyItem,
  ApplyResult,
  Eligible,
  Skipped,
} from "./rsvp-without-guest";

export const UNCERTAIN_REGENERATION =
  "Tautan baru mungkin sudah dibuat. Muat ulang tautan untuk memeriksanya sebelum mencoba lagi.";

type RetrySession =
  | { kind: "csrf"; csrfToken: string; message: string }
  | { kind: "session-ended" }
  | { kind: "rejected"; message: string; reload?: boolean };

export type UpdateInvitationResult =
  | { kind: "updated"; data: AdminInvitationDetailResponse }
  | { kind: "conflict" }
  | { kind: "validation"; field?: string }
  | { kind: "not-found" | "session-ended" | "uncertain" }
  | { kind: "csrf"; csrfToken: string; message: string }
  | { kind: "rejected"; message: string; code?: string; reload?: boolean };

export type ArchiveInvitationResult =
  | { kind: "archived"; data: ArchiveAdminInvitationResponse }
  | { kind: "not-found" | "session-ended" | "conflict" | "uncertain" }
  | { kind: "csrf"; csrfToken: string; message: string }
  | { kind: "rejected"; message: string; reload?: boolean };

export type PublicUrlResult =
  | { kind: "loaded"; data: AdminInvitationPublicUrlResponse }
  | { kind: "not-found" | "archived" | "session-ended" | "unavailable" }
  | { kind: "rejected"; message: string };

export type RegenerateTokenResult =
  | { kind: "regenerated"; data: AdminInvitationPublicUrlResponse }
  | { kind: "conflict" | "not-found" | "session-ended" | "uncertain" }
  | { kind: "csrf"; csrfToken: string; message: string }
  | { kind: "rejected"; message: string; reload?: boolean };

export type InviteeMutationResult =
  | { kind: "updated"; data: AdminInviteeMutationResponse }
  | {
      kind:
        "conflict" | "validation" | "not-found" | "session-ended" | "uncertain";
    }
  | { kind: "csrf"; csrfToken: string; message: string }
  | { kind: "rejected"; message: string; reload?: boolean };

export type ReplaceInvitationEventsResult =
  | { kind: "updated"; data: ReplaceAdminInvitationEventsResponse }
  | {
      kind:
        "conflict" | "validation" | "not-found" | "session-ended" | "uncertain";
    }
  | { kind: "csrf"; csrfToken: string; message: string }
  | { kind: "rejected"; message: string; reload?: boolean };

function client() {
  return createInvitationApiClient({
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
  });
}
const invitationPath = (invitationId: string) =>
  `/api/admin/invitations/${encodeURIComponent(invitationId)}` as "/api/admin/invitations/{invitationId}";
const archivePath = (invitationId: string) =>
  `/api/admin/invitations/${encodeURIComponent(invitationId)}/archive` as "/api/admin/invitations/{invitationId}/archive";
const publicUrlPath = (invitationId: string) =>
  `/api/admin/invitations/${encodeURIComponent(invitationId)}/public-url` as "/api/admin/invitations/{invitationId}/public-url";
const regeneratePath = (invitationId: string) =>
  `/api/admin/invitations/${encodeURIComponent(invitationId)}/regenerate-token` as "/api/admin/invitations/{invitationId}/regenerate-token";
const inviteePath = (inviteeId: string) =>
  `/api/admin/invitees/${encodeURIComponent(inviteeId)}` as "/api/admin/invitees/{inviteeId}";
const invitationEventsPath = (invitationId: string) =>
  `/api/admin/invitations/${encodeURIComponent(invitationId)}/events` as "/api/admin/invitations/{invitationId}/events";

async function csrfRecovery(): Promise<RetrySession> {
  const session = await currentSession();
  if (session.kind === "unauthenticated") return { kind: "session-ended" };
  if (session.kind === "authenticated")
    return {
      kind: "csrf",
      csrfToken: session.auth.csrfToken,
      message:
        "Halaman diperbarui. Tindakan tadi belum dijalankan; periksa data, lalu kirim sekali lagi.",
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

function archiveResponse(v: unknown): v is ArchiveAdminInvitationResponse {
  return (
    typeof v === "object" &&
    v !== null &&
    "invitation" in v &&
    typeof v.invitation === "object" &&
    v.invitation !== null &&
    "id" in v.invitation &&
    typeof v.invitation.id === "string" &&
    "status" in v.invitation &&
    v.invitation.status === "ARCHIVED" &&
    "archivedAt" in v.invitation &&
    typeof v.invitation.archivedAt === "string" &&
    Number.isFinite(Date.parse(v.invitation.archivedAt))
  );
}

export async function updateInvitation(
  invitationId: string,
  body: UpdateAdminInvitationRequest,
  csrfToken: string,
): Promise<UpdateInvitationResult> {
  try {
    const { data, error, response } = await client().PATCH(
      invitationPath(invitationId),
      {
        body,
        headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
      },
    );
    if (response.status === 200)
      return isInvitationDetail(data)
        ? { kind: "updated", data }
        : { kind: "uncertain" };
    if (response.status === 401) return { kind: "session-ended" };
    if (response.status === 403 && errorCode(error) === "CSRF_INVALID")
      return csrfRecovery();
    if (response.status === 403)
      return { kind: "rejected", message: FORBIDDEN };
    if (response.status === 404) return { kind: "not-found" };
    const code = errorCode(error);
    const refusal = invitationTemplateRefusals[code ?? ""];
    if (response.status === 409 && refusal)
      return { kind: "rejected", message: refusal, code };
    if (response.status === 409) return { kind: "conflict" };
    if (response.status === 400 && code === "VALIDATION_ERROR")
      return { kind: "validation", field: errorField(error) };
    return { kind: "uncertain" };
  } catch {
    return { kind: "uncertain" };
  }
}

export async function archiveInvitation(
  invitationId: string,
  csrfToken: string,
): Promise<ArchiveInvitationResult> {
  try {
    const { data, error, response } = await client().POST(
      archivePath(invitationId),
      {
        headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
      },
    );
    if (response.status === 200)
      return archiveResponse(data)
        ? { kind: "archived", data }
        : { kind: "uncertain" };
    if (response.status === 401) return { kind: "session-ended" };
    if (response.status === 403 && errorCode(error) === "CSRF_INVALID")
      return csrfRecovery();
    if (response.status === 403)
      return { kind: "rejected", message: FORBIDDEN };
    if (response.status === 404) return { kind: "not-found" };
    if (response.status === 409) return { kind: "conflict" };
    return { kind: "uncertain" };
  } catch {
    return { kind: "uncertain" };
  }
}

export type RestoreInvitationResult =
  | { kind: "restored" }
  | { kind: "not-found" | "session-ended" | "uncertain" }
  | { kind: "csrf"; csrfToken: string; message: string }
  | { kind: "rejected"; message: string; reload?: boolean };

/** Restores an archived invitation (OWNER only). The API is idempotent. */
export async function restoreInvitation(
  invitationId: string,
  csrfToken: string,
): Promise<RestoreInvitationResult> {
  try {
    const { data, error, response } = await client().POST(
      `/api/admin/invitations/${encodeURIComponent(invitationId)}/unarchive` as "/api/admin/invitations/{invitationId}/unarchive",
      { headers: { "X-CSRF-Token": latestCsrf(csrfToken) } },
    );
    if (response.status === 200)
      return data?.invitation?.status === "ACTIVE"
        ? { kind: "restored" }
        : { kind: "uncertain" };
    if (response.status === 401) return { kind: "session-ended" };
    if (response.status === 403 && errorCode(error) === "CSRF_INVALID")
      return csrfRecovery();
    if (response.status === 403)
      return { kind: "rejected", message: FORBIDDEN };
    if (response.status === 404) return { kind: "not-found" };
    return { kind: "uncertain" };
  } catch {
    return { kind: "uncertain" };
  }
}

const rsvpDeadline = (v: unknown) =>
  v === undefined ||
  v === null ||
  (typeof v === "string" && Number.isFinite(Date.parse(v)));

export async function loadPublicUrl(
  invitationId: string,
  signal?: AbortSignal,
): Promise<PublicUrlResult> {
  try {
    const { data, response } = await client().GET(publicUrlPath(invitationId), {
      signal,
    });
    if (response.status === 200)
      // A garbled deadline must not reach a guest as "tanpa batas waktu".
      return isPublicUrl(data) && rsvpDeadline(data.effectiveRsvpDeadlineAt)
        ? { kind: "loaded", data }
        : { kind: "unavailable" };
    if (response.status === 401) return { kind: "session-ended" };
    if (response.status === 403)
      return { kind: "rejected", message: FORBIDDEN };
    if (response.status === 404) return { kind: "not-found" };
    if (response.status === 409) return { kind: "archived" };
    return { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}

export type MessageContext = ShareContext;

/** The invitation's name, side and assignment plus every template body, read together for one preview. */
export async function loadMessageContext(
  invitationId: string,
  signal: AbortSignal,
): Promise<
  | { kind: "loaded"; data: MessageContext }
  | { kind: "archived" | "session-ended" | "unavailable" }
> {
  try {
    const api = client();
    const [detail, library] = await Promise.all([
      api.GET(invitationPath(invitationId), { signal }),
      api.GET("/api/admin/message-templates", { signal }),
    ]);
    if (detail.response.status === 401 || library.response.status === 401)
      return { kind: "session-ended" };
    if (
      detail.response.status !== 200 ||
      library.response.status !== 200 ||
      !isInvitationDetail(detail.data) ||
      detail.data.invitation.id !== invitationId ||
      // Sharing is OWNER-only, and OWNER responses always carry the assignment.
      detail.data.invitation.messageTemplate === undefined ||
      !isMessageTemplateLibrary(library.data) ||
      !isMessageTemplate(library.data.general)
    )
      return { kind: "unavailable" };
    const { invitation } = detail.data;
    if (invitation.status === "ARCHIVED") return { kind: "archived" };
    const assigned = library.data.templates.find(
      ({ id }) => id === invitation.messageTemplate?.id,
    );
    return {
      kind: "loaded",
      data: {
        name: invitation.greetingName ?? invitation.displayName,
        side: invitation.side ?? null,
        assigned: invitation.messageTemplate ?? null,
        general: library.data.general.template,
        templates: library.data.templates,
        recorded: recordedRsvpMessage(
          invitation.rsvp && {
            status: invitation.rsvp.status,
            guestSelfServiceDisabled: invitation.rsvp.guestSelfServiceDisabled,
            sessions: invitation.rsvp.attendingEvents.map((event) => ({
              ...event,
              count: event.expectedAttendeeCount,
            })),
          },
          assigned && {
            archived: assigned.archivedAt !== null,
            body: assigned.body,
            name: assigned.name,
          },
        ),
      },
    };
  } catch {
    return { kind: "unavailable" };
  }
}

export async function regenerateInvitationToken(
  invitationId: string,
  expectedTokenVersion: number,
  csrfToken: string,
): Promise<RegenerateTokenResult> {
  try {
    const { data, error, response } = await client().POST(
      regeneratePath(invitationId),
      {
        body: { expectedTokenVersion },
        headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
      },
    );
    if (response.status === 200)
      return isPublicUrl(data)
        ? { kind: "regenerated", data }
        : { kind: "uncertain" };
    if (response.status === 401) return { kind: "session-ended" };
    if (response.status === 403 && errorCode(error) === "CSRF_INVALID")
      return csrfRecovery();
    if (response.status === 403)
      return { kind: "rejected", message: FORBIDDEN };
    if (response.status === 404) return { kind: "not-found" };
    if (response.status === 409) return { kind: "conflict" };
    return { kind: "uncertain" };
  } catch {
    return { kind: "uncertain" };
  }
}

export async function updateInvitee(
  inviteeId: string,
  body: UpdateAdminInviteeRequest,
  csrfToken: string,
): Promise<InviteeMutationResult> {
  try {
    const { data, error, response } = await client().PATCH(
      inviteePath(inviteeId),
      {
        body,
        headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
      },
    );
    if (response.status === 200)
      return isInviteeMutation(data)
        ? { kind: "updated", data }
        : { kind: "uncertain" };
    if (response.status === 401) return { kind: "session-ended" };
    if (response.status === 403 && errorCode(error) === "CSRF_INVALID")
      return csrfRecovery();
    if (response.status === 403)
      return { kind: "rejected", message: FORBIDDEN };
    if (response.status === 404) return { kind: "not-found" };
    const refusal = invitationTemplateRefusals[errorCode(error) ?? ""];
    if (response.status === 409 && refusal)
      return { kind: "rejected", message: refusal };
    if (response.status === 409) return { kind: "conflict" };
    if (response.status === 400 && errorCode(error) === "VALIDATION_ERROR")
      return { kind: "validation" };
    return { kind: "uncertain" };
  } catch {
    return { kind: "uncertain" };
  }
}

export async function replaceInvitationEvents(
  invitationId: string,
  body: ReplaceAdminInvitationEventsRequest,
  csrfToken: string,
): Promise<ReplaceInvitationEventsResult> {
  try {
    const { data, error, response } = await client().PUT(
      invitationEventsPath(invitationId),
      {
        body,
        headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
      },
    );
    if (response.status === 200)
      return isInvitationEventsMutation(data)
        ? { kind: "updated", data }
        : { kind: "uncertain" };
    if (response.status === 401) return { kind: "session-ended" };
    if (response.status === 403 && errorCode(error) === "CSRF_INVALID")
      return csrfRecovery();
    if (response.status === 403)
      return { kind: "rejected", message: FORBIDDEN };
    if (response.status === 404) return { kind: "not-found" };
    const refusal = invitationTemplateRefusals[errorCode(error) ?? ""];
    if (response.status === 409 && refusal)
      return { kind: "rejected", message: refusal };
    if (response.status === 409) return { kind: "conflict" };
    if (response.status === 400 && errorCode(error) === "VALIDATION_ERROR")
      return { kind: "validation" };
    return { kind: "uncertain" };
  } catch {
    return { kind: "uncertain" };
  }
}

export async function assignInvitationFields(
  body:
    | ApiComponents["schemas"]["AssignInviterRequestDto"]
    | ApiComponents["schemas"]["AssignSideAndInviterRequestDto"]
    | ApiComponents["schemas"]["AssignSideRequestDto"],
  csrfToken: string,
) {
  try {
    const headers = { "X-CSRF-Token": latestCsrf(csrfToken) };
    const { data, error, response } =
      "side" in body && "inviter" in body
        ? await client().POST("/api/admin/invitations/side-and-inviter", {
            body,
            headers,
          })
        : "side" in body
          ? await client().POST("/api/admin/invitations/side", {
              body,
              headers,
            })
          : await client().POST("/api/admin/invitations/inviter", {
              body,
              headers,
            });
    if (
      response.status === 200 &&
      data &&
      Number.isSafeInteger(data.updatedCount)
    )
      return { kind: "saved", count: data.updatedCount } as const;
    if (response.status === 401) return { kind: "session-ended" } as const;
    if (response.status === 403 && errorCode(error) === "CSRF_INVALID")
      return csrfRecovery();
    if (response.status === 403)
      return { kind: "rejected", message: FORBIDDEN } as const;
    if (response.status === 400)
      return {
        kind: "rejected",
        message:
          "Pilih maksimal 100 undangan aktif dan periksa kembali pilihan pihak dan pengundang.",
      } as const;
    if (
      response.status === 409 &&
      errorCode(error) === "MESSAGE_TEMPLATE_INCOMPATIBLE"
    )
      return {
        kind: "rejected",
        message:
          "Ada template yang tidak cocok dengan pihak ini. Semua undangan tetap sama. Periksa template atau pilih pihak lain.",
      } as const;
    if (response.status === 409 || response.status === 404)
      return { kind: "conflict" } as const;
  } catch {
    // A transport failure does not establish whether the update committed.
  }
  return { kind: "uncertain" } as const;
}

type RsvpWithoutGuestFailure =
  RetrySession | { kind: "rejected"; message: string } | { kind: "uncertain" };

function rsvpWithoutGuestFailure(
  status: number,
  error: unknown,
): Promise<RsvpWithoutGuestFailure> | RsvpWithoutGuestFailure | null {
  if (status === 401) return { kind: "session-ended" };
  if (status === 403 && errorCode(error) === "CSRF_INVALID")
    return csrfRecovery();
  if (status === 403) return { kind: "rejected", message: FORBIDDEN };
  if (status === 400)
    return {
      kind: "rejected",
      message: "Pilih maksimal 100 undangan, lalu coba lagi.",
    };
  return null;
}

export async function previewRsvpWithoutGuest(
  invitationIds: string[],
  csrfToken: string,
): Promise<
  { kind: "loaded"; items: (Eligible | Skipped)[] } | RsvpWithoutGuestFailure
> {
  try {
    const { data, error, response } = await client().POST(
      "/api/admin/invitations/rsvp-without-guest/preview",
      {
        body: { invitationIds },
        headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
      },
    );
    if (response.status === 200 && Array.isArray(data?.items))
      return { kind: "loaded", items: data.items };
    const failure = await rsvpWithoutGuestFailure(response.status, error);
    if (failure) return failure;
  } catch {
    // Fall through: the preview is read-only, so the dialog offers a retry.
  }
  return { kind: "uncertain" };
}

export async function applyRsvpWithoutGuest(
  items: ApplyItem[],
  csrfToken: string,
): Promise<{ kind: "done"; results: ApplyResult[] } | RsvpWithoutGuestFailure> {
  try {
    const { data, error, response } = await client().POST(
      "/api/admin/invitations/rsvp-without-guest",
      {
        body: { items },
        headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
      },
    );
    if (response.status === 200 && Array.isArray(data?.results))
      return { kind: "done", results: data.results };
    const failure = await rsvpWithoutGuestFailure(response.status, error);
    if (failure) return failure;
  } catch {
    // A transport failure does not establish which items committed.
  }
  return { kind: "uncertain" };
}
