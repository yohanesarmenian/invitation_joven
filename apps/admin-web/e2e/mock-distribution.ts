import type { IncomingMessage, ServerResponse } from "node:http";
import type { ApiComponents } from "@wedding-invitation/api-client/src/index";
import { invitationFor } from "./mock-invitations";
import { MOCK_GENERAL_DEADLINE } from "./mock-reports";
import { fillMessageTemplate } from "../src/invitations/message-template";

type Schemas = ApiComponents["schemas"];
type Status = Schemas["DistributionStateDto"]["status"];
type Role = Schemas["AdminAuthUserDto"]["roles"][number];
type Row = {
  id: string;
  name: string;
  greetingName: string | null;
  phone: string | null;
  template: { id: string; name: string } | null;
  assigneeId: string | null;
  status: Status;
  version: number;
  openedAt: string | null;
  sentAt: string | null;
  sentByEmail: string | null;
  /** Bumped by test hooks that change the card under the sender. */
  edits: number;
  /** Rows backed by a mock invitation use its link. */
  url?: string;
  /** Effective RSVP deadline; unset follows the general one. */
  deadlineAt?: string | null;
};
type World = {
  rows: Row[];
  operations: Map<string, Schemas["DistributionStateDto"]>;
  /** Hook counters, so each scripted failure fires once. */
  fired: Set<string>;
};

const OTHER_SENDER = {
  id: "33333333-3333-4333-8333-000000000001",
  email: "pengirim-dua@example.com",
  roles: ["INVITATION_SENDER"] as Role[],
};
const MANAGER_SENDER = {
  id: "00000000-0000-4000-8000-000000000007",
  email: "manager-sender@example.com",
  roles: ["INVITATION_MANAGER", "INVITATION_SENDER"] as Role[],
};
// Lost the sender role after being assigned: shown, but no longer assignable.
const FORMER = {
  id: "33333333-3333-4333-8333-000000000002",
  email: "mantan-pengirim@example.com",
};
const TEMPLATE = {
  id: "44444444-4444-4444-8444-000000000001",
  name: "Keluarga mempelai pria",
};
const id = (n: number) =>
  `bbbbbbbb-bbbb-4bbb-8bbb-${String(n).padStart(12, "0")}`;

// Per login, so one spec's sends never show up in another spec's queue.
const worlds = new Map<string, World>();

/** The list's `sentAt`, read like the API's join on invitation_distributions. */
export function sentAtFor(email: string, invitationId: string) {
  const row = worlds.get(email)?.rows.find((r) => r.id === invitationId);
  return row?.status === "SENT" ? row.sentAt : null;
}

function seed(viewerId: string, email: string): World {
  const row = (
    n: number,
    name: string,
    phone: string | null,
    assigneeId: string | null,
    extra: Partial<Row> = {},
  ): Row => ({
    id: id(n),
    name,
    greetingName: null,
    phone,
    template: null,
    assigneeId,
    status: "PENDING",
    version: assigneeId ? 1 : 0,
    openedAt: null,
    sentAt: null,
    sentByEmail: null,
    edits: 0,
    ...extra,
  });
  return {
    rows: [
      row(1, "Keluarga Andi Wijaya", "6281234567890", viewerId, {
        greetingName: "Bapak Andi & Keluarga",
        template: TEMPLATE,
        deadlineAt: "2027-01-09T07:00:00.000Z",
      }),
      row(2, "Budi dan Sari", null, viewerId),
      row(3, "Citra Lestari", "6587654321", viewerId),
      row(4, "Dewi Anggraini", "6281111111111", viewerId, {
        status: "SENT",
        version: 3,
        sentAt: "2026-12-14T03:15:00.000Z",
        sentByEmail: "pemilik@example.com",
      }),
      row(5, "Eko Prasetyo", "6282222222222", viewerId, {
        status: "SKIPPED",
        version: 2,
      }),
      row(6, "Fajar Nugroho", "6283333333333", OTHER_SENDER.id),
      row(7, "Gita Permata", null, null),
      row(8, "Hadi Santoso", "6284444444444", FORMER.id),
      // return-*: enough matching rows for a second list page (the page size is fixed at 100).
      ...(email.startsWith("return-")
        ? Array.from({ length: 105 }, (_, index) =>
            // The first page-2 row is mock invitation Household 01 (as the item join would set it), so its detail loads.
            index === 100
              ? row(101 + index, "Household 01", null, viewerId, {
                  id: "aaaaaaaa-aaaa-4aaa-8aaa-000000000001",
                })
              : row(
                  101 + index,
                  `Household Antre ${String(index + 1).padStart(3, "0")}`,
                  `62811000${String(index + 1).padStart(5, "0")}`,
                  viewerId,
                ),
          )
        : []),
    ],
    operations: new Map(),
    fired: new Set(),
  };
}

