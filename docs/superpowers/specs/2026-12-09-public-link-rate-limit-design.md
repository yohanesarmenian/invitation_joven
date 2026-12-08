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
  IP.** Counts only failures (404s), so guests with a valid link never use up
  the budget, even when hundreds of them share one venue NAT.
- **(b) Traefik `ratelimit` middleware on the invitation-web router.** Counts
  every request (page, `_next` assets, images, audio range requests), so the
  limit is either too loose to stop guessing or tight enough to block a venue
  NAT. Coolify generates the router labels outside this repo, so it is also
  untested and easy to lose on redeploy.
- **(c) both.** (b) adds the same NAT risk for no extra protection against
  guessing.

## Decision: (a)

- **Where:** Fastify hooks in the API (`registerPublicLinkThrottle`, wired in
  `configureApp`) on every `/api/public/` path. A 404 response records one
  failure for the client. A client at the limit gets `429 TOO_MANY_REQUESTS`
  on every public route until its window ends. A hook covers every public
  controller and every 404 source (resolver, inactive invitation, framework).
- **Limit:** 30 failures per client per 15-minute fixed window, per API
  process. That is ~2,900 guesses/day per IP against a 2^41 space.
- **No global cap.** A process-wide limit would let one attacker lock out every
  guest. With per-client buckets only, an attacker can lock out at most their
  own address (and anyone sharing that NAT).
- **A success does not clear the bucket.** Otherwise an attacker holding one
  valid link could reset their budget at will.
- **Client key:** the last `X-Forwarded-For` entry (same rule as admin login,
  see `loginClientAddress`). invitation-web reads its own incoming XFF, keeps
  only the last entry (written by Traefik; earlier entries are client
  supplied) and sends that as `X-Forwarded-For` on its API calls. The API is
  not publicly routable, so nobody else can set that header. IPv6 addresses
  are bucketed by /64, because one host usually owns the whole /64.
- **No client address → no throttle.** That happens only for direct internal
  calls (tests, health checks). Falling back to the socket address would put
  every guest in invitation-web's one bucket, which an attacker could fill.

## Known limits

- Concurrent requests are counted when they finish, so a burst can overshoot
  the limit by its own concurrency. This is bounded by invitation-web and API
  throughput and resets every window.
- Each API process keeps its own counters in memory, and they reset on deploy.
  Production runs one API container.
- An attacker with many IPv4 addresses or IPv6 /64s gets 30 guesses for each.
  Even 10,000 addresses for a full year give about 2^33 guesses, roughly a
  0.5% chance of hitting any one link (each guess has a 2^-41 chance).
- If a CDN is placed in front of Traefik, every guest shares the CDN's address
  and one bucket. Switch to the CDN's client-IP header then (same note as the
  admin login throttle).
- Legitimate 404s from a valid link (stale music track, removed venue asset)
  also count. They are rare and stay far below 30.
