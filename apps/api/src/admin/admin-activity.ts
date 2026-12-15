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

  return { id: user.id, role: user.legacyRole };
}

type MessageTemplateAction = Exclude<
  Extract<AdminActivityAction, `MESSAGE_TEMPLATE_${string}`>,
  "MESSAGE_TEMPLATE_DELETED"
>;

export type AccessActivityAction = Extract<
  AdminActivityAction,
  `STAFF_${string}` | `OWNER_${string}`
>;

type ActivityTarget =
  | { action: "IMPORT_COMMITTED"; importBatchId: string }
  | { action: "GUEST_MESSAGES_DELETED"; deletedCount: number }
  | {
      action: MessageTemplateAction;
      messageTemplateId: string;
      changedFields?: string[];
    }
  | {
      action: "MESSAGE_TEMPLATE_DELETED";
      messageTemplateId: string;
      /** The final name, so activity stays readable once the row is gone. */
      messageTemplateName: string;
    }
  | {
      // Role snapshots only for role changes (CHECK admin_activity_events_access_roles).
      action: AccessActivityAction;
      targetAdminUserId: string;
      previousRoles?: AdminRole[];
      newRoles?: AdminRole[];
    }
  | {
      action: Exclude<
        AdminActivityAction,
        | "IMPORT_COMMITTED"
        | "GUEST_MESSAGES_DELETED"
        | MessageTemplateAction
        | "MESSAGE_TEMPLATE_DELETED"
        | AccessActivityAction
      >;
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
    data: { ...target, actorAdminUserId: actor.id, actorRole: actor.role },
  });
}
