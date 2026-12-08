# Named, short invitation links — design

Date: 2026-12-09 · Status: approved by OWNER in chat ("yang pendek aja, nama + 10 karakter")

## Intent

Invitations are sent **manually** over WhatsApp. Today every link is
`/i/<43 random chars>`, so the sender cannot tell which link belongs to whom
and the guest sees a wall of noise. OWNER wants the link to carry the guest's
name and be short, e.g. for "Yohanes Armenian Putra":

```
https://<public-origin>/i/yohanes-armenian-putra-42k3f9xq2m
```

## Goals

- New share links = `/i/<name-slug>-<ref><tag>`: readable name, then ~10 chars.
- Same security level as today in practice: the link stays a bearer secret
  that cannot be guessed from the guest's name or reference number.
- Links already sent (`/i/<43 chars>`) keep working forever.
- "Regenerate link" still invalidates the old link (both shapes).

## Non-goals

- Check-in QR payloads (`qrPayload`, 43 chars) — unchanged.
- Custom/vanity slugs typed by admin; editing the slug per invitation.
- A URL shortener or new domain.

## Anti-goals (failure even if it "works")

- A link that works with the name alone, or with name + reference number alone
  (guessable → anyone can RSVP/post wishes as another guest).
- Any Prisma migration on the shared production DB — not needed, see below.
- Breaking a link that was already sent.

## Approaches considered

1. **Name + 43-char credential** (`/i/<slug>/<43>`) — trivial, no DB work, but
   ~90 chars; OWNER rejected as too long.
2. **New hashed short-code column** — 10 random chars stored hashed in a new
   unique column. Needs a production migration plus a backfill that requires
   `CREDENTIAL_SECRET` (cannot be pure SQL). Rejected: risky for no gain.
3. **Chosen: reference number + HMAC tag.** Every invitation already has a
   unique `reference_code` (`HJ-000042`, DB-generated). The short code is
   `<ref number without leading zeros><8-char tag>`, where the tag is derived
   from the existing secret credential (id + `publicTokenVersion`). Lookup is
   by `referenceCode` (already unique-indexed), then the tag is recomputed and
   compared in constant time. No schema change, no backfill; regenerating the
   link bumps the version and therefore changes the tag.

## Decided design

- **Tag:** 8 chars `[0-9a-z]`, derived from the invitation's current derived
  credential (`deriveCredential({namespace:"invitation", stableId:id, version})`):
  `sha256("short-link\0" + credential)` → first 6 bytes as unsigned int →
  `mod 36^8` → base36, left-padded with `0` to 8. ≈41 bits per invitation;
  with sequential, public-ish reference numbers the tag alone is the secret,
  which is enough for a wedding-sized guest list (online guessing ≈ 2^40 tries
  per guest).
- **Ref:** digits of `reference_code` without the `HJ-` prefix and without
  leading zeros (`HJ-000042` → `42`). Parse back as
  `HJ-` + digits left-padded to 6. Reject URL digits with a leading zero.
- **Slug:** from `greetingName ?? displayName`: NFKD, strip combining marks,
  lowercase, every run of non-`[a-z0-9]` → `-`, trim `-`, cut to ≤40 chars at a
  `-` boundary. Empty slug → URL is just `/i/<ref><tag>`.
  The server **ignores** the slug's content (renamed guests' old links still
  work); it only checks the charset/shape.
- **Segment grammar** (single path segment, max 64 chars):
  `^(?:[a-z0-9]+(?:-[a-z0-9]+)*-)?([1-9][0-9]{0,8})([0-9a-z]{8})$`
  Legacy: `^[A-Za-z0-9_-]{43}$`. A segment may match both shapes; resolve the
  short shape first and, if that fails and the legacy shape matches, try legacy.
- **Single seam in the API:** every public endpoint currently does
  `hashCredential(validatePublicCredential(x))` and then looks up by
  `publicTokenHash`. Replace that with one async resolver that returns the
  invitation's stored `publicTokenHash` (legacy: hash of the credential; short:
  lookup by reference code + tag check + integrity check that the stored hash
  equals the hash of the re-derived credential). Downstream queries stay
  unchanged. Unknown/invalid → the same "not available" error each caller
  already raises (no oracle distinguishing bad ref from bad tag).
- **Admin URLs:** `PublicInvitationBaseUrlService.buildInvitationUrl` builds the
  new shape; create, read (`GET …/public-url`) and regenerate all return it.
  Admin-web validators accept both shapes.
- **invitation-web:** route-level regex checks accept both shapes.

## Constraints

- No production DB migration. No new dependencies.
- API changes regenerate OpenAPI + api-client if path-param schemas change
  (see memory: `DATABASE_URL`, `CREDENTIAL_SECRET`, `INVITATION_DATABASE_TESTS=1`).
- Guest names will now appear in access logs and WA link previews — accepted
  by OWNER (that is the point). Invitation pages must stay `noindex`.

## Left to the builder

File/function naming beyond the plan, test fixture details, exact OpenAPI
schema wording.
