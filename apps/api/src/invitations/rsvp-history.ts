import { isDeepStrictEqual } from "node:util";
import type {
  Prisma,
  RSVPPublicPartyMode,
} from "../generated/prisma/client.js";

const PARTY_LABELS = {
  ALONE: "On my own",
  FAMILY: "Family",
  PLUS_ONE: "Plus-one",
};

export type RsvpHistoryValues = {
  status: string;
  attendees: {
    type: string;
    inviteeId: string | null;
    name: string;
    quantity: number;
  }[];
  eventSelections: {
    eventId: string;
    name: string;
    attending: boolean;
    expectedAttendeeCount: number;
  }[];
  dietaryNotes: string | null;
  partyMode?: RSVPPublicPartyMode;
  guestSelfServiceDisabled?: true;
  submittedByAdminUserId: string | null;
  overrideReason: string | null;
};
export type RsvpHistoryChange = {
  field: string;
  label: string;
  before: string;
  after: string;
};

export async function readConfirmedPartyMode(
  tx: Prisma.TransactionClient,
  rsvpId: string,
  revision: number,
  mode: RSVPPublicPartyMode | null | undefined,
): Promise<RSVPPublicPartyMode | undefined> {
  if (!mode) return undefined;
  // Legacy writers record the new revision without a mode and leave the column alone.
  const change = await tx.rsvpChangeEvent.findUnique({
    where: { rsvpId_revision: { rsvpId, revision } },
    select: { updatedValues: true },
  });
  const values = change?.updatedValues;
  return values &&
    typeof values === "object" &&
    !Array.isArray(values) &&
    values.status === "ACCEPTED" &&
    values.partyMode === mode
    ? mode
    : undefined;
}

const rsvpHistorySelect = {
  id: true,
  version: true,
  status: true,
  submittedAt: true,
  dietaryNotes: true,
  publicPartyMode: true,
  guestSelfServiceDisabled: true,
  submittedByAdminUserId: true,
  adminOverrideReason: true,
  attendees: {
    select: {
      attendeeType: true,
      inviteeId: true,
      quantity: true,
      displayName: true,
      invitee: { select: { fullName: true } },
    },
  },
  eventSelections: {
    select: {
      eventId: true,
      attending: true,
      expectedAttendeeCount: true,
      event: { select: { name: true } },
    },
  },
} satisfies Prisma.RSVPSelect;

export async function readRsvpHistoryValues(
  tx: Prisma.TransactionClient,
  invitationId: string,
) {
  const row = await tx.rSVP.findUnique({
    where: { invitationId },
    select: rsvpHistorySelect,
  });
  return row ? mapRsvpHistory(row) : null;
}

export async function readRsvpHistories(
  tx: Prisma.TransactionClient,
  invitationIds: string[],
) {
  const rows = await tx.rSVP.findMany({
    where: { invitationId: { in: invitationIds } },
    select: { ...rsvpHistorySelect, invitationId: true },
  });
  return rows.map((row) => ({
    invitationId: row.invitationId,
    ...mapRsvpHistory(row),
  }));
}

function mapRsvpHistory(
  row: Prisma.RSVPGetPayload<{ select: typeof rsvpHistorySelect }>,
) {
  const values: RsvpHistoryValues = {
    status: row.status,
    attendees: row.attendees
      .map((item) => ({
        type: item.attendeeType,
        inviteeId: item.inviteeId,
        quantity: item.quantity,
        name:
          item.invitee?.fullName ??
          item.displayName ??
          (item.attendeeType === "UNNAMED_COMPANION"
            ? "Unnamed companions"
            : item.attendeeType === "PLUS_ONE"
              ? "Plus-one"
              : "Additional children"),
      }))
      .sort((a, b) =>
        `${a.type}/${a.inviteeId ?? ""}`.localeCompare(
          `${b.type}/${b.inviteeId ?? ""}`,
        ),
      ),
    eventSelections: row.eventSelections
      .map((item) => ({
        eventId: item.eventId,
        name: item.event.name,
        attending: item.attending,
        expectedAttendeeCount: item.expectedAttendeeCount,
      }))
      .sort((a, b) => a.eventId.localeCompare(b.eventId)),
    dietaryNotes: row.dietaryNotes,
    ...(row.publicPartyMode ? { partyMode: row.publicPartyMode } : {}),
    ...(row.guestSelfServiceDisabled
      ? { guestSelfServiceDisabled: true as const }
      : {}),
    submittedByAdminUserId: row.submittedByAdminUserId,
    overrideReason: row.adminOverrideReason,
  };
  return {
    id: row.id,
    version: row.version,
    submittedAt: row.submittedAt,
    values,
  };
}

