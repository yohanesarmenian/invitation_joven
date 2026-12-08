import { createHash, randomUUID } from "node:crypto";
import { ConflictException, Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { InvitationNotAvailableError } from "../invitations/invitation-not-available.error.js";
import { resolvePublicLookupHash } from "../invitations/public-credential-resolver.js";
import { CredentialService } from "../security/credential.service.js";
import type { CredentialLookupHash } from "../security/credential.types.js";

import type {
  PublicWishesDto,
  SavePublicWishDto,
  WishNameMode,
} from "./dto/public-wishes.dto.js";

export type SubmitPublicGuestMessageCommand = {
  publicCredential: string;
  authorName: string | null;
  message: string;
  submissionId?: string;
};

export type PublicGuestMessageResult = {
  message: {
    createdAt: string;
  };
};

type CreatedGuestMessageRow = {
  createdAt: Date;
};

// Every public writer takes this lock before inspecting messages, including the
// first create (where no message row exists to lock).
async function lockActiveInvitation(
  tx: Prisma.TransactionClient,
  lookupHash: CredentialLookupHash,
) {
  const [invitation] = await tx.$queryRaw<
    Array<{ id: string; authorName: string }>
  >`
    SELECT id, COALESCE(greeting_name, display_name) AS "authorName"
    FROM invitations WHERE public_token_hash = ${lookupHash} AND status = 'ACTIVE'
    FOR UPDATE
  `;
  if (!invitation) throw new InvitationNotAvailableError();
  return invitation;
}

async function readWishSnapshot(
  tx: Prisma.TransactionClient,
  invitationId: string,
): Promise<PublicWishesDto> {
  const rows = await tx.guestMessage.findMany({
    where: { invitationId },
    take: 2,
    select: {
      message: true,
      authorName: true,
      nameMode: true,
      revision: true,
      isHidden: true,
    },
  });
  const own = rows.length === 1 ? rows[0] : undefined;
  const cards = await tx.guestMessage.findMany({
    where: {
      nameMode: { not: null },
      isHidden: false,
      invitation: { status: "ACTIVE" },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { message: true, authorName: true },
  });
  return {
    multipleLegacy: rows.length > 1,
    own: own
      ? {
          message: own.message,
          authorName: own.authorName,
          nameMode: own.nameMode as WishNameMode | null,
          revision: own.revision,
          published: own.nameMode !== null && !own.isHidden,
        }
      : null,
    cards,
  };
}

function legacyPostHash(authorName: string | null, message: string): string {
  return createHash("sha256")
    .update(JSON.stringify([authorName, message]))
    .digest("hex");
}

function conflict(code: string): never {
  throw new ConflictException({
    code,
    details: null,
    message: "Wish conflicts with the current invitation state",
  });
}

@Injectable()
export class PublicGuestMessageService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CredentialService)
    private readonly credentialService: CredentialService,
  ) {}

  async submitPublicGuestMessage(
    command: SubmitPublicGuestMessageCommand,
  ): Promise<PublicGuestMessageResult> {
    const lookupHash = await resolvePublicLookupHash(
      this.prisma,
      this.credentialService,
      command.publicCredential,
    );

    const message = await this.prisma.$transaction(async (tx) => {
      const invitation = await lockActiveInvitation(tx, lookupHash);
      const id = command.submissionId ?? randomUUID();
      if (command.submissionId) {
        const prior = await tx.guestMessage.findFirst({
          where: {
            id,
            invitationId: invitation.id,
            OR: [{ nameMode: null }, { legacyPostHash: { not: null } }],
          },
          select: {
            message: true,
            authorName: true,
            legacyPostHash: true,
            createdAt: true,
          },
        });
        if (prior) {
          const matches =
            prior.legacyPostHash !== null
              ? prior.legacyPostHash ===
                legacyPostHash(command.authorName, command.message)
              : prior.authorName === command.authorName &&
                prior.message === command.message;
          if (!matches) throw new InvitationNotAvailableError();
          return prior;
        }
      }
      if (
        await tx.guestMessage.count({ where: { invitationId: invitation.id } })
      ) {
        conflict("WISH_ALREADY_EXISTS");
      }
      const [row] = await tx.$queryRaw<CreatedGuestMessageRow[]>`
        INSERT INTO guest_messages (id, invitation_id, author_name, message)
        VALUES (${id}::uuid, ${invitation.id}::uuid, ${command.authorName}, ${command.message})
        ON CONFLICT (id) DO NOTHING RETURNING created_at AS "createdAt"
      `;
      if (!row) throw new InvitationNotAvailableError();
      return row;
    });

    return {
      message: {
        createdAt: message.createdAt.toISOString(),
      },
    };
  }

  async readWishes(publicCredential: string): Promise<PublicWishesDto> {
    const lookupHash = await resolvePublicLookupHash(
      this.prisma,
      this.credentialService,
      publicCredential,
    );
    return this.prisma.$transaction(
      async (tx) => {
        const invitation = await tx.invitation.findFirst({
          where: { publicTokenHash: lookupHash, status: "ACTIVE" },
          select: { id: true },
        });
        if (!invitation) throw new InvitationNotAvailableError();
        return readWishSnapshot(tx, invitation.id);
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  async saveWish(
    publicCredential: string,
    input: SavePublicWishDto,
  ): Promise<PublicWishesDto> {
    const lookupHash = await resolvePublicLookupHash(
      this.prisma,
      this.credentialService,
      publicCredential,
    );
    // Hash normalized client input, excluding mutable invitation data and moderation.
    const requestHash = createHash("sha256")
      .update(
        JSON.stringify([
          input.expectedRevision,
          input.nameMode,
          input.authorName ?? null,
          input.message,
        ]),
      )
      .digest("hex");

    return this.prisma.$transaction(async (tx) => {
      const invitation = await lockActiveInvitation(tx, lookupHash);
      // Keep moderation stable across the own and gallery reads, including replays.
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          revision: number;
          nameMode: string | null;
          message: string;
          authorName: string | null;
        }>
      >`
        SELECT id, revision, name_mode AS "nameMode", message, author_name AS "authorName"
        FROM guest_messages WHERE invitation_id = ${invitation.id}::uuid LIMIT 2 FOR UPDATE
      `;
      if (rows.length > 1) conflict("MULTIPLE_LEGACY_WISHES");
      const [own] = rows;
      if (own) {
        const receipt = await tx.wishSubmission.findUnique({
          where: {
            messageId_submissionId: {
              messageId: own.id,
              submissionId: input.submissionId,
            },
          },
        });
        if (receipt) {
          if (receipt.requestHash !== requestHash)
            conflict("WISH_SUBMISSION_CONFLICT");
          return readWishSnapshot(tx, invitation.id);
        }
      }
      if (input.expectedRevision !== (own?.revision ?? 0))
        conflict("WISH_REVISION_CONFLICT");
      const data = {
        message: input.message,
        nameMode: input.nameMode,
        authorName:
          input.nameMode === "INVITATION"
            ? invitation.authorName
            : input.nameMode === "CUSTOM"
              ? (input.authorName ?? null)
              : null,
      };
      const saved = own
        ? await tx.guestMessage.update({
            where: { id: own.id },
            data: {
              ...data,
              revision: { increment: 1 },
              ...(own.nameMode === null
                ? {
                    legacyPostHash: legacyPostHash(own.authorName, own.message),
                  }
                : {}),
            },
            select: { id: true },
          })
        : await tx.guestMessage.create({
            data: { ...data, invitationId: invitation.id },
            select: { id: true },
          });
      await tx.wishSubmission.create({
        data: {
          messageId: saved.id,
          submissionId: input.submissionId,
          requestHash,
        },
      });
      return readWishSnapshot(tx, invitation.id);
    });
  }

  async readReceipt(
    publicCredential: string,
    submissionId: string,
  ): Promise<PublicGuestMessageResult> {
    const lookupHash = await resolvePublicLookupHash(
      this.prisma,
      this.credentialService,
      publicCredential,
    );
    const [row] = await this.prisma.$queryRaw<CreatedGuestMessageRow[]>`
      SELECT m."created_at" AS "createdAt"
      FROM "guest_messages" m
      JOIN "invitations" i ON i."id" = m."invitation_id"
      WHERE i."public_token_hash" = ${lookupHash} AND i."status" = 'ACTIVE'
        AND m."id" = ${submissionId}::uuid
    `;
    if (!row) throw new InvitationNotAvailableError();
    return { message: { createdAt: row.createdAt.toISOString() } };
  }
}
