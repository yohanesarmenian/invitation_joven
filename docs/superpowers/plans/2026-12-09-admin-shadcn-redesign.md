# Admin Dashboard shadcn/ui Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Also load the `shadcn` skill before any `shadcn` CLI call and the `ui-ux-pro-max` skill for visual decisions.

**Goal:** Replace the editorial look of `apps/admin-web` with a standard shadcn/ui dashboard design (Sidebar shell, neutral theme, Field forms, Table lists, Card detail pages) and delete the ~2,800 lines of legacy CSS.

**Architecture:** shadcn `Sidebar` + `SidebarInset` replaces `AdminShell`/`AdminNavigation`. Pages are rebuilt from `components/ui/*` primitives with Tailwind layout classes. `app/admin-legacy.css` and `app/editorial.css` shrink page by page and are deleted in the last task. Behaviour, routes, data flow, API calls and Indonesian copy do not change; this is a presentation-only rewrite.

**Tech Stack:** Next.js 16 App Router, React, Tailwind v4, shadcn/ui (style `radix-nova`, base `radix`), `radix-ui`, `lucide-react` (new), Playwright, Vitest.

**Spec:** the "Design Spec" section below (OWNER request 9 Dec 2026: "opsi 2", a full shadcn redesign of the admin dashboard only).

## Design Spec

- **Scope:** `apps/admin-web` only: every route under `app/(protected)`, plus `app/login`, `app/account/password`, `app/checkin`, `app/reception` and shared states (`session-unavailable`, error and empty states). The guest invitation site (`apps/invitation-web`) is out of scope and must not change.
- **Theme:** shadcn neutral light theme. White `--background`, neutral greys, `--radius: 0.625rem`. Brand continuity comes only from `--primary` and `--ring`, both set to navy `#172b3d` with `--primary-foreground: #ffffff`. `--destructive` uses the shadcn neutral default. There is no dark mode and no theme toggle.
- **Type:** Geist Sans (`next/font/google`, variable `--font-sans`) for everything. Spectral and TikTok Sans are removed from admin-web.
- **Shell:**
  - The left `Sidebar` uses `collapsible="icon"` on desktop (≥768px) and opens as a Sheet on mobile.
  - Sidebar header: the "heyjo." wordmark plus "Jo & Venta".
  - Body: the three existing nav groups (Tamu, Perencanaan, Pengaturan) with lucide icons.
  - Footer: the signed-in email plus the logout control.
  - The top header bar holds `SidebarTrigger`, a `Separator` and a `Breadcrumb` of the current page.
- **Pages:**
  - Each page starts with a `PageHeader` (h1, optional description, actions on the right).
  - Lists: a toolbar (search, filters, `Collapsible` for "Filter lainnya"), then `Table` inside a bordered card, then `Pagination`.
  - Forms: `FieldGroup`/`Field`/`FieldSet`.
  - Details: `Card` sections.
  - Empty and closed states: `Empty`.
- **Unchanged:** routes, query strings, form field `name`s, FormData payloads, every Indonesian label and accessible name, `NativeSelect` (native `<select>`), the `ConfirmationDialog` API and the skip link.

## Global Constraints

- Change only `apps/admin-web/**`, `pnpm-lock.yaml`, and `docs/**` for the final docs task. No change to `apps/invitation-web`, `apps/api` or `packages/*`.
- Keep every visible Indonesian string and accessible name byte-identical unless a task names the change. E2E locators depend on them.
- Keep native `<select>` through `components/ui/native-select.tsx`. Do not add shadcn `Select`.
- Import UI components with relative paths (`./ui/button`, `../components/ui/...`). Vitest has no `@/` alias.
- After every `npx shadcn@latest add`, review the diff and revert the known CLI injections:
  - a Geist font or `cn()` added to `app/layout.tsx`;
  - a circular `--font-sans: var(--font-sans)`;
  - dark, sidebar or chart tokens you don't use;
  - `rsc: false` in `components.json`;
  - `shadcn` added to `dependencies` (it stays in `devDependencies`).
