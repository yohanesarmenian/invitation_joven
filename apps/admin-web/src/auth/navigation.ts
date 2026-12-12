import type { AdminAuthResponse } from "@wedding-invitation/api-client/src/index";

const homes: Record<AdminAuthResponse["user"]["role"], string> = {
  OWNER: "/",
  INVITATION_MANAGER: "/invitations",
  GUEST_MANAGER: "/reception",
  CHECKIN_STAFF: "/checkin",
};

export function accountHome(role: AdminAuthResponse["user"]["role"]) {
  return homes[role];
}
