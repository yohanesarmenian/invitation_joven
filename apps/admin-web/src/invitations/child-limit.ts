// Mirrors apps/api/src/invitations/child-limit.ts: the stored number is the
// expected child count, and an RSVP may include up to max(5, stored) children.
export const CHILD_LIMIT_FLOOR = 5;

export function childLimit(expected: number) {
  return Math.max(CHILD_LIMIT_FLOOR, expected);
}
