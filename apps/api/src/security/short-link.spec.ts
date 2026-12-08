import { describe, expect, it } from "vitest";
import type { DerivedCredential } from "./credential.types.js";
import {
  deriveShortTag,
  formatShortSegment,
  LEGACY_PUBLIC_CREDENTIAL_PATTERN,
  parseShortSegment,
  slugifyGuestName,
} from "./short-link.js";

describe("short invitation links", () => {
  it("derives an 8-char base36 tag deterministically", () => {
    const c = "a".repeat(43) as DerivedCredential;
    expect(deriveShortTag(c)).toMatch(/^[0-9a-z]{8}$/);
    expect(deriveShortTag(c)).toBe(deriveShortTag(c));
    expect(deriveShortTag("b".repeat(43) as DerivedCredential)).not.toBe(
      deriveShortTag(c),
    );
  });

  it.each([
    ["Yohanes Armenian Putra", "yohanes-armenian-putra"],
    ["  Ñoño   Ádí ", "nono-adi"],
    ["Bpk. & Ibu Joko (Keluarga)", "bpk-ibu-joko-keluarga"],
    ["王小明", ""],
    ["👰", ""],
  ])("slugifies %s", (input, out) => expect(slugifyGuestName(input)).toBe(out));

  it("caps slug at 40 chars on a hyphen boundary", () => {
    const s = slugifyGuestName(
      "Alexander Maximilian Bartholomew Christopherson Junior",
    );
    expect(s).toBe("alexander-maximilian-bartholomew");
    expect(slugifyGuestName("x".repeat(50))).toBe("x".repeat(40));
  });

  it("formats and parses round-trip", () => {
    const seg = formatShortSegment({
      name: "Yohanes Armenian Putra",
      referenceCode: "HJ-000042",
      tag: "k3f9xq2m",
    });
    expect(seg).toBe("yohanes-armenian-putra-42k3f9xq2m");
    expect(parseShortSegment(seg)).toEqual({
      referenceCode: "HJ-000042",
      tag: "k3f9xq2m",
    });
    expect(
      formatShortSegment({
        name: "👰",
        referenceCode: "HJ-000042",
        tag: "k3f9xq2m",
      }),
    ).toBe("42k3f9xq2m");
    expect(parseShortSegment("42k3f9xq2m")).toEqual({
      referenceCode: "HJ-000042",
      tag: "k3f9xq2m",
    });
    expect(parseShortSegment("x-1234567k3f9xq2m")).toEqual({
      referenceCode: "HJ-1234567",
      tag: "k3f9xq2m",
    });
  });

  it.each([
    "042k3f9xq2m",
    "k3f9xq2m",
    "Yohanes-42k3f9xq2m",
    "a--b-42k3f9xq2m",
    "-42k3f9xq2m",
    "a".repeat(60) + "-42k3f9xq2m",
  ])("rejects %s", (s) => expect(parseShortSegment(s)).toBeNull());

  it("keeps the legacy credential pattern", () => {
    expect(LEGACY_PUBLIC_CREDENTIAL_PATTERN.test("A".repeat(43))).toBe(true);
    expect(LEGACY_PUBLIC_CREDENTIAL_PATTERN.test("A".repeat(42))).toBe(false);
  });
});
