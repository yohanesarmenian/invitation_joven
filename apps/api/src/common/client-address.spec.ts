import { describe, expect, it } from "vitest";
import { publicLinkClientBucket } from "../invitations/public-link-throttle.js";
import { clientAddress } from "./client-address.js";

const edge = "172.70.12.34"; // inside Cloudflare's 172.64.0.0/13
const edgeV6 = "2a06:98c0:3600::103";

describe("clientAddress", () => {
  it("uses the entry appended by the nearest proxy, not a client-supplied one", () => {
    expect(
      clientAddress(
        { "x-forwarded-for": "10.9.9.9, 203.0.113.7" },
        "172.18.0.4",
      ),
    ).toBe("203.0.113.7");
  });

  it("falls back to the socket address without a forwarded header", () => {
    expect(clientAddress({}, "172.18.0.4")).toBe("172.18.0.4");
    expect(clientAddress({ "x-forwarded-for": " " }, "172.18.0.4")).toBe(
      "172.18.0.4",
    );
    expect(clientAddress({}, undefined)).toBeUndefined();
  });

  it("trusts cf-connecting-ip only when the peer is a Cloudflare edge", () => {
    expect(
      clientAddress(
        {
          "x-forwarded-for": `6.6.6.6, ${edge}`,
          "cf-connecting-ip": "198.51.100.7",
        },
        undefined,
      ),
    ).toBe("198.51.100.7");
    expect(
      clientAddress(
        { "x-forwarded-for": edgeV6, "cf-connecting-ip": "203.0.113.9" },
        undefined,
      ),
    ).toBe("203.0.113.9");
    // Anyone can hit the VPS directly and claim any cf-connecting-ip.
    expect(
      clientAddress(
        {
          "x-forwarded-for": "203.0.113.50",
          "cf-connecting-ip": "198.51.100.7",
        },
        undefined,
      ),
    ).toBe("203.0.113.50");
    // A client-supplied left entry that looks like Cloudflare changes nothing.
    expect(
      clientAddress(
        {
          "x-forwarded-for": `${edge}, 203.0.113.50`,
          "cf-connecting-ip": "198.51.100.7",
        },
        undefined,
      ),
    ).toBe("203.0.113.50");
  });

  it("keeps IPv6 guests behind Cloudflare in their /64 bucket", () => {
    const guest = (address: string) =>
      publicLinkClientBucket(
        clientAddress(
          { "x-forwarded-for": edge, "cf-connecting-ip": address },
          undefined,
        )!,
      );
    expect(guest("2001:db8:0:7::1")).toBe(guest("2001:db8:0:7:ffff:1:2:3"));
    expect(guest("2001:db8:0:7::1")).not.toBe(guest("2001:db8:0:8::1"));
  });

  it("falls back to the peer when cf-connecting-ip is not one valid IP", () => {
    for (const bad of [
      "",
      "not-an-ip",
      "198.51.100.7, 198.51.100.8",
      "999.1.1.1",
    ]) {
      expect(
        clientAddress(
          { "x-forwarded-for": edge, "cf-connecting-ip": bad },
          undefined,
        ),
      ).toBe(edge);
    }
    expect(
      clientAddress(
        {
          "x-forwarded-for": edge,
          "cf-connecting-ip": ["198.51.100.7", "198.51.100.8"],
        },
        undefined,
      ),
    ).toBe(edge);
  });
});
