import { describe, expect, it } from "vitest";
import {
  loginFailure,
  readAuth,
  returnPath,
  validateLogin,
} from "../src/auth/auth-state";
import { auth } from "./fixtures";
describe("login validation", () => {
  it.each([14, 15, 128, 129])(
    "counts %i ASCII password code points",
    (length) => {
      expect(
        !!validateLogin("owner@example.com", "x".repeat(length)).fields
          .password,
      ).toBe(length < 15 || length > 128);
    },
  );
  it.each([14, 15, 128, 129])(
    "counts %i emoji password code points",
    (length) => {
      expect(
        !!validateLogin("owner@example.com", "💐".repeat(length)).fields
          .password,
      ).toBe(length < 15 || length > 128);
    },
  );
  it("normalizes email and preserves password whitespace", () => {
    const value = validateLogin("  OWNER@Example.COM  ", " ".repeat(15));
    expect(value.fields).toEqual({});
    expect(value.body.email).toBe("owner@example.com");
    expect(value.body.password === " ".repeat(15)).toBe(true);
  });
  it.each(["", " ", "owner", "a@b", "a b@c.com", "x".repeat(249) + "@x.com"])(
    "rejects invalid email case %#",
    (email) => {
      expect(validateLogin(email, "x".repeat(15)).fields.email).toBeDefined();
    },
  );
  it("accepts 254 email characters", () =>
    expect(
      validateLogin("x".repeat(248) + "@x.com", "x".repeat(15)).fields.email,
    ).toBeUndefined());
  it("requires password", () =>
    expect(
      validateLogin("owner@example.com", "").fields.password,
    ).toBeDefined());
  it.each([
    [401, "INVALID_CREDENTIALS", "Email atau kata sandi salah."],
    [
      429,
      "TOO_MANY_LOGIN_ATTEMPTS",
      "Terlalu banyak percobaan masuk. Coba lagi nanti.",
    ],
    [400, "VALIDATION_ERROR", "Periksa email dan kata sandi, lalu coba lagi."],
    [503, "INTERNAL_ERROR", "Belum dapat masuk. Coba lagi."],
  ])("maps status %i safely", (status, code, message) =>
    expect(loginFailure(Number(status), String(code))).toBe(message),
  );
});
describe("safe auth shape", () => {
  it("picks safe generated fields", () =>
    expect(readAuth({ ...auth, privateMetadata: "not-for-client" })).toEqual(
      auth,
    ));
  it("keeps the role set, primary flag and legacy role of a sender-only account", () => {
    const sender = {
      ...auth,
      user: {
        ...auth.user,
        role: "CHECKIN_STAFF",
        roles: ["INVITATION_SENDER"],
        isPrimaryOwner: false,
      },
    };
    expect(readAuth(sender)?.user).toEqual(sender.user);
  });
  it.each([
    null,
    {},
    { ...auth, user: { ...auth.user, role: "GUEST" } },
    { ...auth, user: { ...auth.user, roles: undefined } },
    { ...auth, user: { ...auth.user, roles: [] } },
    { ...auth, user: { ...auth.user, roles: ["OWNER", "GUEST"] } },
    { ...auth, user: { ...auth.user, roles: "OWNER" } },
    { ...auth, user: { ...auth.user, isPrimaryOwner: "true" } },
    { ...auth, user: { ...auth.user, isPrimaryOwner: undefined } },
    { ...auth, user: { ...auth.user, id: 1 } },
    { ...auth, user: { ...auth.user, email: null } },
    { ...auth, session: {} },
    { ...auth, csrfToken: null },
  ])("fails closed for malformed case %#", (value) =>
    expect(readAuth(value)).toBeNull(),
  );
});
describe("return path after sign-in", () => {
  it.each([
    ["/reports?tab=catering", "/reports?tab=catering"],
    ["/invitations/abc", "/invitations/abc"],
    ["/a/../reports", "/reports"],
  ])("keeps same-origin path %s", (value, expected) =>
    expect(returnPath(value)).toBe(expected),
  );
  it.each([
    undefined,
    ["/reports"],
    "",
    "reports",
    "https://example.com/",
    "//example.com/",
    "/\\example.com",
    "/\\/example.com",
    "/login",
    "/login?next=/reports",
  ])("drops unsafe or looping value %#", (value) =>
    expect(returnPath(value)).toBeUndefined(),
  );
});
