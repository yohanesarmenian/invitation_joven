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
      events: events.map(({ id, name }) => ({
        id,
        name,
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
        side: "GROOM",
        invitations: 60,
        pending: 12,
        accepted: 40,
        declined: 8,
        attendingHeadcount: 96,
      },
    ],
  },
  "/api/admin/reports/households": {
    generatedAt: now,
    page: { number: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
    items: [
      {
        invitationId: "aaaaaaaa-aaaa-4aaa-8aaa-000000000001",
        displayName: "Keluarga Bapak Hendra Wijaya",
        invitationStatus: "ACTIVE",
        rsvpStatus: "ACCEPTED",
        rsvpHouseholdSize: 2,
        dietaryNotes: "Vegetarian",
        eventId: null,
        eventName: null,
        expectedAttendeeCount: null,
        actualAttendeeCount: null,
        checkedInAt: null,
        method: null,
        operatorEmail: null,
      },
    ],
  },
};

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
  response.end(JSON.stringify(reports[path]));
  return true;
}
