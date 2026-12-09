# Public invitation link rate limit — design

Date: 2026-12-09 · Follow-up to PR #150 (named short links)

## Problem

A short link is `<slug>-<ref><tag8>`. Refs are sequential, so the 8-char tag
(~41 bits) is the only secret. `/api/public/invitations/...` (invitation,
RSVP, wishes, music, venue content) had no attempt limit, so a client could
guess tags forever.

Path: Traefik → invitation-web (Next server, server-side fetch) → internal API.
The API only sees invitation-web's socket address unless invitation-web passes
the guest's address on.

## Options

- **(a) API throttles failed lookups per client IP; invitation-web forwards the
  IP.** Counts only links that fail to resolve, so guests with a valid link
  never use up the budget, even when hundreds of them share one venue NAT.
- **(b) Traefik `ratelimit` middleware on the invitation-web router.** Counts
  every request (page, `_next` assets, images, audio range requests), so the
  limit is either too loose to stop guessing or tight enough to block a venue
  NAT. Coolify generates the router labels outside this repo, so it is also
  untested and easy to lose on redeploy.
- **(c) both.** (b) adds the same NAT risk for no extra protection against
  guessing.

## Decision: (a)

- **Where:** Fastify hooks in the API (`registerPublicLinkThrottle`, wired in
  `configureApp`) on every `/api/public/` path. `onRequest` charges the client
  one failure before the handler runs, so a parallel burst cannot outrun the
  check. The handler runs inside an `AsyncLocalStorage` store (opened in
  `preValidation`, after body parsing). When `resolvePublicLookupHash`
  finds no invitation for a short link it marks the store. `onSend` refunds
  the charge unless the store was marked. A client at the limit gets
  `429 TOO_MANY_REQUESTS` on every public route until its window ends.
- **Limit:** 30 failures per client per 15-minute fixed window, per API
  process. That is ~2,900 guesses/day per IP against a 2^41 space.
- **Only resolver failures count.** A 404 for a link that did resolve (archived
  invitation, a music track or venue asset the admin just removed) is not a
  guess, and counting it would let one admin change fill a venue NAT's bucket.
  A short guess is counted even if it also fits the 43-char legacy shape and
  falls through to the legacy lookup. Pure legacy credentials are not counted:
  they are 256-bit random, so guessing them is pointless.
- **No global cap.** A process-wide limit would let one attacker lock out every
  guest. With per-client buckets only, an attacker can lock out at most their
  own address (and anyone sharing that NAT).
- **A success does not clear the bucket.** Otherwise an attacker holding one
  valid link could reset their budget at will.
- **Client key:** `clientAddress` in `apps/api/src/common/client-address.ts`,
  shared with the admin login throttle. The peer is the last
  `X-Forwarded-For` entry, written by Traefik; earlier entries are client
  supplied. Both domains sit behind Cloudflare (confirmed 2026-12-09), so the
  peer is usually a Cloudflare edge that many guests share. When the peer is
  inside Cloudflare's published ranges (hardcoded from
  cloudflare.com/ips-v4 and ips-v6, fetched 2026-12-09) and
  `CF-Connecting-IP` holds one valid IP, the client is that IP. Otherwise the
  client is the peer. `CF-Connecting-IP` from any other peer is ignored,
  because anyone can reach the VPS directly and set it. invitation-web sends
  its incoming last XFF entry plus `CF-Connecting-IP` on its API calls. The
  admin-web rewrite passes both headers through unchanged. The API is not
  publicly routable, so nobody else can set these headers. IPv6 addresses are
  bucketed by /64, because one host usually owns the whole /64.
- **No client address → no throttle.** That happens only for direct internal
  calls (tests, health checks). Falling back to the socket address would put
  every guest in invitation-web's one bucket, which an attacker could fill.

## Known limits

- A request still in flight counts as a failure until `onSend`. A NAT would
  need 30 public API requests in flight at once to see a 429, and each lookup
  takes milliseconds. A request aborted before its reply keeps its charge.
- The table holds at most 100,000 client windows (a few MB). The Map is in
  window-expiry order, so eviction drops expired windows first. An attacker
  with more than 100,000 addresses or /64s active inside one window evicts
  live windows and is no longer limited. That needs more than a single
  tunnel-broker /48 (65,536 /64s).
- Each API process keeps its own counters in memory, and they reset on deploy.
  Production runs one API container.
- An attacker with many IPv4 addresses or IPv6 /64s gets 30 guesses for each.
  Even 10,000 addresses for a full year give about 2^33 guesses, roughly a
  0.5% chance of hitting any one link (each guess has a 2^-41 chance).
- The Cloudflare range list is hardcoded. If Cloudflare adds ranges, guests
  behind a new edge share that edge's bucket until the list is updated.
- The invitation page answers a 429 by redirecting (307) to
  `/i/<link>/terlalu-banyak`, which returns 429 with "Terlalu banyak
  percobaan. Coba lagi beberapa menit lagi." and a link back. A Next page
  cannot set a 429 status itself. Other public calls (RSVP, wishes, music,
  venue content, calendar) still show their generic error states for a 429.
