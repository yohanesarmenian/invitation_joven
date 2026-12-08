import { timingSafeEqual } from "node:crypto";
import type { Prisma } from "../generated/prisma/client.js";
import type {
  CredentialDeriver,
  CredentialHasher,
  CredentialLookupHash,
  DerivedCredential,
} from "../security/credential.types.js";
import {
  deriveShortTag,
  LEGACY_PUBLIC_CREDENTIAL_PATTERN,
  parseShortSegment,
} from "../security/short-link.js";
import { InvitationNotAvailableError } from "./invitation-not-available.error.js";

/**
 * Turns a guest link segment (`<slug>-<ref><tag>` or a legacy 43-char
 * credential) into the invitation's lookup hash. Existence and status are
 * still checked by each caller's own query, as before.
 */
export async function resolvePublicLookupHash(
  db: Prisma.TransactionClient,
  credentials: CredentialDeriver & CredentialHasher,
  segment: string,
): Promise<CredentialLookupHash> {
  const short = parseShortSegment(segment);
  if (short) {
    const invitation = await db.invitation.findUnique({
      where: { referenceCode: short.referenceCode },
      select: { id: true, publicTokenHash: true, publicTokenVersion: true },
    });
    if (invitation) {
      const credential = credentials.deriveCredential({
        namespace: "invitation",
        stableId: invitation.id,
        version: invitation.publicTokenVersion,
      });
      if (
        timingSafeEqual(
          Buffer.from(deriveShortTag(credential)),
          Buffer.from(short.tag),
        ) &&
        credentials.hashCredential(credential) === invitation.publicTokenHash
      ) {
        return invitation.publicTokenHash as CredentialLookupHash;
      }
    }
  }
  // A legacy credential can also look like a short segment; try it as one.
  if (LEGACY_PUBLIC_CREDENTIAL_PATTERN.test(segment)) {
    return credentials.hashCredential(segment as DerivedCredential);
  }
  throw new InvitationNotAvailableError();
}
