import type { InvitationSide } from "../generated/prisma/client.js";

export const sideLabels = {
  GROOM: "Mempelai Pria",
  BRIDE: "Mempelai Wanita",
  SHARED: "Bersama",
} as const satisfies Record<InvitationSide, string>;

export const sideDropdown = `"${Object.values(sideLabels).join(",")}"`;
