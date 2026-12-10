# Invitation message template

OWNER request, 2026-12-09. Coordinated by Mind 2. Base: origin/master 9a4effe.

## Goal

The admin writes one message template. Each invitation fills it in with its own name and link. The template is used by:
- "Salin pesan" (copy message),
- "Kirim WhatsApp",
- the downloaded invitation list.

Example template from the OWNER. Use it as the default when no template has been saved yet:

```
Dear [Nama],

Dengan penuh sukacita dan atas kasih serta penyertaan Tuhan, kami ingin mengundang untuk hadir dan turut berbagi kebahagiaan dalam rangkaian acara pernikahan kami:

Angelina Desandra Adventa & Yohanes Armenian Putra
Sabtu, 9 Januari 2027

Informasi lengkap mengenai waktu, tempat, dan detail acara dapat dilihat melalui link berikut:
[LINK UNDANGAN]

Harap konfirmasi kehadiran kalian paling lambat tanggal 25 Desember 2026. dan jangan lupa tunjukkan konfirmasi kehadiran nanti ya! 😊

Terima kasih dan sampai jumpa di hari bahagia kami! 🫶🏽
```

## Placeholders

| Placeholder | Filled with |
|---|---|
| `[Nama]` | `greetingName ?? displayName`, the same name the public link uses |
| `[LINK UNDANGAN]` | The invitation's current public URL, built the same way as `GET admin/invitations/:id/public-url` |

- Matching is exact, but allow any letter case.
- Replace every occurrence.
- Leave unknown bracket text unchanged.
- Put the substitution in one pure function per runtime (API for the download, admin-web for the copy), tied together by a parity unit test.

## Decisions (OWNER, 2026-12-09)

1. **Phasing.**
   - Phase 1 is now:
     - template storage plus an API;
     - a template settings page;
     - the detail-page message switched to the template;
     - an Excel (XLSX) download.
   - Phase 2 adds per-row "Salin pesan" and "Kirim WhatsApp" actions in the invitation list. It waits until worktree `admin-design-fix` (Mind Utama, unmerged) is merged. That worktree rebuilds the list into one row menu. Phase 2 continues in this same worktree after a rebase.
2. **The detail page uses only the template.**
   - `personal-invite-message.tsx` drops the ID/EN language choice and the auto-appended event list.
   - The message becomes the template filled in for that invitation.
   - Keep its existing safety behavior:
     - abort and timeout handling;
     - link-changed and stale checks;
     - clipboard fallback;
     - the session-ended path;
     - the origin check on the URL.
3. **The download is an Excel workbook (XLSX).** Amended 2026-12-09: OWNER replaced the CSV so nobody types the side by hand, and XLSX avoids the `;`/`,` separator issue of Indonesian-locale Excel.
   - Columns: Nama, Sisi (Pria/Wanita/Bersama/empty), Link undangan, Pesan.
   - Sisi has a Pria/Wanita/Bersama dropdown, the same as the import template.
   - The API builds it with exceljs. The header is frozen, and Pesan wraps so its line breaks show.
   - Every cell is a text cell, never a formula, so `=`, `+`, `-` and `@` need no prefix.
   - There is no phone column, because no phone field exists. WhatsApp opens with the text prefilled, and the admin picks the recipient.
   - Include only active invitations, not archived ones.

## Phase 1 scope

**API** (`apps/api`):
- Add a singleton message-template table, following the singleton pattern of `WeddingRsvpPolicy`, with a Prisma migration.
- Add GET and PUT endpoints for the template.
  - Use the same admin roles and guards as similar settings.
  - Validate the body: a non-empty string with a sensible max length, such as 4000.
  - Return the default template when no template is stored.
- Add `GET /api/admin/message-template/export.xlsx`, returning the workbook for active invitations: name, side, public URL, and the filled-in message.
  - The URLs are bearer credentials. Use the same role guard as `public-url`.
  - Send `Cache-Control: no-store`.
  - Don't log the URLs.
