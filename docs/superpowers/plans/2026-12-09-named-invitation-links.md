# Named Short Invitation Links Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Share links become `/i/<name-slug>-<ref><tag8>` (e.g. `/i/yohanes-armenian-putra-42k3f9xq2m`) while every already-sent `/i/<43 chars>` link keeps working.

**Architecture:** No schema change. The short code is the invitation's existing unique `reference_code` number plus an 8-char base36 tag derived from the existing secret credential. One async API resolver turns any incoming path segment (short or legacy) into the invitation's stored `publicTokenHash`; all downstream lookups stay as they are. Admin URL builders emit the new shape; web validators accept both shapes.

**Tech Stack:** NestJS + Prisma (apps/api), Next.js (apps/invitation-web, apps/admin-web), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-named-invitation-links-design.md`

## Global Constraints

- No Prisma migration, no new dependency.
- Tag: 8 chars `[0-9a-z]` = base36 of (first 6 bytes of `sha256("short-link\0" + credential)` as unsigned int) `mod 36^8`, left-padded with `0`.
- Ref: `HJ-000042` ↔ `42`; URL digits `[1-9][0-9]{0,8}`; parse back to `HJ-` + `padStart(6, "0")`.
- Slug source `greetingName ?? displayName`; NFKD, strip `\p{M}`, lowercase, non-`[a-z0-9]` runs → `-`, trim `-`, ≤40 chars cut at a `-` boundary; empty → no slug and no leading `-`.
- Short segment regex: `^(?:[a-z0-9]+(?:-[a-z0-9]+)*-)?([1-9][0-9]{0,8})([0-9a-z]{8})$`, total length ≤64. Legacy: `^[A-Za-z0-9_-]{43}$`.
- Resolve order: short shape first; if it does not resolve and legacy shape matches, try legacy.
- Every failure is the caller's existing "not available"/404 — never reveal whether the ref or the tag was wrong.
- Check-in QR payloads stay 43-char credentials; do not touch `checkin`/`reception` patterns.
- API tests need env from memory `api-test-env`: `DATABASE_URL`, `CREDENTIAL_SECRET` (value in `.github/workflows/ci.yml`), `INVITATION_DATABASE_TESTS=1`.

## Review Focus

1. A segment that is 43 chars of lowercase/digits/hyphens matches both shapes → must still resolve a legacy link (test in Task 2).
2. After "regenerate link", both the old short URL and the old 43-char URL return not-available (test in Task 3).
3. Guest renamed after sending → old short URL (old slug) still opens (test in Task 2: slug content ignored).
4. Names with diacritics/emoji/only non-Latin (`"Ñoño Ádí"`, `"王小明"`, `"👰"`) → valid slug or empty slug, never an invalid URL (test in Task 1).
5. Archived invitation via short URL → same not-available as via legacy URL (test in Task 2).

---

### Task 1: Short-link primitives (pure functions)

**Files:**
- Create: `apps/api/src/security/short-link.ts`
- Test: `apps/api/src/security/short-link.spec.ts`

**Interfaces:**
- Produces:
  - `deriveShortTag(credential: DerivedCredential): string`
  - `slugifyGuestName(name: string): string`
  - `formatShortSegment(input: { name: string; referenceCode: string; tag: string }): string`
  - `parseShortSegment(segment: string): { referenceCode: string; tag: string } | null`
  - `LEGACY_PUBLIC_CREDENTIAL_PATTERN = /^[A-Za-z0-9_-]{43}$/`

- [ ] **Step 1: Write failing tests**

```ts
it("derives an 8-char base36 tag deterministically", () => {
  const c = "a".repeat(43) as DerivedCredential;
  expect(deriveShortTag(c)).toMatch(/^[0-9a-z]{8}$/);
  expect(deriveShortTag(c)).toBe(deriveShortTag(c));
  expect(deriveShortTag(("b".repeat(43)) as DerivedCredential)).not.toBe(deriveShortTag(c));
});
it.each([
  ["Yohanes Armenian Putra", "yohanes-armenian-putra"],
  ["  Ñoño   Ádí ", "nono-adi"],
  ["Bpk. & Ibu Joko (Keluarga)", "bpk-ibu-joko-keluarga"],
  ["王小明", ""],
  ["👰", ""],
])("slugifies %s", (input, out) => expect(slugifyGuestName(input)).toBe(out));
it("caps slug at 40 chars on a hyphen boundary", () => {
  const s = slugifyGuestName("Alexander Maximilian Bartholomew Christopherson Junior");
  expect(s.length).toBeLessThanOrEqual(40);
  expect(s.endsWith("-")).toBe(false);
});
it("formats and parses round-trip", () => {
  const seg = formatShortSegment({ name: "Yohanes Armenian Putra", referenceCode: "HJ-000042", tag: "k3f9xq2m" });
  expect(seg).toBe("yohanes-armenian-putra-42k3f9xq2m");
  expect(parseShortSegment(seg)).toEqual({ referenceCode: "HJ-000042", tag: "k3f9xq2m" });
  expect(formatShortSegment({ name: "👰", referenceCode: "HJ-000042", tag: "k3f9xq2m" })).toBe("42k3f9xq2m");
  expect(parseShortSegment("42k3f9xq2m")).toEqual({ referenceCode: "HJ-000042", tag: "k3f9xq2m" });
  expect(parseShortSegment("x-1234567k3f9xq2m")).toEqual({ referenceCode: "HJ-1234567", tag: "k3f9xq2m" });
});
it.each(["042k3f9xq2m", "k3f9xq2m", "Yohanes-42k3f9xq2m", "a--b-42k3f9xq2m", "-42k3f9xq2m", "a".repeat(60) + "-42k3f9xq2m"])(
  "rejects %s", (s) => expect(parseShortSegment(s)).toBeNull());
