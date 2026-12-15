import type { AdminAuthResponse } from "@wedding-invitation/api-client/src/index";

export type AdminRole = AdminAuthResponse["user"]["roles"][number];
/**
 * What an account can open: everything, the invitation workspace, the sending queue, both of
 * those, or nothing yet. Any role change that moves between these is an access change.
 */
export type AccessArea =
  "owner" | "manager" | "manager-sender" | "sender" | "none";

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

// Retired roles never opened anything inside the admin shell.
export function accessArea(roles: readonly AdminRole[]): AccessArea {
  if (roles.includes("OWNER")) return "owner";
  const manager = roles.includes("INVITATION_MANAGER");
  const sender = roles.includes("INVITATION_SENDER");
  if (manager && sender) return "manager-sender";
  if (manager) return "manager";
  if (sender) return "sender";
  return "none";
}

export function isOwner(roles: readonly AdminRole[]) {
  return roles.includes("OWNER");
}

/** The invitation list, detail, create, edit and import pages. */
export function managesInvitations(roles: readonly AdminRole[]) {
  return roles.includes("OWNER") || roles.includes("INVITATION_MANAGER");
}

/** The Pengiriman pages: owners see everything, senders only their own assignments. */
export function sendsInvitations(roles: readonly AdminRole[]) {
  return roles.includes("OWNER") || roles.includes("INVITATION_SENDER");
}

type SignedInAs = { id: string; area: AccessArea; mustChangePassword: boolean };

/**
 * A refreshed session may replace the current one in place: same account, same
 * area, and no newly required password change. A role edit inside the area keeps drafts;
 * gaining or losing the sender role changes the area, so the shell re-renders.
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
