import {
  createInvitationApiClient,
  type ApiComponents,
} from "@wedding-invitation/api-client/src/index";
import { errorCode } from "../auth/auth-state";
import { latestCsrf } from "../auth/csrf";
import { recoverCsrf } from "../auth/session-expiry";
import { isUuid } from "./contract";
import {
  MAX_MESSAGE_TEMPLATE_LENGTH,
  TANPA_RSVP_MESSAGE,
} from "./message-template";

export const RECORDED_RSVP_LABEL = "Konfirmasi kehadiran";
export const TANPA_RSVP_LABEL = "Undangan tanpa RSVP";
import {
  isNullableSide,
  isSide,
  sideLabels,
  type InvitationSide,
} from "./side";

type Schemas = ApiComponents["schemas"];
export type MessageTemplate = Schemas["MessageTemplateItemDto"];
export type MessageTemplateLibrary = Schemas["MessageTemplateLibraryDto"];
export type SideDefaults = Schemas["MessageTemplateSideDefaultsDto"];
/** What an OWNER invitation response says about its assignment. */
export type AssignedTemplate = Schemas["InvitationMessageTemplateSummaryDto"];
export type TemplateSide = InvitationSide | null;
/** A filter, export or form choice. */
export type TemplateOption = {
  id: string;
  name: string;
  archived: boolean;
  side: TemplateSide;
};
export const templateOption = ({
  id,
  name,
  archivedAt,
  side,
}: MessageTemplate): TemplateOption => ({
  id,
  name,
  archived: archivedAt !== null,
  side,
});

/** An OWNER read of the choices; "unavailable" must never look like an empty library. */
export type TemplateOptionsRead =
  { kind: "loaded"; templates: TemplateOption[] } | { kind: "unavailable" };
export const templateOptionsRead = (
  status: number,
  data: unknown,
): TemplateOptionsRead =>
  status === 200 && isMessageTemplateLibrary(data)
    ? { kind: "loaded", templates: data.templates.map(templateOption) }
    : { kind: "unavailable" };

export const MAX_MESSAGE_TEMPLATE_NAME_LENGTH = 80;
export const MAX_MESSAGE_TEMPLATES = 200;
export const GENERAL_TEMPLATE_LABEL = "Pesan umum";
export const UNASSIGNED_TEMPLATE_LABEL = "Belum ada template";

export const templateSideLabels = sideLabels;
export const templateSideLabel = (side: TemplateSide) =>
  side ? templateSideLabels[side] : "Semua pihak";

/** The plan's one compatibility rule: a side-less template or invitation fits anything. */
export const compatible = (template: TemplateSide, invitation: TemplateSide) =>
  template === null || invitation === null || template === invitation;

export const assignedTemplateLabel = (assigned: AssignedTemplate | null) =>
  !assigned
    ? GENERAL_TEMPLATE_LABEL
    : assigned.archived
      ? `${assigned.name} (diarsipkan)`
      : assigned.name;

/** Filter and export choices: "Belum ada templat" first, archived names marked. */
export const templateFilterOptions = (
  templates: readonly TemplateOption[],
  selected = "",
): [value: string, label: string][] => [
  ["UNASSIGNED", `${UNASSIGNED_TEMPLATE_LABEL} (pesan umum)`],
  ...(selected &&
  selected !== "UNASSIGNED" &&
  !templates.some(({ id }) => id === selected)
    ? [[selected, "Template tidak tersedia"] as [string, string]]
    : []),
  ...templates.map(
    ({ id, name, archived }) =>
      [id, archived ? `${name} (diarsipkan)` : name] as [string, string],
  ),
];

/** Duplicate pre-fills create with this name; the API trims and enforces 80 characters too. */
export const copyName = (name: string) =>
  `Salinan ${name}`.slice(0, MAX_MESSAGE_TEMPLATE_NAME_LENGTH).trimEnd();

const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const date = (v: unknown) =>
  typeof v === "string" && Number.isFinite(Date.parse(v));

