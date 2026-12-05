import type { Prisma } from "../generated/prisma/client.js";

export async function hasCateringSnapshotReference(
  tx: Prisma.TransactionClient,
  reference:
    { rows: { invitationId: string }[] } | { events: { id: string }[] },
): Promise<boolean> {
  const [row] = await tx.$queryRaw<{ found: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM catering_snapshots WHERE payload @> ${JSON.stringify(reference)}::jsonb
    ) AS found
  `;
  return row!.found;
}
