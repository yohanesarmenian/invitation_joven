import { describe, expect, it } from "vitest";
import { acceptedRsvp, rsvpInvitation } from "./public-rsvp.fixtures";
import {
  acceptRsvp,
  awaitsRsvp,
  createRsvpDraft,
  restoreSavedDraft,
  sameAttendance,
  sessionOptions,
  toRsvpRequest,
  totalLabel,
  validateRsvpDraft,
  type RsvpDraft,
} from "./public-rsvp-state";

const uniform = {
  ...acceptedRsvp,
  partyMode: "FAMILY" as const,
  eventSelections: acceptedRsvp.eventSelections.map((item) => ({
    ...item,
    expectedAttendeeCount: 4,
  })),
};
const withRules = (maxAdditionalChildren: number, allowPlusOne = true) => ({
  ...rsvpInvitation,
  rules: { allowPlusOne, maxAdditionalChildren },
});
const accept = (
  invitation: typeof rsvpInvitation,
  saved?: RsvpDraft | null,
): RsvpDraft =>
  acceptRsvp(
    { ...createRsvpDraft(null), sessionIds: ["event-1"] },
    invitation,
    saved,
  );
const party = (
  invitation: typeof rsvpInvitation,
  plusOne: boolean,
  additionalChildren: number,
) => ({ ...accept(invitation), plusOne, additionalChildren });

describe("RSVP draft", () => {
  it("starts unanswered and requires a session before accepting", () => {
    const draft = createRsvpDraft(null);
    expect(draft.status).toBe("");
    expect(draft.sessionIds).toEqual([]);
    expect(validateRsvpDraft(draft, rsvpInvitation)).toMatch(
      /pilih apakah Anda dapat hadir/,
    );
    expect(
      validateRsvpDraft({ ...draft, status: "ACCEPTED" }, rsvpInvitation),
    ).toMatch(/sesi pernikahan/);
    expect(() => toRsvpRequest(draft, rsvpInvitation, null)).toThrow(
      "attendance choice",
    );
  });
  it("uses configured labels and stable IDs without classifying the names", () => {
    const [ceremony, reception] = rsvpInvitation.events;
    expect(sessionOptions([reception!, ceremony!])).toEqual([
      { label: "Reception", ids: ["event-2"] },
      { label: "Holy Matrimony", ids: ["event-1"] },
      { label: "Reception & Holy Matrimony", ids: ["event-2", "event-1"] },
    ]);
    expect(sessionOptions([reception!])).toEqual([
      { label: "Reception", ids: ["event-2"] },
    ]);
    expect(
      sessionOptions([ceremony!, { id: "other", name: "Dinner" }])[2],
    ).toEqual({ label: "Holy Matrimony & Dinner", ids: ["event-1", "other"] });
    expect(sessionOptions([ceremony!, { ...ceremony! }])).toEqual([]);
    expect(
      sessionOptions([ceremony!, reception!, { id: "other", name: "Dinner" }]),
    ).toEqual([]);
    expect(
      sessionOptions([
        { id: "c", slug: "pemberkatan", name: "Church service" },
        { id: "r", slug: "resepsi", name: "Dinner" },
      ]).map(({ ids }) => ids),
    ).toEqual([["c"], ["r"], ["c", "r"]]);
  });
  it("reopens a saved party with the exact quantities and sessions", () => {
    const draft = restoreSavedDraft(rsvpInvitation, uniform)!;
    expect(draft).toEqual({
      status: "ACCEPTED",
      sessionIds: ["event-1", "event-2"],
      plusOne: true,
      additionalChildren: 2,
      dietaryNotes: "No seafood",
    });
    expect(toRsvpRequest(draft, rsvpInvitation, 7)).toEqual({
      status: "ACCEPTED",
      partyMode: "FAMILY",
      expectedVersion: 7,
      attendees: uniform.attendees,
      eventSelections: uniform.eventSelections,
      dietaryNotes: "No seafood",
    });
    expect(
      sameAttendance({ ...draft, dietaryNotes: "Different notes" }, draft),
    ).toBe(true);
    expect(sameAttendance({ ...draft, plusOne: false }, draft)).toBe(false);
  });
  it("does not restore a party this form cannot show", () => {
    const twoNamed = {
      ...uniform,
      attendees: [
        ...uniform.attendees,
        { type: "NAMED_INVITEE" as const, inviteeId: "invitee-2", quantity: 1 },
      ],
    };
    for (const saved of [
      { ...acceptedRsvp, partyMode: "FAMILY" as const },
      twoNamed,
      {
        ...uniform,
        attendees: [
          { type: "UNNAMED_COMPANION" as const, inviteeId: null, quantity: 4 },
        ],
      },
      {
        ...uniform,
        attendees: [
          { type: "NAMED_INVITEE" as const, inviteeId: "other", quantity: 1 },
          ...uniform.attendees.slice(1),
        ],
      },
    ])
      expect(restoreSavedDraft(rsvpInvitation, saved)).toBeNull();
    expect(
      restoreSavedDraft({ ...rsvpInvitation, invitees: [] }, uniform),
    ).toBeNull();
  });
  it("names only the first invitee when an invitation carries more", () => {
    const invitation = {
      ...rsvpInvitation,
      invitees: [
        ...rsvpInvitation.invitees,
        { id: "invitee-2", fullName: "Sam Guest", category: "ADULT" as const },
      ],
    };
    expect(
      toRsvpRequest(party(invitation, false, 0), invitation, null).attendees,
    ).toEqual([{ type: "NAMED_INVITEE", inviteeId: "invitee-1", quantity: 1 }]);
  });
  it("keeps decline empty", () => {
    const declined = { ...party(rsvpInvitation, true, 2), status: "DECLINED" };
    expect(toRsvpRequest(declined as RsvpDraft, rsvpInvitation, 7)).toEqual({
      expectedVersion: 7,
      status: "DECLINED",
      attendees: [],
      eventSelections: [],
      dietaryNotes: null,
    });
  });
  it("rejects invalid counts, a disallowed partner and long notes", () => {
    const draft = party(rsvpInvitation, true, 2);
    for (const additionalChildren of [-1, 1.5, 6, Number.NaN])
      expect(
        validateRsvpDraft({ ...draft, additionalChildren }, rsvpInvitation),
      ).toMatch(/jumlah anak \(0 sampai 5\)/);
    expect(validateRsvpDraft(draft, withRules(2, false))).toMatch(
      /tamu dewasa tambahan/,
    );
    expect(
      validateRsvpDraft(
        { ...draft, dietaryNotes: "x".repeat(501) },
        rsvpInvitation,
      ),
    ).toMatch(/500/);
    expect(
      validateRsvpDraft(draft, { ...rsvpInvitation, invitees: [] }),
    ).toMatch(/belum mencantumkan nama tamu/);
  });
});