// Names are display labels. Match attendance by identity, quantity and session.
function comparableAttendance(values: RsvpHistoryValues) {
  const quantities = new Map<string, number>();
  for (const item of values.attendees) {
    const key = `${item.type}/${item.inviteeId?.toLowerCase() ?? ""}`;
    quantities.set(key, (quantities.get(key) ?? 0) + item.quantity);
  }
  return {
    status: values.status,
    attendees: [...quantities].sort(([a], [b]) => a.localeCompare(b)),
    eventSelections: values.eventSelections
      .filter((selection) => selection.attending)
      .map(({ eventId, attending, expectedAttendeeCount }) => ({
        eventId,
        attending,
        expectedAttendeeCount,
      }))
      .sort((a, b) => a.eventId.localeCompare(b.eventId)),
  };
}

export function sameRsvpAttendance(
  before: RsvpHistoryValues,
  after: RsvpHistoryValues,
) {
  return isDeepStrictEqual(
    comparableAttendance(before),
    comparableAttendance(after),
  );
}

export function sameRsvpValues(
  before: RsvpHistoryValues,
  after: RsvpHistoryValues,
) {
  return (
    sameRsvpAttendance(before, after) &&
    before.dietaryNotes === after.dietaryNotes &&
    before.partyMode === after.partyMode &&
    before.guestSelfServiceDisabled === after.guestSelfServiceDisabled &&
    before.submittedByAdminUserId === after.submittedByAdminUserId &&
    before.overrideReason === after.overrideReason
  );
}

type HistorySnapshot = {
  status: "ACCEPTED" | "DECLINED" | "PENDING" | null;
  adults: number;
  children: number;
  total: number;
  events: { name: string; count: number }[];
  dietaryNotes: string | null;
  guestSelfServiceDisabled: boolean;
};

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
const peopleCount = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : fallback;

// Stored snapshots predate several shapes (named attendees, party modes, "CHILD"); read them leniently.
function parseHistorySnapshot(value: unknown): HistorySnapshot | null {
  const values = record(value);
  if (!values) return null;
  const status =
    values.status === "ACCEPTED" ||
    values.status === "DECLINED" ||
    values.status === "PENDING"
      ? values.status
      : null;
  let adults = 0,
    children = 0;
  for (const item of Array.isArray(values.attendees) ? values.attendees : []) {
    const attendee = record(item);
    if (!attendee) continue;
    const quantity = peopleCount(attendee.quantity, 1);
    if (attendee.type === "ADDITIONAL_CHILD" || attendee.type === "CHILD")
      children += quantity;
    else adults += quantity;
  }
  const events = (
    Array.isArray(values.eventSelections) ? values.eventSelections : []
  ).flatMap((item) => {
    const selection = record(item);
    return selection?.attending === true && typeof selection.name === "string"
      ? [
          {
            name: selection.name,
            count: peopleCount(selection.expectedAttendeeCount, 0),
          },
        ]
      : [];
  });
  const dietaryNotes =
    typeof values.dietaryNotes === "string" && values.dietaryNotes.trim()
      ? values.dietaryNotes
      : null;
  return {
    status,
    adults,
    children,
    total: adults + children,
    events,
    dietaryNotes,
    guestSelfServiceDisabled: values.guestSelfServiceDisabled === true,
  };
}

const attendanceLabel = (status: HistorySnapshot["status"]) =>
  status === "ACCEPTED"
    ? "Hadir"
    : status === "DECLINED"
      ? "Tidak hadir"
      : "Belum menjawab";
const guestRsvpLabel = (snapshot: HistorySnapshot) =>
  snapshot.guestSelfServiceDisabled
    ? "Tanpa RSVP dari tamu"
    : "Tamu dapat mengisi RSVP";
const eventsLabel = (events: HistorySnapshot["events"]) =>
  events.map((event) => `${event.name} ${event.count}`).join(" · ");

