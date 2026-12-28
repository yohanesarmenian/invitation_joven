import type { ApiComponents } from "@wedding-invitation/api-client/src/index";

type Schemas = ApiComponents["schemas"];
export type Eligible = Schemas["RsvpWithoutGuestEligibleItemDto"];
export type Skipped = Schemas["RsvpWithoutGuestSkippedItemDto"];
export type ApplyItem = Schemas["RsvpWithoutGuestApplyItemDto"];
export type ApplyResult =
  Schemas["RsvpWithoutGuestApplyResponseDto"]["results"][number];
export type Failed = Schemas["RsvpWithoutGuestFailedResultDto"];

export type Draft = {
  item: Eligible;
  partner: boolean;
  children: string;
  sessions: Record<string, { chosen: boolean; count: string }>;
};

function wholeNumber(value: string) {
  return /^\d+$/.test(value.trim()) ? Number(value) : null;
}

export function partySize({ item, partner, children }: Draft) {
  return (
    (item.inviteeId ? 1 : 0) +
    (item.partnerAllowed && partner ? 1 : 0) +
    (wholeNumber(children) ?? 0)
  );
}

export function initialDraft(item: Eligible): Draft {
  const draft: Draft = {
    item,
    partner: item.partnerAllowed && item.prefill.partnerAttending,
    children: String(item.prefill.childrenAttending),
    sessions: {},
  };
  const count = String(partySize(draft));
  for (const { eventId } of item.sessions)
    draft.sessions[eventId] = { chosen: true, count };
  return draft;
}

/** Session counts that still equal the old party size follow the new one. */
export function withParty(
  draft: Draft,
  change: { partner?: boolean; children?: string },
): Draft {
  const before = String(partySize(draft));
  const next = { ...draft, ...change };
  const after = String(partySize(next));
  next.sessions = Object.fromEntries(
    Object.entries(draft.sessions).map(([id, session]) => [
      id,
      session.count === before ? { ...session, count: after } : session,
    ]),
  );
  return next;
}

export function draftProblem(draft: Draft) {
  const children = wholeNumber(draft.children);
  if (children === null || children > draft.item.childLimit)
    return `Anak hadir harus bilangan bulat 0 sampai ${draft.item.childLimit}.`;
  const total = partySize(draft);
  if (total < 1) return "Isi setidaknya satu tamu yang hadir.";
  const chosen = draft.item.sessions.filter(
    ({ eventId }) => draft.sessions[eventId]?.chosen,
  );
  if (chosen.length === 0) return "Pilih setidaknya satu acara.";
  for (const session of chosen) {
    const count = wholeNumber(draft.sessions[session.eventId]!.count);
    if (count === null || count < 1 || count > total)
      return `Jumlah tamu di ${session.name} harus 1 sampai ${total}.`;
  }
  return null;
}

export function chosenSessions(draft: Draft) {
  return draft.item.sessions
    .filter(({ eventId }) => draft.sessions[eventId]?.chosen)
    .map((session) => ({
      ...session,
      count: Number(draft.sessions[session.eventId]!.count),
    }));
}

export function applyItem(draft: Draft): ApplyItem {
  const { item } = draft;
  const children = wholeNumber(draft.children) ?? 0;
  return {
    invitationId: item.invitationId,
    expectedVersion: item.rsvpVersion,
    eventSelections: chosenSessions(draft).map(({ eventId, count }) => ({
      eventId,
      attending: true,
      expectedAttendeeCount: count,
    })),
    attendees: [
      ...(item.inviteeId
        ? [
            {
              type: "NAMED_INVITEE" as const,
              inviteeId: item.inviteeId,
              quantity: 1,
            },
          ]
        : []),
      ...(item.partnerAllowed && draft.partner
        ? [{ type: "PLUS_ONE" as const, inviteeId: null, quantity: 1 }]
        : []),
      ...(children > 0
        ? [
            {
              type: "ADDITIONAL_CHILD" as const,
              inviteeId: null,
              quantity: children,
            },
          ]
        : []),
    ],
  };
}

export function sessionTotals(drafts: Draft[]) {
  const totals = new Map<
    string,
    { eventId: string; name: string; people: number; households: number }
  >();
  for (const draft of drafts)
    for (const { eventId, name, count } of chosenSessions(draft)) {
      const total = totals.get(eventId) ?? {
        eventId,
        name,
        people: 0,
        households: 0,
      };
      total.people += count;
      total.households += 1;
      totals.set(eventId, total);
    }
  return [...totals.values()];
}

const skipLabels: Record<Skipped["reason"], string> = {
  ANSWERED: "Sudah ada jawaban RSVP",
  ARCHIVED: "Undangan diarsipkan",
  NO_RSVP_SESSION: "Tidak ada acara yang perlu RSVP",
  DISABLED: "Sudah tercatat datang di lokasi",
  NOT_FOUND: "Undangan tidak ditemukan",
};

export function skipReasonLabel(reason: Skipped["reason"]) {
  return skipLabels[reason];
}

// The server message is a backend diagnostic, so it is never shown.
export function failureLabel(result: Failed) {
  if (result.outcome === "SKIPPED" && result.code in skipLabels)
    return skipLabels[result.code as Skipped["reason"]];
  if (result.outcome === "CONFLICT")
    return "RSVP berubah sejak dibuka. Muat ulang untuk melihat data terbaru.";
  return "Data RSVP tidak valid. Periksa jumlah tamu dan acara.";
}
