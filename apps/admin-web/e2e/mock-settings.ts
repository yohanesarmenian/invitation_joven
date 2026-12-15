import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  AdminActivityListResponse,
  ApiComponents,
} from "@wedding-invitation/api-client/src/index";
import { events } from "../tests/invitation-fixtures";

// OWNER-only settings reads (music, activity, event content) for the audit
// sweep. Mutable state is keyed by login email so specs never share it.
type Session = {
  email: string;
  csrf: string;
  role: string;
  mustChangePassword: boolean;
};
type Music = ApiComponents["schemas"]["AdminInvitationMusicDto"];
type Content = ApiComponents["schemas"]["AdminEventContentDto"];
type Body = ApiComponents["schemas"]["EventVenueBodyDto"];

const imageId = "dddddddd-dddd-4ddd-8ddd-000000000001";
const pdfId = "dddddddd-dddd-4ddd-8ddd-000000000002";
// 1x1 transparent PNG and a minimal PDF so previews and downloads resolve.
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
const pdf = Buffer.from(
  "%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
);

const music = new Map<string, Music>();
const contents = new Map<string, Content>();

const activity: AdminActivityListResponse = {
  items: [
    {
      id: "eeeeeeee-eeee-4eee-8eee-000000000008",
      occurredAt: "2026-12-11T06:30:00.000Z",
      action: "MESSAGE_TEMPLATE_DELETED",
      actor: {
        id: "eeeeeeee-eeee-4eee-8eee-0000000000a1",
        email: "owner@example.com",
        role: "OWNER",
      },
      actorRole: "OWNER",
      invitationId: null,
      importBatch: null,
      changedFields: [],
      deletedCount: null,
      targetAdminUser: null,
      previousRoles: [],
      newRoles: [],
      messageTemplate: {
        id: "dddddddd-dddd-4ddd-8ddd-000000000009",
        name: "Kerabat Lama",
        deleted: true,
      },
    },
    {
      id: "eeeeeeee-eeee-4eee-8eee-000000000007",
      occurredAt: "2026-12-11T06:00:00.000Z",
      action: "MESSAGE_TEMPLATE_ARCHIVED",
      actor: {
        id: "eeeeeeee-eeee-4eee-8eee-0000000000a1",
        email: "owner@example.com",
        role: "OWNER",
      },
      actorRole: "OWNER",
      invitationId: null,
      importBatch: null,
      changedFields: ["sideDefault"],
      deletedCount: null,
      targetAdminUser: null,
      previousRoles: [],
      newRoles: [],
      messageTemplate: {
        id: "dddddddd-dddd-4ddd-8ddd-000000000009",
        name: "Kerabat Lama",
        deleted: true,
      },
    },
    {
      id: "eeeeeeee-eeee-4eee-8eee-000000000006",
      occurredAt: "2026-12-11T05:00:00.000Z",
      action: "MESSAGE_TEMPLATE_UPDATED",
      actor: {
        id: "eeeeeeee-eeee-4eee-8eee-0000000000a1",
        email: "owner@example.com",
        role: "OWNER",
      },
      actorRole: "OWNER",
      invitationId: null,
      importBatch: null,
      changedFields: ["body", "name", "side"],
      deletedCount: null,
      targetAdminUser: null,
      previousRoles: [],
      newRoles: [],
      messageTemplate: {
        id: "dddddddd-dddd-4ddd-8ddd-000000000001",
        name: "Keluarga Pria",
        deleted: false,
      },
    },
    {
      id: "eeeeeeee-eeee-4eee-8eee-000000000009",
      occurredAt: "2026-12-11T02:00:00.000Z",
      action: "OWNER_GRANTED",
      actor: {
        id: "eeeeeeee-eeee-4eee-8eee-0000000000a1",
        email: "owner@example.com",
        role: "OWNER",
      },
      actorRole: "OWNER",
      invitationId: null,
      importBatch: null,
      changedFields: [],
      deletedCount: null,
      messageTemplate: null,
      targetAdminUser: {
        id: "eeeeeeee-eeee-4eee-8eee-0000000000a3",
        email: "promoted-manager@example.com",
      },
      previousRoles: ["INVITATION_MANAGER", "INVITATION_SENDER"],
      newRoles: ["OWNER"],
    },
    {
      id: "eeeeeeee-eeee-4eee-8eee-000000000004",
      occurredAt: "2026-12-10T03:20:00.000Z",
      action: "GUEST_MESSAGES_DELETED",
      actor: {
        id: "eeeeeeee-eeee-4eee-8eee-0000000000a1",
        email: "owner@example.com",
        role: "OWNER",
      },
      actorRole: "OWNER",
      invitationId: null,
      importBatch: null,
      changedFields: [],
      deletedCount: 3,
      targetAdminUser: null,
      previousRoles: [],
      newRoles: [],
      messageTemplate: null,
    },
    {
      id: "eeeeeeee-eeee-4eee-8eee-000000000005",
      occurredAt: "2026-12-09T08:45:00.000Z",
      action: "INVITATION_ARCHIVED",
      actor: {
        id: "eeeeeeee-eeee-4eee-8eee-0000000000a2",
        email: "invitation-manager@example.com",
        role: "INVITATION_MANAGER",
      },
      actorRole: "INVITATION_MANAGER",
      invitationId: "aaaaaaaa-aaaa-4aaa-8aaa-000000000002",
      importBatch: null,
      changedFields: [],
      deletedCount: null,
      targetAdminUser: null,
      previousRoles: [],
      newRoles: [],
      messageTemplate: null,
    },
    {
      id: "eeeeeeee-eeee-4eee-8eee-000000000001",
      occurredAt: "2026-12-09T02:15:00.000Z",
      action: "INVITATION_UPDATED",
      actor: {
        id: "eeeeeeee-eeee-4eee-8eee-0000000000a1",
        email: "owner@example.com",
        role: "OWNER",
      },
      actorRole: "OWNER",
      invitationId: "aaaaaaaa-aaaa-4aaa-8aaa-000000000001",
      importBatch: null,
      changedFields: ["displayName", "rsvpDeadlineAt"],
      deletedCount: null,
      targetAdminUser: null,
      previousRoles: [],
      newRoles: [],
      messageTemplate: null,
    },
    {
      id: "eeeeeeee-eeee-4eee-8eee-000000000002",
      occurredAt: "2026-12-08T09:40:00.000Z",
      action: "IMPORT_COMMITTED",
      actor: {
        id: "eeeeeeee-eeee-4eee-8eee-0000000000a2",
        email: "invitation-manager@example.com",
        role: "INVITATION_MANAGER",
      },
      actorRole: "INVITATION_MANAGER",
      invitationId: null,
      importBatch: {
        id: "eeeeeeee-eeee-4eee-8eee-0000000000b1",
        rowCount: 24,
        createdInvitationCount: 22,
        createdInviteeCount: 51,
        warningCount: 2,
      },
      changedFields: [],
      deletedCount: null,
      targetAdminUser: null,
      previousRoles: [],
      newRoles: [],
      messageTemplate: null,
    },
    {
      id: "eeeeeeee-eeee-4eee-8eee-000000000003",
      occurredAt: "2026-12-07T04:05:00.000Z",
      action: "INVITATION_DELETED",
      actor: {
        id: "eeeeeeee-eeee-4eee-8eee-0000000000a1",
        email: "owner@example.com",
        role: "OWNER",
      },
      actorRole: "OWNER",
      invitationId: "aaaaaaaa-aaaa-4aaa-8aaa-000000000099",
      importBatch: null,
      changedFields: [],
      deletedCount: null,
      targetAdminUser: null,
      previousRoles: [],
      newRoles: [],
      messageTemplate: null,
    },
  ],
  page: { number: 1, pageSize: 80, totalItems: 9, totalPages: 1 },
};

