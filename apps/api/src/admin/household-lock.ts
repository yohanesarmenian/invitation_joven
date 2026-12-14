import { ConflictException } from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client.js";
import { sqlStateOf } from "../database/admin-deletion-conflict.js";

// Below Prisma's default 5 s interactive-transaction timeout, so a busy lock answers 409, not 500.
export const HOUSEHOLD_LOCK_WAIT = "2s";

async function advisoryLock(
  tx: Prisma.TransactionClient,
  key: string,
  shared: boolean,
  busy: { code: string; message: string },
): Promise<void> {
  const [previous] = await tx.$queryRaw<{ value: string }[]>`
    SELECT current_setting('lock_timeout') AS value`;
  await tx.$queryRaw`SELECT set_config('lock_timeout', ${HOUSEHOLD_LOCK_WAIT}, true)`;
  try {
    if (shared) {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock_shared(hashtextextended(${key}, 0))`;
    } else {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
    }
  } catch (error) {
    if (sqlStateOf(error) === "55P03") {
      throw new ConflictException({ ...busy, details: null });
    }
    throw error;
  }
  await tx.$queryRaw`SELECT set_config('lock_timeout', ${previous!.value}, true)`;
}

/**
 * Serializes every write that can change which invitations share a normalized
 * display name: import commit, create, rename, and delete.
 * Lock order: this lock, then the message-template lock, then the import preview row,
 * then invitation rows, then events.
 * Must be the first lock the transaction takes.
 */
export function lockHouseholdNames(
  tx: Prisma.TransactionClient,
): Promise<void> {
  return advisoryLock(tx, "household-names", false, {
    code: "HOUSEHOLD_LOCK_BUSY",
    message: "Another invitation change is in progress. Try again.",
  });
}

/**
 * Template library writes (create, edit, archive, side defaults) take it exclusively;
 * writes that assign a template or change an assigned invitation's side take it shared,
 * so the template they checked cannot change before they commit.
 */
export function lockMessageTemplates(
  tx: Prisma.TransactionClient,
  mode: "assign" | "edit",
): Promise<void> {
  return advisoryLock(tx, "message-templates", mode === "assign", {
    code: "MESSAGE_TEMPLATE_LOCK_BUSY",
    message: "Another message template change is in progress. Try again.",
  });
}
