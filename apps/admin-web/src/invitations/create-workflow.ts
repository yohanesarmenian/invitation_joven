import type { AdminEventsResponse } from "@wedding-invitation/api-client/src/index";
import type { CreateFields } from "./form-state";

export const CREATE_PENDING_KEY = "invitation-create-pending";

export function activeWeddingSessions(events: AdminEventsResponse["events"]) {
  return events.filter((event) => event.isActive);
}

export function weddingEventIssue(
  events: AdminEventsResponse["events"],
): string | null {
  if (!events.length)
    return "Acara pernikahan belum tersedia. Minta pengelola memeriksa pengaturan acara. Belum ada undangan yang dibuat.";
  const active = activeWeddingSessions(events);
  if (!active.length)
    return "Belum ada sesi pernikahan aktif. Buka Acara untuk memeriksa sesi sebelum membuat undangan.";
  if (active.some((event) => !event.name.trim() || !event.slug.trim()))
    return "Nama atau pengenal sesi aktif tidak valid. Buka Acara untuk memeriksa pengaturannya.";
  return null;
}

export function initialCreateFields(
  events: AdminEventsResponse["events"],
): CreateFields {
  const active = activeWeddingSessions(events);
  return {
    displayName: "",
    greetingName: "",
    allowPlusOne: false,
    children: "0",
    deadline: "",
    notes: "",
    eventIds:
      active.length === 1 && !weddingEventIssue(events) ? [active[0]!.id] : [],
    invitees: [{ fullName: "", category: "ADULT", label: "" }],
  };
}

export function withGuestDisplayName(fields: CreateFields): CreateFields {
  return {
    ...fields,
    displayName:
      fields.displayName.trim() || fields.invitees[0]?.fullName.trim() || "",
  };
}

function allowedPublicProtocol(url: URL) {
  return (
    url.protocol === "https:" ||
    (url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
  );
}

// Mirrors apps/api/src/security/short-link.ts; keep the regexes in sync.
export const SHORT_LINK_SEGMENT =
  "(?:[a-z0-9]+(?:-[a-z0-9]+)*-)?[1-9][0-9]{0,8}[0-9a-z]{8}";
const SHORT_LINK_PATH = new RegExp(`^/i/${SHORT_LINK_SEGMENT}$`);

// Only an authorized server response supplies the bearer link. Never put it in
// router/query state, local/session storage, diagnostics, or an analytics event.
export function safeInvitationUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return (
      allowedPublicProtocol(url) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (/^\/i\/[A-Za-z0-9_-]{43}$/.test(url.pathname) ||
        (url.pathname.length <= 3 + 64 && SHORT_LINK_PATH.test(url.pathname)))
    );
  } catch {
    return false;
  }
}

export function isInvitationOrigin(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return allowedPublicProtocol(url) && url.origin === value;
  } catch {
    return false;
  }
}

export function whatsappInvitationUrl(
  publicUrl: string,
  message = "You are invited. Please open your invitation: " + publicUrl,
): string | null {
  return safeInvitationUrl(publicUrl)
    ? "https://wa.me/?text=" + encodeURIComponent(message)
    : null;
}