function initialContent(eventId: string): Content {
  const draft: Body = {
    parking: {
      title: "Parkir tamu",
      instructions: [
        "Masuk dari gerbang utara.",
        "Parkir mobil di basement B1.",
      ],
      mapAssetId: imageId,
      pdfAssetId: pdfId,
      mapAlt: "Denah area parkir",
      googleMapsUrl: "https://maps.google.com/?q=-6.2,106.8",
    },
    rundown: {
      title: "Susunan acara",
      items: [
        {
          startsAt: "2027-02-14T03:00:00.000Z",
          title: "Kedatangan tamu",
          description: "Registrasi dan buku tamu.",
        },
        {
          startsAt: "2027-02-14T03:30:00.000Z",
          title: "Sambutan keluarga",
          description: "",
        },
        {
          startsAt: "2027-02-14T04:00:00.000Z",
          title: "Makan bersama",
          description: "Prasmanan di aula utama.",
        },
      ],
    },
  };
  return {
    eventId,
    eventName: events.find(({ id }) => id === eventId)?.name ?? "Acara",
    eventIsActive: events.find(({ id }) => id === eventId)?.isActive ?? true,
    version: 3,
    draft,
    published: { parking: draft.parking, rundown: null },
    publishedAt: "2026-12-05T08:00:00.000Z",
    assets: [
      {
        id: imageId,
        kind: "IMAGE",
        mimeType: "image/png",
        byteSize: png.length,
        usedByDraft: true,
        usedByPublished: true,
      },
      {
        id: pdfId,
        kind: "PDF",
        mimeType: "application/pdf",
        byteSize: pdf.length,
        usedByDraft: true,
        usedByPublished: true,
      },
    ],
  };
}

const uses = (body: Body | null, id: string) =>
  body?.parking?.mapAssetId === id || body?.parking?.pdfAssetId === id;
