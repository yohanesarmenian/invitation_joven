import { accessArea, type AccessArea, type AdminRole } from "./roles";

const homes: Record<AccessArea, string> = {
  owner: "/",
  manager: "/invitations",
  "manager-sender": "/invitations",
  sender: "/pengiriman",
  none: "/checkin",
};

export function accountHome(roles: readonly AdminRole[]) {
  return homes[accessArea(roles)];
}
