import { BadRequestException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { AdminStaffService } from "./admin-staff.service.js";
import {
  decideAccessChange,
  type AccountAccess,
} from "./staff-access-policy.js";

const guard = { confirmationPassword: null, expectedAccessVersion: 1 };
const actor = {
  email: "o@example.com",
  id: "actor",
  isPrimaryOwner: false,
  legacyRole: "OWNER",
  mustChangePassword: false,
  roles: ["OWNER"],
  status: "ACTIVE",
} as const;

describe("AdminStaffService", () => {
  it.each(["not-a-uuid", "1", "aaaaaaaa-aaaa-4aaa-8aaa"])(
    "rejects malformed staff id %s before querying Postgres",
    async (staffId) => {
      // Postgres raises on a non-UUID literal, which would surface as a 500.
      const findUnique = vi.fn();
      const service = new AdminStaffService(
        { adminUser: { findUnique } } as never,
        { hashPassword: vi.fn().mockResolvedValue("hash") } as never,
        {} as never,
        {} as never,
      );
      const a = { ...actor, roles: [...actor.roles] };
      await expect(
        service.updateStaffStatus(a, staffId, { ...guard, status: "DISABLED" }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.updateStaffRoles(a, staffId, {
          ...guard,
          roles: ["INVITATION_MANAGER"],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.resetStaffPassword(a, staffId, guard),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(findUnique).not.toHaveBeenCalled();
    },
  );
});

describe("decideAccessChange", () => {
  const primary = { id: "primary", isPrimaryOwner: true };
  const owner = { id: "owner", isPrimaryOwner: false };
  const account = (over: Partial<AccountAccess> = {}): AccountAccess => ({
    id: "target",
    isPrimaryOwner: false,
    mustChangePassword: false,
    roles: ["INVITATION_MANAGER"],
    status: "ACTIVE",
    ...over,
  });
  const assignable = ["INVITATION_MANAGER", "INVITATION_SENDER"] as const;
  const ownerTarget = account({ roles: ["OWNER"] });
  const primaryTarget = account({ isPrimaryOwner: true, roles: ["OWNER"] });

  it.each([
    [
      "any owner edits staff roles",
      owner,
      account(),
      { kind: "roles", roles: ["INVITATION_MANAGER", "GUEST_MANAGER"] },
      "ROLE_NOT_ASSIGNABLE",
    ],
    [
      "retired roles stay removable",
      owner,
      account({ roles: ["GUEST_MANAGER"] }),
      { kind: "roles", roles: ["INVITATION_MANAGER"] },
      "STAFF_ROLES_CHANGED",
    ],
    [
      "retired roles stay keepable",
      owner,
      account({ roles: ["GUEST_MANAGER"] }),
      { kind: "roles", roles: ["GUEST_MANAGER", "INVITATION_MANAGER"] },
      "STAFF_ROLES_CHANGED",
    ],
    [
      "sender role is grantable with the manager role",
      owner,
      account(),
      { kind: "roles", roles: ["INVITATION_MANAGER", "INVITATION_SENDER"] },
      "STAFF_ROLES_CHANGED",
    ],
    [
      "sender role already held can be kept",
      owner,
      account({ roles: ["INVITATION_SENDER"] }),
      { kind: "roles", roles: ["INVITATION_SENDER", "INVITATION_MANAGER"] },
      "STAFF_ROLES_CHANGED",
    ],
    [
      "additional owner cannot promote",
      owner,
      account(),
      { kind: "roles", roles: ["OWNER"] },
      "NOT_PRIMARY",
    ],
    [
      "primary promotes eligible staff",
      primary,
      account(),
      { kind: "roles", roles: ["OWNER"] },
      "OWNER_GRANTED",
    ],
    [
      "no promotion before the first password change",
      primary,
      account({ mustChangePassword: true }),
      { kind: "roles", roles: ["OWNER"] },
      "PROMOTION_INELIGIBLE",
    ],
    [
      "no promotion of a disabled account",
      primary,
      account({ status: "DISABLED" }),
      { kind: "roles", roles: ["OWNER"] },
      "PROMOTION_INELIGIBLE",
    ],
    [
      "primary revokes an additional owner",
      primary,
      ownerTarget,
      { kind: "roles", roles: ["INVITATION_MANAGER"] },
      "OWNER_REVOKED",
    ],
    [
      "additional owner cannot revoke",
      owner,
      ownerTarget,
      { kind: "roles", roles: ["INVITATION_MANAGER"] },
      "NOT_PRIMARY",
    ],
    [
      "additional owner cannot disable an owner",
      owner,
      ownerTarget,
      { kind: "status", status: "DISABLED" },
      "NOT_PRIMARY",
    ],
    [
      "additional owner cannot reset an owner",
      owner,
      ownerTarget,
      { kind: "resetPassword" },
      "NOT_PRIMARY",
    ],
    [
      "primary disables an additional owner",
      primary,
      ownerTarget,
      { kind: "status", status: "DISABLED" },
      "STAFF_DISABLED",
    ],
    [
      "primary resets an additional owner",
      primary,
      ownerTarget,
      { kind: "resetPassword" },
      "STAFF_PASSWORD_RESET",
    ],
    [
      "the primary cannot administer itself",
      primary,
      account({ id: "primary", isPrimaryOwner: true, roles: ["OWNER"] }),
      { kind: "resetPassword" },
      "SELF",
    ],
    [
      "an owner cannot touch the primary",
      owner,
      primaryTarget,
      { kind: "status", status: "DISABLED" },
      "PRIMARY_TARGET",
    ],
    [
      "no self edits",
      owner,
      account({ id: "owner", roles: ["OWNER"] }),
      { kind: "roles", roles: ["INVITATION_MANAGER"] },
      "SELF",
    ],
    [
      "unchanged status writes nothing",
      owner,
      account(),
      { kind: "status", status: "ACTIVE" },
      null,
    ],
    [
      "unchanged roles write nothing",
      owner,
      account(),
      { kind: "roles", roles: ["INVITATION_MANAGER"] },
      null,
    ],
  ] as const)("%s", (_name, who, target, change, expected) => {
    const decision = decideAccessChange(
      who,
      { ...target, roles: [...target.roles] },
      change.kind === "roles"
        ? { kind: "roles", roles: [...change.roles] }
        : change,
      assignable,
    );
    expect(decision.allowed ? decision.action : decision.denial).toBe(expected);
  });

  it("asks for the primary's password exactly when an owner account is involved, and revokes sessions on loss of access", () => {
    const grant = decideAccessChange(
      primary,
      account(),
      { kind: "roles", roles: ["OWNER"] },
      assignable,
    );
    const revoke = decideAccessChange(
      primary,
      ownerTarget,
      { kind: "roles", roles: ["INVITATION_MANAGER"] },
      assignable,
    );
    const edit = decideAccessChange(
      owner,
      account(),
      { kind: "roles", roles: ["INVITATION_MANAGER", "CHECKIN_STAFF"] },
      ["INVITATION_MANAGER", "CHECKIN_STAFF"],
    );
    const disable = decideAccessChange(
      owner,
      account(),
      { kind: "status", status: "DISABLED" },
      assignable,
    );
    expect(grant).toMatchObject({
      needsConfirmation: true,
      revokeSessions: false,
    });
    expect(revoke).toMatchObject({
      needsConfirmation: true,
      revokeSessions: true,
    });
    expect(edit).toMatchObject({
      needsConfirmation: false,
      revokeSessions: false,
    });
    expect(disable).toMatchObject({
      needsConfirmation: false,
      revokeSessions: true,
    });
  });
});