function withUsage(state: Content): Content {
  return {
    ...state,
    assets: state.assets.map((asset) => ({
      ...asset,
      usedByDraft: uses(state.draft, asset.id),
      usedByPublished: uses(state.published, asset.id),
    })),
  };
}

export async function mockSettings(
  request: IncomingMessage,
  response: ServerResponse,
  session?: Session,
) {
  const url = new URL(request.url!, "http://localhost");
  const path = url.pathname;
  const content = path.match(
    /^\/api\/admin\/event-content\/([^/]+)(?:\/(publish|hide|assets)(?:\/([^/]+))?)?$/,
  );
  if (
    !content &&
    !path.startsWith("/api/admin/invitation-music") &&
    path !== "/api/admin/activity"
  )
    return false;
  const send = (status: number, body: unknown) => {
    response.statusCode = status;
    response.end(JSON.stringify(body));
    return true;
  };
  const fail = (status: number, code: string) =>
    send(status, { error: { code, message: "Mock", details: null } });
  if (!session) return fail(401, "UNAUTHENTICATED");
  if (session.role !== "OWNER" || session.mustChangePassword)
    return fail(403, "FORBIDDEN");
  if (
    request.method !== "GET" &&
    (request.headers.origin !== "http://localhost:3001" ||
      request.headers["x-csrf-token"] !== session.csrf)
  )
    return fail(403, "CSRF_INVALID");
  let raw = "";
  for await (const chunk of request) raw += String(chunk);

  if (path === "/api/admin/activity")
    return request.method === "GET"
      ? send(200, activity)
      : fail(404, "NOT_FOUND");

  if (!content) {
    const current = music.get(session.email) ?? {
      version: 1,
      enabled: true,
      volume: 60,
      track: "default",
      uploadedId: null,
    };
    if (path.startsWith("/api/admin/invitation-music/audio/")) {
      // shortcut: no real MP3, so the preview stays silent; add a fixture if audio playback needs auditing.
      return fail(404, "NOT_FOUND");
    }
    if (path !== "/api/admin/invitation-music") return fail(404, "NOT_FOUND");
    if (request.method === "GET") return send(200, current);
    if (request.method !== "PUT") return fail(404, "NOT_FOUND");
    const body = JSON.parse(raw) as Partial<Music>;
    if (body.version !== current.version) return fail(409, "CONFLICT");
    if (body.track === "uploaded" && !current.uploadedId)
      return fail(400, "VALIDATION_ERROR");
    const next: Music = {
      ...current,
      enabled: body.enabled ?? current.enabled,
      volume: body.volume ?? current.volume,
      track: body.track ?? current.track,
      version: current.version + 1,
    };
    music.set(session.email, next);
    return send(200, next);
  }

  const [, eventId, action, assetId] = content;
  if (!eventId || !events.some(({ id }) => id === eventId))
    return fail(404, "NOT_FOUND");
  const key = `${session.email}\n${eventId}`;
  const state = contents.get(key) ?? initialContent(eventId);
  if (action === "assets" && assetId && request.method === "GET") {
    const asset = state.assets.find(({ id }) => id === assetId);
    if (!asset) return fail(404, "NOT_FOUND");
    response.setHeader("Content-Type", asset.mimeType);
    response.end(asset.kind === "IMAGE" ? png : pdf);
    return true;
  }
  if (request.method === "GET" && !action) return send(200, state);
  const expectedVersion = Number(
    url.searchParams.get("expectedVersion") ??
      (raw.startsWith("{")
        ? (JSON.parse(raw) as { expectedVersion?: number }).expectedVersion
        : NaN),
  );
  if (expectedVersion !== state.version) return fail(409, "CONFLICT");
  let next: Content | undefined;
  if (!action && request.method === "PUT")
    next = { ...state, draft: (JSON.parse(raw) as { content: Body }).content };
  else if (action === "publish" && request.method === "POST")
    next = {
      ...state,
      published: state.draft,
      publishedAt: new Date().toISOString(),
    };
  else if (action === "hide" && request.method === "POST")
    next = { ...state, published: null, publishedAt: null };
  else if (action === "assets" && !assetId && request.method === "POST") {
    const kind = raw.includes("application/pdf") ? "PDF" : "IMAGE";
    next = {
      ...state,
      assets: [
        ...state.assets,
        {
          id: `dddddddd-dddd-4ddd-8ddd-${String(state.version + 100).padStart(12, "0")}`,
          kind,
          mimeType: kind === "PDF" ? "application/pdf" : "image/png",
          byteSize: kind === "PDF" ? pdf.length : png.length,
          usedByDraft: false,
          usedByPublished: false,
        },
      ],
    };
  } else if (action === "assets" && assetId && request.method === "DELETE")
    next = {
      ...state,
      assets: state.assets.filter(({ id }) => id !== assetId),
    };
  if (!next) return fail(404, "NOT_FOUND");
  next = withUsage({ ...next, version: state.version + 1 });
  contents.set(key, next);
  return send(200, next);
}
