import { describe, expect, it } from "vitest";
import { accessArea, sameAccess } from "../src/auth/roles";
import { navigationFor } from "../lib/navigation";

describe("role sets", () => {
  it.each([
    [["OWNER"], "owner"],
    [["INVITATION_MANAGER"], "manager"],
    [["INVITATION_MANAGER", "INVITATION_SENDER"], "manager-sender"],
    [["INVITATION_SENDER"], "sender"],
    [["OWNER", "INVITATION_SENDER"], "owner"],
    [["GUEST_MANAGER"], "none"],
    [["CHECKIN_STAFF", "GUEST_MANAGER"], "none"],
  ] as const)("%j opens the %s area", (roles, area) =>
    expect(accessArea(roles)).toBe(area),
  );
  const pages = (area: Parameters<typeof navigationFor>[0]) =>
    navigationFor(area).flatMap((group) =>
      group.items.map((item) => item.href),
    );
  it("shows staff only their own workspaces", () => {
    expect(pages("manager")).toEqual(["/invitations"]);
    expect(pages("manager-sender")).toEqual(["/invitations", "/pengiriman"]);
    expect(pages("sender")).toEqual(["/pengiriman"]);
    expect(pages("owner")).toEqual(
      expect.arrayContaining(["/settings/staff", "/pengiriman"]),
    );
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
      sameAccess(
        { ...manager, area: "owner" },
        next(["OWNER", "INVITATION_SENDER"]),
      ),
    ).toBe(true);
  });
  it.each([
    ["promotion to owner", next(["OWNER"])],
    ["losing the manager role", next(["INVITATION_SENDER"])],
    [
      "gaining the sender role",
      next(["INVITATION_MANAGER", "INVITATION_SENDER"]),
    ],
    ["another account", next(["INVITATION_MANAGER"], { id: "staff-2" })],
    [
      "a newly required password change",
      next(["INVITATION_MANAGER"], { mustChangePassword: true }),
    ],
  ])("leaves on %s", (_, user) =>
    expect(sameAccess(manager, user)).toBe(false),
  );
  it("leaves when a manager and sender loses the sender role", () =>
    expect(
      sameAccess(
        { ...manager, area: "manager-sender" },
        next(["INVITATION_MANAGER"]),
      ),
    ).toBe(false));
  it("lets the password page adopt a session that already required a change", () =>
    expect(
      sameAccess(
        { ...manager, mustChangePassword: true },
        next(["INVITATION_MANAGER"], { mustChangePassword: true }),
      ),
    ).toBe(true));
});
