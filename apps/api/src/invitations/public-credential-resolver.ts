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
import { markPublicLinkFailure } from "./public-link-throttle.js";

const UNKNOWN_REFERENCE_ID = "00000000-0000-0000-0000-000000000000";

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
    // Derive for unknown refs too, so response time does not reveal which refs exist.
    const credential = credentials.deriveCredential({
      namespace: "invitation",
      stableId: invitation?.id ?? UNKNOWN_REFERENCE_ID,
      version: invitation?.publicTokenVersion ?? 1,
    });
    const tagMatches = timingSafeEqual(
      Buffer.from(deriveShortTag(credential)),
      Buffer.from(short.tag),
    );
    if (
      invitation &&
      tagMatches &&
      credentials.hashCredential(credential) === invitation.publicTokenHash
    ) {
      return invitation.publicTokenHash as CredentialLookupHash;
    }
    // Counted even when the guess also fits the legacy shape below.
    markPublicLinkFailure();
  }
  // A legacy credential can also look like a short segment; try it as one.
  if (LEGACY_PUBLIC_CREDENTIAL_PATTERN.test(segment)) {
    return credentials.hashCredential(segment as DerivedCredential);
  }
  throw new InvitationNotAvailableError();
}