- The only new runtime dependency is `lucide-react` (Task 9 adds `axe-core` as a devDependency). No `sonner`, no form library, no chart library.
- Tailwind rules from the shadcn skill: `gap-*` instead of `space-*`, `size-*`, semantic colour tokens only, no raw hex in components, `cn()` for conditionals, no z-index on overlays.
- Mobile breakpoint is the Sidebar's `useIsMobile` (`< 768px`). Remove the custom 760px matchMedia logic.
- Run Prettier on changed files only. Files are LF (`.gitattributes`); use `newline=''` for Python edits.
- Every task ends green on `pnpm lint`, `DATABASE_URL=postgresql://u:p@localhost:5432/x pnpm typecheck`, `pnpm --filter admin-web test` and `pnpm --filter admin-web exec playwright test`.
  - The mock E2E owns ports 3001/4011; check they are free first.
  - `e2e-real` runs only in CI. Grep it for every locator you change and update it in the same task.
- One branch, one PR at the end. Production must never show a half-old, half-new admin.

## Review Focus

1. **Long names and emails at 320px:** sidebar footer email, table identity cell and badges must truncate or wrap, never overflow the page horizontally. Pinned by the Task 9 sweep.
2. **Radix `Checkbox` inside native forms:** FormData must still carry the same `name=value` pairs, for example invitee events, plus-one, import row selection and "show password". Pinned in Task 4 by a test that submits a form and asserts the payload.
3. **Keyboard-only use:**
   - the skip link moves focus to `#main-content`;
   - the mobile sidebar Sheet traps focus and returns it to the trigger on Escape;
   - a focus ring is visible on links and buttons.

   Pinned in Task 2 and in the Task 9 axe sweep.

4. **API-down and empty states:** dashboard error, `SessionUnavailable`, an empty list, and reports/events on the mock (which 404s) must stay readable after the legacy CSS is deleted. Pinned in Task 8.
5. **Disabled-while-navigating filters:** the e2e-real assertions about disabled `input, select` controls during delayed navigation (`invitation-management.e2e.ts`) must keep their control count. `Collapsible` must not add or remove inputs. Pinned in Task 5.

---

### Task 1: Theme, font and component foundation

**Files:**

- Modify: `apps/admin-web/app/globals.css`, `app/fonts.ts`, `app/layout.tsx`, `package.json`, `components.json` (only if the CLI changed it)
- Create (via CLI): `components/ui/{sidebar,breadcrumb,separator,tooltip,skeleton,dropdown-menu,field,checkbox,radio-group,collapsible,empty,pagination,spinner}.tsx`, `hooks/use-mobile.ts`
- Test: `tests/theme.test.ts` (new)

**Interfaces:**

- Produces:
  - the shadcn components above at `components/ui/*`;
  - `useIsMobile(): boolean` in `hooks/use-mobile.ts`;
  - `fonts.ts` exports `sans` (Geist, `variable: "--font-sans"`) only.

- [ ] **Step 1:** Write `tests/theme.test.ts`. It reads `app/globals.css` as text and asserts:
  - `--primary: #172b3d` and `--ring: #172b3d` exist in `:root`;
  - `--radius: 0.625rem`;
  - no `.dark` block;
  - `app/fonts.ts` does not contain `Spectral` or `TikTok_Sans`.