export function isTemplateItem(v: unknown): v is MessageTemplate {
  return (
    object(v) &&
    isUuid(v.id) &&
    typeof v.name === "string" &&
    v.name.length > 0 &&
    isNullableSide(v.side) &&
    typeof v.body === "string" &&
    v.body.length <= MAX_MESSAGE_TEMPLATE_LENGTH &&
    Number.isSafeInteger(v.version) &&
    (v.archivedAt === null || date(v.archivedAt)) &&
    Number.isSafeInteger(v.assignedCount) &&
    (v.assignedCount as number) >= 0 &&
    Array.isArray(v.isDefaultFor) &&
    v.isDefaultFor.every(isSide) &&
    date(v.createdAt) &&
    date(v.updatedAt)
  );
}

export function isMessageTemplateLibrary(
  v: unknown,
): v is MessageTemplateLibrary {
  return (
    object(v) &&
    object(v.general) &&
    typeof v.general.template === "string" &&
    Array.isArray(v.templates) &&
    v.templates.every(isTemplateItem) &&
    isSideDefaults(v.sideDefaults)
  );
}

function isSideDefaults(v: unknown): v is SideDefaults {
  return (
    object(v) &&
    (["GROOM", "BRIDE", "SHARED"] as const).every(
      (side) => v[side] === null || isUuid(v[side]),
    )
  );
}

/** Templates a side default may point at: active and compatible with that side. */
export const sideDefaultOptions = (
  templates: readonly MessageTemplate[],
  side: InvitationSide,
) =>
  templates.filter(
    (template) => !template.archivedAt && compatible(template.side, side),
  );

// ---- Manual sharing ----------------------------------------------------------------------------

export type ShareContext = {
  /** greetingName ?? displayName, exactly what the API fills. */
  name: string;
  side: TemplateSide;
  assigned: AssignedTemplate | null;
  general: string;
  templates: readonly MessageTemplate[];
  /** recordedRsvpTemplate of a family that already answered; it replaces every template choice. */
  recorded?: string | null;
};
/** "" means "as assigned" (or Templat umum when unassigned); the choice is never saved. */
export const AS_ASSIGNED = "";
export const GENERAL_CHOICE = "general";

/** One-time override options: Templat umum and compatible active templates, plus the assignment even when archived. */
export function shareChoices(context: ShareContext) {
  const choices: [value: string, label: string][] = [
    [GENERAL_CHOICE, GENERAL_TEMPLATE_LABEL],
  ];
  for (const template of context.templates)
    if (
      template.id === context.assigned?.id ||
      (!template.archivedAt && compatible(template.side, context.side))
    )
      choices.push([
        template.id,
        template.archivedAt ? `${template.name} (diarsipkan)` : template.name,
      ]);
  return choices;
}

/** The plan's rendering rule: override ?? assigned (even archived) ?? Templat umum. Null when the choice no longer applies. */
export function resolveShare(
  context: ShareContext,
  choice: string,
): { label: string; body: string } | null {
  if (context.recorded)
    return {
      label:
        context.recorded === TANPA_RSVP_MESSAGE
          ? TANPA_RSVP_LABEL
          : RECORDED_RSVP_LABEL,
      body: context.recorded,
    };
  const id = choice === AS_ASSIGNED ? context.assigned?.id : choice;
  if (id === undefined || id === GENERAL_CHOICE)
    return { label: GENERAL_TEMPLATE_LABEL, body: context.general };
  if (!shareChoices(context).some(([value]) => value === id)) return null;
  const template = context.templates.find((t) => t.id === id);
  return template
    ? {
        label: template.archivedAt
          ? `${template.name} (diarsipkan)`
          : template.name,
        body: template.body,
      }
    : null;
}

export type PreparedShare = {
  context: ShareContext;
  link: string;
  version: number;
};

