import type { AdminEventsResponse } from "@wedding-invitation/api-client/src/index";
import { isPublicLinkSegment } from "../../../../packages/shared-types/src/public-link";
import { whatsappUrl, whatsappWebUrl } from "../distribution/contract";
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
    return "Belum ada acara aktif. Aktifkan acara di halaman Acara sebelum membuat undangan.";
  if (active.some((event) => !event.name.trim() || !event.slug.trim()))
    return "Tidak dapat membuat undangan karena data acara aktif tidak valid. Periksa di halaman Acara.";
  return null;
}

export function initialCreateFields(
  events: AdminEventsResponse["events"],
): CreateFields {
  const active = activeWeddingSessions(events);
  return {
    displayName: "",
    greetingName: "",
    recipientPhone: "",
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
      url.pathname.startsWith("/i/") &&
      isPublicLinkSegment(url.pathname.slice(3))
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

// No default text: an invitation message always comes from a recorded template.
export function whatsappInvitationUrl(
  publicUrl: string,
  message: string,
): { app: string; web: string } | null {
  return safeInvitationUrl(publicUrl)
    ? { app: whatsappUrl(null, message), web: whatsappWebUrl(null, message) }
    : null;
}
