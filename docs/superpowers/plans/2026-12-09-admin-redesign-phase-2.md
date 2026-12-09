# Admin Redesign Phase 2 (Total Redesign) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (subagents allowed for independent files). Load the `shadcn` skill before any `shadcn` CLI call, and `ui-ux-pro-max` and `ux-writing` for visual and copy decisions. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Turn the phase-1 shadcn migration into a complete redesign. It has three parts: a plum + champagne wedding palette, full shadcn interaction patterns (Select, toast, row action menus, KPI dashboard, sidebar user menu), and rewritten Indonesian UX copy based on the approved glossary.

**Architecture:** This builds on the same branch, `yohanesarmenian/admin-redesign`, after phase-1 Task 9. Phase-1 Task 10 (QA, docs, PR) runs **after** this phase, unchanged except that its screenshots show the final design. Routes, API calls, query strings and form field `name`s stay the same. Only the presentation, interaction patterns and copy change.

**Tech Stack:** As in phase 1, plus `sonner` (toast, runtime dependency) and the shadcn `select`, `progress`, `avatar`, `input-group` and `sonner` components.

**Spec:** the OWNER decisions of 9 Dec 2026 (Mind session):
- Palette: plum + champagne.
- Copy: rewrite it, following the glossary.
- UX patterns: the full set, including Select and toast.
- Delivery: the same worktree and one PR.

The copy source of truth is `docs/design/admin-copy-glossary.md`. It is approved by the OWNER and committed next to this plan. Approved decisions: the nav item "Pesan" becomes "Ucapan", and "Dashboard" becomes "Ringkasan" in the nav, h1, metadata and sentences (routes `/` and `/messages` stay unchanged). Update the E2E locators in the same task.

**Overrides phase-1 Global Constraints:**
- "copy byte-identical" is replaced by "copy exactly as in the glossary".
- "keep NativeSelect" is replaced by "shadcn Select everywhere".
- "only new runtime dep lucide-react" becomes "lucide-react + sonner".

Every other phase-1 constraint still applies: scope `apps/admin-web` only, relative UI imports, revert shadcn CLI injections, LF, Prettier on changed files only, the same four gates after each task, e2e-real grepped and updated in the same task, and no merge or deploy.

## Design Spec

**Palette.** Neutral shadcn base (zinc) with a plum accent. These are exact values for `:root` in `app/globals.css`:

| Token | Value | Note |
|---|---|---|
| `--primary` | `#6B2D5C` | white text on it is 9.7:1 |
| `--primary-foreground` | `#FFFFFF` | |
| `--ring` | `#6B2D5C` | |
| `--accent` | `#F3E8EE` | plum tint; with `--accent-foreground` it is 8.2:1 |
| `--accent-foreground` | `#6B2D5C` | |
| `--sidebar-primary` | `#6B2D5C` | |
| `--sidebar-accent` | `#F3E8EE` | |
| `--sidebar-accent-foreground` | `#6B2D5C` | |
| `--sidebar-ring` | `#6B2D5C` | |
| `--chart-1` | `#6B2D5C` | plum |
| `--chart-2` | `#8A6A2F` | champagne gold; on white it is 5.0:1 |
| `--chart-3` | `#71717A` | |
| `--chart-4` | `#D4D4D8` | |
| `--destructive` | shadcn default red | must stay visually distinct from plum |

Champagne `#8A6A2F` is used only for secondary data marks and highlights, never for body text smaller than 18px. Background, card, border, muted and foreground stay at the shadcn neutral defaults, except `--muted-foreground`, which keeps the darker oklch 0.5 value set in Task 9 (dd00654) for AA on `--muted`. Re-run the axe sweep after the palette change. There is no dark mode.

**Status semantics.** Never use colour alone; every status is icon + text. Each status maps to a `Badge` variant:

| Status | Badge |
|---|---|
| RSVP Hadir | `variant="default"`, plum, with `CircleCheck` |
| RSVP Tidak hadir | `variant="outline"`, with `CircleX` |
| RSVP Belum menjawab | `variant="secondary"`, with `Clock` |
| Undangan aktif | `outline` |
| Undangan diarsipkan | `secondary`, with `Archive` |

