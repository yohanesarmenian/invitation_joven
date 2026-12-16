import { forbidden, validationError } from "../auth/auth-errors.js";
import type { RequestWithAdminContext } from "../common/admin-security.guard.js";
import { AdminRole } from "../generated/prisma/client.js";
import type {
  AdminInvitationDetailDto,
  AdminInvitationListResponseDto,
} from "./dto/admin-read.dto.js";

// INVITATION_MANAGER sees only what creating, editing, and sharing an invitation needs:
// no RSVP, guest-message, check-in, or open-tracking data. Built by whitelist so new fields stay hidden.

/** Every non-owner the route admits gets the manager projection, whatever other roles it holds. */
export function usesManagerView(request: RequestWithAdminContext): boolean {
  return !request.admin?.user.roles.includes(AdminRole.OWNER);
}

/** Filters and sorts that would reveal hidden data are rejected for managers. */
export function assertManagerInvitationQuery(
  query: Record<string, unknown>,
): void {
  // Message templates are OWNER-only, so the filter is a permission error.
  if (query.messageTemplate !== undefined) {
    forbidden();
  }
  if (
    query.rsvpStatus !== undefined ||
    query.opening !== undefined ||
    query.sortBy === "lastOpenedAt"
  ) {
    validationError();
  }
}

export function managerInvitationList(
  response: AdminInvitationListResponseDto,
): AdminInvitationListResponseDto {
  const { overview } = response;

  return {
    items: response.items.map((item) => ({
      archivedAt: item.archivedAt,
      createdAt: item.createdAt,
      displayName: item.displayName,
      eligibleEvents: item.eligibleEvents,
      greetingName: item.greetingName,
      id: item.id,
      inviteeCount: item.inviteeCount,
      recipientPhone: item.recipientPhone,
      rsvpDeadlineAt: item.rsvpDeadlineAt,
      inviter: item.inviter,
      side: item.side,
      status: item.status,
      updatedAt: item.updatedAt,
    })),
    overview: {
      events: overview.events,
      households: overview.households,
      namedGuests: overview.namedGuests,
    },
    page: response.page,
    publicInvitationOrigin: response.publicInvitationOrigin,
  };
}

export function managerInvitationDetail(
  invitation: AdminInvitationDetailDto,
): AdminInvitationDetailDto {
  return {
    allowPlusOne: invitation.allowPlusOne,
    archivedAt: invitation.archivedAt,
    createdAt: invitation.createdAt,
    displayName: invitation.displayName,
    eligibility: invitation.eligibility,
    greetingName: invitation.greetingName,
    id: invitation.id,
    invitees: invitation.invitees,
    maxAdditionalChildren: invitation.maxAdditionalChildren,
    notes: invitation.notes,
    publicTokenVersion: invitation.publicTokenVersion,
    recipientPhone: invitation.recipientPhone,
    rsvpDeadlineAt: invitation.rsvpDeadlineAt,
    inviter: invitation.inviter,
    side: invitation.side,
    status: invitation.status,
    updatedAt: invitation.updatedAt,
  };
}

/** Assigning a message template is OWNER-only, even through invitation create/update. */
export function assertManagerInvitationBody(body: unknown): void {
  if (
    typeof body === "object" &&
    body !== null &&
    "messageTemplateId" in body
  ) {
    forbidden();
  }
}
