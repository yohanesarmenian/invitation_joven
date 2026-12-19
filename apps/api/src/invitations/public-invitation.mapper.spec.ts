import { describe, expect, it } from "vitest";
import { mapPublicInvitationResponse } from "./public-invitation.mapper.js";

const richProjection = {
  id: "invitation-private-id",
  displayName: "The Santoso Family",
  greetingName: "Joven and Family",
  rsvpRequired: true,
  rsvpDeadlineAt: new Date("2026-11-01T12:00:00.000Z"),
  rsvpContactPhone: "6281234567890",
  publicTokenHash: "private-lookup-hash",
  publicTokenVersion: 7,
  status: "ACTIVE",
  openCount: 12,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  events: [
    {
      id: "event-reception",
      slug: "reception",
      name: "Reception",
      startsAt: new Date("2026-12-12T12:00:00.000Z"),
      venueName: "Grand Ballroom",
      address: "123 Celebration Avenue",
      googleMapsUrl: "https://maps.example/reception",
      description: "private editorial copy",
      endsAt: new Date("2026-12-12T15:00:00.000Z"),
      displayOrder: 20,
      isActive: true,
      rsvpRequired: true,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    },
    {
      id: "event-ceremony",
      slug: "ceremony",
      name: "Ceremony",
      startsAt: null,
      venueName: null,
      address: null,
      googleMapsUrl: null,
      description: "another private description",
      endsAt: null,
      displayOrder: 10,
      isActive: true,
      rsvpRequired: false,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    },
  ],
  invitees: [
    {
      id: "invitee-child",
      fullName: "Ari Santoso",
      category: "CHILD",
      invitationId: "invitation-private-id",
      displayOrder: 20,
      label: "Youngest",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    },
    {
      id: "invitee-adult",
      fullName: "Bima Santoso",
      category: "ADULT",
      invitationId: "invitation-private-id",
      displayOrder: 10,
      label: "Primary contact",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    },
  ],
  allowPlusOne: true,
  maxAdditionalChildren: 2,
  rsvp: {
    id: "rsvp-private-id",
    invitationId: "invitation-private-id",
    status: "ACCEPTED",
    version: 3,
    notes: "private response notes",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
  },
} as const;

function mapSingleEvent(googleMapsUrl: string | null) {
  const response = mapPublicInvitationResponse({
    displayName: "Guest",
    greetingName: null,
    rsvpRequired: true,
    rsvpDeadlineAt: null,
    rsvpContactPhone: null,
    events: [
      {
        id: "event",
        slug: "event",
        name: "Event",
        endsAt: null,
        startsAt: null,
        venueName: null,
        address: null,
        googleMapsUrl,
        rsvpRequired: true,
      },
    ],
    invitees: [],
    allowPlusOne: false,
    maxAdditionalChildren: 0,
    rsvp: null,
  });

  const [event] = response.invitation.events;

  if (!event) {
    throw new Error("Expected the mapper to emit one event.");
  }

  return event;
}

