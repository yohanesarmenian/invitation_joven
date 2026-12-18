import { expect, it } from "vitest";
import { plausiblePhone } from "../src/invitations/phone";

it.each([
  ["0812 3456 7890", true],
  ["+65 9123 4567", true],
  ["6281234567890", true],
  ["81234567890", true],
  ["0062-812-3456-7890", true],
  ["12345", false],
  ["12ab", false],
  ["0812", false],
  ["+0812345678", false],
])("flags a mistyped WhatsApp number before saving: %s", (input, ok) => {
  expect(plausiblePhone(input)).toBe(ok);
});
