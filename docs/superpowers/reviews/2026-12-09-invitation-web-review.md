# Review: invitation-web guest page — 2026-12-09

Scope: `apps/invitation-web` (`app/`, `app/i/[publicCredential]/**`, the components and `src/server/` modules the guest page uses), with the API throttle (`apps/api/src/invitations/public-link-throttle.ts`) where it shapes guest behaviour.
Base: `origin/master` @ `0b0104b`. Review only: no application code was changed.

Labels: **CONFIRMED** = reproduced or read end to end at file:line. **PLAUSIBLE** = the code path is real, but the trigger was not reproduced.
"OWNER?" = needs a product decision before anyone fixes it.

## Summary

| Severity | Count |
| --- | --- |
| Critical | 0 |
| Important | 3 (all fixed in `d851c6f`) |
| Nit | 14 |

There are no critical findings. Guest data stays scoped to the credential. Guest text is always rendered escaped. Every public fetch forwards the guest IP. noindex is set on the page and on every route.

---

## Important

### I1. "Coba lagi" on the error page does nothing — CONFIRMED — **FIXED in `d851c6f`**
- **Fixed:** `error.tsx` calls `retry()`. New e2e test `public-invitation-qa.e2e.ts` ("Coba lagi on the error page fetches the invitation again from the server"): the mock fails the invitation read, recovers, then the click triggers a new API read and the invitation renders. The mock gained a `/__invitation-failure` switch for this.
- **Where:** `apps/invitation-web/app/i/[publicCredential]/error.tsx:4,16`
- **Problem:** The button calls `reset()`. In Next 16.4.6, `reset` only re-renders the client boundary. It does not re-fetch the Server Component (see `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/error.md:155-157`, which says to use `retry` for that). The page fails on the server (`PublicInvitationRetrievalError`: API 5xx, timeout, malformed body), so re-rendering the same failed payload changes nothing.
- **Failure scenario:** The API is restarting during a deploy. A guest opens the link from WhatsApp and sees "Undangan belum bisa dimuat". They tap "Coba lagi" after the API is back, and the error stays. Only a full browser reload (which in-app WhatsApp hides) recovers the page.
- **Probe result:** Playwright on the mock (`/i/C…`, malformed body, 500): after the click there were **0 network requests** and the error heading was still visible.
- **Fix:** Take `retry` from the props (as in the Next 16.2+ docs) and call it, or call `router.refresh()` inside `startTransition` and then `reset()`. Add an e2e test: mock returns 500 once, then 200, then click "Coba lagi".
- **OWNER?** No.

### I2. An RSVP rejected by the throttle (429) says "belum terverifikasi", not "not saved" — CONFIRMED (code path) / PLAUSIBLE (trigger) — **FIXED in `d851c6f`**
- **Fixed:** `rsvpFailureNotice` maps 429 to "Terlalu banyak percobaan" / "Jawaban ini belum tersimpan … Silakan coba lagi beberapa menit lagi.", with recovery `retry`. There is no "uncertain" lock: the draft stays and the submit button reads "Coba lagi". Covered by `notice.spec.ts` and e2e `public-rsvp.e2e.ts` ("a throttled save says nothing was stored …").
- **API verified first:** `apps/api/src/invitations/public-link-throttle.ts:115-126` sends the 429 in Fastify `onRequest` and never calls `done()`, so the route handler never runs. The API was not changed.
- **Where:** `apps/invitation-web/src/rsvp/notice.ts:123-130` (fallback branch), reached from `src/server/public-rsvp.ts` (`{kind:"api", httpStatus:429}`).
- **Problem:** The API returns 429 in `onRequest`, before the handler runs, so nothing was written. The form treats any unknown status as "uncertain": it shows "Penyimpanan RSVP belum terverifikasi… Muat ulang RSVP… Draf Anda akan diganti dengan jawaban yang tersimpan" and locks the form until a reload. The reload is also throttled, which shows "Jawaban RSVP belum bisa dimuat".
- **Failure scenario:** Guests on a mobile carrier share a CGNAT IP. Someone on that IP has hit 30 unresolved links in 15 minutes (`public-link-throttle.ts:8-9,115`). A real guest submits a valid RSVP, sees "belum terverifikasi" and is told to reload. The reload fails too. They lose their draft or give up, and up to 15 minutes pass with no clear message.
- **Fix:** Add a `httpStatus === 429` branch in `rsvpFailureNotice`: "Terlalu banyak percobaan dari jaringan Anda. Jawaban belum tersimpan — coba lagi beberapa menit lagi.", with recovery `retry` (no lock and no draft replacement). Add a unit test.
- **OWNER?** The copy only.

