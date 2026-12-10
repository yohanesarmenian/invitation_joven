# Admin Design Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Also load `ui-ux-pro-max`, `shadcn` (run its CLI with `-c apps/admin-web`) and `ux-writing` before Task 1.

**Goal:** Make admin-web look and feel like a sellable SaaS admin. That means fixing the OWNER's 10 findings and the audit findings, without changing API contracts or behaviour that tests rely on, except where this plan says so.

**Architecture:**
- One shared list pattern: toolbar, table, row menu, pagination footer and empty state.
- One `StatCard`.
- A real breadcrumb trail.
- Route-level skeletons and server-provided initial data, replacing blocking renders and client fetch waterfalls.

**Tech Stack:** Next.js 16.4.6 App Router, React 19, Tailwind v4, shadcn radix-nova (`radix-ui`, lucide), sonner, vitest, Playwright.

**Spec:** `docs/design/admin-design-audit-2026-12-09.md` (the audit, committed with this plan). Section numbers below (§2 O1–O10, §3, §4, §5) refer to it.

- The audit's fix specs are decisions; implement them as written unless this plan overrides them.
- Screenshots of the current state are in `C:/Users/yohan/orca/workspaces/invitation_joven/design-audit/shots/`.

## Global Constraints

- Base: `origin/master` 9a4effe. Branch `yohanesarmenian/admin-design-fix`, one PR to master. Do not merge or deploy.
- Scope is `apps/admin-web` plus `docs/design/admin-copy-glossary.md`. Never touch `apps/invitation-web`, the API, or Prisma.
  - If a fix truly needs an API change, stop and report.
- No new runtime dependencies. You may add shadcn components through the CLI: Skeleton, Tabs, Popover, Tooltip, Accordion, Empty, and DropdownMenu if missing.
  - Run `pnpm dlx shadcn@latest add <name> -c apps/admin-web`, then read the added file.
- Naming follows audit §4. The OWNER decided on 2026-12-09:
  - "Dashboard", not "Ringkasan".
  - Natural English product terms are OK; formal Indonesian is not required.
  - Update the glossary status line to record this reversal: "B = Dashboard (OWNER 2026-12-09, reverses Ringkasan)".
  - Remove "Dashboard" from the Dilarang list in §6, keep "Dasbor" forbidden, and update `tests/copy-guard.test.ts` in the same commit.
- Design rules from the OWNER, all mandatory:
  - Never pair a visible action button with a "…" menu in the same row.
  - Never grow table rows with inline expanders.
  - One focus ring per control.
  - Every page outside the sidebar has a breadcrumb trail.
  - One primary button per screen.