/** Why a prepared message must be checked again, or null when it still matches what the API holds now. */
export function shareChange(
  before: PreparedShare,
  after: PreparedShare,
  choice: string,
) {
  if (before.version !== after.version || before.link !== after.link)
    return "link" as const;
  if (before.context.assigned?.id !== after.context.assigned?.id)
    return "assignment" as const;
  const was = resolveShare(before.context, choice);
  const now = resolveShare(after.context, choice);
  if (!now) return "choice" as const;
  if (before.context.name !== after.context.name || was?.body !== now.body)
    return "content" as const;
  return null;
}

export const shareChangeMessage = {
  link: "Tautan undangan berubah. Periksa pratinjau terbaru sebelum membagikannya.",
  assignment:
    "Template undangan ini baru saja diganti. Periksa pratinjau terbaru sebelum membagikannya.",
  choice:
    "Template yang dipilih tidak lagi tersedia untuk undangan ini. Pesan kembali memakai template undangan.",
  content:
    "Nama undangan atau template pesan berubah. Periksa pratinjau terbaru sebelum membagikannya.",
} as const;

// ---- Client calls -------------------------------------------------------------------------------

export type TemplateConflict =
  | "MESSAGE_TEMPLATE_LIMIT"
  | "MESSAGE_TEMPLATE_NAME_TAKEN"
  | "MESSAGE_TEMPLATE_CHANGED"
  | "MESSAGE_TEMPLATE_ARCHIVED"
  | "MESSAGE_TEMPLATE_SIDE_IN_USE"
  | "MESSAGE_TEMPLATE_INCOMPATIBLE"
  | "MESSAGE_TEMPLATE_LOCK_BUSY"
  | "MESSAGE_TEMPLATE_NOT_ARCHIVED"
  | "MESSAGE_TEMPLATE_IN_USE"
  | "CONFLICT";
export type TemplateMutation<T> =
  | { kind: "saved"; data: T }
  | { kind: "conflict"; code: TemplateConflict }
  | {
      kind:
        | "validation"
        | "not-found"
        | "session-ended"
        | "forbidden"
        | "uncertain"
        /** The CSRF token rotated: nothing was saved; the caller asks for one more save. */
        | "csrf";
    };

const conflicts: readonly string[] = [
  "MESSAGE_TEMPLATE_LIMIT",
  "MESSAGE_TEMPLATE_NAME_TAKEN",
  "MESSAGE_TEMPLATE_CHANGED",
  "MESSAGE_TEMPLATE_ARCHIVED",
  "MESSAGE_TEMPLATE_SIDE_IN_USE",
  "MESSAGE_TEMPLATE_INCOMPATIBLE",
  "MESSAGE_TEMPLATE_LOCK_BUSY",
  "MESSAGE_TEMPLATE_NOT_ARCHIVED",
  "MESSAGE_TEMPLATE_IN_USE",
];

function client() {
  return createInvitationApiClient({
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
  });
}

export type LibraryRead =
  | { kind: "loaded"; data: MessageTemplateLibrary }
  | { kind: "session-ended" | "forbidden" | "unavailable" };