### I3. A wish rejected with 429 is reported as "uncertain" — CONFIRMED (code path) — **FIXED in `d851c6f`**
- **Fixed:** `savePublicWish` returns `{ status: "throttled" }` on 429, and the form shows "Ucapan belum terkirim karena terlalu banyak percobaan … Silakan coba lagi beberapa menit lagi." with the draft kept and editable. Covered by `public-guest-message.spec.ts` and e2e `public-guest-message.e2e.ts` ("a throttled wish says it was not sent …").
- **Where:** `apps/invitation-web/src/server/public-guest-message.ts:142-157`
- **Problem:** `savePublicWish` maps 409/400/422/404/200. A 429 falls through to `{ status: "uncertain" }`, so the guest sees "Status ucapan belum dapat diperiksa" even though the API rejected the request before handling it.
- **Failure scenario:** Same throttled IP as in I2. The guest's wish was certainly not saved, but the UI asks them to check its status.
- **Fix:** `if (response.status === 429) return { status: "throttled" }` (or reuse an existing "try later" state), plus matching copy in `guest-message-form.tsx`.
- **OWNER?** No.

---

## Nit

### N1. Hardcoded "25 Desember 2026" next to the deadline from the API — CONFIRMED
- **Where:** `components/invitation/public-invitation-long-page.tsx:521-524` (next to `deadline-copy` at 525-529).
- **Problem:** The RSVP section shows both "Mohon konfirmasi sebelum 25 Desember 2026" (hardcoded) and "…tersedia sampai {deadlineLabel}" (from `rsvpDeadlineAt`). `e2e/public-rsvp.e2e.ts:237-241` asserts both texts, so this looks deliberate.
- **Failure scenario:** The admin moves the deadline (for example to 20 Dec). The page then shows two dates that contradict each other.
- **Fix:** Derive the "sebelum" date from `rsvpDeadlineAt`, or drop one of the two lines.
- **OWNER?** **Yes** — should there be one date or two, and which one is the source of truth?

### N2. Dead check-in pass code and the `qrcode.react` dependency — CONFIRMED
- **Where:** `components/invitation/guest-checkin-pass.tsx`, `guest-checkin-pass.spec.tsx`, `figma-confirmation-art.tsx`, the `activePass` fixture, `CHECKIN_PASS_HEADING_ID`, and `package.json:15` (`qrcode.react`).
- **Problem:** `src/server/public-rsvp.ts:89` sets `checkinPass: null` on purpose (commit 71318f9, the switch to a physical guestbook). Nothing renders these anymore; only their own spec imports them.
- **Fix:** Delete them and the dependency, or keep them if the QR pass may come back.
- **OWNER?** **Yes** — is the QR pass gone for good?

### N3. Other dead code — CONFIRMED
- `src/server/venue-content.ts` `loadPublishedVenueContent`: used only in `venue-content.spec.ts`; the page uses `retrievePublishedVenue`.
- `src/presentation/wedding-media.ts:7` `heroFallback`: unused at runtime. `invitation-opening-flow.tsx:57` has its own state with the same name. Only `invitation-cover.spec.tsx:151` reads it.
- **Fix:** Delete them.
- **OWNER?** No.

### N4. About 37 MB of unused images in `public/` — CONFIRMED
- **Where:** `apps/invitation-web/public/assets/**`. Examples: `long-imgImage5.png` 10.4 MB, `long-imgGroomSample1.png` 10.2 MB, `14-7-imgOpenedPage.png` 4.8 MB, `long-imgImage2.png` 3.4 MB. Unreferenced folders: `photos/`, `mock/`, `envelope/`, `decorative/`. Many keys in `figmaAssets` are also unused.
- **Problem:** No runtime cost (nothing requests them), but they bloat the image/repo and are publicly fetchable by URL.
- **Fix:** Delete the unreferenced files after a final grep.
- **OWNER?** **Yes** — confirm none are wanted later (some look like real photos).

