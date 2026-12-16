import type { CreateAdminInvitationRequest } from "@wedding-invitation/api-client/src/index";

export type Inviter = NonNullable<CreateAdminInvitationRequest["inviter"]>;
const inviterLabels: Record<Inviter, string> = {
  FATHER: "Ayah",
  MOTHER: "Ibu",
  COUPLE: "Mempelai",
};
export const inviterOptions = Object.entries(inviterLabels);
export const inviterFilterOptions = [
  ...inviterOptions,
  ["UNASSIGNED", "Belum ditentukan"] as const,
];
export const isInviter = (value: unknown): value is Inviter =>
  typeof value === "string" && Object.hasOwn(inviterLabels, value);
export const inviterLabel = (value: Inviter | null | undefined) =>
  value ? inviterLabels[value] : "Belum ditentukan";
