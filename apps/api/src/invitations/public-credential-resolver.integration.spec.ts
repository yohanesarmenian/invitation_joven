import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, describe, expect, it, vi } from "vitest";
import { getDatabaseUrl } from "../database/database-url.js";
import { PrismaClient } from "../generated/prisma/client.js";
import { InvitationStatus } from "../generated/prisma/enums.js";
import { CredentialService } from "../security/credential.service.js";
import { CredentialSecretProvider } from "../security/credential-secret.provider.js";
import type { DerivedCredential } from "../security/credential.types.js";
import {
  deriveShortTag,
  formatShortSegment,
  LEGACY_PUBLIC_CREDENTIAL_PATTERN,
  parseShortSegment,
} from "../security/short-link.js";
import { InvitationNotAvailableError } from "./invitation-not-available.error.js";
import { resolvePublicLookupHash } from "./public-credential-resolver.js";

process.env.CREDENTIAL_SECRET ??= "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";

const prisma = new PrismaClient({ adapter: new PrismaPg(getDatabaseUrl()) });
const credentials = new CredentialService(new CredentialSecretProvider());
const createdIds: string[] = [];

async function createInvitation(status: InvitationStatus = "ACTIVE") {
  const id = randomUUID();
  const credential = credentials.deriveCredential({
    namespace: "invitation",
    stableId: id,
    version: 1,
  });
  const { publicTokenHash, referenceCode } = await prisma.invitation.create({
    data: {
      id,
      displayName: `Resolver ${id}`,
      publicTokenHash: credentials.hashCredential(credential),
      publicTokenVersion: 1,
      status,
    },
    select: { publicTokenHash: true, referenceCode: true },
  });
  createdIds.push(id);
  const tag = deriveShortTag(credential);
  return { credential, publicTokenHash, referenceCode, tag };
}

function segment(name: string, referenceCode: string, tag: string) {
  return formatShortSegment({ name, referenceCode, tag });
}

describe("resolvePublicLookupHash", () => {
  afterAll(async () => {
    await prisma.invitation.deleteMany({ where: { id: { in: createdIds } } });
    await prisma.$disconnect();
  });

  it("resolves a short segment to the stored lookup hash", async () => {
    const inv = await createInvitation();
    await expect(
      resolvePublicLookupHash(
        prisma,
        credentials,
        segment("Yohanes Armenian Putra", inv.referenceCode, inv.tag),
      ),
    ).resolves.toBe(inv.publicTokenHash);
  });

  it("ignores the slug content (renamed guests keep working links)", async () => {
    const inv = await createInvitation();
    await expect(
      resolvePublicLookupHash(
        prisma,
        credentials,
        segment("Orang Lain", inv.referenceCode, inv.tag),
      ),
    ).resolves.toBe(inv.publicTokenHash);
  });

  it("rejects a wrong tag for an existing reference", async () => {
    const inv = await createInvitation();
    const wrongTag = inv.tag === "00000000" ? "00000001" : "00000000";
    await expect(
      resolvePublicLookupHash(
        prisma,
        credentials,
        segment("Tamu", inv.referenceCode, wrongTag),
      ),
    ).rejects.toBeInstanceOf(InvitationNotAvailableError);
  });

  it("rejects an unknown reference with a well-formed tag", async () => {
    await expect(
      resolvePublicLookupHash(prisma, credentials, "tamu-999999999k3f9xq2m"),
    ).rejects.toBeInstanceOf(InvitationNotAvailableError);
  });

  it("does the same derivation work for an unknown reference as for a wrong tag", async () => {
    const inv = await createInvitation();
    const wrongTag = inv.tag === "00000000" ? "00000001" : "00000000";
    const derive = vi.spyOn(credentials, "deriveCredential");
    for (const guess of [
      segment("Tamu", inv.referenceCode, wrongTag),
      "tamu-999999999k3f9xq2m",
    ]) {
      derive.mockClear();
      await expect(
        resolvePublicLookupHash(prisma, credentials, guess),
      ).rejects.toBeInstanceOf(InvitationNotAvailableError);
      expect(derive).toHaveBeenCalledOnce();
    }
    derive.mockRestore();
  });

  it("rejects segments that match neither shape", async () => {
    for (const bad of ["bad", "Yohanes-42k3f9xq2m", "../x"]) {
      await expect(
        resolvePublicLookupHash(prisma, credentials, bad),
      ).rejects.toBeInstanceOf(InvitationNotAvailableError);
    }
  });

  it("keeps resolving legacy 43-char credentials", async () => {
    const inv = await createInvitation();
    await expect(
      resolvePublicLookupHash(prisma, credentials, inv.credential),
    ).resolves.toBe(inv.publicTokenHash);
  });

  it("falls back to legacy when a 43-char credential also parses as short", async () => {
    const ambiguous = "abcdefghij-klmnopqrst-uvwxyzabcd-12k3f9xq2m";
    expect(LEGACY_PUBLIC_CREDENTIAL_PATTERN.test(ambiguous)).toBe(true);
    expect(parseShortSegment(ambiguous)).not.toBeNull();
    const fakeDb = {
      invitation: { findUnique: async () => null },
    } as unknown as Parameters<typeof resolvePublicLookupHash>[0];
    await expect(
      resolvePublicLookupHash(fakeDb, credentials, ambiguous),
    ).resolves.toBe(credentials.hashCredential(ambiguous as DerivedCredential));
  });
});
