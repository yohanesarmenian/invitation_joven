import type { IncomingMessage, ServerResponse } from "node:http";

// Report reads. Only "reports-server*" and list-owner sessions get data; other
// specs (owner@example.com) keep stubbing the browser calls with page.route.
const now = "2026-12-09T03:00:00.000Z";
/** The general first-reply deadline; invitations without their own follow it. */
export const MOCK_GENERAL_DEADLINE = "2026-12-25T16:59:00.000Z";
const events = [
  { id: "event-1", name: "Sakramen Pernikahan", isActive: true },
  { id: "event-2", name: "Resepsi Pernikahan", isActive: true },
];
const reports: Record<string, unknown> = {
  "/api/admin/reports/catering/live": {
    generatedAt: now,
    eventId: null,
    includeArchived: false,
    totals: {
      households: 124,
      namedInvitees: 286,
      accepted: 64,
      declined: 18,
      pending: 42,
      notRequired: 0,
      events: events.map(({ id, name }) => ({
        id,
        name,
        rsvpRequired: true,
        expected: 160,
        rsvpExpected: 148,
        capacityAdjustment: 12,
        actual: 0,
        partialHouseholds: 3,
        walkinActual: 0,
      })),
    },
  },
  "/api/admin/reports/catering/snapshots": [],
  "/api/admin/rsvp-policy": {
    version: 1,
    allowLateEdits: false,
    initialDeadlineAt: MOCK_GENERAL_DEADLINE,
    finalEditDeadlineAt: null,
    rsvpContactPhone: null,
    activeExceptionCount: 0,
    activeExceptions: [],
  },
  "/api/admin/reports/summary": {
    generatedAt: now,
    archived: "exclude",
    events: events.map((event) => ({
      ...event,
      expectedAttendeeCount: 148,
      actualAttendeeCount: 0,
      expectedHouseholds: 64,
      checkedInHouseholds: 0,
      notArrivedHouseholds: 64,
    })),
    sides: [
      {
        // Matches the Rincian rows below, so the status tab counts line up.
        side: "GROOM",
        invitations: 5,
        pending: 2,
        accepted: 2,
        declined: 1,
        notRequired: 0,
        attendingHeadcount: 5,
      },
    ],
  },
  "/api/admin/reports/households": {
    generatedAt: now,
    page: { number: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
    items: [],
  },
};

const row = (
  id: number,
  displayName: string,
  rsvpStatus: "ACCEPTED" | "PENDING" | "DECLINED",
  people: Partial<{
    rsvpId: string | null;
    adultCount: number;
    childCount: number;
    eventCounts: { eventId: string; expectedAttendeeCount: number }[];
    dietaryNotes: string | null;
  }> = {},
) => ({
  invitationId: `aaaaaaaa-aaaa-4aaa-8aaa-${String(id).padStart(12, "0")}`,
  rsvpId: `cccccccc-cccc-4ccc-8ccc-${String(id).padStart(12, "0")}`,
  displayName,
  invitationStatus: "ACTIVE",
  rsvpStatus,
  rsvpRequired: true,
  adultCount: 0,
  childCount: 0,
  dietaryNotes: null,
  ...people,
  eventCounts: (people.eventCounts ?? []).map((count) => ({
    ...count,
    rsvpRequired: true,
  })),
  rsvpHouseholdSize: (people.adultCount ?? 0) + (people.childCount ?? 0),
  eventId: null,
  eventName: null,
  expectedAttendeeCount: null,
  actualAttendeeCount: null,
  checkedInAt: null,
  method: null,
  operatorEmail: null,
});
// The Rincian rows: Hadir in both events, Hadir in one, a pending RSVP, one
// invitation without an RSVP row yet, and a decline.
const households = [
  row(1, "Keluarga Bapak Hendra Wijaya", "ACCEPTED", {
    adultCount: 2,
    childCount: 2,
    eventCounts: [
      { eventId: "event-1", expectedAttendeeCount: 4 },
      { eventId: "event-2", expectedAttendeeCount: 3 },
    ],
    dietaryNotes:
      "Vegetarian untuk dua orang dewasa, satu anak alergi kacang tanah dan udang, mohon kursi dekat pintu keluar karena membawa kereta bayi.",
  }),
  row(2, "Ibu Sari Lestari", "ACCEPTED", {
    adultCount: 1,
    eventCounts: [{ eventId: "event-2", expectedAttendeeCount: 1 }],
    dietaryNotes: "Tanpa gula",
  }),
  row(3, "Bapak Yusuf", "PENDING"),
  row(4, "Keluarga Tono", "PENDING", { rsvpId: null }),
  row(5, "Keluarga Rudi", "DECLINED"),
];

export async function mockReports(
  request: IncomingMessage,
  response: ServerResponse,
  session?: { email: string },
) {
  const path = request.url?.split("?")[0] ?? "";
  if (request.method !== "GET" || !(path in reports)) return false;
  // The import page reads only the RSVP policy for its deadline hint.
  // "-batas" owners read the policy so the detail can name the general deadline.
  const manager =
    path === "/api/admin/rsvp-policy" &&
    (session?.email === "invitation-manager@example.com" ||
      !!session?.email.includes("-batas"));
  if (
    !manager &&
    !session?.email.startsWith("reports-server") &&
    session?.email !== "list-owner@example.com"
  ) {
    response.statusCode = 503;
    response.end(
      JSON.stringify({
        error: { code: "UNAVAILABLE", message: "Mock", details: null },
      }),
    );
    return true;
  }
  if (path === "/api/admin/reports/households") {
    const status = new URL(request.url!, "http://localhost").searchParams.get(
      "rsvpStatus",
    );
    const items = households.filter(
      (item) => !status || item.rsvpStatus === status,
    );
    response.end(
      JSON.stringify({
        generatedAt: now,
        page: {
          number: 1,
          pageSize: 25,
          totalItems: items.length,
          totalPages: 1,
        },
        items,
      }),
    );
    return true;
  }
  response.end(JSON.stringify(reports[path]));
  return true;
}
