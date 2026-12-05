import { Prisma } from "../generated/prisma/client.js";

export function isAdminDeletionConflict(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === "P2034") return true;
  const adapter = error.meta?.driverAdapterError as
    { cause?: { originalCode?: string } } | undefined;
  const sqlState = adapter?.cause?.originalCode ?? error.meta?.code;
  return (
    error.code === "P2010" && (sqlState === "55P03" || sqlState === "40P01")
  );
}
