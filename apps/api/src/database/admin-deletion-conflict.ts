import { Prisma } from "../generated/prisma/client.js";

export function sqlStateOf(error: unknown): string | undefined {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return undefined;
  if (error.code !== "P2010") return undefined;
  const adapter = error.meta?.driverAdapterError as
    { cause?: { originalCode?: string } } | undefined;
  return adapter?.cause?.originalCode ?? (error.meta?.code as string | undefined);
}

export function isAdminDeletionConflict(error: unknown): boolean {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2034"
  )
    return true;
  const sqlState = sqlStateOf(error);
  return sqlState === "55P03" || sqlState === "40P01";
}
