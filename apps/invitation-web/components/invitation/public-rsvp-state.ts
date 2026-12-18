import type {
  PublicInvitationResponse,
  PublicRsvpReadResponse,
  SubmitPublicRsvpRequest,
} from "../../../../packages/api-client/src/index";

export type RsvpInvitation = Pick<
  PublicInvitationResponse["invitation"],
  "invitees" | "rules"
> & {
  events: Array<{ id: string; name: string; slug?: string; schedule?: string }>;
};
export type PartyMode = NonNullable<SubmitPublicRsvpRequest["partyMode"]>;
type SavedRsvp = NonNullable<PublicRsvpReadResponse["rsvp"]>;

// Mirrors apps/api/src/invitations/child-limit.ts: the stored number is the
// expected child count (a prefill), and guests may bring up to max(5, stored).
export const CHILD_LIMIT_FLOOR = 5;
export function childLimit(invitation: Pick<RsvpInvitation, "rules">) {
  return Math.max(CHILD_LIMIT_FLOOR, invitation.rules.maxAdditionalChildren);
}

export type RsvpDraft = {
  status: SubmitPublicRsvpRequest["status"] | "";
  sessionIds: string[];
  plusOne: boolean;
  additionalChildren: number;
  dietaryNotes: string;
};

export function sessionOptions(events: RsvpInvitation["events"]) {
  if (
    events.length < 1 ||
    events.length > 2 ||
    new Set(events.map(({ id }) => id)).size !== events.length
  )
    return [];
  const choices = events.map(({ id, name, slug }) => ({
    label:
      slug && events.filter((event) => event.name === name).length > 1
        ? `${name} (${slug})`
        : name,
    ids: [id],
  }));
  if (events.length === 2)
    choices.push({
      label: choices.map(({ label }) => label).join(" & "),
      ids: events.map(({ id }) => id),
    });
  return choices;
}

function sameIds(left: string[], right: string[]): boolean {
  return (
    left.length === right.length &&
    new Set(left).size === left.length &&
    left.every((id) => right.includes(id))
  );
}

export function createRsvpDraft(
  rsvp: PublicRsvpReadResponse["rsvp"],
): RsvpDraft {
  return {
    status: rsvp?.status === "DECLINED" ? "DECLINED" : "",
    sessionIds: [],
    plusOne: false,
    additionalChildren: 0,
    dietaryNotes: rsvp?.dietaryNotes ?? "",
  };
}

/** Every invitation names one adult; any further invitee is ignored. */
function guestId(invitation: Pick<RsvpInvitation, "invitees">) {
  return invitation.invitees[0]?.id ?? null;
}

/** The persisted mode is derived from who comes, never chosen. */
export function partyMode(
  draft: Pick<RsvpDraft, "plusOne" | "additionalChildren">,
): PartyMode {
  if (draft.additionalChildren !== 0) return "FAMILY";
  return draft.plusOne ? "PLUS_ONE" : "ALONE";
}

/** Accepting: the saved accepted answer wins, else no partner and the estimated children. */
export function acceptRsvp(
  draft: RsvpDraft,
  invitation: RsvpInvitation,
  saved?: RsvpDraft | null,
): RsvpDraft {
  const party =
    saved?.status === "ACCEPTED"
      ? saved
      : {
          plusOne: false,
          additionalChildren: invitation.rules.maxAdditionalChildren,
        };
  return {
    ...draft,
    status: "ACCEPTED",
    plusOne: party.plusOne,
    additionalChildren: party.additionalChildren,
  };
}

/** "1 orang" alone; the adult/child split only once children come. */
export function totalLabel(draft: RsvpDraft): string {
  const adults = 1 + Number(draft.plusOne);
  const children = draft.additionalChildren;
  return children
    ? `Total hadir: ${adults + children} orang (${adults} dewasa, ${children} anak)`
    : `Total hadir: ${adults} orang`;
}

export function attendeeTotal(draft: RsvpDraft): number {
  return 1 + Number(draft.plusOne) + draft.additionalChildren;
}

export function selectedSession(draft: RsvpDraft, invitation: RsvpInvitation) {
  return sessionOptions(invitation.events).find(({ ids }) =>
    sameIds(draft.sessionIds, ids),
  );
}

export function partyIssue(
  draft: RsvpDraft,
  invitation: RsvpInvitation,
): string | null {
  if (!guestId(invitation))
    return "Undangan ini belum mencantumkan nama tamu. Silakan hubungi kedua mempelai.";
  if (
    !Number.isSafeInteger(draft.additionalChildren) ||
    draft.additionalChildren < 0 ||
    draft.additionalChildren > childLimit(invitation)
  )
    return `Silakan periksa jumlah anak (0 sampai ${childLimit(invitation)}).`;
  if (draft.plusOne && !invitation.rules.allowPlusOne)
    return "Undangan ini tidak mencakup tamu dewasa tambahan.";
  return null;
}

