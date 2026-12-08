import { Injectable } from "@nestjs/common";
import type { DerivedCredential } from "../security/credential.types.js";
import { isLoopbackDevelopmentOrigin } from "../security/development-origin.js";
import {
  deriveShortTag,
  formatShortSegment,
  SHORT_LINK_REFERENCE_CODE,
} from "../security/short-link.js";

@Injectable()
export class PublicInvitationBaseUrlService {
  getBaseOrigin(): string {
    const value = process.env.PUBLIC_INVITATION_BASE_URL;

    if (value === undefined) {
      throw new Error("PUBLIC_INVITATION_BASE_URL is required.");
    }

    const url = new URL(value);

    if (
      url.username !== "" ||
      url.password !== "" ||
      url.pathname !== "/" ||
      url.search !== "" ||
      url.hash !== "" ||
      url.hostname.includes("*")
    ) {
      throw new Error("PUBLIC_INVITATION_BASE_URL must be an exact origin.");
    }

    if (process.env.NODE_ENV === "production" && url.protocol !== "https:") {
      throw new Error("Production PUBLIC_INVITATION_BASE_URL must use HTTPS.");
    }

    if (url.protocol !== "https:" && !isLoopbackDevelopmentOrigin(url)) {
      throw new Error(
        "PUBLIC_INVITATION_BASE_URL must be HTTPS outside local development.",
      );
    }

    return url.origin;
  }

  buildInvitationUrl(input: {
    credential: DerivedCredential;
    referenceCode: string;
    name: string;
  }): string {
    // Refs past 9 digits do not fit the short grammar; the legacy link still opens them.
    const segment = SHORT_LINK_REFERENCE_CODE.test(input.referenceCode)
      ? formatShortSegment({
          name: input.name,
          referenceCode: input.referenceCode,
          tag: deriveShortTag(input.credential),
        })
      : input.credential;
    return `${this.getBaseOrigin()}/i/${segment}`;
  }
}