function snapshotSummary(snapshot: HistorySnapshot): string[] {
  if (snapshot.status !== "ACCEPTED") return [attendanceLabel(snapshot.status)];
  const people = `${snapshot.total} orang (${snapshot.adults} dewasa${
    snapshot.children ? `, ${snapshot.children} anak` : ""
  })`;
  return [
    ["Hadir", people, eventsLabel(snapshot.events)].filter(Boolean).join(" · "),
    ...(snapshot.dietaryNotes
      ? [`Catatan makanan: ${snapshot.dietaryNotes}`]
      : []),
    ...(snapshot.guestSelfServiceDisabled ? [guestRsvpLabel(snapshot)] : []),
  ];
}

/** Read-side wording for one stored revision: a summary for the first answer, otherwise only what changed. */
export function describeRsvpHistory(
  previous: unknown,
  updated: unknown,
): { summary: string[]; changes: RsvpHistoryChange[] } {
  const after = parseHistorySnapshot(updated);
  if (!after) return { summary: [], changes: [] };
  const before = parseHistorySnapshot(previous);
  if (!before) return { summary: snapshotSummary(after), changes: [] };
  const fields: [
    keyof HistorySnapshot,
    string,
    (s: HistorySnapshot) => string,
  ][] = [
    ["status", "Kehadiran", (s) => attendanceLabel(s.status)],
    ["total", "Jumlah hadir", (s) => `${s.total} orang`],
    ["adults", "Dewasa", (s) => `${s.adults} dewasa`],
    ["children", "Anak", (s) => `${s.children} anak`],
    ["events", "Acara", (s) => eventsLabel(s.events) || "Tidak ada"],
    ["dietaryNotes", "Catatan makanan", (s) => s.dietaryNotes ?? "Tidak ada"],
    ["guestSelfServiceDisabled", "RSVP tamu", guestRsvpLabel],
  ];
  const changes = fields
    .filter(
      ([field]) =>
        after.status === "ACCEPTED" ||
        field === "status" ||
        field === "dietaryNotes",
    )
    .map(([field, label, show]) => ({
      field,
      label,
      before: show(before),
      after: show(after),
    }))
    .filter((change) => change.before !== change.after);
  // A revision that changed only attribution or reason still shows the answer it kept.
  return changes.length
    ? { summary: [], changes }
    : { summary: snapshotSummary(after), changes: [] };
}

export function rsvpHistoryDiff(
  before: RsvpHistoryValues | null,
  after: RsvpHistoryValues,
): RsvpHistoryChange[] {
  const display = (
    values: RsvpHistoryValues | null,
  ): Record<string, string> => ({
    status: values?.status ?? "Not responded",
    attendees:
      values?.attendees
        .map((item) => `${item.name} × ${item.quantity}`)
        .join(", ") || "None",
    expectedAttendance: String(
      values?.attendees.reduce((total, item) => total + item.quantity, 0) ?? 0,
    ),
    events:
      values?.eventSelections
        .filter((item) => item.attending)
        .map(
          (item) =>
            `${item.name} — ${item.attending ? item.expectedAttendeeCount : "Not attending"}`,
        )
        .join(", ") || "None",
    dietaryNotes: values?.dietaryNotes || "None",
    partyMode: values?.partyMode
      ? PARTY_LABELS[values.partyMode]
      : "Not recorded",
    attribution: values?.submittedByAdminUserId
      ? "Authenticated Admin"
      : "Guest-link holder",
    overrideReason: values?.overrideReason || "None",
    guestSelfService: values?.guestSelfServiceDisabled ? "Off" : "On",
  });
  const labels: Record<string, string> = {
    status: "Attendance",
    attendees: "Guests",
    expectedAttendance: "Guest count",
    events: "Wedding events and counts",
    dietaryNotes: "Dietary requirements",
    partyMode: "Party choice",
    attribution: "Submitted by",
    overrideReason: "Override reason",
    guestSelfService: "Guest RSVP",
  };
  const previous = display(before),
    updated = display(after);
  return Object.keys(labels)
    .filter(
      (field) =>
        previous[field] !== updated[field] ||
        (field === "attendees" &&
          !isDeepStrictEqual(before?.attendees, after.attendees)) ||
        (field === "events" &&
          !isDeepStrictEqual(
            before?.eventSelections.filter((item) => item.attending),
            after.eventSelections.filter((item) => item.attending),
          )) ||
        (field === "attribution" &&
          before?.submittedByAdminUserId !== after.submittedByAdminUserId),
    )
    .map((field) => ({
      field,
      label: labels[field]!,
      before: previous[field]!,
      after: updated[field]!,
    }));
}
