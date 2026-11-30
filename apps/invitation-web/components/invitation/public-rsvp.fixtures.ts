import type { PublicRsvpReadResponse } from "../../../../packages/api-client/src/index";
import type { RsvpInvitation } from "./public-rsvp-state";

// Synthetic presentation fixture; never derived from a real credential secret.
export const activePass: NonNullable<PublicRsvpReadResponse["checkinPass"]> = {
  status: "ACTIVE",
  issuedAt: "2026-09-29T00:00:00Z",
  qrPayload: "Test-checkin_credential-".padEnd(43, "x"),
};

export const rsvpInvitation: RsvpInvitation = {
  events: [
    { id: "event-1", name: "Holy Matrimony", schedule: "08.00–10.00 WIB" },
    { id: "event-2", name: "Reception", schedule: "11.00–14.00 WIB" },
  ],
  invitees: [
    { id: "invitee-1", fullName: "Alex Guest", category: "ADULT" },
    { id: "invitee-2", fullName: "Robin Guest", category: "CHILD" },
  ],
  rules: { allowPlusOne: true, maxAdditionalChildren: 2 },
};

export const acceptedRsvp: NonNullable<PublicRsvpReadResponse["rsvp"]> = {
  status: "ACCEPTED",
  version: 7,
  dietaryNotes: "No seafood",
  attendeeQuantityTotal: 4,
  attendees: [
    { type: "NAMED_INVITEE", inviteeId: "invitee-1", quantity: 1 },
    { type: "PLUS_ONE", inviteeId: null, quantity: 1 },
    { type: "ADDITIONAL_CHILD", inviteeId: null, quantity: 2 },
  ],
  eventSelections: [
    { eventId: "event-1", attending: true, expectedAttendeeCount: 4 },
    { eventId: "event-2", attending: true, expectedAttendeeCount: 2 },
  ],
};