- [ ] **Step 2:** Run `pnpm --filter admin-web exec vitest run tests/theme.test.ts`. Expect FAIL.
- [ ] **Step 3:** Run `npx shadcn@latest add sidebar breadcrumb separator tooltip skeleton dropdown-menu field checkbox radio-group collapsible empty pagination spinner` in `apps/admin-web`, then revert the CLI injections listed in Global Constraints. Do not let it overwrite the existing `button`, `input` or `sheet` files: answer "no" to overwrite prompts.
- [ ] **Step 4:** Replace the `:root` token block in `globals.css` with the shadcn neutral light values from the Design Spec, including the sidebar tokens the Sidebar needs: `--sidebar`, `--sidebar-foreground`, `--sidebar-primary` = navy, `--sidebar-accent`, `--sidebar-border` and `--sidebar-ring`. Map the font with `--font-sans: var(--font-sans-geist)` to avoid the circular var. Keep the two legacy `@import … layer(components)` lines for now.
- [ ] **Step 5:** Switch `fonts.ts` and `layout.tsx` to Geist. Keep the legacy font CSS variables (`--font-interface`, `--font-editorial`) aliased to the Geist variable in `globals.css` until Task 9, so the legacy CSS keeps rendering.
- [ ] **Step 6:** Run the theme test plus lint, typecheck, unit and mock E2E. The theme test passes. Fix E2E that pin the old colours _only_ where they assert `rgb(…)` values (`editorial-layout.e2e.ts:162-163`): assert that the destructive button's colour equals the computed `--destructive` instead.
- [ ] **Step 7:** Commit `feat(admin-web): shadcn neutral theme, Geist font and dashboard primitives`.

### Task 2: Sidebar application shell

**Files:**

- Modify: `components/admin-shell.tsx`, `components/admin-navigation.tsx`, `components/logout-button.tsx` (reuse `useLogout`/`LogoutControls`; do not rewrite logout logic)
- Create: `components/app-header.tsx` (trigger + breadcrumb)
- Test: `tests/admin-shell.test.tsx` (new), `e2e/editorial-layout.e2e.ts` → rename to `e2e/admin-layout.e2e.ts`, `e2e/dashboard.e2e.ts:147-156`

**Interfaces:**

- Consumes: `Sidebar*`, `Breadcrumb*`, `Separator` from Task 1.
- Produces:
  - `AdminShell({ email, csrfToken, children })`, same props as today;
  - `navigationGroups`, exported from `admin-navigation.tsx` as `{ label: string; items: { label: string; href: string; icon: LucideIcon }[] }[]` with the same labels and hrefs as today;
  - `AppHeader()`, which derives the breadcrumb label from `usePathname()` and `navigationGroups`.

- [ ] **Step 1:** Write `tests/admin-shell.test.tsx` using `renderToStaticMarkup`. It asserts:
  - the skip link `href="#main-content"` with text "Langsung ke konten";
  - `<nav aria-label="Navigasi utama">`;
  - all 9 nav labels from today's `groups`;
  - `main#main-content`;
  - the email text in the sidebar footer.
- [ ] **Step 2:** Run it. Expect FAIL on the new structure, for example the missing `data-slot="sidebar"`.
- [ ] **Step 3:** Rebuild `AdminShell` as `SidebarProvider > Sidebar(collapsible="icon") + SidebarInset > AppHeader + main`:
  - Active link: `SidebarMenuButton isActive` plus `aria-current="page"`, using the existing `isCurrentSection` rule.
  - Replace the SVG path strings with lucide icons: LayoutDashboard, Mail, CircleCheck, MessageSquare, ChartColumn, CalendarDays, FolderOpen, Music, Users, KeyRound.
  - The mobile trigger's accessible name stays "Buka navigasi".
  - Delete the custom Sheet and matchMedia code.
- [ ] **Step 4:** Update the E2E:
  - The sidebar-height ≤96 assertion becomes: header height ≤ 64 and no sidebar visible at <768.
  - The `dashboard.e2e.ts` test "mobile navigation sheet closes when the viewport grows to desktop" asserts the same behaviour against the Sidebar Sheet.
  - Escape returns focus to "Buka navigasi".
  - Grep `e2e-real` for `admin-sidebar`, `Buka navigasi` and `Navigasi utama` and update any hits.
- [ ] **Step 5:** Run unit + mock E2E. Expect PASS.
- [ ] **Step 6:** Commit `feat(admin-web): shadcn sidebar shell with breadcrumb header`.