- Regenerate the OpenAPI contract and the api-client.

**Admin web** (`apps/admin-web`):
- Add a template settings page under `/settings`, next to `music` and `staff`.
  - It has a textarea, a live preview filled with sample values, a note that lists the two placeholders, and a Save button with feedback.
  - Add it to the navigation the same way the other settings pages are.
- Switch the detail page's personal message to the template (decision 2).
- Add a "Download daftar (Excel)" button to the invitations page header or toolbar.
  - This is a header or toolbar action. It is not a row action, so it does not conflict with the row menu in `admin-design-fix`.
  - Keep changes in `invitation-list.tsx` minimal, to limit conflicts.

**Out of scope:**
- Phase 2 row actions.
- Multiple templates or multiple languages.
- Phone numbers.
- Tenant naming (F19 in admin-design-fix).

## Acceptance

- Saving a template, then copying the message on the detail page, gives that template with this invitation's name and link.
- WhatsApp opens with the same text.
- `daftar-undangan.xlsx` opens in Excel with correct emoji and line breaks, the Sisi dropdown, one row per active invitation, and a link that works.
- A role without access gets 403 on the template and export endpoints.
- Unit tests cover substitution and API/admin-web parity. API tests cover the endpoints, roles, validation and default. Mock and e2e-real tests are updated for the detail page change.

## Required checks before reporting done

- Run lint, typecheck, and unit tests for api and admin-web.
- Run the admin-web mock E2E suite.
- Run the `e2e-real` suite against your own throwaway Postgres. Use a unique container name and port, and see `api-test-env` in memory. The CI e2e-real suite caught failures in PR #154 that local mock checks missed.
- Visually review real screenshots of the settings page, the detail page and the download button at 375, 768, 1280 and 1920 px. The OWNER rejects UI that is not polished.
- Production build of admin-web.

## Stopping point

Stop at a verified, committed branch, with no push and no PR. Mind 2 opens the PR after the OWNER says so.

## Phase 2: row actions (OWNER go, 2026-12-10)

Base: origin/master d72b9af. It includes Phase 1 (#155) and the admin-design-fix row menu (#156).

**Scope.** Add two items to the invitation list's existing single row menu (`components/invitation-row-menu.tsx` / `invitation-row-sharing.tsx`):
- **Salin pesan:** copies the saved template, filled in with this invitation's name and current link.
- **Kirim WhatsApp:** opens WhatsApp with the same filled-in text.

Both reuse `fillMessageTemplate` and the existing template read in `lifecycle.ts`. They also keep the per-row safety already used for links:
- abort and timeout handling;
- origin check;
- the link-changed confirmation before the WhatsApp handoff;
- clipboard fallback;
- session-ended and archived handling;
- the shared in-flight guards.

**Menu rules (admin design bar):**
- Keep one "…" menu per row, with no extra visible buttons.
- No row growth, no inline expanders, and one focus ring.
- The current link-only actions and "Siapkan WhatsApp" are reshaped as follows:
  - The WhatsApp entry sends the template message. A link-only WhatsApp share is not needed.
  - "Salin tautan" stays.
- Menu items fit on one line at 375.
- Disabled states are announced correctly.

**Out of scope:**
- Bulk send.
- Phone numbers.
- Per-invitation message edits.

**Acceptance:**
- From the list, Salin pesan gives exactly the same text as the detail page's copy for that invitation.
- Kirim WhatsApp opens `wa.me` with that text.
- A stale link prompts reconfirmation.
- Unit tests, mock E2E, and e2e-real cover both actions.
- Screenshots of the open menu at 375, 768, 1280 and 1920.
- Production build.
- The DOM budget on Undangan stays under 900 nodes at 1280 and 375. Phase 1 left only a thin margin.

**Stop:** a verified local commit, with no push and no PR.
