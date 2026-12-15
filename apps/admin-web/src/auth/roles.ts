import type { AdminAuthResponse } from "@wedding-invitation/api-client/src/index";

export type AdminRole = AdminAuthResponse["user"]["roles"][number];
/** What an account can open: everything, the invitation workspace, or nothing yet. */
export type AccessArea = "owner" | "manager" | "none";

export const roleLabels: Record<AdminRole, string> = {
  OWNER: "Pemilik",
  INVITATION_MANAGER: "Admin undangan",
  INVITATION_SENDER: "Pengirim undangan",
  GUEST_MANAGER: "Pengelola tamu",
  CHECKIN_STAFF: "Penerima tamu",
};

/** No longer granted; an account that already holds one may keep it. */
export const retiredRoles: readonly AdminRole[] = [
  "GUEST_MANAGER",
  "CHECKIN_STAFF",
];

export function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === "string" && Object.hasOwn(roleLabels, value);
}

// INVITATION_SENDER grants nothing yet; retired roles never did inside the admin shell.
export function accessArea(roles: readonly AdminRole[]): AccessArea {
  if (roles.includes("OWNER")) return "owner";
  if (roles.includes("INVITATION_MANAGER")) return "manager";
  return "none";
}

export function isOwner(roles: readonly AdminRole[]) {
  return roles.includes("OWNER");
}

type SignedInAs = { id: string; area: AccessArea; mustChangePassword: boolean };

/**
 * A refreshed session may replace the current one in place: same account, same
 * area, and no newly required password change. A role edit inside the area keeps drafts.
 */
export function sameAccess(
  current: SignedInAs,
  next: {
    id: string;
    roles: readonly AdminRole[];
    mustChangePassword: boolean;
  },
) {
  return (
    next.id === current.id &&
    accessArea(next.roles) === current.area &&
    // A newly required password change; the password page itself starts with one.
    !(next.mustChangePassword && !current.mustChangePassword)
  );
}
