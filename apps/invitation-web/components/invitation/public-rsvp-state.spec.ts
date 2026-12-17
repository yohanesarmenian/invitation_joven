import { describe, expect, it } from "vitest";
import { acceptedRsvp, rsvpInvitation } from "./public-rsvp.fixtures";
import {
  awaitsRsvp,
  changePartyMode,
  createRsvpDraft,
  restoreSavedDraft,
  sameAttendance,
  sessionOptions,
  toRsvpRequest,
  validateRsvpDraft,
} from "./public-rsvp-state";

const uniform = {
  ...acceptedRsvp,
  partyMode: "FAMILY" as const,
  eventSelections: acceptedRsvp.eventSelections.map((item) => ({
    ...item,
    expectedAttendeeCount: 4,
  })),
};

describe("conditional RSVP draft", () => {
  it("starts unanswered and requires a session and party before accepting", () => {
    const draft = createRsvpDraft(null);
    expect(draft.status).toBe("");
    expect(draft.sessionIds).toEqual([]);
    expect(draft.namedInviteeIds).toEqual([]);
    expect(validateRsvpDraft(draft, rsvpInvitation)).toMatch(
      /pilih apakah Anda dapat hadir/,
    );
    expect(
      validateRsvpDraft({ ...draft, status: "ACCEPTED" }, rsvpInvitation),
    ).toMatch(/sesi pernikahan/);
    expect(() => toRsvpRequest({ ...draft, status: "ACCEPTED" }, null)).toThrow(
      "party choice",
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
  it("reopens an explicit family with the exact identities, quantities and sessions", () => {
    const draft = restoreSavedDraft(rsvpInvitation, uniform)!;
    expect(draft).toMatchObject({
      partyMode: "FAMILY",
      namedInviteeIds: ["invitee-1"],
      additionalChildren: 2,
      plusOne: true,
      dietaryNotes: "No seafood",
    });
    expect(toRsvpRequest(draft, 7)).toEqual({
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
  });
  it("recognizes a saved family of one without guessing Alone", () => {
    const saved = {
      ...uniform,
      attendeeQuantityTotal: 1,
      attendees: [uniform.attendees[0]!],
      eventSelections: uniform.eventSelections.map((event) => ({
        ...event,
        expectedAttendeeCount: 1,
      })),
    };
    expect(restoreSavedDraft(rsvpInvitation, saved)?.partyMode).toBe("FAMILY");
  });
  it("treats unequal counts, unnamed companions and missing identities as unsupported", () => {
    expect(
      restoreSavedDraft(rsvpInvitation, {
        ...acceptedRsvp,
        partyMode: "FAMILY",
      }),
    ).toBeNull();
    expect(
      restoreSavedDraft(rsvpInvitation, {
        ...uniform,
        attendees: [
          { type: "UNNAMED_COMPANION", inviteeId: null, quantity: 4 },
        ],
      }),
    ).toBeNull();
    expect(
      restoreSavedDraft(rsvpInvitation, { ...uniform, partyMode: undefined }),
    ).toBeNull();
    expect(
      restoreSavedDraft({ ...rsvpInvitation, invitees: [] }, uniform),
    ).toBeNull();
  });
  it("preserves selected identity by ID with reordered inputs", () => {
    const second = {
      id: "adult-2",
      fullName: "Second adult",
      category: "ADULT" as const,
    };
    const invitation = {
      ...rsvpInvitation,
      invitees: [...rsvpInvitation.invitees, second].reverse(),
    };
    const draft = changePartyMode(
      { ...createRsvpDraft(null), status: "ACCEPTED", sessionIds: ["event-2"] },
      invitation,
      "ALONE",
    );
    expect(draft.namedInviteeIds).toEqual([]);
    const selected = { ...draft, namedInviteeIds: [second.id] };
    expect(toRsvpRequest(selected, null).attendees).toEqual([
      { type: "NAMED_INVITEE", inviteeId: second.id, quantity: 1 },
    ]);
  });
  it("handles children without a companion and derives the same count per session", () => {
    const family = {
      ...restoreSavedDraft(rsvpInvitation, uniform)!,
      plusOne: false,
      namedInviteeIds: ["invitee-1", "invitee-2"],
    };
    expect(validateRsvpDraft(family, rsvpInvitation)).toBeNull();
    expect(
      toRsvpRequest(family, 7).eventSelections.map(
        ({ expectedAttendeeCount }) => expectedAttendeeCount,
      ),
    ).toEqual([4, 4]);
  });
  it("clears children and companions when switching branches and keeps decline empty", () => {
    const family = restoreSavedDraft(rsvpInvitation, uniform)!;
    const plusOne = changePartyMode(family, rsvpInvitation, "PLUS_ONE");
    expect(toRsvpRequest(plusOne, 7).attendees.map(({ type }) => type)).toEqual(
      ["NAMED_INVITEE", "PLUS_ONE"],
    );
    const alone = changePartyMode(plusOne, rsvpInvitation, "ALONE");
    expect(toRsvpRequest(alone, 7).attendees).toHaveLength(1);
    expect(toRsvpRequest({ ...family, status: "DECLINED" }, 7)).toEqual({
      expectedVersion: 7,
      status: "DECLINED",
      attendees: [],
      eventSelections: [],
      dietaryNotes: null,
    });
  });
  it("rejects stale allowances and invalid counts without changing data", () => {
    const family = restoreSavedDraft(rsvpInvitation, uniform)!;
    for (const additionalChildren of [-1, 1.5, 6, Number.NaN]) {
      expect(
        validateRsvpDraft({ ...family, additionalChildren }, rsvpInvitation),
      ).toMatch(/jumlah anak \(0 sampai 5\)/);
    }
    expect(
      validateRsvpDraft(family, {
        ...rsvpInvitation,
        rules: { ...rsvpInvitation.rules, allowPlusOne: false },
      }),
    ).toMatch(/tamu dewasa tambahan/);
    expect(
      validateRsvpDraft(
        { ...family, dietaryNotes: "x".repeat(501) },
        rsvpInvitation,
      ),
    ).toMatch(/500/);
  });
});

describe("household child count", () => {
  const start = {
    ...createRsvpDraft(null),
    status: "ACCEPTED" as const,
    sessionIds: ["event-1"],
  };
  const withStored = (maxAdditionalChildren: number, allowPlusOne = true) => ({
    ...rsvpInvitation,
    rules: { allowPlusOne, maxAdditionalChildren },
  });
  it("prefills a new family with the stored count and the companion", () => {
    const family = changePartyMode(start, withStored(2), "FAMILY");
    expect(family).toMatchObject({ additionalChildren: 2, plusOne: true });
    expect(changePartyMode(start, withStored(2, false), "FAMILY").plusOne).toBe(
      false,
    );
    expect(
      validateRsvpDraft({ ...family, additionalChildren: 3 }, withStored(2)),
    ).toBeNull();
  });
  it("limits the count to max(5, stored)", () => {
    const blank = changePartyMode(start, withStored(0), "FAMILY");
    expect(blank.additionalChildren).toBe(0);
    for (const additionalChildren of [0, 1, 5])
      expect(
        validateRsvpDraft({ ...blank, additionalChildren }, withStored(0)),
      ).toBeNull();
    expect(
      validateRsvpDraft({ ...blank, additionalChildren: 6 }, withStored(0)),
    ).toMatch(/jumlah anak/);
    const seven = changePartyMode(start, withStored(7), "FAMILY");
    expect(seven.additionalChildren).toBe(7);
    expect(validateRsvpDraft(seven, withStored(7))).toBeNull();
    expect(
      validateRsvpDraft({ ...seven, additionalChildren: 8 }, withStored(7)),
    ).toMatch(/0 sampai 7/);
  });
  it("accepts a family with no children and no companion", () => {
    const family = changePartyMode(start, withStored(0, false), "FAMILY");
    expect(family).toMatchObject({
      namedInviteeIds: ["invitee-1"],
      plusOne: false,
      additionalChildren: 0,
    });
    expect(validateRsvpDraft(family, withStored(0, false))).toBeNull();
  });
  it("restores the saved family answer, not the stored default", () => {
    const invitation = withStored(4);
    const saved = restoreSavedDraft(invitation, uniform)!;
    expect(saved).toMatchObject({ additionalChildren: 2, plusOne: true });
    const away = changePartyMode(saved, invitation, "ALONE", saved);
    expect(away).toMatchObject({ additionalChildren: 0, plusOne: false });
    const back = changePartyMode(
      { ...away, plusOne: false },
      invitation,
      "FAMILY",
      saved,
    );
    expect(back).toMatchObject({ additionalChildren: 2, plusOne: true });
    const savedAlone = { ...saved, partyMode: "ALONE" as const };
    expect(
      changePartyMode(away, invitation, "FAMILY", savedAlone)
        .additionalChildren,
    ).toBe(4);
  });
  it("does not pre-check the companion when two named adults could both come", () => {
    const invitation = {
      ...withStored(1),
      invitees: [
        ...rsvpInvitation.invitees,
        { id: "adult-2", fullName: "Sam Guest", category: "ADULT" as const },
      ],
    };
    expect(changePartyMode(start, invitation, "FAMILY").plusOne).toBe(false);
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
