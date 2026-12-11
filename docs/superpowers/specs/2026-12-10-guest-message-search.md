# Guest message (Ucapan) search across all pages

OWNER request, 2026-12-10. Coordinated by Mind 2. Base: origin/master 98fb5e8.

## Problem
The Ucapan page (`/messages`) search filters only the loaded page client-side
(`apps/admin-web/components/message-list.tsx` ~line 91, "shortcut: search covers the loaded page only",
plus the "Pencarian hanya mencakup ucapan di halaman ini." note). `GET /api/admin/messages` rejects
`search` with 400 (asserted in `admin-guest-message.http.integration.spec.ts`).

## Scope
API (`apps/api`):
- Accept `search` on `GET /api/admin/messages` and `GET /api/admin/invitations/:id/messages`,
  parsed with the existing `parseAdminSearch` (same limits/validation as invitations and RSVPs).
- Case-insensitive `contains` on the same fields the client filter uses today: invitation display
  name, message text, and the signature (whatever `signature(item)` renders, e.g. sender/guest name).
  Follow `buildRsvpListWhere` / invitation list where-builder patterns.
- Pagination and `totalItems` reflect the filtered set. Keep `q` rejected (400). Update the 400 test.
- Regenerate OpenAPI + api-client.

Admin web (`apps/admin-web`):
- Send `search` to the API; delete the client-side page filter, the shortcut comment, the
  "hanya mencakup ucapan di halaman ini" note, and the stale comment in `src/messages/query.ts`.
- Changing the search resets to page 1 (check existing behavior).
- Empty/beyond-page states keep working.

Out of scope: new search fields, highlighting, debounce changes.

## Acceptance
- A search matching a message on page 2+ shows it on page 1 of the results with correct totals.
- Search combines with hidden filter and invitationId scope.
- API tests: search hits each field, case-insensitive, combined filters, pagination totals, length limit 400.
- admin-web unit tests + mock E2E updated; e2e-real covers a cross-page search.

## Required checks
lint, typecheck, unit (api + admin-web), admin-web mock E2E, e2e-real against your own throwaway
Postgres (see memory api-test-env / admin-e2e-real-quirks), production build of admin-web,
screenshots of /messages with a search at 375 and 1280.

## Stop
A verified local commit. No push, no PR.