### Task 3: Page header and auth pages

**Files:**

- Create: `components/page-header.tsx`
- Modify: every `app/(protected)/**/page.tsx` heading block; `app/login/page.tsx`, `components/login-form.tsx`, `app/account/password/page.tsx`, `components/password-change-form.tsx`, `components/session-unavailable.tsx`, `app/checkin/page.tsx`, `app/reception/page.tsx`
- Test: `tests/page-header.test.tsx` (new); existing `tests/routes.test.tsx`

**Interfaces:**

- Produces: `PageHeader({ title: string; description?: ReactNode; actions?: ReactNode; eyebrow?: string })`. Renders `h1` (`text-2xl font-semibold tracking-tight`), with the description in `text-muted-foreground`.

- [ ] **Step 1:** Write the `page-header` test. It asserts one `h1` with the title text, the description in `<p>`, and the actions container present only when given.
- [ ] **Step 2:** Run it. Expect FAIL.
- [ ] **Step 3:** Implement `PageHeader` and use it on every protected page, replacing `section-heading` / `eyebrow` markup.
- [ ] **Step 4:** Rebuild the auth pages:
  - Login and change-password become a centered `Card` (max-w-sm) on `bg-muted`. Login fields use `Field`.
  - The "show password" checkbox becomes `Checkbox` + `FieldLabel`, keeping its behaviour.
  - Checkin, reception and `SessionUnavailable` become `Empty` with the same copy and links.
- [ ] **Step 5:** Run unit + mock E2E (`auth.e2e.ts`, `role-routing.e2e.ts`, `checkin.e2e.ts`). Expect PASS.
- [ ] **Step 6:** Commit `feat(admin-web): page header pattern and shadcn auth pages`.

### Task 4: Forms on Field, Checkbox and RadioGroup

**Files:**

- Modify:
  - `components/create-invitation-form.tsx`, `edit-invitation-form.tsx`, `invitee-event-management.tsx`, `wedding-session-option.tsx`, `wib-date-time-field.tsx`
  - `rsvp-override-form.tsx`, `rsvp-policy-settings.tsx`
  - `event-management.tsx`, `event-content-workspace.tsx`, `invitation-music-settings.tsx`, `staff-management.tsx`, `personal-invite-message.tsx`
- Test: `tests/form-controls.test.tsx` (extend), `tests/create-workflow.test.ts`, `e2e/invitations.e2e.ts`, `e2e/editorial-layout.e2e.ts` legend tests (renamed file from Task 2)

**Interfaces:**

