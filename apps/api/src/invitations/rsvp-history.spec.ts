import { describe, expect, it } from "vitest";
import {
  describeRsvpHistory,
  rsvpHistoryDiff,
  sameRsvpValues,
  type RsvpHistoryValues,
} from "./rsvp-history.js";

const saved: RsvpHistoryValues = {
  status: "ACCEPTED",
  dietaryNotes: null,
  submittedByAdminUserId: null,
  overrideReason: null,
  attendees: [
    {
      type: "NAMED_INVITEE",
      inviteeId: "guest-a",
      name: "Synthetic Guest",
      quantity: 1,
    },
    {
      type: "ADDITIONAL_CHILD",
      inviteeId: null,
      name: "Additional children",
      quantity: 2,
    },
  ],
  eventSelections: [
    {
      eventId: "event-a",
      name: "Synthetic wedding",
      attending: true,
      expectedAttendeeCount: 3,
    },
  ],
};

describe("RSVP audit normalization", () => {
  it("ignores row order, labels and equivalent split child quantities for no-ops", () => {
    expect(
      sameRsvpValues(saved, {
        ...saved,
        attendees: [
          { type: "ADDITIONAL_CHILD", inviteeId: null, name: "", quantity: 1 },
          { type: "ADDITIONAL_CHILD", inviteeId: null, name: "", quantity: 1 },
          { ...saved.attendees[0]!, name: "Renamed label" },
        ],
      }),
    ).toBe(true);
  });

  it("records a change of guest identity even when display names are identical", () => {
    const updated = {
      ...saved,
      attendees: [
        { ...saved.attendees[0]!, inviteeId: "guest-b" },
        saved.attendees[1]!,
      ],
    };
    expect(sameRsvpValues(saved, updated)).toBe(false);
    expect(
      rsvpHistoryDiff(saved, updated).map((change) => change.field),
    ).toContain("attendees");
  });

  it("treats omitted and explicit zero-count non-attending events as equivalent", () => {
    const updated = {
      ...saved,
      eventSelections: [
        ...saved.eventSelections,
        {
          eventId: "event-b",
          name: "Not selected",
          attending: false,
          expectedAttendeeCount: 0,
        },
      ],
    };
    expect(sameRsvpValues(saved, updated)).toBe(true);
    expect(rsvpHistoryDiff(saved, updated)).toEqual([]);
  });

  it("records counts, selections, dietary needs, attribution and reason as meaningful state", () => {
    const updated: RsvpHistoryValues = {
      ...saved,
      attendees: [saved.attendees[0]!],
      eventSelections: [
        { ...saved.eventSelections[0]!, expectedAttendeeCount: 1 },
      ],
      dietaryNotes: "Vegetarian",
      submittedByAdminUserId: "synthetic-owner",
      overrideReason: "Guest called reception",
    };
    expect(sameRsvpValues(saved, updated)).toBe(false);
    expect(
      rsvpHistoryDiff(saved, updated).map((change) => change.field),
    ).toEqual([
      "attendees",
      "expectedAttendance",
      "events",
      "dietaryNotes",
      "attribution",
      "overrideReason",
    ]);
    expect(rsvpHistoryDiff(null, saved)).toContainEqual({
      field: "status",
      label: "Attendance",
      before: "Not responded",
      after: "ACCEPTED",
    });
  });
});

