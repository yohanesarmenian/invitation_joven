import { createHash } from "node:crypto";
import type { DerivedCredential } from "./credential.types.js";

// Mirrored in apps/invitation-web and apps/admin-web; keep the regexes in sync.
export const LEGACY_PUBLIC_CREDENTIAL_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const SHORT_SEGMENT_PATTERN =
  /^(?:[a-z0-9]+(?:-[a-z0-9]+)*-)?([1-9][0-9]{0,8})([0-9a-z]{8})$/;
const SHORT_SEGMENT_MAX_LENGTH = 64;
const SLUG_MAX_LENGTH = 40;
export const SHORT_LINK_REFERENCE_CODE = /^HJ-0*([1-9][0-9]{0,8})$/;
const TAG_MODULUS = 36 ** 8;

export function deriveShortTag(credential: DerivedCredential): string {
  const digest = createHash("sha256")
    .update(`short-link\0${credential}`, "utf8")
    .digest();
  return (digest.readUIntBE(0, 6) % TAG_MODULUS).toString(36).padStart(8, "0");
}

export function slugifyGuestName(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug.length <= SLUG_MAX_LENGTH) return slug;
  const cut = slug.slice(0, SLUG_MAX_LENGTH + 1).lastIndexOf("-");
  return cut > 0 ? slug.slice(0, cut) : slug.slice(0, SLUG_MAX_LENGTH);
}

export function formatShortSegment(input: {
  name: string;
  referenceCode: string;
  tag: string;
}): string {
  const ref = SHORT_LINK_REFERENCE_CODE.exec(input.referenceCode)?.[1];
  if (!ref || !/^[0-9a-z]{8}$/.test(input.tag)) {
    throw new Error("Invalid short link input.");
  }
  const slug = slugifyGuestName(input.name);
  return slug ? `${slug}-${ref}${input.tag}` : `${ref}${input.tag}`;
}

export function parseShortSegment(
  segment: string,
): { referenceCode: string; tag: string } | null {
  if (segment.length > SHORT_SEGMENT_MAX_LENGTH) return null;
  const match = SHORT_SEGMENT_PATTERN.exec(segment);
  if (!match) return null;
  return {
    referenceCode: `HJ-${match[1]!.padStart(6, "0")}`,
    tag: match[2]!,
  };
}
