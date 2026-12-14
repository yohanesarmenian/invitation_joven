import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as calendarRoute } from "../../app/i/[publicCredential]/calendar/[eventId]/route";
import { GET as musicRoute } from "../../app/i/[publicCredential]/music/[track]/route";
import { GET as venueAssetRoute } from "../../app/i/[publicCredential]/venue-assets/[assetId]/route";
import { retrieveInvitationMusic } from "./invitation-music";
import {
  guestAddressHeaders,
  retrievePublicInvitation,
} from "./public-invitation";
import { retrievePublicWishes, savePublicWish } from "./public-guest-message";
import { retrievePublicRsvp } from "./public-rsvp";
import { retrievePublishedVenue } from "./published-venue";

const incoming = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({ headers: async () => incoming.headers }));

const link = "guest-1abcdefgh";
const asset = "33333333-3333-4333-8333-333333333333";
const seen: [string | null, string | null][] = [];

beforeEach(() => {
  seen.length = 0;
  incoming.headers = new Headers({
    "x-forwarded-for": "10.9.9.9, 162.158.1.2",
    "cf-connecting-ip": "203.0.113.9",
  });
  vi.stubEnv("INVITATION_API_BASE_URL", "http://api.test");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request | URL | string, init?: RequestInit) => {
      const sent = new Request(input, init).headers;
      seen.push([sent.get("x-forwarded-for"), sent.get("cf-connecting-ip")]);
      return new Response(null, { status: 404 });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("guest address forwarding", () => {
  it("keeps only the proxy-written (last) forwarded address plus cf-connecting-ip", async () => {
    expect(await guestAddressHeaders()).toEqual({
      "x-forwarded-for": "162.158.1.2",
      "cf-connecting-ip": "203.0.113.9",
    });
    // The API decides whether to trust cf-connecting-ip; it is passed on as is.
    incoming.headers = new Headers({ "x-forwarded-for": "203.0.113.50" });
    expect(await guestAddressHeaders()).toEqual({
      "x-forwarded-for": "203.0.113.50",
    });
    incoming.headers = new Headers();
    expect(await guestAddressHeaders()).toEqual({});
  });

  it("sends it on every public API call the guest can trigger", async () => {
    const params = <T>(value: T) => ({ params: Promise.resolve(value) });
    await retrievePublicInvitation(link).catch(() => undefined);
    await retrievePublicRsvp(link);
    await retrievePublicWishes(link);
    await savePublicWish(link, {
      message: "Selamat",
      nameMode: "ANONYMOUS",
      expectedRevision: 0,
      submissionId: "11111111-1111-4111-8111-111111111111",
    });
    await retrievePublishedVenue(link, []);
    await retrieveInvitationMusic(link);
    await musicRoute(
      new Request("http://web.test"),
      params({ publicCredential: link, track: "default" }),
    );
    await venueAssetRoute(
      new Request("http://web.test"),
      params({ publicCredential: link, assetId: asset }),
    );
    await calendarRoute(
      new Request("http://web.test"),
      params({ publicCredential: link, eventId: asset }),
    );
    expect(seen).toEqual(Array(9).fill(["162.158.1.2", "203.0.113.9"]));
  });

  it("never records an open for a calendar download, even with a forged marker", async () => {
    const marks: (string | null)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: Request | URL | string, init?: RequestInit) => {
        marks.push(new Request(input, init).headers.get("x-invitation-open"));
        return new Response(null, { status: 404 });
      }),
    );
    incoming.headers = new Headers({ "x-invitation-open": "1" });
    await calendarRoute(new Request("http://web.test"), {
      params: Promise.resolve({ publicCredential: link, eventId: asset }),
    });
    expect(marks).toEqual([null]);
  });
});