export function restoreSavedDraft(
  invitation: RsvpInvitation,
  rsvp: SavedRsvp,
): RsvpDraft | null {
  if (rsvp.status !== "ACCEPTED") return createRsvpDraft(rsvp);
  const named = rsvp.attendees.filter(({ type }) => type === "NAMED_INVITEE");
  const plusOnes = rsvp.attendees.filter(({ type }) => type === "PLUS_ONE");
  const children = rsvp.attendees.filter(
    ({ type }) => type === "ADDITIONAL_CHILD",
  );
  // Anything but the invitation's own name, one partner and a child count is a legacy party this form cannot show.
  if (
    named.length !== 1 ||
    named[0]!.inviteeId !== guestId(invitation) ||
    named[0]!.quantity !== 1 ||
    plusOnes.length > 1 ||
    plusOnes.some(({ quantity }) => quantity !== 1) ||
    children.length > 1 ||
    named.length + plusOnes.length + children.length !== rsvp.attendees.length
  )
    return null;
  const attending = rsvp.eventSelections.filter((item) => item.attending);
  const draft: RsvpDraft = {
    status: "ACCEPTED",
    sessionIds: attending.map(({ eventId }) => eventId),
    plusOne: plusOnes.length === 1,
    additionalChildren: children[0]?.quantity ?? 0,
    dietaryNotes: rsvp.dietaryNotes ?? "",
  };
  const total = attendeeTotal(draft);
  return selectedSession(draft, invitation) &&
    !partyIssue(draft, invitation) &&
    total === rsvp.attendeeQuantityTotal &&
    attending.every(
      ({ expectedAttendeeCount }) => expectedAttendeeCount === total,
    )
    ? draft
    : null;
}

export function sameAttendance(
  draft: RsvpDraft,
  saved: RsvpDraft | null,
): boolean {
  return Boolean(
    saved &&
    draft.status === saved.status &&
    draft.plusOne === saved.plusOne &&
    draft.additionalChildren === saved.additionalChildren &&
    sameIds(draft.sessionIds, saved.sessionIds),
  );
}

export function validateRsvpDraft(
  draft: RsvpDraft,
  invitation: RsvpInvitation,
): string | null {
  if (!draft.status) return "Silakan pilih apakah Anda dapat hadir.";
  if (draft.status === "DECLINED") return null;
  if (!selectedSession(draft, invitation))
    return "Silakan pilih sesi pernikahan yang akan Anda hadiri.";
  return (
    partyIssue(draft, invitation) ??
    (draft.dietaryNotes.trim().length > 500
      ? "Catatan makanan tidak boleh lebih dari 500 karakter."
      : null)
  );
}

export function toRsvpRequest(
  draft: RsvpDraft,
  invitation: RsvpInvitation,
  expectedVersion: number | null,
): SubmitPublicRsvpRequest {
  if (!draft.status) throw new Error("An attendance choice is required.");
  if (draft.status === "DECLINED")
    return {
      expectedVersion,
      status: "DECLINED",
      eventSelections: [],
      attendees: [],
      dietaryNotes: null,
    };
  const inviteeId = guestId(invitation);
  if (!inviteeId) throw new Error("The invitation names no guest.");
  const attendees: SubmitPublicRsvpRequest["attendees"] = [
    { type: "NAMED_INVITEE", inviteeId, quantity: 1 },
  ];
  if (draft.plusOne)
    attendees.push({ type: "PLUS_ONE", inviteeId: null, quantity: 1 });
  if (draft.additionalChildren)
    attendees.push({
      type: "ADDITIONAL_CHILD",
      inviteeId: null,
      quantity: draft.additionalChildren,
    });
  const expectedAttendeeCount = attendeeTotal(draft);
  return {
    expectedVersion,
    status: "ACCEPTED",
    partyMode: partyMode(draft),
    attendees,
    eventSelections: draft.sessionIds.map((eventId) => ({
      eventId,
      attending: true,
      expectedAttendeeCount,
    })),
    dietaryNotes: draft.dietaryNotes.trim() || null,
  };
}

/** Ask for a reply (and show its deadline) only while a first answer can still be sent. */
export function awaitsRsvp(read: PublicRsvpReadResponse | null): boolean {
  const status = read?.rsvp?.status;
  return (
    read?.canEdit !== false && status !== "ACCEPTED" && status !== "DECLINED"
  );
}
