// The stored max_additional_children is the expected child count, not a cap (OWNER 2026-12-17).
export const CHILD_LIMIT_FLOOR = 5;

export function childLimit(expected: number) {
  return Math.max(CHILD_LIMIT_FLOOR, expected);
}
