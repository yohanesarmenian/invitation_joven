// Test-only contract server. Production routes always use the real API boundary.
import type { IncomingMessage, ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import type {
  AdminInvitationDetailResponse,
  AdminInvitationListResponse,
  CreateAdminInvitationRequest,
  ReplaceAdminInvitationEventsRequest,
  UpdateAdminInviteeRequest,
  UpdateAdminInvitationRequest,
} from "@wedding-invitation/api-client/src/index";
import { detail, events, item } from "../tests/invitation-fixtures";
import {
  assignTemplate,
  assignedTemplate,
  generalTemplate,
  setGeneralTemplate,
} from "./mock-message-templates";
import { MOCK_GENERAL_DEADLINE } from "./mock-reports";
import { sentAtFor } from "./mock-distribution";
import { formatRsvpDeadline } from "../src/invitations/message-template";
type Row = AdminInvitationListResponse["items"][number];
type Detail = AdminInvitationDetailResponse["invitation"];
const created = new Map<string, Row[]>();
const details = new Map<string, Detail>();
const publicVersions = new Map<string, number>();
const mockPublicUrl = (email: string, id: string) =>
  `http://localhost:3000/i/mock-${id}-${publicVersions.get(stateKey(email, id)) ?? 1}`;
const stateKey = (email: string, id: string) => `${email}:${id}`;
/** msgtpl-bulk-conflict-*: the first bulk assignment meets someone else clearing the first row's template. */
const bulkConflicts = new Set<string>();
/** Like the API: the invitation's own RSVP deadline, else the general one. */
const effectiveDeadline = (current: Detail) =>
  current.rsvpDeadlineAt ?? MOCK_GENERAL_DEADLINE;
// Reminder eligibility runs on a fixed clock so the seeded deadlines never expire under CI.
const MOCK_NOW = Date.parse("2026-12-09T03:00:00.000Z");
type Reminder = { id: string; sentAt: string };
/** Per login and invitation: history newest first, and replies by operation id. */
const reminders = new Map<
  string,
  { history: Reminder[]; operations: Map<string, Reminder> }
>();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Mirrors reminderMessage in apps/api/src/admin/invitation-reminder.service.ts. */
function reminderMessage(name: string, link: string, deadlineAt: string) {
  return [
    `Halo ${name},`,
    "",
    `Kami belum menerima konfirmasi kehadiran untuk undangan pernikahan kami. Mohon isi konfirmasi kehadiran sebelum ${formatRsvpDeadline(deadlineAt)} melalui tautan berikut:`,
    link,
    "",
    "Terima kasih.",
  ].join("\n");
}

/** Like the API: local 08… becomes 628…, "+" and separators drop; undefined = invalid. */
function normalizePhone(value: string | null | undefined) {
  if (value === undefined || value === null) return value;
  const compact = value.replace(/[\s().-]/g, "");
  if (!compact) return null;
  const digits = compact.startsWith("+")
    ? compact.slice(1)
    : compact.startsWith("0")
      ? `62${compact.slice(1)}`
      : compact;
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : undefined;
}
function phoneRejected(response: ServerResponse) {
  response.statusCode = 400;
  response.end(
    JSON.stringify({
      error: {
        code: "VALIDATION_ERROR",
        message: "Invalid WhatsApp number.",
        details: { field: "recipientPhone" },
      },
    }),
  );
  return true;
}
/**
 * no-rsvp-*: the Ceremony asks for no RSVP. Like the API, an invitation needs one when any of its
 * events does, or when it has no events at all.
 */
function needsRsvp(email: string, eligible: readonly { id: string }[]) {
  return (
    !email.startsWith("no-rsvp") ||
    !eligible.length ||
    eligible.some(({ id }) => id !== events[1]!.id)
  );
}
// no-rsvp-*: Pemberkatan (events[1]) takes no RSVP answer.
function eligibility<T extends { id: string }>(email: string, event: T) {
  return {
    event,
    rsvpRequired: !(email.startsWith("no-rsvp") && event.id === events[1]!.id),
  };
}
function cloneDetail(row: Detail): Detail {
  return JSON.parse(JSON.stringify(row)) as Detail;
}
function rowsFor(email: string) {
  const baseRows = Array.from({ length: 27 }, (_, index) => ({
    ...item,
    id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(index + 1).padStart(12, "0")}`,
    displayName: `Household ${String(index + 1).padStart(2, "0")}`,
    greetingName: `Greeting ${index + 1}`,
    status: index % 2 ? ("ARCHIVED" as const) : ("ACTIVE" as const),
    rsvpStatus: (["PENDING", "ACCEPTED", "DECLINED"] as const)[index % 3]!,
    inviteeCount: index + 1,
    openCount: index % 4 === 3 ? 0 : index + 3,
    eligibleEvents:
      index === 0
        ? [events[0]!, events[1]!]
        : [
            [events[0]!],
            [events[1]!],
            [events[0]!, events[1]!],
            [],
            [...events],
          ][index % 5]!,
  }));
  // A long Indonesian name on page 1 keeps the responsive table honest (it replaces Household 07).
  baseRows[6]!.displayName =
    "Keluarga Besar Bapak Raden Mas Soedarsono Hadiwidjojo";
  // Long-text fixture for the layout sweep: a 60-character household name.
  if (email.startsWith("long-"))
    baseRows[0]!.displayName =
      "Keluarga Besar Bapak Alexander Wijayakusuma Hadiningrat Tama";
  // Bulk template specs need both sides selected: Household 03 and 09 sit on the bride's side.
  if (email.startsWith("msgtpl-bulk"))
    for (const index of [2, 8]) baseRows[index]!.side = "BRIDE";
  const rows = [...(created.get(email) ?? []), ...baseRows];
  for (const row of rows) {
    const key = stateKey(email, row.id);
    if (!details.has(key)) {
      details.set(key, {
        ...cloneDetail(detail.invitation),
        id: row.id,
        displayName: row.displayName,
        greetingName: row.greetingName,
        side: row.side,
        status: row.status,
        openCount: row.openCount,
        lastOpenedAt: row.lastOpenedAt,
        rsvpDeadlineAt: row.rsvpDeadlineAt,
        eligibility: row.eligibleEvents.map((event) =>
          eligibility(email, event),
        ),
        archivedAt: row.archivedAt,
        // A row listed as unanswered has no answer, so sharing it uses the ordinary template.
        ...(row.rsvpStatus === "PENDING" && { rsvp: null }),
      });
      publicVersions.set(key, 1);
    }
  }
  return rows.map((row) => {
    const current = details.get(stateKey(email, row.id))!;
    const eligibleEvents = current.eligibility.map(({ event }) => event);
    return {
      ...row,
      ...(bulkAnswered.has(stateKey(email, row.id)) && {
        rsvpStatus: "ACCEPTED" as const,
      }),
      side: current.side,
      status: current.status,
      updatedAt: current.updatedAt,
      eligibleEvents,
      rsvpRequired: needsRsvp(email, eligibleEvents),
      messageTemplate: assignedTemplate(email, row.id),
      sentAt: sentAtFor(email, row.id),
    };
  });
}
/** Sides of this owner's invitations that use the template, for the mock side-change rule. */
export function assignedSides(email: string, templateId: string) {
  return rowsFor(email)
    .filter((row) => row.messageTemplate?.id === templateId)
    .map((row) => details.get(stateKey(email, row.id))?.side ?? row.side);
}
export function recordInvitationRsvp(
  email: string,
  id: string,
  status: "ACCEPTED" | "DECLINED",
  guestSelfServiceDisabled: boolean,
) {
  rowsFor(email);
  const current = details.get(stateKey(email, id));
  if (!current) return;
  details.set(stateKey(email, id), {
    ...current,
    rsvp: {
      ...(current.rsvp ?? cloneDetail(detail.invitation).rsvp!),
      status,
      version: (current.rsvp?.version ?? 0) + 1,
      guestSelfServiceDisabled,
    },
  });
}
const bulkAnswered = new Set<string>();
/** rsvp-bulk-conflict-*: the first item of the first bulk save meets a guest answering first. */
const bulkConflictSeen = new Set<string>();
function bulkPreview(email: string, invitationId: string) {
  const row = rowsFor(email).find(({ id }) => id === invitationId);
  const current = details.get(stateKey(email, invitationId));
  const skip = (
    reason: "NOT_FOUND" | "ARCHIVED" | "ANSWERED" | "NO_RSVP_SESSION",
  ) => ({
    outcome: "SKIPPED",
    invitationId,
    displayName: current?.displayName ?? null,
    reason,
  });
  if (!row || !current) return skip("NOT_FOUND");
  if (current.status !== "ACTIVE") return skip("ARCHIVED");
  if (row.rsvpStatus !== "PENDING") return skip("ANSWERED");
  const sessions = current.eligibility
    .filter(({ event, rsvpRequired }) => event.isActive && rsvpRequired)
    .map(({ event }) => ({
      eventId: event.id,
      name: event.name,
      startsAt: null,
    }));
  if (sessions.length === 0) return skip("NO_RSVP_SESSION");
  return {
    outcome: "ELIGIBLE",
    invitationId,
    displayName: current.displayName,
    rsvpVersion: current.rsvp?.version ?? null,
    inviteeId: current.invitees[0]?.id ?? null,
    partnerAllowed: current.allowPlusOne,
    childLimit: Math.max(5, current.maxAdditionalChildren),
    prefill: {
      partnerAttending: current.allowPlusOne,
      childrenAttending: current.maxAdditionalChildren,
    },
    sessions,
  };
}
function bulkApply(email: string, invitationId: string, index: number) {
  const preview = bulkPreview(email, invitationId);
  if (preview.outcome === "SKIPPED")
    return {
      invitationId,
      outcome: "SKIPPED",
      code: "reason" in preview ? preview.reason : "NOT_FOUND",
      message: "Private diagnostic",
    };
  if (
    email.startsWith("rsvp-bulk-conflict") &&
    index === 0 &&
    !bulkConflictSeen.has(email)
  ) {
    bulkConflictSeen.add(email);
    return {
      invitationId,
      outcome: "CONFLICT",
      code: "RSVP_VERSION_CONFLICT",
      message: "Private diagnostic",
    };
  }
  bulkAnswered.add(stateKey(email, invitationId));
  recordInvitationRsvp(email, invitationId, "ACCEPTED", true);
  return {
    invitationId,
    outcome: "SAVED",
    rsvpVersion: details.get(stateKey(email, invitationId))!.rsvp!.version,
  };
}
/** The invitation behind a distribution row, read like the API's shared table. */
export function invitationFor(email: string, id: string) {
  rowsFor(email);
  const current = details.get(stateKey(email, id));
  return (
    current && {
      name: current.displayName,
      greetingName: current.greetingName,
      phone: current.recipientPhone ?? null,
      active: current.status === "ACTIVE",
      publicUrl: mockPublicUrl(email, id),
      deadlineAt: effectiveDeadline(current),
    }
  );
}
function syncRow(email: string, next: Detail) {
  const update = (row: Row): Row =>
    row.id === next.id
      ? {
          ...row,
          displayName: next.displayName,
          greetingName: next.greetingName,
          recipientPhone: next.recipientPhone,
          side: next.side,
          status: next.status,
          openCount: next.openCount,
          eligibleEvents: next.eligibility.map(({ event }) => event),
          inviteeCount: next.invitees.length,
          lastOpenedAt: next.lastOpenedAt,
          rsvpDeadlineAt: next.rsvpDeadlineAt,
          updatedAt: next.updatedAt,
          archivedAt: next.archivedAt,
        }
      : row;
  created.set(email, (created.get(email) ?? []).map(update));
}
function inviteeMutation(
  invitationId: string,
  invitee: Detail["invitees"][number],
) {
  return {
    ...invitee,
    invitationId,
    createdAt: invitee.updatedAt,
  };
}
async function readBody<T>(request: IncomingMessage): Promise<T> {
  let raw = "";
  for await (const chunk of request) raw += String(chunk);
  return JSON.parse(raw) as T;
}
function detailForInvitee(email: string, inviteeId: string) {
  const prefix = `${email}:`;
  for (const [key, current] of details) {
    if (!key.startsWith(prefix)) continue;
    const invitee = current.invitees.find((row) => row.id === inviteeId);
    if (invitee) return { current, invitee };
  }
  return null;
}

const MOCK_MESSAGES_XLSX = "mock daftar-undangan workbook";

export async function mockInvitations(
  request: IncomingMessage,
  response: ServerResponse,
  session?: { email: string; csrf: string; roles?: string[] },
): Promise<boolean> {
  const url = new URL(request.url!, "http://localhost");
  if (!(
    [
      "/api/admin/invitations",
      "/api/admin/invitations/rsvp-without-guest",
      "/api/admin/invitations/rsvp-without-guest/preview",
      "/api/admin/events",
      "/api/admin/message-template",
      "/api/admin/invitations/message-template",
      "/api/admin/message-template/export.xlsx",
      "/api/admin/message-template/export/summary",
    ].includes(url.pathname) ||
    /^\/api\/admin\/invitations\/[^/]+(\/(archive|unarchive|public-url|regenerate-token|reminders))?$/.test(
      url.pathname,
    ) ||
    /^\/api\/admin\/invitations\/[^/]+\/(invitees|events)$/.test(
      url.pathname,
    ) ||
    /^\/api\/admin\/invitees\/[^/]+$/.test(url.pathname)
  ))
    return false;
  const fail = (status: number, code: string) => {
    response.statusCode = status;
    response.end(
      JSON.stringify({
        error: { code, message: "Private diagnostic", details: null },
      }),
    );
  };
  if (!session) {
    fail(401, "UNAUTHENTICATED");
    return true;
  }
  const email = session.email;
  if (url.pathname.startsWith("/api/admin/invitations/rsvp-without-guest")) {
    if (request.method !== "POST") {
      fail(405, "METHOD_NOT_ALLOWED");
      return true;
    }
    if (
      request.headers.origin !== "http://localhost:3001" ||
      request.headers["x-csrf-token"] !== session.csrf
    ) {
      fail(403, "CSRF_INVALID");
      return true;
    }
    if (!session.roles?.includes("OWNER")) {
      fail(403, "FORBIDDEN");
      return true;
    }
    const body = await readBody<{
      invitationIds?: string[];
      items?: { invitationId: string }[];
    }>(request);
    response.end(
      JSON.stringify(
        url.pathname.endsWith("/preview")
          ? {
              items: (body.invitationIds ?? []).map((id) =>
                bulkPreview(email, id),
              ),
            }
          : {
              results: (body.items ?? []).map(({ invitationId }, index) =>
                bulkApply(email, invitationId, index),
              ),
            },
      ),
    );
    return true;
  }
  /** Active, still PENDING and before the effective deadline; "reminder-closed" logins never qualify. */
  const remindable = (current: Detail) =>
    current.status === "ACTIVE" &&
    !email.includes("reminder-closed") &&
    rowsFor(email).find((row) => row.id === current.id)?.rsvpStatus ===
      "PENDING" &&
    needsRsvp(
      email,
      current.eligibility.map(({ event }) => event),
    ) &&
    Date.parse(effectiveDeadline(current)) >= MOCK_NOW;
  const reminderLog = (id: string) => {
    const key = stateKey(email, id);
    if (!reminders.has(key))
      reminders.set(key, { history: [], operations: new Map() });
    return reminders.get(key)!;
  };
  if (request.method === "GET") {
    if (session.email.startsWith("list-ended")) {
      fail(401, "UNAUTHENTICATED");
      return true;
    }
    if (session.email.startsWith("list-forbidden")) {
      fail(403, "FORBIDDEN");
      return true;
    }
    if (session.email.startsWith("list-error")) {
      fail(500, "INTERNAL_ERROR");
      return true;
    }
    if (session.email.startsWith("list-malformed")) {
      response.end("{}");
      return true;
    }
    if (session.email.startsWith("list-slow"))
      await new Promise((resolve) => setTimeout(resolve, 1200));
    if (url.pathname === "/api/admin/events") {
      response.end(
        JSON.stringify({
          events: session.email.startsWith("no-events")
            ? []
            : session.email.startsWith("single-inactive")
              ? [{ ...events[0]!, isActive: false }]
              : session.email.startsWith("create-") ||
                  session.email.startsWith("list-slow")
                ? [events[0]!]
                : events,
        }),
      );
      return true;
    }
    if (url.pathname === "/api/admin/message-template/export.xlsx") {
      // The workbook is built and tested in the API; the mock only proves the download wiring.
      response.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      response.setHeader(
        "Content-Disposition",
        'attachment; filename="daftar-undangan.xlsx"',
      );
      // The query rides along so specs can prove the download used the dialog's filters.
      response.end(`${MOCK_MESSAGES_XLSX}${url.search}`);
      return true;
    }
    if (url.pathname === "/api/admin/message-template/export/summary") {
      const side = url.searchParams.get("side");
      const template = url.searchParams.get("messageTemplate");
      response.end(
        JSON.stringify({
          count: rowsFor(session.email).filter(
            (row) =>
              row.status === "ACTIVE" &&
              (!side ||
                (side === "UNASSIGNED"
                  ? row.side === null
                  : row.side === side)) &&
              (!template ||
                (template === "UNASSIGNED"
                  ? row.messageTemplate === null
                  : row.messageTemplate?.id === template)),
          ).length,
        }),
      );
      return true;
    }
    if (url.pathname === "/api/admin/message-template") {
      response.end(
        JSON.stringify({ template: generalTemplate(session.email) }),
      );
      return true;
    }
    if (url.pathname !== "/api/admin/invitations") {
      const parts = url.pathname.split("/");
      const id = parts[4];
      const action = parts[5];
      // A detail read may come first (the dashboard no longer lists invitations), so seed the rows.
      if (id) rowsFor(session.email);
      let current = id ? details.get(stateKey(session.email, id)) : undefined;
      if (!current && id === detail.invitation.id) {
        current = cloneDetail(detail.invitation);
        details.set(stateKey(session.email, id), current);
      }
      if (!current) {
        fail(404, "NOT_FOUND");
        return true;
      }
      if (!action) {
        response.end(
          JSON.stringify({
            invitation: {
              ...current,
              messageTemplate: assignedTemplate(session.email, current.id),
              rsvpRequired: needsRsvp(
                session.email,
                current.eligibility.map(({ event }) => event),
              ),
            },
            publicInvitationOrigin: "http://localhost:3000",
          }),
        );
        return true;
      }
      if (action === "public-url") {
        if (current.status === "ARCHIVED") {
          fail(409, "CONFLICT");
          return true;
        }
        response.end(
          JSON.stringify({
            publicTokenVersion:
              publicVersions.get(stateKey(session.email, current.id)) ?? 1,
            publicUrl: mockPublicUrl(session.email, current.id),
            effectiveRsvpDeadlineAt: effectiveDeadline(current),
          }),
        );
        return true;
      }
      if (action === "reminders") {
        if (!session.roles?.includes("OWNER")) fail(403, "FORBIDDEN");
        else if (!remindable(current)) fail(409, "CONFLICT");
        else {
          const publicUrl = mockPublicUrl(email, current.id);
          response.end(
            JSON.stringify({
              message: reminderMessage(
                current.greetingName ?? current.displayName,
                publicUrl,
                effectiveDeadline(current),
              ),
              publicUrl,
              recipientPhone: current.recipientPhone ?? null,
              history: reminderLog(current.id).history,
            }),
          );
        }
        return true;
      }
    }
    // Unanswered invitations that need no RSVP leave PENDING for NOT_REQUIRED, like the API.
    const rsvpFilter = (row: Row) =>
      row.rsvpStatus === "PENDING" && row.rsvpRequired === false
        ? "NOT_REQUIRED"
        : row.rsvpStatus;
    let rows: Row[] = session.email.startsWith("list-empty")
      ? []
      : rowsFor(session.email);
    const active = rows.filter((row) => row.status === "ACTIVE");
    const overview = {
      households: active.length,
      namedGuests: active.reduce((total, row) => total + row.inviteeCount, 0),
      opened: active.filter((row) => (row.openCount ?? 0) > 0).length,
      unopened: active.filter((row) => row.openCount === 0).length,
      rsvp: {
        pending: active.filter((row) => rsvpFilter(row) === "PENDING").length,
        accepted: active.filter((row) => row.rsvpStatus === "ACCEPTED").length,
        declined: active.filter((row) => row.rsvpStatus === "DECLINED").length,
        notRequired: active.filter((row) => rsvpFilter(row) === "NOT_REQUIRED")
          .length,
      },
      events: session.email.startsWith("list-empty")
        ? []
        : events.map((event) => ({
            ...event,
            eligibleHouseholds: active.filter((row) =>
              row.eligibleEvents.some(({ id }) => id === event.id),
            ).length,
          })),
    };
    const eligibility = url.searchParams.get("eligibility");
    const selectedEvents = [
      url.searchParams.get("eventId"),
      url.searchParams.get("secondEventId"),
    ].filter(Boolean);
    const opening = url.searchParams.get("opening");
    rows = rows.filter((row) => {
      const ids = row.eligibleEvents.map(({ id }) => id);
      if (eligibility === "none" && ids.length) return false;
      if (eligibility === "legacy" && ids.length <= 2) return false;
      if (eligibility === "exact" && selectedEvents.length !== ids.length)
        return false;
      if (selectedEvents.some((id) => !ids.includes(id!))) return false;
      return !opening || (opening === "opened") === (row.openCount ?? 0) > 0;
    });
    const side = url.searchParams.get("side");
    if (side)
      rows = rows.filter((row) =>
        side === "UNASSIGNED" ? row.side === null : row.side === side,
      );
    const messageTemplate = url.searchParams.get("messageTemplate");
    if (messageTemplate)
      rows = rows.filter((row) =>
        messageTemplate === "UNASSIGNED"
          ? row.messageTemplate === null
          : row.messageTemplate?.id === messageTemplate,
      );
    const status = url.searchParams.get("status");
    if (status) rows = rows.filter((row) => row.status === status);
    const rsvpStatus = url.searchParams.get("rsvpStatus");
    if (rsvpStatus) rows = rows.filter((row) => rsvpFilter(row) === rsvpStatus);
    const search = url.searchParams.get("search")?.toLowerCase();
    if (search)
      rows = rows.filter(
        (row) =>
          row.displayName.toLowerCase().includes(search) ||
          row.greetingName?.toLowerCase().includes(search),
      );
    const sort = url.searchParams.get("sortBy"),
      order = url.searchParams.get("sortOrder") === "asc" ? 1 : -1;
    if (sort === "displayName")
      rows.sort((a, b) => order * a.displayName.localeCompare(b.displayName));
    const page = Number(url.searchParams.get("page") ?? 1),
      pageSize = Number(url.searchParams.get("pageSize") ?? 25),
      totalItems = rows.length;
    response.end(
      JSON.stringify({
        items: rows.slice((page - 1) * pageSize, page * pageSize),
        publicInvitationOrigin: "http://localhost:3000",
        overview,
        page: {
          number: page,
          pageSize,
          totalItems,
          totalPages: Math.ceil(totalItems / pageSize),
        },
      }),
    );
    return true;
  }
  if (
    request.method === "PUT" &&
    url.pathname === "/api/admin/message-template"
  ) {
    if (
      request.headers.origin !== "http://localhost:3001" ||
      request.headers["x-csrf-token"] !== session.csrf
    ) {
      fail(403, "CSRF_INVALID");
      return true;
    }
    const { template } = await readBody<{ template?: unknown }>(request);
    if (typeof template !== "string" || !template.trim()) {
      fail(400, "VALIDATION_ERROR");
      return true;
    }
    setGeneralTemplate(session.email, template);
    response.end(JSON.stringify({ template }));
    return true;
  }
  if (
    request.method === "POST" &&
    url.pathname === "/api/admin/invitations/message-template"
  ) {
    if (
      request.headers.origin !== "http://localhost:3001" ||
      request.headers["x-csrf-token"] !== session.csrf
    ) {
      fail(403, "CSRF_INVALID");
      return true;
    }
    const body = await readBody<{
      invitations: { id: string; expectedUpdatedAt: string }[];
      messageTemplateId: string | null;
    }>(request);
    if (!body.invitations?.length || body.invitations.length > 100) {
      fail(400, "VALIDATION_ERROR");
      return true;
    }
    rowsFor(email);
    if (email.startsWith("msgtpl-bulk-conflict") && !bulkConflicts.has(email)) {
      bulkConflicts.add(email);
      const first = details.get(stateKey(email, body.invitations[0]!.id));
      if (first) {
        assignTemplate(email, null, [first]);
        details.set(stateKey(email, first.id), {
          ...first,
          updatedAt: new Date(Date.parse(first.updatedAt) + 1000).toISOString(),
        });
      }
    }
    const targets = body.invitations.map(({ id }) =>
      details.get(stateKey(email, id)),
    );
    if (targets.some((current) => !current)) {
      fail(404, "NOT_FOUND");
      return true;
    }
    if (
      targets.some(
        (current, index) =>
          current!.status === "ARCHIVED" ||
          current!.updatedAt !== body.invitations[index]!.expectedUpdatedAt,
      )
    ) {
      fail(409, "CONFLICT");
      return true;
    }
    const refusal = assignTemplate(
      email,
      body.messageTemplateId,
      targets.map((current) => ({ id: current!.id, side: current!.side })),
    );
    if (refusal) {
      fail(...refusal);
      return true;
    }
    for (const current of targets) {
      const next = {
        ...current!,
        updatedAt: new Date(
          Date.parse(current!.updatedAt) + 1000,
        ).toISOString(),
      };
      details.set(stateKey(email, next.id), next);
      syncRow(email, next);
    }
    response.end(JSON.stringify({ updatedCount: targets.length }));
    return true;
  }
  if (request.method === "POST" && url.pathname === "/api/admin/invitations") {
    if (
      request.headers.origin !== "http://localhost:3001" ||
      request.headers["x-csrf-token"] !== session.csrf
    ) {
      fail(403, "CSRF_INVALID");
      return true;
    }
    const body = await readBody<CreateAdminInvitationRequest>(request);
    if (
      !body.displayName.trim() ||
      !body.eventIds.length ||
      body.invitees.length !== 1
    ) {
      fail(400, "VALIDATION_ERROR");
      return true;
    }
    const recipientPhone = normalizePhone(body.recipientPhone);
    if (recipientPhone === undefined && body.recipientPhone)
      return phoneRejected(response);
    const id = randomUUID();
    const refusal = body.messageTemplateId
      ? assignTemplate(session.email, body.messageTemplateId, [
          { id, side: body.side ?? null },
        ])
      : null;
    if (refusal) {
      fail(...refusal);
      return true;
    }
    const row = {
      ...item,
      id,
      displayName: body.displayName,
      greetingName: body.greetingName,
      side: body.side ?? null,
      inviteeCount: body.invitees.length,
      eligibleEvents: events.filter((event) =>
        body.eventIds.includes(event.id),
      ),
      openCount: 0,
      rsvpStatus: "PENDING" as const,
      lastOpenedAt: null,
      rsvpDeadlineAt: body.rsvpDeadlineAt,
    };
    created.set(session.email, [row, ...(created.get(session.email) ?? [])]);
    details.set(stateKey(session.email, row.id), {
      ...cloneDetail(detail.invitation),
      id: row.id,
      displayName: row.displayName,
      greetingName: row.greetingName,
      side: row.side,
      allowPlusOne: body.allowPlusOne,
      maxAdditionalChildren: body.maxAdditionalChildren,
      rsvpDeadlineAt: body.rsvpDeadlineAt,
      notes: body.notes,
      recipientPhone: recipientPhone ?? null,
      publicTokenVersion: 1,
      openCount: 0,
      firstOpenedAt: null,
      lastOpenedAt: null,
      updatedAt: row.updatedAt,
      archivedAt: null,
      invitees: body.invitees.map((invitee, index) => ({
        id: randomUUID(),
        fullName: invitee.fullName,
        category: "ADULT" as const,
        label: invitee.label ?? null,
        displayOrder: index + 1,
        updatedAt: row.updatedAt,
      })),
      eligibility: body.eventIds.map((eventId) =>
        eligibility(
          session.email,
          events.find((event) => event.id === eventId) ?? events[0]!,
        ),
      ),
      rsvp: null,
      messages: { total: 0, hidden: 0 },
      checkinPasses: [],
    });
    publicVersions.set(stateKey(session.email, row.id), 1);
    await new Promise((resolve) => setTimeout(resolve, 500));
    response.statusCode = 201;
    response.end(
      JSON.stringify({
        invitation: row,
        publicTokenVersion: 1,
        publicUrl: "http://localhost:3000/i/" + "A".repeat(43),
      }),
    );
    return true;
  }
  const parts = url.pathname.split("/");
  if (parts[3] === "invitees") {
    const inviteeId = parts[4];
    const found = inviteeId ? detailForInvitee(session.email, inviteeId) : null;
    if (!found) {
      fail(404, "NOT_FOUND");
      return true;
    }
    if (
      request.headers.origin !== "http://localhost:3001" ||
      request.headers["x-csrf-token"] !== session.csrf
    ) {
      fail(403, "CSRF_INVALID");
      return true;
    }
    if (request.method === "PATCH") {
      const body = await readBody<UpdateAdminInviteeRequest>(request);
      if (body.expectedUpdatedAt !== found.invitee.updatedAt) {
        fail(409, "CONFLICT");
        return true;
      }
      if (body.fullName !== undefined && !body.fullName.trim()) {
        fail(400, "VALIDATION_ERROR");
        return true;
      }
      const updatedAt = new Date(
        Date.parse(found.invitee.updatedAt) + 1000,
      ).toISOString();
      const nextInvitee = {
        ...found.invitee,
        fullName: body.fullName ?? found.invitee.fullName,
        label: body.label === undefined ? found.invitee.label : body.label,
        updatedAt,
      };
      const next: Detail = {
        ...found.current,
        invitees: found.current.invitees.map((invitee) =>
          invitee.id === inviteeId ? nextInvitee : invitee,
        ),
        updatedAt,
      };
      details.set(stateKey(session.email, next.id), next);
      syncRow(session.email, next);
      response.end(JSON.stringify(inviteeMutation(next.id, nextInvitee)));
      return true;
    }
    fail(405, "METHOD_NOT_ALLOWED");
    return true;
  }
  const id = parts[4];
  const action = parts[5];
  const current = id ? details.get(stateKey(session.email, id)) : undefined;
  if (!current) {
    fail(404, "NOT_FOUND");
    return true;
  }
  if (
    request.headers.origin !== "http://localhost:3001" ||
    request.headers["x-csrf-token"] !== session.csrf
  ) {
    fail(403, "CSRF_INVALID");
    return true;
  }
  if (request.method === "PATCH" && !action) {
    const body = await readBody<UpdateAdminInvitationRequest>(request);
    if (current.status === "ARCHIVED") {
      fail(409, "CONFLICT");
      return true;
    }
    if (body.expectedUpdatedAt !== current.updatedAt) {
      fail(409, "CONFLICT");
      return true;
    }
    if (body.displayName !== undefined && !body.displayName.trim()) {
      fail(400, "VALIDATION_ERROR");
      return true;
    }
    const recipientPhone = normalizePhone(body.recipientPhone);
    if (recipientPhone === undefined && body.recipientPhone)
      return phoneRejected(response);
    const updatedAt = new Date(
      Date.parse(current.updatedAt) + 1000,
    ).toISOString();
    const next: Detail = {
      ...current,
      displayName: body.displayName ?? current.displayName,
      greetingName:
        body.greetingName === undefined
          ? current.greetingName
          : body.greetingName,
      allowPlusOne: body.allowPlusOne ?? current.allowPlusOne,
      maxAdditionalChildren:
        body.maxAdditionalChildren ?? current.maxAdditionalChildren,
      rsvpDeadlineAt:
        body.rsvpDeadlineAt === undefined
          ? current.rsvpDeadlineAt
          : body.rsvpDeadlineAt,
      notes: body.notes === undefined ? current.notes : body.notes,
      side: body.side === undefined ? current.side : body.side,
      recipientPhone:
        body.recipientPhone === undefined
          ? current.recipientPhone
          : (recipientPhone ?? null),
      updatedAt,
    };
    const refusal =
      body.messageTemplateId === undefined
        ? null
        : assignTemplate(session.email, body.messageTemplateId, [
            { id: current.id, side: next.side },
          ]);
    if (refusal) {
      fail(...refusal);
      return true;
    }
    details.set(stateKey(session.email, current.id), next);
    syncRow(session.email, next);
    response.end(JSON.stringify({ invitation: next }));
    return true;
  }
  if (request.method === "POST" && action === "archive") {
    const archivedAt = current.archivedAt ?? "2026-10-01T18:00:00.000Z";
    const next: Detail = {
      ...current,
      status: "ARCHIVED",
      archivedAt,
      updatedAt: "2026-10-01T18:00:01.000Z",
    };
    details.set(stateKey(session.email, current.id), next);
    syncRow(session.email, next);
    response.end(
      JSON.stringify({
        invitation: { id: next.id, status: next.status, archivedAt },
      }),
    );
    return true;
  }
  if (request.method === "POST" && action === "unarchive") {
    // Restore is OWNER-only in the API, like the reminders below.
    if (!session.roles?.includes("OWNER")) {
      fail(403, "FORBIDDEN");
      return true;
    }
    const next: Detail = {
      ...current,
      status: "ACTIVE",
      archivedAt: null,
      updatedAt: "2026-10-01T18:00:02.000Z",
    };
    details.set(stateKey(session.email, current.id), next);
    syncRow(session.email, next);
    response.end(
      JSON.stringify({ invitation: { id: next.id, status: next.status } }),
    );
    return true;
  }
  if (request.method === "POST" && action === "reminders") {
    if (!session.roles?.includes("OWNER")) {
      fail(403, "FORBIDDEN");
      return true;
    }
    const body = await readBody<Record<string, unknown>>(request);
    const operationId = body?.operationId;
    if (
      Object.keys(body ?? {}).length !== 1 ||
      typeof operationId !== "string" ||
      !UUID.test(operationId)
    ) {
      fail(400, "VALIDATION_ERROR");
      return true;
    }
    const log = reminderLog(current.id);
    // A retried mark answers with the first record; distribution status is never touched.
    const replay = log.operations.get(operationId.toLowerCase());
    if (replay) {
      response.end(JSON.stringify(replay));
      return true;
    }
    if (!remindable(current)) {
      fail(409, "CONFLICT");
      return true;
    }
    const record = {
      id: operationId.toLowerCase(),
      sentAt: new Date().toISOString(),
    };
    log.operations.set(operationId.toLowerCase(), record);
    log.history.unshift(record);
    response.end(JSON.stringify(record));
    return true;
  }
  if (request.method === "POST" && action === "regenerate-token") {
    if (current.status === "ARCHIVED") {
      fail(409, "CONFLICT");
      return true;
    }
    const body = await readBody<{ expectedTokenVersion: number }>(request);
    const observed =
      publicVersions.get(stateKey(session.email, current.id)) ?? 1;
    if (body.expectedTokenVersion !== observed) {
      fail(409, "CONFLICT");
      return true;
    }
    const next = observed + 1;
    publicVersions.set(stateKey(session.email, current.id), next);
    const nextDetail = { ...current, publicTokenVersion: next };
    details.set(stateKey(session.email, current.id), nextDetail);
    response.end(
      JSON.stringify({
        publicTokenVersion: next,
        publicUrl: `http://localhost:3000/i/mock-${current.id}-${next}`,
      }),
    );
    return true;
  }
  if (request.method === "PUT" && action === "events") {
    const body = await readBody<ReplaceAdminInvitationEventsRequest>(request);
    if (
      !Array.isArray(body.eventIds) ||
      body.eventIds.some(
        (eventId) => !events.some((event) => event.id === eventId),
      )
    ) {
      fail(400, "VALIDATION_ERROR");
      return true;
    }
    if (
      current.eligibility.some(({ event }) => event.id === events[0]!.id) &&
      !body.eventIds.includes(events[0]!.id)
    ) {
      fail(409, "CONFLICT");
      return true;
    }
    const next: Detail = {
      ...current,
      eligibility: body.eventIds.map((eventId) =>
        eligibility(
          session.email,
          events.find((event) => event.id === eventId)!,
        ),
      ),
      updatedAt: new Date(Date.parse(current.updatedAt) + 1000).toISOString(),
    };
    details.set(stateKey(session.email, current.id), next);
    syncRow(session.email, next);
    response.end(JSON.stringify({ eligibility: next.eligibility }));
    return true;
  }
  fail(405, "METHOD_NOT_ALLOWED");
  return true;
}