### N5. No Open Graph tags, so the WhatsApp preview is bare — CONFIRMED
- **Where:** `app/layout.tsx` metadata, `app/i/[publicCredential]/page.tsx` metadata.
- **Problem:** WhatsApp builds its link card from `og:title` / `og:image`. Without them the card shows only the URL or title.
- **Fix:** Add `openGraph` (title, description, one ~1200×630 image) to the layout. noindex does not block link previews.
- **OWNER?** **Yes** — which image and text, and is a rich preview wanted at all for private links?

### N6. Not-found and "terlalu banyak" pages are unstyled — CONFIRMED
- **Where:** `app/i/[publicCredential]/not-found.tsx:3` (plain `<main>` with no class), `app/i/[publicCredential]/terlalu-banyak/route.ts` (bare HTML).
- **Problem:** A guest with a mistyped or throttled link sees default serif text on a white page. That is still functional and noindex, but it looks broken.
- **Fix:** Reuse the `public-invitation-error` class or styling.
- **OWNER?** No (copy check optional).

### N7. `import` at the bottom of `page.tsx` — CONFIRMED
- **Where:** `app/i/[publicCredential]/page.tsx:132` (`import { createHash } from "node:crypto"`, used at line 108).
- **Fix:** Move it to the top with the other imports.

### N8. `isRecord` duplicated — CONFIRMED
- **Where:** `src/server/public-invitation.ts:268`, `src/server/public-rsvp.ts:105`.
- **Fix:** Export one copy.

### N9. Invitation and RSVP fetches do not set `redirect: "error"` — CONFIRMED
- **Where:** `src/server/public-invitation.ts:132-141`, `src/server/public-rsvp.ts:55-69` (openapi client). Music, venue and wish set it (`invitation-music.ts:25`, `published-venue.ts:20`, `public-guest-message.ts:115`).
- **Problem:** This is a consistency gap only. The API base URL is trusted config, so the risk is low.
- **Fix:** Pass `redirect: "error"` in those two requests.

### N10. The countdown re-renders every second, even while the envelope is closed — CONFIRMED
- **Where:** `components/invitation/event-enhancements.tsx:62`
- **Fix:** Pause it until the content is visible, or tick every minute when more than a day remains. Minor battery/CPU cost on phones.

### N11. Without JS, the cover button stays "Memuat undangan…" — PLAUSIBLE
- **Where:** `components/invitation/invitation-cover.tsx` / `invitation-opening-flow.tsx` (content is `inert` and `aria-hidden` until hydration and a tap).
- **Failure scenario:** JS fails to load (a very old in-app browser, or a blocked chunk on a flaky network), so the guest can never open the invitation.
- **Fix:** A `<noscript>` style that un-inerts the content, or a server-rendered link.
- **OWNER?** No.

### N12. `crypto.randomUUID()` in the wish form — PLAUSIBLE
- **Where:** `components/invitation/guest-message-form.tsx:180`
- **Problem:** It needs a secure context (fine in prod over https) and Chrome 92+ / Safari 15.4+. On older WebViews, submitting a wish throws.
- **Fix:** Fall back to `crypto.getRandomValues`, or generate the id on the server.

### N13. Parking image served `unoptimized` (up to 5 MB PNG) — CONFIRMED
- **Where:** `components/invitation/venue-information.tsx:42`, with the limit in `venue-assets/[assetId]/route.ts`.
- **Problem:** On mobile data, a 5 MB PNG loads slowly. `loading="lazy"` softens this, but there is no resizing.
- **Fix:** Have the admin upload compressed images, or resize on upload in the API.
- **OWNER?** No.