- Consumes: `Field`, `FieldGroup`, `FieldSet`, `FieldLegend`, `FieldLabel`, `FieldDescription`, `FieldError`, `Checkbox`, `RadioGroup`, `RadioGroupItem`, `Collapsible*` from Task 1.
- Class mapping, applied everywhere:

  | Legacy                    | New                                                                                                                   |
  | ------------------------- | --------------------------------------------------------------------------------------------------------------------- |
  | `.field`                  | `Field`                                                                                                               |
  | `.hint`                   | `FieldDescription`                                                                                                    |
  | `.field-error`            | `FieldError` (keep the element `id` used by `aria-describedby`)                                                       |
  | `fieldset` / `legend`     | `FieldSet` / `FieldLegend`                                                                                            |
  | `.checkbox-label`         | `Field orientation="horizontal"` + `Checkbox` + `FieldLabel`                                                          |
  | `.form-actions`           | `div.flex.flex-wrap.gap-2`                                                                                            |
  | `<details>` / `<summary>` | `Collapsible` + `CollapsibleTrigger` (keep the summary text as the trigger label; open state matches today's default) |

- [ ] **Step 1:** Add three checks:
  - (a) in `tests/form-controls.test.tsx`: no raw `type="checkbox"` and no `<details` remain in `components/` outside `components/ui/`;
  - (b) in the same file: no `className` contains `field-error`, `hint` or `checkbox-label`;
  - (c) in `e2e/invitations.e2e.ts`: a Playwright test `create form payload is unchanged by Checkbox migration`. It fills the create form, ticks plus-one and two event checkboxes, captures the API request with `page.waitForRequest`, and asserts `postDataJSON()` equals the payload recorded from the unmodified code. Write and run it first, so it starts green. Vitest runs with `environment: "node"` (no jsdom), so FormData can only be proven in the browser.
- [ ] **Step 2:** Run them. Expect FAIL on (a) and (b); (c) passes on the old markup and must stay green after Step 3.
- [ ] **Step 3:** Migrate the files listed above, one file per commit if diffs are large. For Radix `Checkbox`, pass `name` and `value` so its hidden bubble input carries FormData. Where code reads `event.currentTarget.checked`, switch to `onCheckedChange`.
- [ ] **Step 4:** Rewrite the two legend tests: the legend sits inside its `FieldSet` box (top of legend ≥ top of the fieldset border). Update `getByRole("checkbox")` / `.check()` calls only if a locator breaks; Radix checkboxes keep `role="checkbox"`.
- [ ] **Step 5:** Run unit + mock E2E. Expect PASS, including (c).
- [ ] **Step 6:** Commit `feat(admin-web): admin forms on shadcn Field, Checkbox and Collapsible`.

### Task 5: List pages (invitations, RSVPs, messages)

**Files:**

- Modify: `components/invitation-list.tsx`, `invitation-filters.tsx`, `invitation-results-heading.tsx`, `invitation-row-sharing.tsx`, `rsvp-list.tsx`, `rsvp-filters.tsx`, `message-list.tsx`, `message-filters.tsx`, `message-moderation-actions.tsx`, `list-sort.tsx`, `list-page-size.tsx`, and the matching `app/(protected)/{invitations,rsvps,messages}/page.tsx`
- Test: `tests/invitation-routes.test.tsx`, `tests/rsvp-routes.test.tsx`, `tests/table.test.tsx`, `e2e/{invitations,rsvps,messages}.e2e.ts`; grep `e2e-real/invitation-management.e2e.ts` for `.list-toolbar`, `.invitation-name`, `.invitation-created`, `.invitation-eligibility-cell` and `.invitation-share`, and replace them with role- or `data-slot`-based locators

**Interfaces:**

- Consumes: `Table*`, `Badge`, `Pagination*`, `Empty`, `Collapsible*`, `PageHeader`.
- Produces:
  - the `data-testid` values below, used instead of legacy classes in E2E;
  - `ListToolbar({ children })` in `components/list-toolbar.tsx`: a flex-wrap gap-2 row. It is the only new layout wrapper.

  | Legacy class                   | New `data-testid`        |
  | ------------------------------ | ------------------------ |
  | `.invitation-name`             | `invitation-name`        |
  | `.invitation-created`          | `invitation-created`     |
  | `.invitation-eligibility-cell` | `invitation-eligibility` |
  | `.list-toolbar`                | `list-toolbar`           |

- [ ] **Step 1:** Add a test to `tests/invitation-routes.test.tsx`: the list renders `data-slot="table"` inside a region labelled "Tabel undangan", pagination renders `nav[aria-label="pagination"]` links with the same hrefs as today, and the empty list renders `data-slot="empty"` with today's empty copy.
- [ ] **Step 2:** Run it. Expect FAIL.
- [ ] **Step 3:** Migrate:
  - Pagination uses shadcn `Pagination` links (same `href` query building).
  - "Filter lainnya" uses `Collapsible`.
  - Status and side labels use `Badge`.
  - The row actions column keeps its buttons.
  - The table region keeps `overflow-x-auto` so the page itself never scrolls horizontally.
- [ ] **Step 4:** Update the E2E locators named above. In `e2e-real/invitation-management.e2e.ts`, keep `form.locator("input, select")` at count 9; `Collapsible` content must stay mounted (`forceMount` or CSS hidden), not unmounted.
- [ ] **Step 5:** Run unit + mock E2E. Expect PASS.
- [ ] **Step 6:** Commit `feat(admin-web): invitation, RSVP and message lists on shadcn table and pagination`.

### Task 6: Detail pages and import

**Files:**

- Modify: `components/invitation-detail.tsx`, `invitation-detail-content.tsx`, `invitation-detail-fragment.tsx`, `invitation-actions.tsx`, `invitation-share-link.tsx`, `invitation-session-labels.tsx`, `rsvp-detail.tsx`, `rsvp-detail-content.tsx`, `delete-admin-record.tsx`, `guest-import.tsx`, `import-preview.tsx`, `action-feedback.tsx`
- Test: `tests/import.test.ts`, `e2e/import.e2e.ts` (`.import-outcome`, `.import-row` → `data-testid="import-outcome"` / `"import-row"`), `e2e/action-feedback.e2e.ts`, plus `e2e-real/import-real.e2e.ts` and `e2e-real/admin-feedback.e2e.ts` for the same locators

**Interfaces:**

- Consumes: `Card*`, `Separator`, `Alert`, `Badge`, `Field*`, `Checkbox`, `PageHeader`.

- [ ] **Step 1:** Add a test to `tests/import.test.ts`: the preview rows render with `data-testid="import-row"` and the outcome with `data-testid="import-outcome"`.
- [ ] **Step 2:** Run it. Expect FAIL.
- [ ] **Step 3:**
  - Detail pages become a `Card` per section (`detail-section` → `Card` + `CardHeader`/`CardTitle`/`CardContent`), with a definition list inside.
  - `ActionFeedback` becomes an `Alert` (keep its `role` and live-region behaviour).
  - The import dropzone and file input go into a `Field`; the import preview table uses `Table`.
- [ ] **Step 4:** Update the locators and run unit + mock E2E. Expect PASS.
- [ ] **Step 5:** Commit `feat(admin-web): detail and import pages on shadcn cards`.

### Task 7: Dashboard, reports, events, settings

**Files:**

- Modify: `components/dashboard.tsx`, `dashboard-content` (if present), `event-overview.tsx`, `reports-workspace.tsx`, `catering-reports.tsx`, `staff-management.tsx` (layout only; forms were done in Task 4), and the matching page files
- Test: `tests/dashboard.test.tsx`, `e2e/dashboard.e2e.ts` (`.metric` → `data-testid="metric"`), `e2e/staff.e2e.ts`, `e2e/deadline.e2e.ts`, `e2e/catering-freeze.e2e.ts`; e2e-real `catering-rsvp`, `event-management`, `event-content` and `invitation-music` for the class locators `.event-schedule-time`, `.wedding-session-option` and `.guest-message-text`

**Interfaces:**

- Consumes: `Card*`, `Table*`, `Badge`, `Skeleton`, `Empty`, `PageHeader`.

- [ ] **Step 1:** Add a test to `tests/dashboard.test.tsx`: the metrics render as `Card` with `data-testid="metric"`, the loading state renders `Skeleton` and keeps today's progress text for screen readers, and zero values render as "0", not empty.
- [ ] **Step 2:** Run it. Expect FAIL.
- [ ] **Step 3:**
  - Dashboard: a responsive grid of metric cards (`grid gap-4 sm:grid-cols-2 xl:grid-cols-4`), then event overview cards.
  - Reports: `Card` sections plus `Table`; the side summary uses `Table`.
  - Remove `report-table`, `metric` and `panel` classes.
- [ ] **Step 4:** Update the locators and run unit + mock E2E. Expect PASS.
- [ ] **Step 5:** Commit `feat(admin-web): dashboard, reports and settings on shadcn cards`.

### Task 8: Error, empty and loading states

**Files:**

- Modify: `InvitationReadError` (exported from `components/invitation-list.tsx:18`), every `dashboard-error`, `notice` and `invitation-empty` usage (grep for them), and `components/session-unavailable.tsx` (check Task 3 did it). There are no `loading.tsx` or `error.tsx` route files; do not add any.
- Test: `e2e/dashboard.e2e.ts` "safe dashboard failure" and "loading announces progress", and `e2e/admin-readiness.e2e.ts`

- [ ] **Step 1:** Add a test to `tests/dashboard.test.tsx`: the error state renders `role="alert"` inside `data-slot="alert"` with today's copy and retry link; the empty list renders `data-slot="empty"`.
- [ ] **Step 2:** Run it. Expect FAIL.
- [ ] **Step 3:** Replace `dashboard-error`, `notice` and `invitation-empty` with `Alert`/`Empty`.
- [ ] **Step 4:** Run unit + mock E2E. Expect PASS.
- [ ] **Step 5:** Commit `feat(admin-web): shadcn alert and empty states`.

### Task 9: Delete legacy CSS and sweep layout

**Files:**

- Delete: `app/admin-legacy.css`, `app/editorial.css`
- Modify: `app/globals.css` (remove the two imports and the legacy font aliases; keep a `@layer base` block for `body`, a `:focus-visible` outline using `--ring`, and `.skip-link`)
- Test: `e2e/admin-layout.e2e.ts` (extend), `tests/theme.test.ts` (extend)

- [ ] **Step 1:** Extend `tests/theme.test.ts`:
  - `globals.css` imports neither legacy file;
  - neither legacy file exists;
  - no `.tsx` under `components/` or `app/` uses a class from the legacy class list. Generate that list once from the two CSS files with a selector regex and paste it into the test as a literal array.
- [ ] **Step 2:** Run it. Expect FAIL.
- [ ] **Step 3:** Delete the files. Fix every leftover legacy class the test reports with Tailwind utilities or a shadcn component.
- [ ] **Step 4:** Extend `e2e/admin-layout.e2e.ts` with one test per width in `[320, 375, 412, 768, 1280]` that visits every protected route reachable on the mock:
  - `/`, `/invitations`, `/invitations/new`, `/invitations/import`, an invitation detail, `/rsvps`, `/messages`, `/reports`, `/events`, `/event-content`, `/settings/music`, `/settings/staff`, `/account/password`;
  - asserts `document.documentElement.scrollWidth <= innerWidth`;
  - runs axe-core (add `axe-core@4.13.0` — already in the lockfile transitively — to admin-web `devDependencies`; inject with `page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") })`) and expects zero `serious`/`critical` violations.
  - Add a fixture with a 60-character household name and a 50-character email to cover Review Focus 1.
- [ ] **Step 5:** Run the full unit + mock E2E. Expect PASS.
- [ ] **Step 6:** Commit `refactor(admin-web): remove legacy editorial CSS`.

### Task 10: Visual QA, docs and PR

**Files:**

- Modify: `docs/UI-UX-SPEC.md` (admin section: new design system, shell, page patterns), `docs/IMPLEMENTATION-PROGRESS.md` (one bullet)
- Create: `docs/design/admin-redesign/` screenshots at 375 and 1280 for dashboard, invitation list, invitation form and detail, attached to the PR description

- [ ] **Step 1:** Start the mock stack (`pnpm exec tsx e2e/mock-auth-api.ts` and `ADMIN_API_INTERNAL_BASE_URL=http://127.0.0.1:4011 pnpm run dev`; login `owner@example.com` / `synthetic test password`). Capture the screenshots with Playwright. Inspect each one for clipping, overlap, unreadable contrast and focus rings.
- [ ] **Step 2:** Update the docs.
- [ ] **Step 3:** Run `code-review` on the branch diff and fix the confirmed findings. Run lint, typecheck, unit and mock E2E one final time.
- [ ] **Step 4:** Commit `docs: admin shadcn redesign`, push, and open a PR with the screenshots and a checklist of e2e-real locator changes. Do **not** merge: the OWNER reviews and merges, and production deploy approval is a separate decision.
