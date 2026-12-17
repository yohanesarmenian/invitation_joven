export const sideLabels = {
  GROOM: "Mempelai Pria",
  BRIDE: "Mempelai Wanita",
  SHARED: "Bersama",
} as const;
export type InvitationSide = keyof typeof sideLabels;
export const unassignedSideLabel = "Belum ditentukan";
export const sideFilterOptions = [
  ...Object.entries(sideLabels),
  ["UNASSIGNED", unassignedSideLabel] as const,
];
export const sides = Object.keys(sideLabels) as InvitationSide[];

export const isSide = (value: unknown): value is InvitationSide =>
  sides.some((side) => side === value);
export const isNullableSide = (value: unknown) =>
  value === null || isSide(value);
export const isSideFilter = (
  value: unknown,
): value is InvitationSide | "UNASSIGNED" =>
  value === "UNASSIGNED" || isSide(value);
export const sideLabel = (side: InvitationSide | null) =>
  side ? sideLabels[side] : unassignedSideLabel;
