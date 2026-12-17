// Test-only named message templates. Every map is keyed by the signed-in email so specs never share state.
import type { IncomingMessage, ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import type { ApiComponents } from "@wedding-invitation/api-client/src/index";

type Template = ApiComponents["schemas"]["MessageTemplateItemDto"];
type Side = "GROOM" | "BRIDE" | "SHARED";
type Stored = Omit<Template, "assignedCount" | "isDefaultFor">;

const SIDES: Side[] = ["GROOM", "BRIDE", "SHARED"];
const generals = new Map<string, string>();
const libraries = new Map<string, Stored[]>();
const defaults = new Map<string, Record<Side, string | null>>();
/** `${email}:${invitationId}` → template id. */
const assignments = new Map<string, string>();
/** msgtpl-stale-*: the first save of each template meets someone else's edit. */
const staleSaves = new Set<string>(); // keyed `${email}:${templateId}`
/** msgtpl-down-once-*: the first library read fails (503); "Coba lagi" then loads it. */
const downOnce = new Set<string>(); // keyed by email

const at = "2026-12-01T00:00:00.000Z";
export const mockTemplateIds = {
  family: "bbbbbbbb-bbbb-4bbb-8bbb-000000000001",
  friends: "bbbbbbbb-bbbb-4bbb-8bbb-000000000002",
  old: "bbbbbbbb-bbbb-4bbb-8bbb-000000000003",
};
const rowId = (n: number) =>
  `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;

function seed(email: string) {
  if (libraries.has(email)) return;
  const named = email.startsWith("msgtpl-");
  libraries.set(
    email,
    named
      ? [
          {
            id: mockTemplateIds.family,
            name: "Keluarga Pria",
            side: "GROOM",
            body: "Halo [Nama], keluarga pria mengundang Anda: [LINK UNDANGAN]",
            version: 1,
            archivedAt: null,
            createdAt: at,
            updatedAt: at,
          },
          {
            id: mockTemplateIds.friends,
            name: "Teman Kantor",
            side: null,
            body: "Hai [Nama]! Ini undangan kami: [LINK UNDANGAN]",
            version: 1,
            archivedAt: null,
            createdAt: at,
            updatedAt: at,
          },
          {
            id: mockTemplateIds.old,
            name: "Kerabat Lama",
            side: null,
            body: "Yth. [Nama], mohon doa restu: [LINK UNDANGAN]",
            version: 1,
            archivedAt: at,
            createdAt: at,
            updatedAt: at,
          },
        ]
      : [],
  );
  defaults.set(email, {
    GROOM: named ? mockTemplateIds.family : null,
    BRIDE: null,
    SHARED: null,
  });
  if (named) {
    assignments.set(`${email}:${rowId(1)}`, mockTemplateIds.family);
    assignments.set(`${email}:${rowId(3)}`, mockTemplateIds.friends);
    assignments.set(`${email}:${rowId(5)}`, mockTemplateIds.old);
  }
}

// "nolink" logins start without [LINK UNDANGAN]; "-batas" logins name the RSVP deadline.
export const generalTemplate = (email: string) =>
  generals.get(email) ??
  (email.includes("nolink")
    ? "Halo [Nama], sampai jumpa di hari bahagia kami."
    : email.includes("-batas")
      ? "Halo [Nama], mohon konfirmasi sebelum [BATAS RSVP]:\n[LINK UNDANGAN]"
      : "Dear [Nama],\n\n[LINK UNDANGAN]");
export const setGeneralTemplate = (email: string, template: string) =>
  generals.set(email, template);

/** What an OWNER invitation row or detail says about its assignment. */
export function assignedTemplate(email: string, invitationId: string) {
  seed(email);
  const id = assignments.get(`${email}:${invitationId}`);
  const template = libraries.get(email)!.find((item) => item.id === id);
  return template
    ? {
        id: template.id,
        name: template.name,
        side: template.side,
        archived: template.archivedAt !== null,
      }
    : null;
}

/**
 * Assigns (or clears, with null) one template for the given invitations, with the API's refusals.
 * Returns the refusal, or null once every invitation is updated.
 */
export function assignTemplate(
  email: string,
  templateId: string | null,
  targets: { id: string; side: Side | null }[],
): [status: number, code: string] | null {
  seed(email);
  if (templateId !== null) {
    const template = libraries.get(email)!.find((t) => t.id === templateId);
    if (!template) return [404, "NOT_FOUND"];
    if (template.archivedAt) return [409, "MESSAGE_TEMPLATE_ARCHIVED"];
    if (targets.some((t) => !compatible(template.side, t.side)))
      return [409, "MESSAGE_TEMPLATE_INCOMPATIBLE"];
  }
  for (const { id } of targets)
    if (templateId === null) assignments.delete(`${email}:${id}`);
    else assignments.set(`${email}:${id}`, templateId);
  return null;
}

function view(email: string, template: Stored): Template {
  const prefix = `${email}:`;
  const sideDefaults = defaults.get(email)!;
  return {
    ...template,
    assignedCount: [...assignments].filter(
      ([key, id]) => key.startsWith(prefix) && id === template.id,
    ).length,
    isDefaultFor: SIDES.filter((side) => sideDefaults[side] === template.id),
  };
}

const compatible = (a: Side | null, b: Side | null) =>
  a === null || b === null || a === b;
const nameKey = (name: string) =>
  name.normalize("NFKC").toLocaleLowerCase("id-ID");

async function readBody(request: IncomingMessage) {
  let raw = "";
  for await (const chunk of request) raw += String(chunk);
  return JSON.parse(raw || "{}") as Record<string, unknown>;
}

export async function mockMessageTemplates(
  request: IncomingMessage,
  response: ServerResponse,
  session?: { email: string; csrf: string },
  /** Sides of the invitations assigned to a template, for the side-change rule. */
  assignedSides: (
    email: string,
    templateId: string,
  ) => (Side | null)[] = () => [],
): Promise<boolean> {
  const url = new URL(request.url!, "http://localhost");
  const match =
    /^\/api\/admin\/message-templates(?:\/(side-defaults\/)?([^/]+))?$/.exec(
      url.pathname,
    );
  if (!match) return false;
  const fail = (status: number, code: string) => {
    response.statusCode = status;
    response.end(
      JSON.stringify({
        error: { code, message: "Private diagnostic", details: null },
      }),
    );
    return true;
  };
  if (!session) return fail(401, "UNAUTHENTICATED");
  const { email } = session;
  seed(email);
  const library = libraries.get(email)!;
  const sideDefaults = defaults.get(email)!;
  response.setHeader("Content-Type", "application/json");

  if (request.method === "GET" && !match[2]) {
    if (email.startsWith("msgtpl-error")) return fail(500, "INTERNAL_ERROR");
    if (email.startsWith("msgtpl-down-once") && !downOnce.has(email)) {
      downOnce.add(email);
      return fail(503, "SERVICE_UNAVAILABLE");
    }
    response.end(
      JSON.stringify({
        general: { template: generalTemplate(email) },
        templates: library.map((template) => view(email, template)),
        sideDefaults,
      }),
    );
    return true;
  }
  if (
    request.headers.origin !== "http://localhost:3001" ||
    request.headers["x-csrf-token"] !== session.csrf
  )
    return fail(403, "CSRF_INVALID");
  const body = await readBody(request);
  const validName = (name: unknown) =>
    typeof name === "string" && name.trim() && name.trim().length <= 80
      ? name.trim()
      : null;
  const validBody = (text: unknown) =>
    typeof text === "string" && text.trim() && text.length <= 4000;
  const validSide = (side: unknown): side is Side | null =>
    side === null || SIDES.includes(side as Side);
  const taken = (name: string, except?: string) =>
    library.some(
      (item) => item.id !== except && nameKey(item.name) === nameKey(name),
    );

  if (request.method === "POST" && !match[2]) {
    const name = validName(body.name);
    const side = body.side ?? null;
    if (!name || !validBody(body.body) || !validSide(side))
      return fail(400, "VALIDATION_ERROR");
    if (library.length >= 200) return fail(409, "MESSAGE_TEMPLATE_LIMIT");
    if (taken(name)) return fail(409, "MESSAGE_TEMPLATE_NAME_TAKEN");
    const now = new Date().toISOString();
    const template: Stored = {
      id: randomUUID(),
      name,
      side,
      body: body.body as string,
      version: 1,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    library.push(template);
    response.statusCode = 201;
    response.end(JSON.stringify(view(email, template)));
    return true;
  }

  if (request.method === "PUT" && match[1]) {
    const side = match[2] as Side;
    if (!SIDES.includes(side)) return fail(400, "VALIDATION_ERROR");
    const id = body.messageTemplateId;
    if (id !== null) {
      const template = library.find((item) => item.id === id);
      if (!template) return fail(404, "NOT_FOUND");
      if (template.archivedAt) return fail(409, "MESSAGE_TEMPLATE_ARCHIVED");
      if (!compatible(template.side, side))
        return fail(409, "MESSAGE_TEMPLATE_INCOMPATIBLE");
    }
    sideDefaults[side] = (id as string | null) ?? null;
    response.end(JSON.stringify(sideDefaults));
    return true;
  }

  if (request.method === "PATCH" && match[2] && !match[1]) {
    const template = library.find((item) => item.id === match[2]);
    if (!template) return fail(404, "NOT_FOUND");
    if (
      email.startsWith("msgtpl-stale") &&
      !staleSaves.has(`${email}:${template.id}`)
    ) {
      staleSaves.add(`${email}:${template.id}`);
      template.version += 1;
      template.body = `${template.body}\n\nSalam hangat, keluarga besar.`;
      return fail(409, "MESSAGE_TEMPLATE_CHANGED");
    }
    if (body.expectedVersion !== template.version)
      return fail(409, "MESSAGE_TEMPLATE_CHANGED");
    const keys = Object.keys(body).filter((key) => key !== "expectedVersion");
    if (template.archivedAt && !(keys.length === 1 && body.archived === false))
      return fail(409, "MESSAGE_TEMPLATE_ARCHIVED");
    const name = body.name === undefined ? template.name : validName(body.name);
    const side = body.side === undefined ? template.side : body.side;
    const text = body.body === undefined ? template.body : body.body;
    if (!name || !validBody(text) || !validSide(side))
      return fail(400, "VALIDATION_ERROR");
    if (taken(name, template.id))
      return fail(409, "MESSAGE_TEMPLATE_NAME_TAKEN");
    if (
      side !== template.side &&
      (assignedSides(email, template.id).some((s) => !compatible(side, s)) ||
        SIDES.some(
          (s) => sideDefaults[s] === template.id && !compatible(side, s),
        ))
    )
      return fail(409, "MESSAGE_TEMPLATE_SIDE_IN_USE");
    const clearedDefaultSides: Side[] = [];
    if (body.archived === true && !template.archivedAt) {
      template.archivedAt = new Date().toISOString();
      for (const s of SIDES)
        if (sideDefaults[s] === template.id) {
          sideDefaults[s] = null;
          clearedDefaultSides.push(s);
        }
    }
    if (body.archived === false) template.archivedAt = null;
    Object.assign(template, {
      name,
      side,
      body: text,
      version: template.version + 1,
      updatedAt: new Date().toISOString(),
    });
    response.end(
      JSON.stringify({ ...view(email, template), clearedDefaultSides }),
    );
    return true;
  }
  if (request.method === "DELETE" && match[2] && !match[1]) {
    // msgtpl-delete-*: slow enough to see "Menghapus…"; -race: an assignment lands first.
    if (email.startsWith("msgtpl-delete"))
      await new Promise((resolve) => setTimeout(resolve, 500));
    if (email.startsWith("msgtpl-delete-race"))
      assignments.set(`${email}:${rowId(2)}`, match[2]);
    const index = library.findIndex((item) => item.id === match[2]);
    if (index < 0) return fail(404, "NOT_FOUND");
    const template = library[index]!;
    if (body.expectedVersion !== template.version)
      return fail(409, "MESSAGE_TEMPLATE_CHANGED");
    if (!template.archivedAt) return fail(409, "MESSAGE_TEMPLATE_NOT_ARCHIVED");
    const { assignedCount, isDefaultFor } = view(email, template);
    if (assignedCount > 0 || isDefaultFor.length > 0)
      return fail(409, "MESSAGE_TEMPLATE_IN_USE");
    library.splice(index, 1);
    response.statusCode = 204;
    response.end();
    return true;
  }
  return fail(405, "METHOD_NOT_ALLOWED");
}
