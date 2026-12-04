import type { Prisma } from "../generated/prisma/client.js";
import type { AdminGuestMessageItemDto } from "./dto/admin-read.dto.js";

export const adminGuestMessageSelect = {
  authorName: true,
  createdAt: true,
  id: true,
  invitation: { select: { displayName: true, id: true } },
  isHidden: true,
  message: true,
  nameMode: true,
} as const satisfies Prisma.GuestMessageSelect;

export function mapAdminGuestMessageItem(
  row: Prisma.GuestMessageGetPayload<{
    select: typeof adminGuestMessageSelect;
  }>,
): AdminGuestMessageItemDto {
  const { nameMode } = row;
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    nameMode:
      nameMode === "INVITATION" ||
      nameMode === "CUSTOM" ||
      nameMode === "ANONYMOUS"
        ? nameMode
        : null,
  };
}