```

- [ ] **Step 2: Run** `pnpm --filter api exec vitest run src/security/short-link.spec.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the five exports in `short-link.ts` with `node:crypto` `createHash` and `BigInt` for the base36 step; values exactly as in Global Constraints.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): short invitation link primitives`

### Task 2: One resolver for every public endpoint

**Files:**
- Create: `apps/api/src/invitations/public-credential-resolver.ts`
- Modify: `apps/api/src/invitations/public-invitation.service.ts` (`retrievePublicInvitation`, keep `validatePublicCredential` only if still used), `apps/api/src/invitations/public-rsvp.service.ts:656,669,705`, `apps/api/src/messages/public-guest-message.service.ts:115,169,189,280`, `apps/api/src/invitation-music/invitation-music.service.ts:63`, `apps/api/src/event-content/event-content.service.ts:226`
- Test: `apps/api/src/invitations/public-credential-resolver.integration.spec.ts` (gated by `INVITATION_DATABASE_TESTS` like the other `*.integration.spec.ts`)

**Interfaces:**
- Consumes: Task 1 exports; `CredentialService.deriveCredential/hashCredential`.
- Produces: `resolvePublicLookupHash(db: Prisma.TransactionClient, credentials: CredentialService, segment: string): Promise<CredentialLookupHash>` — throws `InvitationNotAvailableError` on any failure. (`PrismaService` is assignable to `TransactionClient`; pass `this.prisma` or `tx`.)

Algorithm: if `parseShortSegment` hits → `findUnique({ where: { referenceCode }, select: { id, publicTokenVersion, publicTokenHash } })` → re-derive credential → `timingSafeEqual` on `deriveShortTag(cred)` vs tag → check `hashCredential(cred) === publicTokenHash` → return `publicTokenHash`. Otherwise / on miss, if legacy pattern matches → return `hashCredential(segment)` (existing behaviour; existence is checked downstream as today). Status (archived) is left to the existing downstream checks.

- [ ] **Step 1: Write failing integration tests** (create invitations with the same helpers the sibling integration specs use):
  - short segment of an active invitation → returns its `publicTokenHash`
  - same ref, wrong tag → throws `InvitationNotAvailableError`
  - unknown ref with a syntactically valid tag → throws
  - different slug text (`"orang-lain-42…"`) with correct ref+tag → resolves (slug ignored)
  - legacy 43-char credential → returns hash; a legacy credential consisting only of `[a-z0-9-]` chars that also parses as short → still resolves via legacy fallback (construct by picking a fixture invitation whose credential has that property, or unit-test the fallback branch with a fake db)
  - archived invitation via short segment → `GET /api/public/invitations/:segment` gives the same status/body as via its legacy credential
- [ ] **Step 2: Run** `pnpm --filter api exec vitest run src/invitations/public-credential-resolver.integration.spec.ts` with the env from Global Constraints — Expected: FAIL.
- [ ] **Step 3: Implement** the resolver and replace every `hashCredential(validatePublicCredential(x))` pair listed above with `await resolvePublicLookupHash(db, credentials, x)`, preserving each caller's existing catch → `notFound()` / `unavailable()` mapping.
- [ ] **Step 4: Run** the new spec plus `pnpm --filter api test` — Expected: all PASS (existing public-invitation / rsvp / guest-message / music / event-content specs unchanged).
- [ ] **Step 5: Commit** `feat(api): resolve short and legacy invitation links in one place`

### Task 3: Admin endpoints return the new URL

**Files:**
- Modify: `apps/api/src/admin/public-invitation-base-url.service.ts:39-41`, `apps/api/src/admin/admin-mutation.service.ts` (create ~L705-790 incl. the inline `${publicOrigin}/i/${...}` at ~L789; regenerate ~L895-935), `apps/api/src/admin/admin-read.service.ts:974-1010`
- Test: extend `apps/api/src/admin/admin-mutation.http.integration.spec.ts` and `admin-read.http.integration.spec.ts`

**Interfaces:**
- Consumes: Task 1 `formatShortSegment`, `deriveShortTag`.
- Produces: `buildInvitationUrl(input: { credential: DerivedCredential; referenceCode: string; name: string }): string` → `${origin}/i/${formatShortSegment({ name, referenceCode, tag: deriveShortTag(credential) })}`. `name` = `greetingName ?? displayName`. Create must read `referenceCode` back from `tx.invitation.create(... select: { referenceCode: true })` (DB default).

- [ ] **Step 1: Write failing tests:** create with displayName `"Yohanes Armenian Putra"` → `publicUrl` path matches `/^\/i\/yohanes-armenian-putra-[1-9][0-9]*[0-9a-z]{8}$/`; `GET /api/public/invitations/<that segment>` returns 200. `GET …/public-url` returns the same URL. Regenerate → new URL differs, and both the previous short segment and the previous legacy credential now return not-available.
- [ ] **Step 2: Run** `pnpm --filter api exec vitest run src/admin/admin-mutation.http.integration.spec.ts src/admin/admin-read.http.integration.spec.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the builder change and thread `referenceCode` + name through the three call sites (add them to the `select`s).
- [ ] **Step 4: Run** same + full `pnpm --filter api test` — Expected: PASS (update any existing assertion that hard-coded the 43-char URL shape).
- [ ] **Step 5: Commit** `feat(api): admin share links carry the guest name`