describe("describeRsvpHistory", () => {
  const accepted = {
    ...saved,
    partyMode: "FAMILY",
    attendees: [
      {
        type: "NAMED_INVITEE",
        inviteeId: "a",
        name: "Budi & Sisca",
        quantity: 2,
      },
      { type: "ADDITIONAL_CHILD", inviteeId: null, name: "", quantity: 4 },
    ],
    eventSelections: [
      {
        eventId: "e2",
        name: "Sakramen Pernikahan",
        attending: true,
        expectedAttendeeCount: 6,
      },
      {
        eventId: "e1",
        name: "Resepsi Pernikahan",
        attending: true,
        expectedAttendeeCount: 6,
      },
      {
        eventId: "e3",
        name: "Not chosen",
        attending: false,
        expectedAttendeeCount: 0,
      },
    ],
  };

  it("summarizes a first answer without arrows", () => {
    expect(describeRsvpHistory(null, accepted)).toEqual({
      summary: [
        "Hadir · 6 orang (2 dewasa, 4 anak) · Sakramen Pernikahan 6 · Resepsi Pernikahan 6",
      ],
      changes: [],
    });
    expect(
      describeRsvpHistory(undefined, {
        ...accepted,
        dietaryNotes: "Vegetarian",
      }).summary[1],
    ).toBe("Catatan makanan: Vegetarian");
    expect(
      describeRsvpHistory(null, {
        status: "DECLINED",
        attendees: [],
        eventSelections: [],
        dietaryNotes: "Vegetarian",
      }),
    ).toEqual({ summary: ["Tidak hadir"], changes: [] });
  });

  it("lists only the fields that changed, without raw codes or attribution", () => {
    const updated = {
      ...accepted,
      partyMode: "PLUS_ONE",
      submittedByAdminUserId: "owner",
      overrideReason: "Called",
      attendees: [
        accepted.attendees[0]!,
        { ...accepted.attendees[1]!, quantity: 2 },
      ],
      eventSelections: [
        { ...accepted.eventSelections[0]!, expectedAttendeeCount: 4 },
        { ...accepted.eventSelections[1]!, expectedAttendeeCount: 4 },
      ],
    };
    expect(describeRsvpHistory(accepted, updated)).toEqual({
      summary: [],
      changes: [
        {
          field: "total",
          label: "Jumlah hadir",
          before: "6 orang",
          after: "4 orang",
        },
        { field: "children", label: "Anak", before: "4 anak", after: "2 anak" },
        {
          field: "events",
          label: "Acara",
          before: "Sakramen Pernikahan 6 · Resepsi Pernikahan 6",
          after: "Sakramen Pernikahan 4 · Resepsi Pernikahan 4",
        },
      ],
    });
  });

  it("shows only attendance and dietary notes when the answer is no longer Hadir", () => {
    expect(
      describeRsvpHistory(accepted, {
        status: "DECLINED",
        attendees: [],
        eventSelections: [],
        dietaryNotes: "Halal",
      }).changes,
    ).toEqual([
      {
        field: "status",
        label: "Kehadiran",
        before: "Hadir",
        after: "Tidak hadir",
      },
      {
        field: "dietaryNotes",
        label: "Catatan makanan",
        before: "Tidak ada",
        after: "Halal",
      },
    ]);
  });

  it("keeps the answer visible when only attribution changed", () => {
    expect(
      describeRsvpHistory(accepted, { ...accepted, overrideReason: "Again" }),
    ).toEqual(describeRsvpHistory(null, accepted));
  });

  it("reads legacy and malformed snapshots without throwing", () => {
    const legacy = {
      status: "ACCEPTED",
      partyMode: "PLUS_ONE",
      attendees: [
        { type: "NAMED_INVITEE", name: "Budi" },
        { type: "NAMED_INVITEE", name: "Sisca", quantity: 1 },
        { type: "CHILD", name: "Ani", quantity: 1 },
        { type: "PLUS_ONE", quantity: 1 },
        null,
        "junk",
      ],
      eventSelections: [{ name: "Resepsi", attending: true }, 7],
    };
    expect(describeRsvpHistory(null, legacy).summary).toEqual([
      "Hadir · 4 orang (3 dewasa, 1 anak) · Resepsi 0",
    ]);
    expect(
      describeRsvpHistory({ status: "FAMILY" }, legacy).changes[0],
    ).toEqual({
      field: "status",
      label: "Kehadiran",
      before: "Belum menjawab",
      after: "Hadir",
    });
    for (const value of [null, undefined, 3, "x", [], { attendees: "x" }])
      expect(() => describeRsvpHistory(value, value)).not.toThrow();
    expect(describeRsvpHistory(null, [])).toEqual({ summary: [], changes: [] });
  });
});