**Pattern references.** These name a layout to adapt; do not copy their demo content.
- Shell: shadcn block `sidebar-07`. The footer is a `NavUser` (Avatar with initials, the email, and a DropdownMenu holding the glossary's password and logout items). "Ubah kata sandi" moves out of the nav groups into that menu.
- Dashboard: shadcn block `dashboard-01`. It has a `SectionCards`-style KPI row (no fake trend numbers; show only real data) and an RSVP progress card. That card is one stacked bar built from `Progress` or divs using `--chart-1/2/3` with a text legend, plus a percentage. Below it sit the "Langkah berikutnya" card and the per-event attendance table. No chart library.
- Lists: the shadcn "Tasks" data-table example, applied to the server-paginated lists. Do not add TanStack Table.
  - The toolbar has: a search `InputGroup` with a `Search` icon; the status filters as `Select`; extra filters inside the existing `Collapsible`; reset as `Button variant="ghost"`.
  - Each row has a `DropdownMenu` trigger, `Button variant="ghost" size="icon"` with `aria-label` "Aksi untuk {nama}" (exact text per the glossary), holding the secondary row actions.
  - At most one primary inline action per row stays visible.
- Auth: shadcn block `login-03` (muted background, logo above a centered card).
- Guest/RSVP domain patterns: guest-list managers such as Zola, Joy and RSVPify. Show the RSVP status summary above the list as clickable counts that apply the matching filter. Each household row reads "name + party size + status".

**Feedback.**
- Success confirmations of in-page actions become `toast.success(...)` from sonner. That covers copy link, save settings, delete, archive/restore and resend; the exact strings are in the glossary.
- Errors stay inline: an `Alert` next to the form or field, with focus or `aria-describedby` as today.
- Navigation after a successful create or edit keeps today's redirect, and shows a toast on arrival only if a feedback param already exists today.
- The `Toaster` is mounted once in `app/(protected)/layout.tsx` with `position="top-center"` and `richColors={false}`.

## Global Constraints (phase 2)

- All visible and accessible strings must match `docs/design/admin-copy-glossary.md` exactly. A string missing from the glossary keeps its current text. Note it in the task's commit body; do not invent copy.
- Use `Select` from `components/ui/select.tsx` for every control that was a native select. Keep the `name` prop so Radix renders its hidden native `<select>` for form submission. The GET filter forms must keep producing identical query strings.
- `e2e/helpers/choose-option.ts` exports `chooseOption(scope: Page | Locator, label: string | RegExp, option: string | RegExp): Promise<void>`. It clicks the combobox by its accessible name, then the option by role. It replaces every `selectOption` call in `e2e/**` and `e2e-real/**`, all 59 of them.
- Toasts: import `toast` from `sonner` only in client components. Do not use `toast` for errors.
- Row action menus must be keyboard-operable, with focus returning to the trigger. No action may be reachable only by hover.

## Review Focus

1. **Radix Select in GET filter forms.** The submitted query string must match the phase-1 query string for the same choices, including the "all" or empty option. Pinned in Task P2-3 by a Playwright test that compares `page.url()` after submit for 3 filter combinations.
2. **e2e-real control count.** `invitation-management.e2e.ts` counts `form.locator("input, select")`. Radix's hidden select still counts, but the search `InputGroup` must not add an input. Pinned in Task P2-3; update the expected number only if the glossary removes or adds a control, and say so in the PR.
3. **Toast and screen readers.** The success text must be announced (sonner uses a polite live region) and must not steal focus. Pinned in Task P2-1 by a test that triggers "copy link" and asserts that the toast text is visible and that `document.activeElement` is unchanged.
4. **Plum vs destructive.** Delete and archive buttons must not look like primary actions. Pinned in Task P2-1: the theme test asserts `--destructive` ≠ `--primary`, and the layout E2E asserts that the computed background of the destructive button ≠ the primary button.
5. **Long names in row menus and NavUser at 320px.** The email and household name truncate with a full-text `title`, and the menu stays inside the viewport. Pinned in the phase-1 Task 9 sweep (re-run in P2-6) with the 60-character fixture.

---

### Task P2-1: Palette, toast and status badges

**Files:** `app/globals.css`, `app/(protected)/layout.tsx`, `components/ui/badge.tsx` (variants only if needed), the new `components/status-badge.tsx`, `package.json`; CLI-added `components/ui/{select,progress,avatar,input-group,sonner}.tsx`; tests `tests/theme.test.ts`, `tests/badge.test.tsx`, and `e2e/admin-layout.e2e.ts`.

**Interfaces:** Produces `RsvpStatusBadge({ status }: { status: "PENDING" | "ACCEPTED" | "DECLINED" })` and `InvitationStatusBadge({ status }: { status: "ACTIVE" | "ARCHIVED" })` in `components/status-badge.tsx`. Each renders icon + glossary label.

- [ ] Extend the theme test with the exact token values from the Design Spec table and the `--destructive` ≠ `--primary` check. Add badge tests that each status renders its icon (`svg[aria-hidden]`) and glossary text. Run; expect FAIL.
- [ ] `npx shadcn@latest add select progress avatar input-group sonner`, then revert the CLI injections. Set the tokens. Mount `<Toaster />`. Implement the status badges and use them wherever RSVP or invitation statuses render today (grep the status label maps).
- [ ] Add Review Focus 3 and 4 E2E assertions. Run all four gates; expect PASS. Commit `feat(admin-web): plum palette, toast and status badges`.

### Task P2-2: Shell and dashboard

**Files:** `components/admin-shell.tsx`, `components/admin-navigation.tsx`, `components/app-header.tsx`, the new `components/nav-user.tsx`, `components/dashboard.tsx`; tests `tests/admin-shell.test.tsx`, `tests/dashboard.test.tsx`, `e2e/admin-layout.e2e.ts`, `e2e/dashboard.e2e.ts`.

**Interfaces:** Produces `NavUser({ email, csrfToken })`. Its DropdownMenu holds the password link and the logout control, reusing `useLogout`/`LogoutControls`.

- [ ] Tests:
  - the nav groups and labels equal the glossary;
  - NavUser renders the email and its menu items;
  - the dashboard renders a KPI row of `data-testid="metric"` cards;
  - the RSVP stacked bar has `role="img"` and an `aria-label` equal to the glossary summary sentence with numbers, plus a visible text legend;
  - zero totals render the glossary empty state.

  Run them; expect FAIL.
- [ ] Implement the `sidebar-07` footer, and the `dashboard-01` layout per the Design Spec. Apply the glossary copy for shell and dashboard.
- [ ] Update E2E: logout and "Ubah kata sandi" now open via the user menu (grep `e2e/**` and `e2e-real/**` for those names). Run the gates; expect PASS. Commit `feat(admin-web): sidebar user menu and dashboard-01 layout`.

### Task P2-3: Lists — toolbar, Select, row actions, copy

**Files:** `components/{invitation-list,invitation-filters,invitation-results-heading,invitation-row-sharing,rsvp-list,rsvp-filters,message-list,message-filters,message-moderation-actions,list-sort,list-page-size}.tsx`, `components/list-toolbar.tsx`; the new `e2e/helpers/choose-option.ts`; tests in `e2e/{invitations,rsvps,messages}.e2e.ts`, `e2e-real/invitation-management.e2e.ts` and the other e2e-real files that use `selectOption`, and `tests/{invitation-routes,rsvp-routes,message-query}.test.tsx`.

**Interfaces:**
- Consumes `chooseOption` and the P2-1 badges.
- Produces `RowActions({ label, children })` in `components/row-actions.tsx`: a DropdownMenu with the trigger `aria-label={label}`.

- [ ] Write the Review Focus 1 test first, against the current native selects: 3 filter combinations, and record the resulting URLs as expected literals. Run it; expect PASS (baseline).
- [ ] Add `chooseOption` and convert every `selectOption` in `e2e/**` and `e2e-real/**`. The suite must still PASS on native selects: make the helper fall back to `selectOption` when the element is a `<select>`, and remove that fallback in P2-6.
- [ ] Migrate the filters to `Select` and the toolbar per the Design Spec. Add the RSVP summary counts above the invitation list as links to the existing filtered URLs. Move secondary row actions into `RowActions`. Apply the glossary copy.
- [ ] Update locators: actions inside row menus must open the menu first. Run the gates; the Review Focus 1 URLs must be unchanged. Commit `feat(admin-web): list toolbars, Select filters and row action menus`.

### Task P2-4: Forms, import and detail pages — Select, toast, copy

**Files:** every remaining component that uses `NativeSelect` (grep it; after P2-3 about 10 remain); `components/{create-invitation-form,edit-invitation-form,invitee-event-management,rsvp-override-form,rsvp-policy-settings,guest-import,import-preview,invitation-detail*,rsvp-detail*,invitation-actions,invitation-share-link,delete-admin-record,action-feedback,personal-invite-message}.tsx`; the matching e2e, e2e-real and unit tests.

- [ ] Tests:
  - `tests/form-controls.test.tsx`: no `NativeSelect` import remains outside `components/ui/`.
  - The phase-1 create-form payload E2E must still pass unchanged.
  - Detail-page success actions show the glossary toast text.

  Run them; expect FAIL on the first.
- [ ] Migrate to `Select` with `name`. Convert success feedback to `toast.success`; keep errors in `Alert`. Apply the glossary copy.
- [ ] Run the gates; expect PASS. Commit `feat(admin-web): forms and detail pages on Select, toast and new copy`.

### Task P2-5: Settings, reports, auth, checkin/reception — copy and patterns

**Files:** `components/{event-management,event-content-workspace,invitation-music-settings,staff-management,reports-workspace,catering-reports,login-form,password-change-form,session-unavailable}.tsx`, `app/login/page.tsx`, `app/account/password/page.tsx`, `app/checkin/page.tsx`, `app/reception/page.tsx`, the page `metadata.title`s; the matching tests.

- [ ] Tests: the login page matches `login-03` structure (`data-slot="card"` centered, logo above it), and every route `metadata.title` equals the glossary. Run them; expect FAIL.
- [ ] Implement, apply the glossary copy, and convert success feedback to toast. Run the gates; expect PASS. Commit `feat(admin-web): settings, reports and auth pages on new copy`.

### Task P2-6: Sweep

**Files:** `e2e/helpers/choose-option.ts` (remove the native fallback), `components/ui/native-select.tsx` (delete if unused), `tests/theme.test.ts`.

- [ ] Add a copy guard test: it reads the glossary's "Dilarang" (deprecated terms) list and asserts none of those strings appear in `app/**` or `components/**`. Run it; expect FAIL if any remain. Fix them.
- [ ] Delete the native-select fallback and the unused `native-select.tsx`. Re-run the phase-1 Task 9 sweep (5 widths × all routes, overflow + axe serious/critical = 0) and all four gates; expect PASS. Commit `refactor(admin-web): finish phase 2 sweep`.

Then continue with **phase-1 Task 10** (screenshots of the final design, docs, code review, push, PR, CI). Stop there: no merge, no deploy.