const publicUrl = (row: Row) =>
  row.url ??
  `https://undangan.example.test/i/${row.id.slice(-4)}v${row.edits + 1}`;
const effectiveDeadline = (row: Row) =>
  row.deadlineAt === undefined ? MOCK_GENERAL_DEADLINE : row.deadlineAt;
/** Filled like the API; "nolink" logins get a template without [LINK UNDANGAN]. */
function message(row: Row, email: string) {
  const template = email.includes("nolink")
    ? "Halo [Nama], sampai jumpa di hari bahagia kami."
    : row.template
      ? "Kepada [Nama],\n\nDengan hormat kami mengundang Anda. Detail & RSVP: [LINK UNDANGAN]\nMohon konfirmasi sebelum [BATAS RSVP].\n\nTerima kasih."
      : "Halo [Nama], kami mengundang Anda ke pernikahan kami. Buka undangan: [LINK UNDANGAN]";
  return fillMessageTemplate(template, {
    name: row.greetingName ?? row.name,
    link: publicUrl(row),
    deadlineAt: effectiveDeadline(row),
  });
}

export async function mockDistribution(
  request: IncomingMessage,
  response: ServerResponse,
  session:
    { id: string; email: string; csrf: string; roles: Role[] } | undefined,
) {
  const url = new URL(request.url ?? "/", "http://localhost");
  if (!url.pathname.startsWith("/api/admin/distribution")) return false;
  const fail = (
    status: number,
    code: string,
    details: Record<string, unknown> | null = null,
  ) => {
    response.statusCode = status;
    response.end(
      JSON.stringify({ error: { code, message: "Mock refusal", details } }),
    );
    return true;
  };
  const send = (body: unknown) => {
    response.end(JSON.stringify(body));
    return true;
  };
  if (!session) return fail(401, "UNAUTHENTICATED");
  const owner = session.roles.includes("OWNER");
  const sender = session.roles.includes("INVITATION_SENDER");
  if (!owner && !sender) return fail(403, "FORBIDDEN");
  const world =
    worlds.get(session.email) ??
    worlds
      .set(session.email, seed(session.id, session.email))
      .get(session.email)!;
  const hook = (name: string) =>
    session.email.includes(name) && !world.fired.has(name)
      ? (world.fired.add(name), true)
      : false;
  const writes = () =>
    request.headers.origin === "http://localhost:3001" &&
    request.headers["x-csrf-token"] === session.csrf;
  const readBody = async <T>() => {
    let raw = "";
    for await (const chunk of request) raw += String(chunk);
    return JSON.parse(raw) as T;
  };
  const assignee = (assigneeId: string | null) => {
    if (!assigneeId) return null;
    if (assigneeId === session.id)
      return { id: session.id, email: session.email, eligible: true };
    if (assigneeId === FORMER.id) return { ...FORMER, eligible: false };
    const known = [OTHER_SENDER, MANAGER_SENDER].find(
      (s) => s.id === assigneeId,
    );
    return known
      ? { id: known.id, email: known.email, eligible: true }
      : { id: assigneeId, email: "unknown@example.com", eligible: false };
  };
  const state = (row: Row): Schemas["DistributionStateDto"] => ({
    invitationId: row.id,
    version: row.version,
    status: row.status,
    needsCheck: row.status === "PENDING" && row.openedAt !== null,
    opened: row.openedAt ? { at: row.openedAt, byEmail: session.email } : null,
    sent:
      row.status === "SENT" && row.sentAt
        ? {
            at: row.sentAt,
            byEmail: row.sentByEmail ?? session.email,
            linkVersion: 1,
          }
        : null,
    recipientName: row.greetingName ?? row.name,
    messageTemplate: row.template,
    linkVersion: 1,
  });
  const mine = (row: Row) => row.assigneeId === session.id;
  const path = url.pathname.slice("/api/admin/distribution".length);

  if (request.method === "GET" && path === "/queue") {
    if (session.email.includes("queue-unavailable"))
      return fail(500, "INTERNAL_ERROR");
    const rows = world.rows.filter(mine);
    const pending = rows
      .filter((row) => row.status === "PENDING")
      .sort(
        (a, b) =>
          Number(b.openedAt !== null) - Number(a.openedAt !== null) ||
          a.name.localeCompare(b.name),
      );
    return send({
      items: pending.map((row) => ({
        invitationId: row.id,
        name: row.name,
        hasPhone: row.phone !== null,
        needsCheck: row.openedAt !== null,
        version: row.version,
      })),
      skipped: rows
        .filter((row) => row.status === "SKIPPED")
        .map((row) => ({
          invitationId: row.id,
          name: row.name,
          version: row.version,
        })),
      counts: {
        pending: pending.length,
        sent: rows.filter((row) => row.status === "SENT").length,
        skipped: rows.filter((row) => row.status === "SKIPPED").length,
      },
    });
  }

  const item = /^\/([0-9a-f-]{36})\/(prepared|opened|status)$/.exec(path);
  if (item) {
    // A list or detail invitation: its row joins this world (and its counts) on the first write.
    const itemId = item[1]!;
    const linked = invitationFor(session.email, itemId);
    const row =
      world.rows.find((r) => r.id === itemId) ??
      (linked && {
        id: itemId,
        name: linked.name,
        greetingName: null,
        phone: null,
        template: null,
        // Non-owners are assigned Household 01 only, so 03 stays share-only.
        assigneeId:
          owner || !itemId.endsWith("000000000001") ? null : session.id,
        status: "PENDING" as Status,
        version: 0,
        openedAt: null,
        sentAt: null,
        sentByEmail: null,
        edits: 0,
      });
    if (!row || (!owner && !mine(row))) return fail(404, "NOT_FOUND");
    if (linked) {
      if (!linked.active) return fail(409, "CONFLICT");
      Object.assign(row, {
        name: linked.name,
        greetingName: linked.greetingName,
        phone: linked.phone,
        url: linked.publicUrl,
        deadlineAt: linked.deadlineAt,
      });
      if (request.method !== "GET" && !world.rows.includes(row))
        world.rows.push(row);
    }
    if (item[2] === "prepared" && request.method === "GET") {
      // The owner (or a manager) edits the number while the card is open: the re-read before opening sees it.
      const shown = `queue-changed:${row.id}`;
      if (
        mine(row) &&
        row.status === "PENDING" &&
        row.phone &&
        world.fired.has(shown) &&
        hook("queue-changed")
      ) {
        row.phone = "6289999999999";
        row.edits += 1;
      }
      if (session.email.includes("queue-changed") && row.phone)
        world.fired.add(shown);
      return send({
        ...state(row),
        recipientPhone: row.phone,
        message: message(row, session.email),
        messageLabel: row.template?.name ?? "Pesan umum",
        publicUrl: publicUrl(row),
        effectiveRsvpDeadlineAt: effectiveDeadline(row),
      });
    }
    if (!writes()) return fail(403, "CSRF_INVALID");
    if (item[2] === "opened" && request.method === "POST") {
      // sender-opened-<refusal>: the advisory marker is refused once; "down" is not a refusal.
      if (hook("opened-expired")) return fail(401, "UNAUTHENTICATED");
      if (hook("opened-revoked")) return fail(403, "FORBIDDEN");
      if (hook("opened-reassigned")) return fail(404, "NOT_FOUND");
      if (hook("opened-archived")) return fail(409, "CONFLICT");
      if (hook("opened-down")) return fail(503, "SERVICE_UNAVAILABLE");
      if (row.status === "PENDING") row.openedAt ??= new Date().toISOString();
      response.statusCode = 204;
      response.end();
      return true;
    }
    if (item[2] === "status" && request.method === "PUT") {
      const body = await readBody<{
        status: Status;
        expectedVersion: number;
        operationId: string;
        linkVersion?: number;
      }>();
      const replay = world.operations.get(body.operationId);
      if (replay) return send(replay);
      if (body.status === "SENT" && hook("queue-reassigned")) {
        row.assigneeId = OTHER_SENDER.id;
        return fail(404, "NOT_FOUND");
      }
      if (body.status === "SENT" && hook("queue-duplicate")) {
        // Another tab (or the owner) confirmed it first.
        Object.assign(row, {
          status: "SENT",
          version: row.version + 1,
          openedAt: null,
          sentAt: "2026-12-15T02:05:00.000Z",
          sentByEmail: "tab-lain@example.com",
        });
      }
      if (body.expectedVersion !== row.version)
        return fail(409, "DISTRIBUTION_CHANGED", {
          status: row.status,
          version: row.version,
          sentAt: row.sentAt,
          sentByEmail: row.sentByEmail,
        });
      if (body.status === row.status) return send(state(row));
      const allowed: Record<Status, Status[]> = {
        PENDING: ["SENT", "SKIPPED"],
        SKIPPED: ["SENT", "PENDING"],
        SENT: ["PENDING"],
      };
      if (!allowed[row.status].includes(body.status))
        return fail(409, "CONFLICT");
      Object.assign(row, {
        status: body.status,
        version: row.version + 1,
        openedAt: body.status === "PENDING" ? row.openedAt : null,
        sentAt: body.status === "SENT" ? new Date().toISOString() : null,
        sentByEmail: body.status === "SENT" ? session.email : null,
      });
      const saved = state(row);
      world.operations.set(body.operationId, saved);
      // The write lands but the answer is lost on the way back.
      if (body.status === "SENT" && hook("queue-savefail"))
        return fail(503, "INTERNAL_ERROR");
      return send(saved);
    }
    return fail(404, "NOT_FOUND");
  }

  // Everything below is OWNER-only.
  if (!owner) return fail(403, "FORBIDDEN");
  const summaryOf = (rows: Row[]) => ({
    pending: rows.filter((row) => row.status === "PENDING").length,
    sent: rows.filter((row) => row.status === "SENT").length,
    skipped: rows.filter((row) => row.status === "SKIPPED").length,
  });
  if (request.method === "GET" && path === "/summary") {
    const groups = new Map<string | null, Row[]>();
    for (const row of world.rows)
      groups.set(row.assigneeId, [...(groups.get(row.assigneeId) ?? []), row]);
    return send({
      totals: {
        total: world.rows.length,
        ...summaryOf(world.rows),
        needsCheck: world.rows.filter(
          (row) => row.status === "PENDING" && row.openedAt,
        ).length,
        missingPhone: world.rows.filter((row) => !row.phone).length,
        unassigned: world.rows.filter((row) => !row.assigneeId).length,
      },
      byAssignee: [...groups].map(([assigneeId, rows]) => ({
        assignee: assignee(assigneeId),
        ...summaryOf(rows),
      })),
    });
  }
  if (request.method === "GET" && path === "/senders")
    return send({
      items: [
        { id: session.id, email: session.email, roles: session.roles },
        OTHER_SENDER,
        MANAGER_SENDER,
      ],
    });
  if (request.method === "GET" && path === "") {
    const q = Object.fromEntries(url.searchParams);
    const rows = world.rows.filter(
      (row) =>
        (!q.search ||
          row.name.toLowerCase().includes(q.search.toLowerCase())) &&
        (!q.status ||
          (q.status === "NEEDS_CHECK"
            ? row.status === "PENDING" && row.openedAt
            : row.status === q.status)) &&
        (!q.phone || (q.phone === "missing") === !row.phone) &&
        (!q.assignee ||
          (q.assignee === "UNASSIGNED"
            ? !row.assigneeId
            : (q.assignee === "ME" ? session.id : q.assignee) ===
              row.assigneeId)),
    );
    const page = Number(q.page ?? 1);
    return send({
      items: rows.slice((page - 1) * 100, page * 100).map((row) => ({
        id: row.id,
        name: row.name,
        side: null,
        messageTemplate: row.template,
        recipientPhone: row.phone,
        status: row.status,
        version: row.version,
        needsCheck: row.status === "PENDING" && row.openedAt !== null,
        assignee: assignee(row.assigneeId),
        sentAt: row.sentAt,
        sentByEmail: row.sentByEmail,
        linkChangedAfterSend: false,
      })),
      page: {
        number: page,
        pageSize: 100,
        totalItems: rows.length,
        totalPages: Math.max(1, Math.ceil(rows.length / 100)),
      },
    });
  }
  if (request.method === "POST" && path === "/assign") {
    if (!writes()) return fail(403, "CSRF_INVALID");
    const body = await readBody<{
      invitations: { id: string; expectedVersion: number }[];
      assigneeAdminUserId: string | null;
    }>();
    if (
      body.assigneeAdminUserId &&
      ![session.id, OTHER_SENDER.id, MANAGER_SENDER.id].includes(
        body.assigneeAdminUserId,
      )
    )
      return fail(400, "VALIDATION_ERROR", { field: "assigneeAdminUserId" });
    if (hook("assign-ineligible"))
      return fail(400, "VALIDATION_ERROR", { field: "assigneeAdminUserId" });
    if (hook("assign-changed")) {
      // Someone else moved the first selected row a moment ago.
      const first = world.rows.find((r) => r.id === body.invitations[0]?.id);
      if (first) first.version += 1;
    }
    const stale = body.invitations
      .filter(
        (target) =>
          world.rows.find((r) => r.id === target.id)?.version !==
          target.expectedVersion,
      )
      .map((target) => target.id);
    if (stale.length)
      return fail(409, "DISTRIBUTION_CHANGED", { invitationIds: stale });
    let updatedCount = 0;
    for (const target of body.invitations) {
      const row = world.rows.find((r) => r.id === target.id)!;
      if (row.assigneeId === body.assigneeAdminUserId) continue;
      row.assigneeId = body.assigneeAdminUserId;
      row.version += 1;
      updatedCount += 1;
    }
    return send({ updatedCount });
  }
  return fail(404, "NOT_FOUND");
}
