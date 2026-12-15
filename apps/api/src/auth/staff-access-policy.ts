import type { AccessActivityAction } from "../admin/admin-activity.js";
import { AdminRole, AdminUserStatus } from "../generated/prisma/client.js";

export type AccountAccess = {
  id: string;
  roles: AdminRole[];
  isPrimaryOwner: boolean;
  status: AdminUserStatus;
  mustChangePassword: boolean;
};

export type AccessChange =
  | { kind: "roles"; roles: AdminRole[] }
  | { kind: "status"; status: AdminUserStatus }
  | { kind: "resetPassword" };

export type AccessDenial =
  | "SELF" // Own account: only self-service password change.
  | "PRIMARY_TARGET" // The primary owner is never administered from the dashboard.
  | "NOT_PRIMARY" // Owner accounts and owner grants belong to the primary owner alone.
  | "ROLE_NOT_ASSIGNABLE" // A retired or not-yet-released role the target does not already hold.
  | "PROMOTION_INELIGIBLE"; // Only an ACTIVE account past its initial password change becomes OWNER.

export type AccessDecision =
  | { allowed: false; denial: AccessDenial }
  | {
      allowed: true;
      /** null: the account already has this state; nothing to write. */
      action: AccessActivityAction | null;
      needsConfirmation: boolean;
      revokeSessions: boolean;
    };

const isOwner = (roles: readonly AdminRole[]) =>
  roles.includes(AdminRole.OWNER);
const sameSet = (a: readonly AdminRole[], b: readonly AdminRole[]) =>
  a.length === b.length && a.every((role) => b.includes(role));

/** Pure rule table for every dashboard access change. The caller has already checked the actor is an ACTIVE OWNER. */
export function decideAccessChange(
  actor: Pick<AccountAccess, "id" | "isPrimaryOwner">,
  target: AccountAccess,
  change: AccessChange,
  assignableRoles: readonly AdminRole[],
): AccessDecision {
  const deny = (denial: AccessDenial): AccessDecision => ({
    allowed: false,
    denial,
  });

  if (target.id === actor.id) return deny("SELF");
  if (target.isPrimaryOwner) return deny("PRIMARY_TARGET");

  const targetOwner = isOwner(target.roles);
  const grantsOwner = change.kind === "roles" && isOwner(change.roles);
  const ownership = targetOwner || grantsOwner;

  if (ownership && !actor.isPrimaryOwner) return deny("NOT_PRIMARY");

  const allow = (
    action: AccessActivityAction | null,
    revokeSessions = false,
  ): AccessDecision => ({
    action,
    allowed: true,
    needsConfirmation: ownership,
    revokeSessions,
  });

  switch (change.kind) {
    case "roles": {
      if (sameSet(target.roles, change.roles)) return allow(null);
      if (
        !grantsOwner &&
        change.roles.some(
          (role) =>
            !assignableRoles.includes(role) && !target.roles.includes(role),
        )
      ) {
        return deny("ROLE_NOT_ASSIGNABLE");
      }
      if (grantsOwner) {
        return target.status === AdminUserStatus.ACTIVE &&
          !target.mustChangePassword
          ? allow("OWNER_GRANTED")
          : deny("PROMOTION_INELIGIBLE");
      }
      return targetOwner
        ? allow("OWNER_REVOKED", true)
        : allow("STAFF_ROLES_CHANGED");
    }
    case "status":
      if (target.status === change.status) return allow(null);
      return change.status === AdminUserStatus.DISABLED
        ? allow("STAFF_DISABLED", true)
        : allow("STAFF_ENABLED");
    case "resetPassword":
      return allow("STAFF_PASSWORD_RESET", true);
  }
}
