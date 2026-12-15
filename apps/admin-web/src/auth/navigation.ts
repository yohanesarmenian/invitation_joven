import { accessArea, type AdminRole } from "./roles";

const homes = {
  owner: "/",
  manager: "/invitations",
  none: "/checkin",
} as const;

export function accountHome(roles: readonly AdminRole[]) {
  return homes[accessArea(roles)];
}
