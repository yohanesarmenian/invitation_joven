import type { IncomingMessage, ServerResponse } from "node:http";

const event = (
  index: number,
  name: string,
  fields: Record<string, unknown>,
  overview: Record<string, unknown>,
) => ({
  id: `cccccccc-cccc-4ccc-8ccc-00000000000${index}`,
  slug: name.toLowerCase().replaceAll(" ", "-"),
  name,
  description: null,
  venueName: null,
  address: null,
  googleMapsUrl: null,
  startsAt: null,
  endsAt: null,
  displayOrder: index,
  version: 1,
  isActive: true,
  rsvpRequired: true,
  usage: { invitations: 0, rsvps: 0, checkins: 0 },
  ...fields,
  overview: {
    activeEligibleHouseholds: 0,
    acceptedHouseholds: 0,
    confirmedPeople: 0,
    parking: "missing",
    rundown: "missing",
    ...overview,
  },
});

// The first id matches navigation.e2e's event-content stub.
const items = [
  event(
    1,
    "Resepsi",
    {
      startsAt: "2027-02-14T03:00:00Z",
      endsAt: "2027-02-14T05:00:00Z",
      venueName: "Gedung Serbaguna",
      usage: { invitations: 12, rsvps: 8, checkins: 0 },
    },
    {
      activeEligibleHouseholds: 12,
      acceptedHouseholds: 6,
      confirmedPeople: 14,
      parking: "published",
      rundown: "draft",
    },
  ),
  event(
    2,
    "Pemberkatan",
    {
      startsAt: "2027-02-14T01:00:00Z",
      venueName: "Gereja Santo Yosef",
    },
    { activeEligibleHouseholds: 8, confirmedPeople: 9, parking: "changed" },
  ),
  event(3, "Makan malam keluarga", { isActive: false }, {}),
];

export async function mockEvents(
  request: IncomingMessage,
  response: ServerResponse,
  session?: { email: string; role: string; mustChangePassword: boolean },
) {
  if (request.url !== "/api/admin/event-management" || request.method !== "GET")
    return false;
  if (!session || session.role !== "OWNER" || session.mustChangePassword) {
    response.statusCode = session ? 403 : 401;
    response.end(
      JSON.stringify({
        error: {
          code: session ? "FORBIDDEN" : "UNAUTHENTICATED",
          message: "Private diagnostic",
          details: null,
        },
      }),
    );
    return true;
  }
  // no-rsvp-*: Pemberkatan asks for no RSVP (event-rsvp-optional.e2e).
  response.end(
    JSON.stringify({
      items: session.email.startsWith("no-rsvp")
        ? items.map((item) =>
            item.name === "Pemberkatan"
              ? { ...item, rsvpRequired: false }
              : item,
          )
        : items,
    }),
  );
  return true;
}
