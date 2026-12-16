import { InvitationInviter } from "../generated/prisma/client.js";
import { validationError } from "../auth/auth-errors.js";

export const inviterLabels: Record<InvitationInviter, string> = {
  FATHER: "Ayah",
  MOTHER: "Ibu",
  COUPLE: "Mempelai",
};
export const inviters = Object.values(InvitationInviter);
export const inviterFilters = [...inviters, "UNASSIGNED"] as const;
export type InviterFilter = (typeof inviterFilters)[number];

export function normalizeInviter(value: unknown): InvitationInviter | null {
  if (value === undefined || value === null) return null;
  const inviter = inviters.find((item) => item === value);
  if (!inviter) validationError();
  return inviter;
}