### N14. No security headers on the guest page — CONFIRMED
- **Where:** `apps/invitation-web/next.config.ts` (no `headers()`). The probe saw only `cache-control: no-store` on `/i/…`. There is no `X-Frame-Options`/`frame-ancestors`, `X-Content-Type-Options` or `Referrer-Policy`. Cloudflare may add some of these in prod; not checked.
- **Failure scenario:** Low risk. Framing the RSVP form for clickjacking needs the guest's credential URL. Without an explicit `Referrer-Policy`, the browser default (`strict-origin-when-cross-origin`) already strips the credential path on cross-origin links.
- **Fix:** Add `headers()` with `X-Frame-Options: DENY` (or CSP `frame-ancestors 'none'`), `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer` for `/i/:path*`.
- **OWNER?** No (first check what Cloudflare already sets).

Minor, not separate findings: the calendar route returns 404 with an empty body (`calendar/[eventId]/route.ts`); the music and venue-asset routes have no `X-Robots-Tag`; "Batal" in the wish form discards the draft without confirmation.

---

## Checked and fine

- **Data isolation:** every server action closes over `publicCredential` from the route (encrypted by Next); there is no client-supplied credential. Each response is shape-guarded before rendering.
- **Guest IP forwarding:** `guestAddressHeaders()` is passed on every public fetch (invitation, RSVP, wishes, venue, music, calendar, venue assets).
- **noindex:** page metadata `robots: { index: false, follow: false }`; `terlalu-banyak` and the calendar route send `X-Robots-Tag: noindex` plus no-store; the music and venue-asset routes send no-store only (they are binary, so the impact is low).
- **XSS:** there is no `dangerouslySetInnerHTML` in `app/`, `components/` or `src/`. Wishes and names render as text. Map URLs are sanitized in the API (`http`/`https`, Google Maps host for parking) and opened with `rel="noopener noreferrer"`.
- **Logging:** there is no `console.*` in guest code, and server action logging is disabled in `next.config.ts`, so credentials do not land in logs.
- **Venue assets:** UUID check, PNG/PDF allowlist, ≤5 MB, sandbox CSP.
- **Error mapping:** API 404 maps to `notFound()`, 429 redirects to `/terlalu-banyak` (429, noindex), anything else goes to `error.tsx`.
- **RSVP state machine** (`public-rsvp-state.ts`, `public-rsvp-form.tsx`): version conflicts, draft restore and party rules are covered by unit tests.
- **Tap targets:** mostly 44–48 px. The gallery dialog has a focus trap and labels.

## Checks run

- `pnpm exec playwright test` (invitation-web, mock API on 4010 + dev server on 3000): **153 passed, 1 skipped** (performance baseline), 4.9 min.
- Playwright probe (scratch script outside the repo) on my own mock + dev server, stopped afterwards:
  - `/i/C…` → 500 + error page with `noindex, nofollow`; "Coba lagi" makes 0 requests and the error stays (I1).
  - `/i/B…` → 404 with `noindex`.
  - `/i/A…` at 360×740 mobile after opening the envelope: axe (wcag2a/aa, wcag22aa, best-practice) **0 violations**, 0 tap targets under 24 px, 0 px horizontal overflow, one h1 ("Jo & Venta"), 0 `og:` tags, both deadline lines shown (N1).

- `pnpm install --frozen-lockfile` (worktree): ok
- `pnpm lint` (invitation-web): 0 warnings
- `pnpm typecheck`: pass
- `pnpm test` (vitest): 21 files, 246 tests pass

### Checks after the fix (`d851c6f`)

- `pnpm lint`: 0 warnings. `pnpm typecheck`: pass. `pnpm test`: 21 files, 248 tests pass.
- `pnpm exec playwright test` (mock API): **156 passed, 1 skipped** (the 3 new tests failed before the fix and pass after it).
- `pnpm build` (invitation-web): success.
- `prettier --check` on the changed files: clean.

## Not checked

- Production / the real API and DB (the mock API only; it has no throttle, so I2/I3 are traced in code and not reproduced end to end).
- The WhatsApp in-app browser and iOS Safari (Chromium emulation only).
- Production build and bundle size (`next build` was not run).
- Context7 (the MCP was unavailable). Next behaviour was verified against the installed Next 16.4.6 docs in `node_modules`.