describe("mapPublicInvitationResponse", () => {
  it("maps the exact public response and serializes dates as ISO strings", () => {
    const response = mapPublicInvitationResponse(richProjection);

    expect(response).toEqual({
      invitation: {
        displayName: "The Santoso Family",
        greetingName: "Joven and Family",
        rsvpRequired: true,
        rsvpDeadlineAt: "2026-11-01T12:00:00.000Z",
        rsvpContactPhone: "6281234567890",
        events: [
          {
            id: "event-reception",
            slug: "reception",
            name: "Reception",
            endsAt: "2026-12-12T15:00:00.000Z",
            startsAt: "2026-12-12T12:00:00.000Z",
            venueName: "Grand Ballroom",
            address: "123 Celebration Avenue",
            googleMapsUrl: "https://maps.example/reception",
            rsvpRequired: true,
          },
          {
            id: "event-ceremony",
            slug: "ceremony",
            name: "Ceremony",
            endsAt: null,
            startsAt: null,
            venueName: null,
            address: null,
            googleMapsUrl: null,
            rsvpRequired: false,
          },
        ],
        invitees: [
          {
            id: "invitee-child",
            fullName: "Ari Santoso",
            category: "CHILD",
          },
          {
            id: "invitee-adult",
            fullName: "Bima Santoso",
            category: "ADULT",
          },
        ],
        rules: {
          allowPlusOne: true,
          maxAdditionalChildren: 2,
        },
        rsvp: {
          status: "ACCEPTED",
          version: 3,
        },
      },
    });
    expect(response.invitation.rsvp).not.toHaveProperty("deadlineAt");
  });

  it("emits null for an absent persisted RSVP and retains every nullable key", () => {
    const response = mapPublicInvitationResponse({
      displayName: "Guest",
      greetingName: null,
      rsvpRequired: true,
      rsvpDeadlineAt: null,
      rsvpContactPhone: null,
      events: [
        {
          id: "event",
          slug: "event",
          name: "Event",
          endsAt: null,
          startsAt: null,
          venueName: null,
          address: null,
          googleMapsUrl: null,
          rsvpRequired: true,
        },
      ],
      invitees: [],
      allowPlusOne: false,
      maxAdditionalChildren: 0,
      rsvp: null,
    });

    expect(response.invitation).toMatchObject({
      greetingName: null,
      rsvpDeadlineAt: null,
      rsvpContactPhone: null,
      rsvp: null,
    });
    expect(response.invitation.events[0]).toEqual({
      id: "event",
      slug: "event",
      name: "Event",
      endsAt: null,
      startsAt: null,
      venueName: null,
      address: null,
      googleMapsUrl: null,
      rsvpRequired: true,
    });
  });

  it("hides the RSVP deadline when the invitation asks for no RSVP", () => {
    const response = mapPublicInvitationResponse({
      ...richProjection,
      rsvpRequired: false,
    });

    expect(response.invitation.rsvpRequired).toBe(false);
    expect(response.invitation.rsvpDeadlineAt).toBeNull();
    expect(response.invitation.events).toHaveLength(2);
  });

  it("preserves retrieval order for events and invitees", () => {
    const response = mapPublicInvitationResponse(richProjection);

    expect(response.invitation.events.map(({ id }) => id)).toEqual([
      "event-reception",
      "event-ceremony",
    ]);
    expect(response.invitation.invitees.map(({ id }) => id)).toEqual([
      "invitee-child",
      "invitee-adult",
    ]);
  });

  it("excludes private invitation, event, invitee, and RSVP metadata", () => {
    const response = mapPublicInvitationResponse(richProjection);

    expect(Object.keys(response.invitation)).toEqual([
      "displayName",
      "greetingName",
      "rsvpRequired",
      "rsvpDeadlineAt",
      "rsvpContactPhone",
      "events",
      "invitees",
      "rules",
      "rsvp",
    ]);
    expect(Object.keys(response.invitation.events[0] ?? {})).toEqual([
      "id",
      "slug",
      "name",
      "startsAt",
      "endsAt",
      "venueName",
      "address",
      "googleMapsUrl",
      "rsvpRequired",
    ]);
    expect(Object.keys(response.invitation.invitees[0] ?? {})).toEqual([
      "id",
      "fullName",
      "category",
    ]);
    expect(Object.keys(response.invitation.rsvp ?? {})).toEqual([
      "status",
      "version",
    ]);

    const serialized = JSON.stringify(response);
    expect(serialized).not.toContain("invitation-private-id");
    expect(serialized).not.toContain("private-lookup-hash");
    expect(serialized).not.toContain("private editorial copy");
    expect(serialized).not.toContain("Primary contact");
    expect(serialized).not.toContain("private response notes");
  });
});

describe("mapPublicInvitationResponse googleMapsUrl safety", () => {
  const cases: ReadonlyArray<
    readonly [label: string, input: string | null, expected: string | null]
  > = [
    [
      "keeps an absolute https URL",
      "https://maps.example/reception",
      "https://maps.example/reception",
    ],
    [
      "keeps an absolute http URL",
      "http://maps.example/reception",
      "http://maps.example/reception",
    ],
    ["keeps null", null, null],
    ["drops an empty string", "", null],
    ["drops a whitespace-only string", "   ", null],
    ["drops javascript:", "javascript:alert(1)", null],
    ["drops data:", "data:text/html,<script>alert(1)</script>", null],
    ["drops file:", "file:///C:/secrets.txt", null],
    ["drops a relative path", "/relative/path", null],
    ["drops a malformed string", "not a url", null],
    ["drops mailto:", "mailto:guest@example.test", null],
    ["drops ftp:", "ftp://maps.example/reception", null],
    ["drops tel:", "tel:+62000000000", null],
    ["drops a custom scheme", "googlemaps://maps.example/reception", null],
    [
      "normalizes an uppercase HTTP(S) scheme",
      "HTTPS://maps.example.test/x",
      new URL("HTTPS://maps.example.test/x").href,
    ],
  ];

  for (const [label, input, expected] of cases) {
    it(label, () => {
      expect(mapSingleEvent(input).googleMapsUrl).toBe(expected);
    });
  }

  it("omits only the unsafe map URL and leaves the rest of the event intact", () => {
    const event = mapSingleEvent("javascript:alert(1)");

    expect(event).toEqual({
      id: "event",
      slug: "event",
      name: "Event",
      endsAt: null,
      startsAt: null,
      venueName: null,
      address: null,
      googleMapsUrl: null,
      rsvpRequired: true,
    });
  });

  it("keeps a valid map URL while leaving the rest of the event intact", () => {
    const event = mapSingleEvent("https://maps.example.test/foo");

    expect(event).toEqual({
      id: "event",
      slug: "event",
      name: "Event",
      endsAt: null,
      startsAt: null,
      venueName: null,
      address: null,
      googleMapsUrl: "https://maps.example.test/foo",
      rsvpRequired: true,
    });
  });
});