### Task 4: OpenAPI path-param schema + generated client

**Files:**
- Modify: `PUBLIC_CREDENTIAL_PARAM`-style schemas in `apps/api/src/invitations/public-invitation.controller.ts:40-49`, `apps/api/src/messages/public-guest-message.controller.ts:~44-50`, `apps/api/src/event-content/event-content.controller.ts:~190-196`, `apps/api/src/invitation-music/invitation-music.controller.ts` (same param). Do **not** change `dto/public-rsvp.dto.ts:139-145` (that is the QR payload).
- Regenerate: OpenAPI document + `packages/api-client` via the repo's existing generate script.

- [ ] **Step 1:** Replace `minLength: 43, maxLength: 43, pattern` with `minLength: 9, maxLength: 64` and a description "Guest link segment: `<name-slug>-<ref><tag>` or legacy 43-char credential"; drop the single-shape `pattern` (or use an `anyOf`-free union regex) — one shared const, not four copies.
- [ ] **Step 2: Run** the generate script, then `pnpm --filter api exec vitest run src/openapi.spec.ts` — Expected: PASS and the generated diff only touches these params.
- [ ] **Step 3: Commit** `chore(api): document short invitation link segment`

### Task 5: invitation-web accepts both shapes

**Files:**
- Modify: `apps/invitation-web/src/server/public-invitation.ts` (add export), `apps/invitation-web/app/i/[publicCredential]/calendar/[eventId]/route.ts:21`, `.../music/[track]/route.ts:17`, `.../venue-assets/[assetId]/route.ts:19`
- Test: `apps/invitation-web/src/server/public-invitation.spec.ts`

