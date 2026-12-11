import type { RequestWithAdminContext } from "../common/admin-security.guard.js";
import type {
  AdminActivityAction,
  AdminRole,
  Prisma,
} from "../generated/prisma/client.js";

export type AdminActor = { id: string; role: AdminRole };

export function adminActor(request: RequestWithAdminContext): AdminActor {
  const user = request.admin?.user;

  if (user === undefined) {
    throw new Error("Admin context missing after security guard.");
  }

  return { id: user.id, role: user.role };
}

type ActivityTarget =
  | { action: "IMPORT_COMMITTED"; importBatchId: string }
  | {
      action: Exclude<AdminActivityAction, "IMPORT_COMMITTED">;
      invitationId: string;
      changedFields?: string[];
    };

/** Call inside the mutation's transaction: a failed write rolls the mutation back. */
export async function recordAdminActivity(
  tx: Prisma.TransactionClient,
  actor: AdminActor,
  target: ActivityTarget,
): Promise<void> {
  await tx.adminActivityEvent.create({
    data: {
      action: target.action,
      actorAdminUserId: actor.id,
      actorRole: actor.role,
      ...("importBatchId" in target
        ? { importBatchId: target.importBatchId }
        : {
            changedFields: target.changedFields ?? [],
            invitationId: target.invitationId,
          }),
    },
  });
}
