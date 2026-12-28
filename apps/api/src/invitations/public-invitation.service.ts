import { Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client.js";
import { InvitationStatus } from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { CredentialService } from "../security/credential.service.js";
import type { CredentialLookupHash } from "../security/credential.types.js";
import type { PublicInvitationResponseDto } from "./dto/public-invitation.dto.js";
import { InvitationNotAvailableError } from "./invitation-not-available.error.js";
import { resolvePublicLookupHash } from "./public-credential-resolver.js";
import { eventNeedsRsvp, invitationNeedsRsvp } from "./rsvp-required.js";
import {
  mapPublicInvitationResponse,
  type PublicInvitationProjection,
} from "./public-invitation.mapper.js";

interface LockedInvitationRow {
  id: string;
  status: string;
}

interface OpenAggregateRow {
  firstOpenedAt: Date;
  lastOpenedAt: Date;
  openCount: number;
}

export async function readPublicInvitationProjectionForLookupHash(
  tx: Prisma.TransactionClient,
  lookupHash: CredentialLookupHash,
  recordOpen: boolean,
): Promise<PublicInvitationProjection> {
  const lockedRows = await tx.$queryRaw<LockedInvitationRow[]>`
    SELECT "id", "status"::text AS "status"
    FROM "invitations"
    WHERE "public_token_hash" = ${lookupHash}
    FOR UPDATE
  `;

  const lockedInvitation = lockedRows[0];

  if (
    !lockedInvitation ||
    lockedInvitation.status !== InvitationStatus.ACTIVE
  ) {
    throw new InvitationNotAvailableError();
  }

  if (recordOpen) {
    // Leaves "updated_at" alone: it is the admin edit-conflict token, and a
    // guest open is not an edit.
    const openRows = await tx.$queryRaw<OpenAggregateRow[]>`
      UPDATE "invitations"
      SET
        "first_opened_at" = COALESCE("first_opened_at", CURRENT_TIMESTAMP),
        "last_opened_at" = CURRENT_TIMESTAMP,
        "open_count" = "open_count" + 1
      WHERE "id" = ${lockedInvitation.id}::uuid
        AND "status" = 'ACTIVE'
      RETURNING
        "first_opened_at" AS "firstOpenedAt",
        "last_opened_at" AS "lastOpenedAt",
        "open_count" AS "openCount"
    `;

    if (openRows.length !== 1) {
      throw new Error("Failed to record public invitation open.");
    }
  }

  const invitation = await tx.invitation.findUnique({
    where: {
      id: lockedInvitation.id,
    },
    select: {
      displayName: true,
      greetingName: true,
      rsvpDeadlineAt: true,
      allowPlusOne: true,
      maxAdditionalChildren: true,
    },
  });

  if (!invitation) {
    throw new Error("Failed to read public invitation projection.");
  }

  const events = await tx.event.findMany({
    where: {
      invitationEvents: {
        some: {
          invitationId: lockedInvitation.id,
        },
      },
    },
    orderBy: {
      displayOrder: "asc",
    },
    select: {
      id: true,
      slug: true,
      name: true,
      startsAt: true,
      endsAt: true,
      venueName: true,
      address: true,
      googleMapsUrl: true,
      isActive: true,
      rsvpRequired: true,
    },
  });

  const invitees = await tx.invitee.findMany({
    where: {
      invitationId: lockedInvitation.id,
    },
    orderBy: {
      displayOrder: "asc",
    },
    select: {
      id: true,
      fullName: true,
      category: true,
    },
  });

  const rsvp = await tx.rSVP.findUnique({
    where: {
      invitationId: lockedInvitation.id,
    },
    select: {
      status: true,
      version: true,
      guestSelfServiceDisabled: true,
    },
  });

  const policy = await tx.weddingRsvpPolicy.findUniqueOrThrow({
    where: { id: 1 },
    select: { initialDeadlineAt: true, rsvpContactPhone: true },
  });

  return {
    displayName: invitation.displayName,
    greetingName: invitation.greetingName,
    rsvpDeadlineAt: invitation.rsvpDeadlineAt ?? policy.initialDeadlineAt,
    rsvpContactPhone: policy.rsvpContactPhone,
    rsvpRequired:
      invitationNeedsRsvp(events) && !rsvp?.guestSelfServiceDisabled,
    events: events.map(({ isActive, rsvpRequired, ...event }) => ({
      ...event,
      rsvpRequired: eventNeedsRsvp({ isActive, rsvpRequired }),
    })),
    invitees,
    allowPlusOne: invitation.allowPlusOne,
    maxAdditionalChildren: invitation.maxAdditionalChildren,
    rsvp,
  };
}

@Injectable()
export class PublicInvitationService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CredentialService)
    private readonly credentialHasher: CredentialService,
  ) {}

  async retrievePublicInvitation(
    publicCredential: string,
    recordOpen: boolean,
  ): Promise<PublicInvitationResponseDto> {
    const lookupHash = await resolvePublicLookupHash(
      this.prisma,
      this.credentialHasher,
      publicCredential,
    );
    const projection = await this.prisma.$transaction((tx) =>
      readPublicInvitationProjectionForLookupHash(tx, lookupHash, recordOpen),
    );

    return mapPublicInvitationResponse(projection);
  }
}
