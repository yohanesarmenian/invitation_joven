import { afterEach, describe, expect, it, vi } from "vitest";
import type { DerivedCredential } from "../security/credential.types.js";
import { deriveShortTag } from "../security/short-link.js";
import { PublicInvitationBaseUrlService } from "./public-invitation-base-url.service.js";

const credential = "A".repeat(43) as DerivedCredential;

afterEach(() => vi.unstubAllEnvs());

describe("PublicInvitationBaseUrlService.buildInvitationUrl", () => {
  it("builds the named short link", () => {
    vi.stubEnv("PUBLIC_INVITATION_BASE_URL", "https://undangan.example");
    expect(
      new PublicInvitationBaseUrlService().buildInvitationUrl({
        credential,
        referenceCode: "HJ-000042",
        name: "Yohanes",
      }),
    ).toBe(
      `https://undangan.example/i/yohanes-42${deriveShortTag(credential)}`,
    );
  });

  it("falls back to the legacy link when the ref no longer fits a short link", () => {
    vi.stubEnv("PUBLIC_INVITATION_BASE_URL", "https://undangan.example");
    expect(
      new PublicInvitationBaseUrlService().buildInvitationUrl({
        credential,
        referenceCode: "HJ-1000000000",
        name: "Yohanes",
      }),
    ).toBe(`https://undangan.example/i/${credential}`);
  });
});
