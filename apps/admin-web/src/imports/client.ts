"use client";
import { latestCsrf } from "../auth/csrf";
import {
  createInvitationApiClient,
  type ValidateGuestImportRequest,
  type GuestImportValidateResponse,
  type GuestImportCommitRequest,
  type GuestImportCommitResponse,
} from "@wedding-invitation/api-client/src/index";
import { currentSession } from "../auth/browser-client";
import { errorCode, FORBIDDEN } from "../auth/auth-state";
import { isPreview, isReceipt } from "./contract";
import type { InvitationSide } from "../invitations/side";

/** Import-level choices sent with the file; each applies only where the row leaves it empty. */
export type ImportOptions = {
  defaultSide: InvitationSide | "";
  defaultMessageTemplateId: string;
  /** Templat Pesan name as typed in the file → template id, or null for Templat umum. */
  mappings: Record<string, string | null>;
};
export const noImportOptions: ImportOptions = {
  defaultSide: "",
  defaultMessageTemplateId: "",
  mappings: {},
};

/**
 * Multipart fields besides the file. Empty choices are left out, and template fields are never
 * sent for a manager: the API refuses them outright.
 */
export function importOptionFields(
  options: ImportOptions,
  owner: boolean,
): [name: string, value: string][] {
  const fields: [string, string][] = [];
  if (options.defaultSide) fields.push(["defaultSide", options.defaultSide]);
  if (!owner) return fields;
  if (options.defaultMessageTemplateId)
    fields.push(["defaultMessageTemplateId", options.defaultMessageTemplateId]);
  if (Object.keys(options.mappings).length)
    fields.push(["messageTemplateMappings", JSON.stringify(options.mappings)]);
  return fields;
}

export type ImportRejection =
  | { kind: "rejected"; message: string; newPreview?: boolean }
  | { kind: "csrf"; csrfToken: string; message: string }
  | { kind: "session-ended" };
export type ValidateResult =
  { kind: "preview"; preview: GuestImportValidateResponse } | ImportRejection;
export type CommitResult =
  | { kind: "success"; receipt: GuestImportCommitResponse }
  | { kind: "uncertain" }
  | ImportRejection;
function client() {
  return createInvitationApiClient({
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
  });
}
async function rejection(
  status: number,
  error: unknown,
): Promise<ImportRejection | null> {
  const code = errorCode(error);
  if (status === 401) return { kind: "session-ended" };
  if (status === 403 && code === "CSRF_INVALID") {
    const session = await currentSession();
    if (session.kind === "unauthenticated") return { kind: "session-ended" };
    if (session.kind === "authenticated")
      return {
        kind: "csrf",
        csrfToken: session.auth.csrfToken,
        message:
          "Halaman diperbarui. Unggahan atau impor belum dijalankan; jalankan sekali lagi jika sudah siap.",
      };
    return {
      kind: "rejected",
      message:
        session.kind === "forbidden"
          ? FORBIDDEN
          : "Belum dapat memperbarui halaman. Coba lagi saat koneksi tersedia.",
    };
  }
  if (status === 403) return { kind: "rejected", message: FORBIDDEN };
  if (status === 400 && code === "IMPORT_WORKBOOK_INVALID") {
    const envelope = error as { error?: { message?: unknown } };
    if (typeof envelope.error?.message === "string") {
      return { kind: "rejected", message: envelope.error.message };
    }
  }
  if (status === 400 && code === "VALIDATION_ERROR")
    return {
      kind: "rejected",
      message:
        "Validasi ditolak. Periksa format berkas dan pilihan baris sebelum mencoba lagi.",
    };
  if (status === 404)
    return {
      kind: "rejected",
      message:
        "Templat yang dipilih untuk impor tidak ditemukan. Muat ulang halaman lalu pilih templat lagi.",
    };
  if (status === 409 && code === "MESSAGE_TEMPLATE_ARCHIVED")
    return {
      kind: "rejected",
      message:
        "Templat bawaan yang dipilih sudah diarsipkan. Pilih templat lain lalu periksa ulang.",
    };
  if (status === 409) {
    const messages: Record<string, string> = {
      IMPORT_PREVIEW_STALE:
        "Pratinjau sudah tidak sesuai dengan data terbaru. Periksa kembali berkas dan pratinjau baru.",
      IMPORT_PREVIEW_EXPIRED:
        "Pratinjau sudah kedaluwarsa. Periksa kembali berkas.",
      IMPORT_PREVIEW_ALREADY_COMMITTED:
        "Pratinjau ini sudah diimpor dengan pilihan berbeda. Periksa daftar undangan untuk memastikan hasilnya sebelum memulai impor lain.",
    };
    if (code && messages[code])
      return { kind: "rejected", message: messages[code], newPreview: true };
  }
  return null;
}
export async function downloadGuestWorkbook(
  simple = false,
): Promise<{ kind: "workbook"; blob: Blob } | ImportRejection> {
  try {
    const { response, data, error } = await client().GET(
      "/api/admin/imports/guest/template",
      {
        params: { query: simple ? { layout: "simple" } : {} },
        parseAs: "blob",
        signal: AbortSignal.timeout(30_000),
      },
    );
    if (
      response.status === 200 &&
      data?.type ===
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    ) {
      return { kind: "workbook", blob: data };
    }
    const failure = await rejection(response.status, error);
    if (failure) return failure;
  } catch {
    // Use the same concrete retry instruction for transport and invalid downloads.
  }
  return {
    kind: "rejected",
    message:
      "Templat Excel belum dapat diunduh. Coba lagi atau periksa menu Acara.",
  };
}
export async function validateImport(
  file: File,
  csrfToken: string,
  fields: [name: string, value: string][] = [],
): Promise<ValidateResult> {
  try {
    const formData = new FormData();
    formData.append("file", file);
    for (const [name, value] of fields) formData.append(name, value);
    // OpenAPI represents binary as string. This operation-local serializer is
    // the narrow bridge: only native FormData reaches fetch, never this descriptor.
    const descriptor: ValidateGuestImportRequest = { file: file.name };
    const { data, error, response } = await client().POST(
      "/api/admin/imports/guest/validate",
      {
        body: descriptor,
        bodySerializer: () => formData,
        headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
        signal: AbortSignal.timeout(60_000),
      },
    );
    if (response.status === 201 && isPreview(data))
      return { kind: "preview", preview: data };
    return (
      (await rejection(response.status, error)) ?? {
        kind: "rejected",
        message:
          "Pratinjau belum dapat dimuat. Periksa berkas lalu ulangi pemeriksaan.",
      }
    );
  } catch {
    return {
      kind: "rejected",
      message:
        "Pratinjau belum terkonfirmasi. Pemeriksaan berkas tidak membuat undangan. Periksa berkas kembali.",
    };
  }
}
export async function commitImport(
  body: GuestImportCommitRequest,
  csrfToken: string,
): Promise<CommitResult> {
  try {
    const { data, error, response } = await client().POST(
      "/api/admin/imports/guest/commit",
      {
        body,
        headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
        signal: AbortSignal.timeout(60_000),
      },
    );
    if (response.status === 200 && isReceipt(data))
      return { kind: "success", receipt: data };
    return (await rejection(response.status, error)) ?? { kind: "uncertain" };
  } catch {
    return { kind: "uncertain" };
  }
}