- Status colours use semantic tokens, not raw palette classes (**overrides audit O7's emerald/amber classes**):
  - Add `--success`, `--success-foreground`, `--warning` and `--warning-foreground` (light tints plus a dark text colour) to `app/globals.css` and map them in `@theme inline`.
  - Badge variants `success`, `warning` and `muted` use those tokens.
  - Text on tint must measure ≥ 4.5:1. Record the measured ratios in the PR.
- **Deferred, do not implement:**
  - F19 (tenant name "Jo & Venta" hardcoded in 4 places, including the WhatsApp text), because it needs a tenant model.
  - The production cold start (§5 fix 7), because it is infrastructure.
  - Animate UI motion (phase 3).
- The gates after every task:
  - `pnpm lint`
  - `DATABASE_URL=postgresql://u:p@localhost:5432/x pnpm typecheck`
  - `pnpm --filter admin-web test`
  - `pnpm --filter admin-web exec playwright test` (mock E2E)
  - Grep `apps/admin-web/e2e-real` for every copy, label, role or test id you change, and update those specs in the same task. e2e-real runs only in CI.
- Ports 3001, 4011 and 4012 may be in use by other worktrees. Never kill a process you did not start; pick other free ports if needed.

## Visual review gate (every task)

Tests do not count as design review: PR #154 passed every test and was rejected. A task is done only after this gate.

1. Run a production build against the mock, using the audit's harness in `C:/Users/yohan/orca/workspaces/invitation_joven/design-audit/`:
   - `cookie-proxy.mjs` translates `__Host-admin_session` for the mock.
   - `shoot.mjs` logs in, stubs client fetches with `page.route`, and shoots every route at 375, 768, 1280 and 1920 plus interaction states.
   - Copy `shoot.mjs` to `shoot-fix.mjs` and point `OUT` to `design-audit/after/task-N/`.
   - Do not commit the harness or the screenshots.
2. Open the screenshots of every route the task touched, at all 4 widths, and judge them against the task's acceptance list and the audit references (Linear, Vercel, Stripe, shadcn `dashboard-01`, the Tasks data-table, `sidebar-07`).
   - Fix what looks wrong before committing, even if tests pass.
3. List the screenshot paths you reviewed in the commit body.

Once Task 6 moves data to the server, `page.route` stubs no longer apply to those pages. In that task, add GET fixtures to `e2e/mock-auth-api.ts` for event-management, event-content, reports and invitation-music. Reuse the shapes from `shoot.mjs`.

## Checkpoints

Stop and post a short report after **Task 2** and after **Task 4**, then wait for Mind's "lanjut" before continuing. The report covers what changed, the gate results, and the screenshot paths for 1280 and 375 of the touched routes. The OWNER reviews these.

## Review Focus

1. **Unsaved-changes guard (Task 2).** A dirty event or event-content form must block every exit and lose no draft:
   - sidebar link, breadcrumb link, user menu (sign out), browser back, tab close and refresh;
   - a clean form never prompts.
   E2E: dirty the Acara form, click sidebar "Undangan", and expect the dialog. "Batal" keeps the draft, "Buang" navigates. Then dirty it again, `page.goBack()`, and expect the dialog.
2. **Filter auto-apply (Task 3).**
   - Typing must not navigate on every keystroke (300 ms debounce; Enter applies at once).
   - URL query keys and values must equal today's, so that bookmarks and `e2e/filter-query.e2e.ts` keep working.
   - Changing a filter resets the page to 1.
   - Back and forward restore the filter state.
3. **Row menu keyboard and focus (Tasks 4–6).** "Aksi untuk {nama}" opens with Enter or Space, Escape returns focus to the trigger, and disabled items on archived rows are announced.
   - The WhatsApp confirmation and archive dialogs still open from the menu, and focus returns to the trigger after close.
4. **Responsive table (Task 4).**
   - No horizontal scroll at 375 with long Indonesian names. Add one mock invitation named "Keluarga Besar Bapak Raden Mas Soedarsono Hadiwidjojo" to verify truncation or wrapping.
   - Hidden columns keep their data reachable on the detail page.
5. **Skeleton layout shift (Task 2).** Skeleton heights match the final layout. E2E on `/invitations` measures that the table's top `y` moves by ≤ 8 px between the skeleton and the loaded state.
   - With `loading.tsx` present, the Next streaming copy (`body > div[hidden][id^='S:']`) can duplicate ids. Keep the existing wait-for-count-0 pattern in tests.

---

### Task 1: Shell, wayfinding, naming

**Spec:**
- Audit O1, O2, O5 (wayfinding part), F10, F15, F21, F22, F26, plus §3 "Sidebar groups" and "Type scale" (H1 only).
- §4 rows: Dashboard, Kembali ke, Musik, Perencanaan, Breadcrumb leaf, Detail H1.

**Files:**
- `components/app-header.tsx`
- `components/admin-navigation.tsx`
- `components/ui/sidebar.tsx` (mobile breakpoint to `lg`)
- `components/page-header.tsx`
- `app/(protected)/page.tsx`
- pages carrying "Kembali ke …" links
- `docs/design/admin-copy-glossary.md`
- `tests/copy-guard.test.ts`
- the tests listed by `grep -rln "Ringkasan" apps/admin-web/{e2e,e2e-real,tests}`

**Steps:**
- [ ] Write the failing unit test `tests/breadcrumb.test.ts` for a pure `breadcrumbTrail(pathname: string): { label: string; href?: string }[]` exported from `components/app-header.tsx` (or a sibling `lib/breadcrumb.ts`).
  - Assert every row of the O2 table, for example `breadcrumbTrail("/invitations/import")` equals `[{label:"Tamu"},{label:"Undangan",href:"/invitations"},{label:"Impor"}]`.
  - Assert `breadcrumbTrail("/")` equals `[{label:"Dashboard"}]`.
- [ ] Implement the trail and header per O2. Change the copy guard so "Dashboard" is allowed and "Dasbor" still fails. Implement the rename, glossary edits and sidebar regroup.
- [ ] Remove the "Kembali ke …" links; the breadcrumb parent replaces them. The detail H1 becomes the invitation name (from F17; the rest of F17 is Task 7).
- [ ] Shell: `main` gets `mx-auto w-full max-w-[1400px] px-4 md:px-6 lg:px-8 py-6`. The sidebar is off-canvas below 1024 px.
- [ ] Run the gates and the visual gate.
  - **Accept:**
    - At 1920 the left and right gutters are equal.
    - At 768 the sidebar is a sheet, and content uses the full width.
    - `/invitations/import` and the detail page show a 3-level trail whose parent link works.
    - No "Ringkasan" appears as nav or H1.
- [ ] Commit `feat(admin-web): breadcrumb trail, Dashboard naming, centred shell`.

### Task 2: Navigation performance and unsaved-changes guard

**Spec:** audit §5, fixes 1–6, and F01, F02, F18 (the server data part is Task 6/7; this task covers loading, pending state, the guard and prefetch).

**Files:**
- `app/(protected)/loading.tsx` and `app/(protected)/error.tsx`
- per-route `loading.tsx` for invitations, rsvps, messages, invitations/[id], events and reports
- a new `components/skeletons.tsx`
- a new `components/unsaved-changes.tsx` (provider plus `useUnsavedChanges()`, exposing `setDirty(dirty: boolean)` and `guard(event, href)`)
- `components/admin-navigation.tsx`
- `components/event-management.tsx`
- `components/event-content-workspace.tsx`
- the 7 text Suspense fallbacks listed in F01

**Steps:**
- [ ] Write a failing E2E test in `e2e/navigation.e2e.ts` with four cases:
  - With a CDP-throttled network, clicking sidebar "Undangan" shows `[data-slot=skeleton]` before the H1 changes.
  - Moving Dashboard → Acara → Materi acara → Dashboard makes no `document` request after the first load (track with `page.on("request")` and `resourceType() === "document"`).
  - The two guard scenarios from Review Focus 1.
  - The skeleton-shift scenario from Review Focus 5.
- [ ] Implement §5 fixes 1–3 and 6.
  - Fix 3 replaces the `eventEditor` rule and `fullLoad`: every sidebar item becomes a `<Link>`, and `beforeunload` stays for tab close.
  - Sidebar items use `useLinkStatus` for the pending icon (`Loader2`, shown only after 150 ms).
  - Use shadcn `Skeleton`, not custom pulse divs.
- [ ] Implement §5 fix 4: parallel session and data fetches on server pages, plus the Impor Suspense move.
- [ ] Run the gates and the visual gate. Also screenshot one loading state per route, by blocking the RSC response with `page.route`.
  - **Accept:** Task 2 acceptance in audit §6.
- [ ] Commit `perf(admin-web): route skeletons, pending nav, in-app unsaved guard`.
- [ ] **Checkpoint**: report to Mind and wait.

### Task 3: Form controls and filter toolbar

**Spec:** audit O6, F12, F28, F20 (pagination footer is Task 4).

**Files:**
- `components/ui/input.tsx`
- `components/ui/input-group.tsx`
- `components/ui/select.tsx` (trigger height)
- `components/ui/button.tsx` (default `h-9` only if not already)
- `components/invitation-filters.tsx`
- `components/rsvp-filters.tsx`
- the Ucapan filter
- `e2e/filter-query.e2e.ts`
- any spec that clicks "Terapkan filter"

**Steps:**
- [ ] Write the failing E2E tests:
  - The focused search field shows one outline: the InputGroup has an outline, and the inner `<input>` has computed `outline-style: none`.
  - The input has `type="search"` and `autocomplete="off"`.
  - Changing the "Pihak" select updates the URL with no submit click.
  - Typing "sar" makes exactly one navigation after the debounce.
- [ ] Implement O6: one focus system, `h-9 rounded-md` controls, the search attributes, the toolbar layout, tabs with counts, the "Filter (n)" popover, a ghost "Reset" shown only when filters are active, and auto-apply. Keep the URL keys unchanged.
- [ ] Run the gates and the visual gate, including `state-search-focus-zoom` at 2× zoom.
  - **Accept:** Task 3 acceptance in audit §6.
- [ ] Commit `feat(admin-web): list toolbar with auto-apply filters, single focus ring`.

### Task 4: Data table pattern and Undangan

**Spec:** audit O4, O7, O8, O9, F03, F04, F09, F14, F20, F25.

**Files:**
- `components/ui/table.tsx`
- `components/ui/badge.tsx`
- `components/status-badge.tsx`
- `app/globals.css` (status tokens)
- a new `components/stat-card.tsx`
- a new `components/row-actions-menu.tsx` (or reuse the existing `RowActions`)
- `components/invitation-list.tsx`
- `components/invitation-row-sharing.tsx`
- `components/list-page-size.tsx` (replaced by a footer `Select`)
- `components/dashboard.tsx` (KPI grid only)

**Steps:**
- [ ] Write the failing E2E test in `e2e/invitations.e2e.ts`:
  - At 1280, every `tbody tr` height is 52 ± 4 px, and no `th` is taller than 40 px.
  - At 375 the table wrapper has `scrollWidth <= clientWidth`.
  - Each row has exactly one `button` in the last cell.
  - The page has no `[data-slot=collapsible-trigger]` inside a table.
  - The KPI grid has 2 columns at 375 and 768, and 4 at 1280 (read `getComputedStyle(grid).gridTemplateColumns`).
  - `/invitations` has fewer than 900 DOM nodes.
- [ ] Implement O7, O8 and O9 for Undangan.
  - Add the `StatCard` and the 4-card row on Undangan and Dashboard.
  - Add the semantic badge tokens (see Global Constraints).
  - Copy shows a toast "Tautan disalin.".
  - Add the long-name mock invitation (Review Focus 4).
- [ ] Run the gates and the visual gate.
  - **Accept:** Task 4 acceptance in audit §6, plus badge contrast ≥ 4.5:1 recorded.
- [ ] Commit `feat(admin-web): shared data-table pattern, StatCard, one row menu`.
- [ ] **Checkpoint**: report to Mind and wait.

### Task 5: Apply the pattern to RSVP, Ucapan, Staf and Dashboard

**Spec:** audit F13, F23, F24, §3 Cards, §4 Ucapan rows.

- Apply the "check §5 before changing" note: the Ucapan labels become "Sembunyikan" / "Tampilkan" and "Tampil" / "Tersembunyi". Record them in glossary §2 and §5.
- Add `components/empty-state.tsx` (or the shadcn `Empty` if the CLI provides it for radix-nova).

**Steps:**
- [ ] Write the failing E2E test. On `/messages`, `/rsvps` and `/settings/staff`, check:
  - no `tbody .bg-primary` button;
  - no text matching `/[0-9a-f]{8}-[0-9a-f]{4}-/`;
  - an empty list shows `[data-slot=empty]` and no pagination.
- [ ] Implement the changes. Then run the gates and the visual gate.
  - **Accept:** Task 5 acceptance in audit §6.
- [ ] Commit `feat(admin-web): RSVP, Ucapan, Staf on the shared list pattern`.

### Task 6: Acara redesign

**Spec:** audit O10, F07, F18 (events), F22, F23.

**Files:**
- `components/event-management.tsx`
- `components/event-overview.tsx` (delete it if it becomes unused)
- `app/(protected)/events/page.tsx` (server `initialData`)
- `e2e/mock-auth-api.ts` (GET fixtures)
- `e2e-real/event-management.e2e.ts`

**Steps:**
- [ ] Write the failing E2E test:
  - At 1280, `/events` with 3 events has `document.body.scrollHeight < 800`.
  - At 375 it is under 900.
  - No combobox is labelled "Acara yang akan diubah".
  - No client request to `/api/admin/event-management` happens before first paint.
  - "Ubah" in the row menu opens a Sheet with the form; dirty close asks for confirmation.
- [ ] Implement O10. The edit and create Sheet reuses the existing form state and the Task 2 guard. Pass `initialData` from the server.
- [ ] Run the gates and the visual gate. Check `e2e-real/event-management.e2e.ts` in particular.
  - **Accept:** Task 6 acceptance in audit §6.
- [ ] Commit `feat(admin-web): Acara as a table with sheet editor`.

### Task 7: Detail, Impor and Laporan

**Spec:** audit F17, O5 (the page part), F16, F18 (reports, music, staff, rsvp-policy).

- Override of audit F16: Batas waktu RSVP stays on Laporan, as a normal open card at the top of the "RSVP" tab, not a collapsed card. Do not create a new settings route in this PR.

**Steps:**
- [ ] Write the failing E2E test:
  - The detail page H1 equals the invitation name, and the page has one `main` primary button.
  - Impor has exactly one primary button.
  - `/reports` makes zero client API requests before first paint, and no `th` there is taller than 40 px at 1280.
- [ ] Implement the changes. Then run the gates and the visual gate.
  - **Accept:** Task 7 acceptance in audit §6.
- [ ] Commit `feat(admin-web): detail tabs, import dropzone, report tabs with server data`.

### Task 8: Polish, full re-shoot and PR

- [ ] Do the audit §3 rest: type scale, Card rules, neutral Alert, F27 login hint, F29 stale comment.
- [ ] Re-shoot every route at all 4 widths. Review them side by side with `design-audit/shots/`, and write a table in the PR body mapping every finding ID (F01–F29, O1–O10) to "fixed in <commit>" or "deferred: <reason>".
- [ ] Run `code-review` on the full diff and fix confirmed findings. Re-run all gates twice with no flakes.
- [ ] Push and open the PR. The body includes:
  - the finding table;
  - before and after screenshots for Undangan, Acara, Dashboard and the search focus, at 1280 and 375;
  - the badge contrast ratios;
  - the deferred list.
- [ ] Stop when the PR is open and CI is green. Do not merge or deploy.
