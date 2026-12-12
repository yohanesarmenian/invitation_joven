import { ConflictException } from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client.js";
import { sqlStateOf } from "../database/admin-deletion-conflict.js";

// Below Prisma's default 5 s interactive-transaction timeout, so a busy lock answers 409, not 500.
export const HOUSEHOLD_LOCK_WAIT = "2s";

/**
 * Serializes every write that can change which invitations share a normalized
 * display name: import commit, create, rename, and delete.
 * Lock order: this lock, then the import preview row, then invitation rows, then events.
 * Must be the first lock the transaction takes.
 */
export async function lockHouseholdNames(
  tx: Prisma.TransactionClient,
): Promise<void> {
  const [previous] = await tx.$queryRaw<{ value: string }[]>`
    SELECT current_setting('lock_timeout') AS value`;
  await tx.$queryRaw`SELECT set_config('lock_timeout', ${HOUSEHOLD_LOCK_WAIT}, true)`;
  try {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('household-names', 0))`;
  } catch (error) {
    if (sqlStateOf(error) === "55P03") {
      throw new ConflictException({
        code: "HOUSEHOLD_LOCK_BUSY",
        details: null,
        message: "Another invitation change is in progress. Try again.",
      });
    }
    throw error;
  }
  await tx.$queryRaw`SELECT set_config('lock_timeout', ${previous!.value}, true)`;
}
