import { BlockList, isIP } from "node:net";

// From https://www.cloudflare.com/ips-v4 and /ips-v6, fetched 2026-12-09.
// shortcut: hardcoded; re-check the lists if Cloudflare announces new ranges.
const CLOUDFLARE_RANGES = [
  "173.245.48.0/20",
  "103.21.244.0/22",
  "103.22.200.0/22",
  "103.31.4.0/22",
  "141.101.64.0/18",
  "108.162.192.0/18",
  "190.93.240.0/20",
  "188.114.96.0/20",
  "197.234.240.0/22",
  "198.41.128.0/17",
  "162.158.0.0/15",
  "104.16.0.0/13",
  "104.24.0.0/14",
  "172.64.0.0/13",
  "131.0.72.0/22",
  "2400:cb00::/32",
  "2606:4700::/32",
  "2803:f800::/32",
  "2405:b500::/32",
  "2405:8100::/32",
  "2a06:98c0::/29",
  "2c0f:f248::/32",
];

const cloudflare = new BlockList();
for (const range of CLOUDFLARE_RANGES) {
  const [network = "", prefix] = range.split("/");
  cloudflare.addSubnet(
    network,
    Number(prefix),
    isIP(network) === 6 ? "ipv6" : "ipv4",
  );
}

function isCloudflare(address: string): boolean {
  const family = isIP(address);
  return (
    family !== 0 && cloudflare.check(address, family === 6 ? "ipv6" : "ipv4")
  );
}

/**
 * The address the throttles key on. The API is only reachable through Traefik
 * (and the web apps, which pass headers on), so the last X-Forwarded-For entry
 * is the peer Traefik saw; earlier entries are client-controlled. When that
 * peer is a Cloudflare edge, the visitor is in cf-connecting-ip. From any other
 * peer that header is ignored: anyone can reach the VPS directly and set it.
 */
export function clientAddress(
  headers: Record<string, string | string[] | undefined>,
  socketAddress: string | undefined,
): string | undefined {
  const forwarded = [headers["x-forwarded-for"]].flat().join(",").split(",");
  const peer = forwarded.at(-1)?.trim() || socketAddress;
  const visitor = headers["cf-connecting-ip"];
  return peer &&
    isCloudflare(peer) &&
    typeof visitor === "string" &&
    isIP(visitor.trim())
    ? visitor.trim()
    : peer;
}