describe("guest party", () => {
  it("starts with the partner off and the estimated children", () => {
    expect(accept(withRules(2))).toMatchObject({
      status: "ACCEPTED",
      plusOne: false,
      additionalChildren: 2,
    });
    expect(validateRsvpDraft(accept(withRules(2)), withRules(2))).toBeNull();
    expect(accept(withRules(0)).additionalChildren).toBe(0);
  });

  it("keeps partner and children independent under the derived mode", () => {
    const invitation = withRules(2);
    const cases = [
      [true, 2, "FAMILY", 4],
      [true, 0, "PLUS_ONE", 2],
      [false, 0, "ALONE", 1],
      [false, 3, "FAMILY", 4],
    ] as const;
    for (const [plusOne, children, mode, total] of cases) {
      const request = toRsvpRequest(
        party(invitation, plusOne, children),
        invitation,
        null,
      );
      expect(
        validateRsvpDraft(party(invitation, plusOne, children), invitation),
      ).toBeNull();
      expect(request.partyMode).toBe(mode);
      expect(request.attendees[0]).toEqual({
        type: "NAMED_INVITEE",
        inviteeId: "invitee-1",
        quantity: 1,
      });
      expect(request.eventSelections[0]?.expectedAttendeeCount).toBe(total);
    }
  });

  it.each([
    [2, 5, null],
    [2, 6, "jumlah anak (0 sampai 5)"],
    [0, 5, null],
    [7, 7, null],
    [7, 8, "jumlah anak (0 sampai 7)"],
    [2, -1, "jumlah anak (0 sampai 5)"],
  ])("estimate %i allows %i children: %s", (estimate, children, issue) => {
    const invitation = withRules(estimate);
    const result = validateRsvpDraft(
      party(invitation, false, children),
      invitation,
    );
    if (issue) expect(result).toContain(issue);
    else expect(result).toBeNull();
  });

  it("restores a saved answer over the estimate, including zero children", () => {
    const invitation = withRules(2);
    const saved = restoreSavedDraft(invitation, {
      ...acceptedRsvp,
      partyMode: "PLUS_ONE",
      attendeeQuantityTotal: 2,
      attendees: acceptedRsvp.attendees.slice(0, 2),
      eventSelections: [
        { eventId: "event-1", attending: true, expectedAttendeeCount: 2 },
      ],
    });
    expect(saved).toMatchObject({ plusOne: true, additionalChildren: 0 });
    expect(accept(invitation, saved)).toMatchObject({
      plusOne: true,
      additionalChildren: 0,
    });
    // A declined answer is not a party to restore.
    expect(
      accept(invitation, { ...saved!, status: "DECLINED" }).additionalChildren,
    ).toBe(2);
  });

  it("shows 1 orang alone and splits adults and children only with children", () => {
    const invitation = withRules(0);
    expect(totalLabel(party(invitation, false, 0))).toBe(
      "Total hadir: 1 orang",
    );
    expect(totalLabel(party(invitation, true, 0))).toBe("Total hadir: 2 orang");
    expect(totalLabel(party(invitation, false, 2))).toBe(
      "Total hadir: 3 orang (1 dewasa, 2 anak)",
    );
    expect(totalLabel(party(invitation, true, 2))).toBe(
      "Total hadir: 4 orang (2 dewasa, 2 anak)",
    );
  });
});

describe("awaitsRsvp", () => {
  const read = { canEdit: true, editBlockedReason: null, checkinPass: null };
  it("asks for a first answer while RSVP is open", () => {
    expect(awaitsRsvp(null)).toBe(true);
    expect(awaitsRsvp({ ...read, rsvp: null })).toBe(true);
    expect(
      awaitsRsvp({ ...read, rsvp: { ...acceptedRsvp, status: "PENDING" } }),
    ).toBe(true);
  });
  it("stops asking once answered or locked", () => {
    for (const status of ["ACCEPTED", "DECLINED"] as const)
      expect(awaitsRsvp({ ...read, rsvp: { ...acceptedRsvp, status } })).toBe(
        false,
      );
    expect(
      awaitsRsvp({
        ...read,
        canEdit: false,
        editBlockedReason: "DEADLINE_PASSED",
        rsvp: null,
      }),
    ).toBe(false);
  });
});
