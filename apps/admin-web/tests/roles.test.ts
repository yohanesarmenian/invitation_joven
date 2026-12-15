import { describe, expect, it } from "vitest";
import { accessArea, sameAccess } from "../src/auth/roles";
import { navigationFor } from "../lib/navigation";

describe("role sets", () => {
  it.each([
    [["OWNER"], "owner"],
    [["INVITATION_MANAGER"], "manager"],
    // A sender who also manages invitations works exactly like a manager.
    [["INVITATION_MANAGER", "INVITATION_SENDER"], "manager"],
    [["INVITATION_SENDER"], "none"],
    [["GUEST_MANAGER"], "none"],
    [["CHECKIN_STAFF", "GUEST_MANAGER"], "none"],
  ] as const)("%j opens the %s area", (roles, area) =>
    expect(accessArea(roles)).toBe(area),
  );
  it("shows managers only the invitation workspace", () => {
    expect(
      navigationFor("manager").flatMap((group) =>
        group.items.map((item) => item.href),
      ),
    ).toEqual(["/invitations"]);
    expect(
      navigationFor("owner").flatMap((group) => group.items),
    ).toContainEqual(expect.objectContaining({ href: "/settings/staff" }));
  });
});

describe("session refresh keeps drafts only for the same access", () => {
  const manager = {
    id: "staff-1",
    area: "manager",
    mustChangePassword: false,
  } as const;
  const next = (roles: Parameters<typeof accessArea>[0], extra = {}) => ({
    id: "staff-1",
    roles,
    mustChangePassword: false,
    ...extra,
  });
  it("keeps the page when a role edit stays inside the area", () => {
    expect(sameAccess(manager, next(["INVITATION_MANAGER"]))).toBe(true);
    expect(
      sameAccess(manager, next(["INVITATION_MANAGER", "INVITATION_SENDER"])),
    ).toBe(true);
  });
  it.each([
    ["promotion to owner", next(["OWNER"])],
    ["losing the manager role", next(["INVITATION_SENDER"])],
    ["another account", next(["INVITATION_MANAGER"], { id: "staff-2" })],
    [
      "a newly required password change",
      next(["INVITATION_MANAGER"], { mustChangePassword: true }),
    ],
  ])("leaves on %s", (_, user) =>
    expect(sameAccess(manager, user)).toBe(false),
  );
  it("lets the password page adopt a session that already required a change", () =>
    expect(
      sameAccess(
        { ...manager, mustChangePassword: true },
        next(["INVITATION_MANAGER"], { mustChangePassword: true }),
      ),
    ).toBe(true));
});