**Interfaces:**
- Produces: `isPublicLinkSegment(segment: string): boolean` — true for the short regex (≤64) or the legacy regex. Duplicate the two regexes here (web app cannot import from apps/api); comment one line pointing to `apps/api/src/security/short-link.ts`.

- [ ] **Step 1: Failing tests:** true for `"yohanes-armenian-putra-42k3f9xq2m"`, `"42k3f9xq2m"`, a 43-char legacy credential; false for `"../x"`, `"Yohanes-42k3f9xq2m"`, `"042k3f9xq2m"`, a 65-char string.
- [ ] **Step 2: Run** `pnpm --filter invitation-web test` — Expected: FAIL.
- [ ] **Step 3: Implement** and replace the three inline `/^[A-Za-z0-9_-]{43}$/` checks with `isPublicLinkSegment`. Verify `page.tsx` keeps `robots: { index: false }`.
- [ ] **Step 4: Run** `pnpm --filter invitation-web test` and `pnpm --filter invitation-web exec tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(invitation-web): accept named short links`

### Task 6: admin-web validators accept both shapes

**Files:**
- Modify: `apps/admin-web/src/invitations/create-workflow.ts:68` (`safeInvitationUrl`), `apps/admin-web/src/invitations/personal-message.ts:9-15` (`withoutInvitationLinks`)
- Test: `apps/admin-web/tests/create-workflow.test.ts`, `apps/admin-web/tests/personal-message.test.ts`; add one e2e mock URL in the new shape in `apps/admin-web/e2e/mock-invitations.ts` if the mock API builds share URLs.

- [ ] **Step 1: Failing tests:** `safeInvitationUrl("https://x.test/i/yohanes-armenian-putra-42k3f9xq2m")` → true; still true for a legacy 43-char URL; false with query/hash or `/i/Yohanes-42k3f9xq2m`. `withoutInvitationLinks` strips a new-shape link from wording and leaves `".../i/yohanes"` text that is not a full link untouched.
- [ ] **Step 2: Run** `pnpm --filter admin-web test` — Expected: FAIL.
- [ ] **Step 3: Implement** with the same two regexes (the `withoutInvitationLinks` one must keep its `(?![a-z0-9_-])` end guard and be case-insensitive only for the legacy branch).
- [ ] **Step 4: Run** `pnpm --filter admin-web test` and `pnpm --filter admin-web test:e2e` (mock API, see memory `admin-audit-env`) — Expected: PASS.
- [ ] **Step 5: Commit** `feat(admin-web): accept named short invitation links`

### Task 7: Whole-branch verification

- [ ] `pnpm -w turbo run lint typecheck test build` (or the repo's CI equivalents from `.github/workflows/ci.yml`) — all green.
- [ ] Manual: run the local stack, create an invitation "Yohanes Armenian Putra" in admin, copy the link, open it, submit RSVP; open an old 43-char link — both work. Regenerate → both old links 404.
- [ ] `/code-review` on the branch diff; fix confirmed findings.
- [ ] Do **not** push or open a PR — report to OWNER and wait.
