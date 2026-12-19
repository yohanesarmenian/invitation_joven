import { Prisma } from "../generated/prisma/client.js";

// OWNER decision 2026-12-19: an invitation needs an RSVP when one of its
// eligible events is active and asks for one. An invitation with no eligible
// event keeps today's behaviour and still counts as needing an RSVP.
// Every reader of the rule goes through this module.

type EventRsvpFlags = { isActive: boolean; rsvpRequired: boolean };

export function eventNeedsRsvp(event: EventRsvpFlags): boolean {
  return event.isActive && event.rsvpRequired;
}

export function invitationNeedsRsvp(events: readonly EventRsvpFlags[]): boolean {
  return events.length === 0 || events.some(eventNeedsRsvp);
}

export const rsvpEventWhere = {
  isActive: true,
  rsvpRequired: true,
} satisfies Prisma.EventWhereInput;

export const needsRsvpWhere = {
  OR: [
    { invitationEvents: { none: {} } },
    { invitationEvents: { some: { event: rsvpEventWhere } } },
  ],
} satisfies Prisma.InvitationWhereInput;

/** SQL boolean for one event row, given its table alias. */
export function eventNeedsRsvpSql(eventAlias: string): Prisma.Sql {
  const e = Prisma.raw(`"${eventAlias}"`);
  return Prisma.sql`(${e}."is_active" AND ${e}."rsvp_required")`;
}

/** SQL boolean for one invitation row, given its table alias. */
export function needsRsvpSql(invitationAlias: string): Prisma.Sql {
  const i = Prisma.raw(`"${invitationAlias}"`);
  return Prisma.sql`(NOT EXISTS (SELECT 1 FROM "invitation_events" "rsvp_ie" WHERE "rsvp_ie"."invitation_id" = ${i}."id") OR EXISTS (SELECT 1 FROM "invitation_events" "rsvp_ie" JOIN "events" "rsvp_e" ON "rsvp_e"."id" = "rsvp_ie"."event_id" WHERE "rsvp_ie"."invitation_id" = ${i}."id" AND ${eventNeedsRsvpSql("rsvp_e")}))`;
}