export async function loadMessageTemplates(
  signal?: AbortSignal,
): Promise<LibraryRead> {
  try {
    const { data, response } = await client().GET(
      "/api/admin/message-templates",
      { signal },
    );
    if (response.status === 401) return { kind: "session-ended" };
    if (response.status === 403) return { kind: "forbidden" };
    return response.status === 200 && isMessageTemplateLibrary(data)
      ? { kind: "loaded", data }
      : { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}

async function mutation<T>(
  send: () => Promise<{ data?: unknown; error?: unknown; response: Response }>,
  ok: number,
  guard: (v: unknown) => v is T,
): Promise<TemplateMutation<T>> {
  try {
    const { data, error, response } = await send();
    if (response.status === ok)
      return guard(data) ? { kind: "saved", data } : { kind: "uncertain" };
    const code = errorCode(error);
    if (response.status === 401) return { kind: "session-ended" };
    if (response.status === 403 && code === "CSRF_INVALID") {
      // The session guard adopts the new token only for the same account; never resend on its own.
      recoverCsrf();
      return { kind: "csrf" };
    }
    if (response.status === 403) return { kind: "forbidden" };
    if (response.status === 404) return { kind: "not-found" };
    if (response.status === 409)
      return {
        kind: "conflict",
        code: (conflicts.includes(code ?? "")
          ? code
          : "CONFLICT") as TemplateConflict,
      };
    if (response.status === 400) return { kind: "validation" };
    return { kind: "uncertain" };
  } catch {
    return { kind: "uncertain" };
  }
}

export type TemplateDraft = { name: string; side: TemplateSide; body: string };

export const createMessageTemplate = (body: TemplateDraft, csrfToken: string) =>
  mutation(
    () =>
      client().POST("/api/admin/message-templates", {
        body,
        headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
      }),
    201,
    isTemplateItem,
  );

export const updateMessageTemplate = (
  id: string,
  body: Schemas["UpdateMessageTemplateRequestDto"],
  csrfToken: string,
) =>
  mutation(
    () =>
      client().PATCH("/api/admin/message-templates/{id}", {
        params: { path: { id } },
        body,
        headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
      }),
    200,
    (v): v is Schemas["UpdateMessageTemplateResponseDto"] =>
      isTemplateItem(v) &&
      Array.isArray(
        (v as { clearedDefaultSides?: unknown }).clearedDefaultSides,
      ),
  );

export const setSideDefault = (
  side: InvitationSide,
  messageTemplateId: string | null,
  csrfToken: string,
) =>
  mutation(
    () =>
      client().PUT("/api/admin/message-templates/side-defaults/{side}", {
        params: { path: { side } },
        body: { messageTemplateId },
        headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
      }),
    200,
    isSideDefaults,
  );

export const deleteMessageTemplate = (
  id: string,
  expectedVersion: number,
  csrfToken: string,
) =>
  mutation(
    () =>
      client().DELETE("/api/admin/message-templates/{id}", {
        params: { path: { id } },
        body: { expectedVersion },
        headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
      }),
    204,
    // 204 has no body: the status alone confirms the delete.
    (value): value is undefined => value === undefined,
  );

export const assignMessageTemplate = (
  body: Schemas["AssignMessageTemplateRequestDto"],
  csrfToken: string,
) =>
  mutation(
    () =>
      client().POST("/api/admin/invitations/message-template", {
        body,
        headers: { "X-CSRF-Token": latestCsrf(csrfToken) },
      }),
    200,
    (v): v is Schemas["AssignMessageTemplateResponseDto"] =>
      object(v) && Number.isSafeInteger(v.updatedCount),
  );

// ---- Bulk assignment ---------------------------------------------------------------------------

/** A selected invitation row, as the list renders it. */
export type BulkRow = {
  id: string;
  name: string;
  side: TemplateSide;
  updatedAt: string;
  messageTemplate: AssignedTemplate | null;
};
export type BulkPlan =
  | { kind: "blocked"; reason: string }
  | {
      kind: "ready";
      /** Rows whose assignment changes. */
      affected: number;
      /** Rows that had another template, now replaced (or cleared). */
      replaced: number;
      /** Rows that already have the target, left as they are. */
      unchanged: number;
    };

/** All-or-nothing: a selection the action cannot apply to every row is blocked, never trimmed. */
export function bulkAssignPlan(
  rows: readonly BulkRow[],
  template: TemplateOption | null,
): BulkPlan {
  if (!rows.length)
    return { kind: "blocked", reason: "Pilih setidaknya satu undangan." };
  if (template?.archived)
    return {
      kind: "blocked",
      reason: `${template.name} sudah diarsipkan. Pilih template lain.`,
    };
  const misfit = template
    ? rows.filter((row) => !compatible(template.side, row.side)).length
    : 0;
  if (template && misfit)
    return {
      kind: "blocked",
      reason: `${template.name} khusus pihak ${templateSideLabel(template.side)}, sedangkan ${misfit} undangan terpilih pihak lain. Pilih template lain atau ubah pilihan.`,
    };
  const target = template?.id ?? null;
  const unchanged = rows.filter(
    (row) => (row.messageTemplate?.id ?? null) === target,
  ).length;
  const replaced = rows.filter(
    (row) => row.messageTemplate && row.messageTemplate.id !== target,
  ).length;
  if (unchanged === rows.length)
    return {
      kind: "blocked",
      reason: template
        ? `Semua undangan terpilih sudah memakai ${template.name}.`
        : `Semua undangan terpilih sudah memakai pesan umum.`,
    };
  return {
    kind: "ready",
    affected: rows.length - unchanged,
    replaced,
    unchanged,
  };
}

// ---- Invitation form choice -------------------------------------------------------------------

/**
 * Active templates for the side, plus the current assignment (and the unsaved choice) even when
 * archived or no longer fitting, so the form shows it instead of silently dropping it. "" is Templat umum.
 */
export function formTemplateOptions(
  templates: readonly TemplateOption[],
  side: TemplateSide,
  current: AssignedTemplate | null,
  /** The unsaved choice stays visible while its error explains it. */
  chosen = "",
): [value: string, label: string][] {
  const options = templates
    .filter(
      (t) =>
        (!t.archived && compatible(t.side, side)) ||
        t.id === current?.id ||
        t.id === chosen,
    )
    .map(
      (t) =>
        [t.id, t.archived ? `${t.name} (diarsipkan)` : t.name] as [
          string,
          string,
        ],
    );
  if (current && !options.some(([id]) => id === current.id))
    options.unshift([current.id, assignedTemplateLabel(current)]);
  return options;
}

/** Why the chosen template cannot be saved with this side, or null. */
export function formTemplateProblem(
  templates: readonly TemplateOption[],
  side: TemplateSide,
  chosen: string,
  current: AssignedTemplate | null,
): string | null {
  if (!chosen) return null;
  const template =
    templates.find((t) => t.id === chosen) ??
    (current?.id === chosen ? current : undefined);
  if (!template) return null;
  if (!compatible(template.side, side))
    return `${template.name} khusus pihak ${templateSideLabel(template.side)}. Pilih template lain atau pesan umum.`;
  if (template.archived && chosen !== current?.id)
    return `${template.name} sudah diarsipkan. Pilih template lain.`;
  return null;
}

/**
 * The template part of a create or edit request. `templates` is undefined for managers and null
 * while the list is unavailable: then nothing is sent, so the saved (or server default) choice stays.
 * Sent only when changed, so an untouched form never re-asserts the assignment.
 */
export function formTemplateRequest(
  templates: readonly TemplateOption[] | null | undefined,
  side: TemplateSide,
  chosen: string,
  current: AssignedTemplate | null,
): { problem: string | null; messageTemplateId?: string | null } {
  if (!templates) return { problem: null };
  const problem = formTemplateProblem(templates, side, chosen, current);
  return chosen === (current?.id ?? "")
    ? { problem }
    : { problem, messageTemplateId: chosen || null };
}

/** A manager's side change met the owner's side-specific template, which managers never see. */
export const MANAGER_SIDE_LOCKED =
  "Pihak undangan ini tidak dapat diubah karena pemilik menetapkan pesan khusus pihak untuk undangan ini. Minta pemilik untuk mengubahnya.";

/** Create and edit refusals caused by the chosen template; nothing was saved. */
export const invitationTemplateRefusals: Partial<Record<string, string>> = {
  MESSAGE_TEMPLATE_INCOMPATIBLE:
    "Template pesan tidak cocok dengan pihak undangan. Pilih template lain atau pesan umum, lalu simpan kembali.",
  MESSAGE_TEMPLATE_ARCHIVED:
    "Template pesan yang dipilih baru saja diarsipkan. Pilih template lain, lalu simpan kembali.",
  MESSAGE_TEMPLATE_LOCK_BUSY:
    "Template pesan sedang diubah di tempat lain. Tunggu sebentar, lalu simpan kembali.",
};
