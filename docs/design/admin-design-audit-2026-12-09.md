# Admin design audit — 2026-12-09

Scope: `apps/admin-web` at `origin/master` 9a4effe (after PR #154). Audit only, no app code changed.

- Screenshots: `C:/Users/yohan/orca/workspaces/invitation_joven/design-audit/shots/` (88 PNGs, outside the repo). Naming: `{route}-{375|768|1280|1920}.png` and `state-{name}-{width}.png`.
- Method: production build (`next build` + `next start`) against the mock API (`e2e/mock-auth-api.ts`), Playwright Chromium, 15 routes x 4 widths plus interaction states. Performance: local CDP measurements plus production numbers supplied by the coordinator.
- Bar: Linear, Vercel, Stripe, Cal.com, shadcn `dashboard-01`, shadcn Tasks data-table, shadcn `sidebar-07`.
- Paths below are relative to `apps/admin-web/`.

Verdict: the app is functionally complete but reads as a form-driven internal tool, not a product someone pays for. Three systemic causes produce most of what the OWNER saw:

1. **No shared list/table pattern.** Each list (Undangan, RSVP, Ucapan, Acara, Staf, Laporan) invents its own filter block, table density, row actions and pagination.
2. **Everything is a bordered Card stacked on another Card**, with text-button disclosures inside. Hierarchy comes from boxes instead of type and spacing.
3. **No navigation feedback.** No `loading.tsx`, no pending state, full reloads around event pages, client re-fetch after hydration. The app is not slow in bytes; it feels slow because nothing moves for 400–800 ms after a click.

---

## 1. Findings table

Severity: **B** blocker (cannot sell with this), **M** major, **m** minor.

| ID | Page / component | Sev | What is wrong (screenshot) | Root cause |
|---|---|---|---|---|
| F01 | Shell, all pages | B | No loading UI on navigation; old page stays frozen, then content pops in. Suspense fallbacks are a bare sentence (`state-invitations-loading-1280.png`) | No `loading.tsx`/`error.tsx` under `app/`; text fallbacks at `app/(protected)/invitations/page.tsx:75`, `invitations/[id]/page.tsx:53`, `invitations/new/page.tsx:44`, `invitations/[id]/edit/page.tsx:81`, `messages/page.tsx:56`, `rsvps/page.tsx:116`, `rsvps/[id]/page.tsx:33` |
| F02 | Sidebar → Acara / Materi acara | B | Clicking to or from these pages is a full document reload (15–18 requests, ~1.3 s idle in production) | `components/admin-navigation.tsx:69-71,117-118` (`eventEditor` → plain `<a>`) |
| F03 | Invitation table | B | Rows 110–170 px tall, 25 rows = 3,000+ px page; header wraps; inline expanding history; two action controls (`invitations-1280.png`, `state-table-collapsed-1280.png`, `state-riwayat-open-1280.png`) | `components/invitation-list.tsx:257-424`; `components/ui/table.tsx:68,80` |
| F04 | Invitation table, mobile | B | At 375 only 2.5 columns visible, rest clipped behind horizontal scroll; page is 5,500 px tall (`invitations-375.png`) | No responsive column hiding in `invitation-list.tsx:270-424` |
| F05 | Filter search input | B | Double box on focus: 36 px inner input with 3 px plum outline inside a 32 px group that draws its own ring (`state-search-focus-zoom-1280.png`); browser offers saved emails | `app/globals.css:90-93` + `components/ui/input-group.tsx:17,122-127` + `components/ui/input.tsx:13` (`min-h-9`); `components/invitation-filters.tsx:145`, `components/rsvp-filters.tsx:77` (no `type="search"`, no `autoComplete`) |
| F06 | Header breadcrumb | B | One plain word that repeats the H1 right below it; no parents, no child level; import/detail/new/edit all show just "Undangan" (`state-header-import-1280.png`, `state-header-detail-1280.png`) | `components/app-header.tsx:29-32,49-55` |
| F07 | Acara list | B | Wall of three ~940 px-tall cards of label/value text, two stacked buttons each, a "pick which event to edit" select below, and a permanent "Data acara telah dimuat." callout (`events-1280.png`, `events-375.png` = 3,010 px) | `components/event-management.tsx:338-372,373-398,430-444`; `components/event-overview.tsx:40-110`; `components/ui/alert.tsx:7` |
| F08 | KPI cards (Dashboard) | M | 1 column at 375 (four tall cards before any content); at 1920 each card is ~330 px wide holding a label and one digit (`dashboard-375.png`, `dashboard-1920.png`) | `components/dashboard.tsx:126` (`grid gap-4 sm:grid-cols-2 xl:grid-cols-4`), `:31` |
| F09 | KPI block (Undangan) | M | Second, different KPI design: 4 + 3 + 3 boxes in three orphaned rows inside a Card; 2-up with orphans at 375/768 (`invitations-1280.png`, `invitations-768.png`) | `components/invitation-list.tsx:96-179` (`auto-fit` grid at `:178-179`) |
| F10 | Content width | M | Content capped at 1440 px but left-aligned: ~260 px dead band on the right at 1920 (`dashboard-1920.png`, `invitations-1920.png`) | `components/admin-navigation.tsx:179-183` (`max-w-[1440px]`, no `mx-auto`) |
| F11 | Impor undangan | M | No nav entry, header says only "Undangan", way back is a bare text link top-right (`import-1280.png`) | `components/app-header.tsx:29-32`; `app/(protected)/invitations/import/page.tsx:32-36` |
| F12 | Filter block | M | Filters are a Card with visible labels, a text-button "Filter lainnya" disclosure, a big primary "Terapkan filter" and "Atur ulang semua" — a form, not a toolbar (`state-filter-more-1280.png`) | `components/invitation-filters.tsx:141-326,339` |
| F13 | Ucapan table | M | 12 filled primary buttons ("Sembunyikan ucapan") down the page with a "…" under each; raw UUID printed under each name; date wraps to 3 lines; rows 124 px (`messages-1280.png`) | `components/message-moderation-actions.tsx:59`; `components/message-list.tsx:217-223` |
| F14 | Badges | M | Filled plum is used for "Pihak Pria" (neutral attribute), "Hadir" (success) and "Tidak disembunyikan" (default state). Colour carries no meaning; the loudest thing in every row is the least important | `components/status-badge.tsx`, `components/invitation-list.tsx:295-318` |
| F15 | Tablet 768 | M | Sidebar stays expanded (256 px), leaving ~470 px: KPIs orphan, table shows 3 columns, filter wraps to 4 rows (`invitations-768.png`, `dashboard-768.png`) | Sidebar mobile breakpoint is 768 (`components/ui/sidebar.tsx`) |
| F16 | Laporan | M | 6 stacked cards; table headers wrap to 3 lines; full-width primary button; three primary buttons on one page; two separate filter blocks; a card containing only a collapsed text trigger; 5 client API calls after load (`reports-1280.png`) | `components/catering-reports.tsx:273,448`; `components/reports-workspace.tsx:45,210-271` |
| F17 | Detail undangan | M | H1 is the generic "Detail undangan", real name is a lighter H2 below; anchor nav looks like plain bold text; "Kembali ke undangan" appears top and bottom; 8 stacked cards (`invitation-detail-1280.png`) | `app/(protected)/invitations/[id]/page.tsx:31`; `components/invitation-detail.tsx:89,368` |
| F18 | Client-fetched pages | M | Acara, Materi acara, Laporan, Musik, Staf render an empty shell, then fetch in `useEffect` | `components/event-management.tsx:201`, `event-content-workspace.tsx`, `reports-workspace.tsx:45`, `catering-reports.tsx:151,180`, `rsvp-policy-settings.tsx:55`, `invitation-music-settings.tsx:102`, `staff-management.tsx:53,64` |
| F19 | Brand block | M | Tenant name "Jo & Venta" is hardcoded in the sidebar | `components/admin-navigation.tsx:104` |
| F20 | Pagination / page size | m | Page size is a number input plus a "Tampilkan" button; three unrelated groups spread across the footer (`rsvps-1280.png`) | `components/list-page-size.tsx:25-37`; `components/invitation-list.tsx:431-473` |
| F21 | Header actions as text | m | "Kembali ke undangan", "Lihat undangan yang belum dijawab" are unstyled text in the action slot; "Kembali ke undangan" on top-level Ucapan makes no sense | `app/(protected)/messages/page.tsx:38`, `rsvps/page.tsx:48` |
| F22 | Page descriptions | m | Acara / Materi acara / Staf print the description as full-size black body text under the header; other pages use the muted `PageHeader` description (`events-1280.png`, `settings-staff-1280.png`) | `components/event-management.tsx:338` and peers; not passed to `components/page-header.tsx` |
| F23 | Status callout | m | Neutral status messages use a thick-left-border box (Bootstrap-callout look) and are used as empty states (`event-content-1280.png`) | `components/ui/alert.tsx:7` (`border-s-4`) |
| F24 | Staf | m | Email input and selects stretch ~900 px; "Muat ulang daftar staf" button; empty state is a sentence followed by disabled pagination for 0 rows (`settings-staff-1280.png`) | `components/staff-management.tsx` |
| F25 | Archived row actions | m | A 6-line sentence sits in the actions cell: "Tidak tersedia untuk undangan yang diarsipkan" (`state-table-collapsed-1280.png`) | `components/invitation-list.tsx:413` |
| F26 | Header separator | m | Vertical separator next to the sidebar trigger sits top-aligned, not centred (`dashboard-1280.png`) | `components/app-header.tsx:48` |
| F27 | Login | m | Password-length rule shown under the sign-in password field; it belongs on change-password (`login-1280.png`) | `components/login-form.tsx:111` |
| F28 | Radius / height drift | m | Inputs `rounded-md` 36 px, InputGroup `rounded-lg` 32 px, selects 32 px — controls in one row do not line up | `components/ui/input.tsx:7,13`; `components/ui/input-group.tsx:17` |
| F29 | Stale token comment | m | Comment says navy is the only brand colour; brand is plum `#6b2d5c` | `app/globals.css:5` |

---

## 2. The ten OWNER findings — diagnosis and fix spec

### O1. "Ringkasan" → "Dashboard", naming pass

Diagnosis: "Ringkasan" is also used for three other things (invitation overview card, detail anchor, report summary), so the nav label is both awkward and ambiguous. See section 4 for the full rename table.

Fix: nav label, H1 and metadata become **Dashboard** (`components/admin-navigation.tsx:42`, `app/(protected)/page.tsx:12,24`, `components/message-list.tsx:176`, `components/rsvp-list.tsx:130`).

**Conflict:** `Dashboard` is on the glossary Dilarang list (`docs/design/admin-copy-glossary.md` §6, line 146) and enforced by `tests/copy-guard.test.ts`. The glossary records OWNER decision "B = Ringkasan" (line 3). The OWNER has now reversed it, so the same change must: remove `Dashboard` from §6, flip §2 line 41 and §5 lines 87, 95, 96, and update the copy-guard test. Keep `Dasbor` forbidden.

### O2. Breadcrumb

Diagnosis: `app-header.tsx:29-32` resolves one label from `navigationGroups` and renders a single `BreadcrumbPage`. It is not a trail; it is the H1 printed twice, 60 px apart.

Fix (reference: shadcn `sidebar-07` header, Vercel project header):

- Header: `h-12` (not `min-h-14 py-2`), `gap-2 px-4`. Separator: `className="mr-2 self-center data-[orientation=vertical]:h-4"`.
- Trail is built from the pathname with a static map, always at least two levels except Dashboard:

| Path | Trail |
|---|---|
| `/` | Dashboard |
| `/invitations` | Tamu / **Undangan** |
| `/invitations/import` | Tamu / Undangan / **Impor** |
| `/invitations/new` | Tamu / Undangan / **Buat** |
| `/invitations/[id]` | Tamu / Undangan / **Detail** |
| `/invitations/[id]/edit` | Tamu / Undangan / Detail / **Ubah** |
| `/rsvps/[id]` | Tamu / RSVP / **Detail** |
| `/events` | Pengaturan / **Acara** |
| `/settings/*` | Pengaturan / **Musik** / **Staf** |

- Group crumb: plain text, `text-muted-foreground hidden md:block`, not a link. Parent crumbs: `BreadcrumbLink` (`text-muted-foreground hover:text-foreground`). Current: `BreadcrumbPage font-medium`. Separator: `ChevronRight size-3.5`. Text `text-sm`.
- Below `md` show only the immediate parent as a back link (`‹ Undangan`).
- Delete every "Kembali ke …" text link (list in F21 and `grep "Kembali ke"`): the parent crumb replaces them. Keep the in-form "Batal" buttons.
- Detail pages: H1 becomes the invitation name (not "Detail undangan"). The crumb stays the static word "Detail" so the client header needs no data.

### O3. Heavy / slow pages

See section 5. Short version: not bytes, not server time. No loading UI, forced full reloads, and client fetch waterfalls.

### O4. KPI cards

Diagnosis: two different KPI implementations (F08, F09). Dashboard goes 1 → 2 → 4 columns with the 4-up only at `xl`; the Undangan page uses an `auto-fit` grid that orphans cards at every width. Cards have no secondary line, so at 1920 they are large empty boxes.

Fix (reference: shadcn `dashboard-01` SectionCards, Stripe home):

- One component `StatCard` (label, value, optional hint, optional `href`) used by both pages. Delete the `metricGrid` variant.
- Grid, both pages: `grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4`. Always 2 or 4 columns, never 1 or 3, so no orphans. KPI rows always contain exactly 4 cards.
- Card: `rounded-lg border bg-card p-4`; label `text-sm text-muted-foreground`; value `mt-1 text-2xl font-semibold tabular-nums lg:text-3xl`; hint `mt-1 text-xs text-muted-foreground` (e.g. "dari 196 tamu diundang"). No shadow. Whole card is a link when it has a filtered destination.
- Undangan page: replace the "Ringkasan undangan aktif" card (`invitation-list.tsx:96-177`) with one 4-card row: Undangan, Tamu diundang, Sudah dibuka, Belum menjawab. The Hadir / Belum menjawab / Tidak hadir counts move onto the status tabs (O6). "Undangan per acara" moves to the Dashboard table that already shows per-event numbers.
- Shell: `main` gets `mx-auto` and `max-w-[1400px]` (`admin-navigation.tsx:179`). Form and detail pages wrap content in `max-w-3xl`.

### O5. Impor undangan has no place

Diagnosis: reachable only from a button on Undangan; header shows "Undangan"; back is a text link.

Fix: do **not** add it to the sidebar (it is an action on Undangan, like "Buat undangan"; Linear and Stripe keep imports under the list). Wayfinding comes from O2: trail `Tamu / Undangan / Impor`, sidebar keeps Undangan active, text link removed. On the page: the only primary button is "Periksa berkas"; both template downloads become `variant="outline"` with a download icon; the two text-button disclosures become one `Accordion` with two items; replace the native file input with a dashed dropzone (`rounded-lg border border-dashed p-6 text-center`) wrapping the same `<input type="file">`.

### O6. Filter "box in a box" and email autocomplete

Diagnosis, measured: the inner `<input>` is 36 px (`min-h-9`, `input.tsx:13`) inside a 32 px group (`input-group.tsx:17`). On focus the group draws `border-ring` + `ring-3`, and the global rule `:focus-visible { outline: 3px solid; outline-offset: 3px }` (`globals.css:90-93`) also outlines the inner input, because `InputGroupInput` removes the ring but not the outline (`input-group.tsx:122-127`). Two focus systems, two boxes. Autocomplete: the field is `type="text" id="search" name="search"` with no `autoComplete` (measured `null`), so Chrome offers saved form values.

Fix:

- One focus system: the global outline. In `input-group.tsx`: group becomes `h-9 rounded-md`, drops `ring-3`/`border-ring`, and gets `has-[[data-slot=input-group-control]:focus-visible]:outline-3 has-[[data-slot=input-group-control]:focus-visible]:outline-ring has-[[data-slot=input-group-control]:focus-visible]:outline-offset-3`. `InputGroupInput` gets `min-h-0 h-full focus-visible:outline-none`.
- All single-line controls (Input, InputGroup, Select trigger, Button default) are `h-9 rounded-md`.
- Search inputs (`invitation-filters.tsx:145`, `rsvp-filters.tsx:77`): `type="search" autoComplete="off" spellCheck={false} enterKeyHint="search"`.
- Replace the filter Card with a toolbar (reference: shadcn Tasks `DataTableToolbar`, Linear filter bar). One row, no Card, no visible labels (`aria-label` on each control):

```
[ Semua | Belum menjawab 5 | Hadir 4 | Tidak hadir 5 ]                    (Tabs, counts as muted suffix)
[ search  w-full sm:w-72 ] [ Pihak v ] [ Acara v ] [ Filter (n) ] [ Reset ]        [ Urutkan v ]
```

- Tabs replace the "Status RSVP" select (RSVP page already does this). "Filter (n)" is a `Popover` holding Status undangan and Riwayat pembukaan, with the active count in a Badge. "Reset" is `variant="ghost"`, rendered only when a filter is active.
- Apply on change: selects and tabs navigate immediately; search applies on Enter and after a 300 ms debounce. Remove "Terapkan filter" and the "Filter belum diterapkan." sentence. Keep the `<form>` so Enter works.
- Classes: toolbar `flex flex-wrap items-center gap-2`; sort pushed right with `ml-auto`; below `sm` the search is full-width and the selects wrap under it.

### O7. Table header

Diagnosis: `[&_th]:whitespace-normal` (`invitation-list.tsx:270`) lets "Tamu diundang" and "Riwayat pembukaan" wrap; headers are body-size; cells are `p-2 align-top` (`table.tsx:80`), so short cells float to the top of 110 px rows; the first column stacks name, greeting and a filled badge; numbers are left-aligned.

Fix — one table spec for every list (reference: shadcn Tasks data-table, Linear issue list):

- Wrapper: `overflow-hidden rounded-lg border`. No Card around the table, no H2 "Undangan" repeating the H1. Result count goes in the pagination footer.
- `TableHead`: `h-9 px-3 text-xs font-medium text-muted-foreground whitespace-nowrap bg-muted/40`. Never wraps.
- `TableCell`: `px-3 py-2.5 align-middle text-sm`. Target row height 52 px (two text lines max).
- Numeric columns: `text-right tabular-nums` on both head and cell.
- Columns for Undangan:

| Column | Content | Width / visibility |
|---|---|---|
| Undangan | Name as link (`font-medium`), second line `text-xs text-muted-foreground`: greeting · Pihak pria | flexible, `min-w-48` |
| Status | Badge | `w-28`, `hidden lg:table-cell` |
| Acara | Up to 2 outline badges, then `+n` | `hidden lg:table-cell` |
| RSVP | Badge | `w-36` |
| Tamu | number | `w-16 text-right`, `hidden md:table-cell` |
| Dibuka | see O8 | `w-32`, `hidden md:table-cell` |
| (actions) | "…" | `w-10`, header `sr-only` "Aksi" |

- Below `md` the table shows Undangan, RSVP, actions. No horizontal scroll.
- Side ("Pihak pria") is plain muted text, not a filled badge (F14).
- Badge semantics, one place (`status-badge.tsx`): Hadir `bg-emerald-50 text-emerald-700 border-emerald-200`; Belum menjawab `bg-amber-50 text-amber-800 border-amber-200`; Tidak hadir `bg-muted text-muted-foreground`; Aktif outline with a `size-1.5` emerald dot; Diarsipkan `bg-muted text-muted-foreground`. Keep the icons (colour is never the only signal). Plum is reserved for primary actions and the active nav item.
- Footer: `flex items-center justify-between px-3 py-2 text-sm`: left "1–25 dari 27 undangan"; right page-size `Select` ("25 / halaman", applies on change) and icon buttons prev/next with `aria-label`. Replaces `list-page-size.tsx` input + "Tampilkan".

### O8. "Riwayat pembukaan" expanding in the row

Diagnosis: a `Collapsible` with `forceMount` content inside a `<td>` (`invitation-list.tsx:355-399`). Opening it makes one row 360 px tall and reflows the table (`state-riwayat-open-1280.png`). The trigger label "Riwayat dan batas waktu" itself wraps to four lines.

Fix: remove the collapsible. The "Dibuka" cell shows two static lines: `3 kali` and, muted `text-xs`, the last-opened date (`2 Okt, 00.30`); "Belum dibuka" in muted text when zero. "Batas waktu RSVP" is dropped from the list: it is already on the detail page (Pengaturan undangan). The explanatory sentence "Pembukaan dihitung saat tautan dikunjungi." becomes a `Tooltip` on the column header info icon. Rows never change height.

### O9. Row actions

Diagnosis: `InvitationRowSharing` renders a visible outline "Salin tautan" button plus a `RowActions` menu below it (`invitation-row-sharing.tsx:205-249`); archived rows swap the button for a sentence (`invitation-list.tsx:413`). Two controls, two heights, different per row.

Fix (reference: Linear, shadcn Tasks row actions): one control per row, always the same: ghost icon button `size-8` with `MoreHorizontal`, `aria-label="Aksi untuk {nama}"`, right-aligned in a `w-10` column. Menu:

```
Lihat
Ubah
----------------
Salin tautan
Siapkan WhatsApp
----------------
Arsipkan            (text-destructive)
```

Copy confirms with a sonner toast "Tautan disalin." Archived rows keep the same menu with the sharing items `disabled`; no sentence. The row name stays the primary click target for "Lihat". Same pattern on Ucapan: the per-row primary button goes into the menu as "Sembunyikan" / "Tampilkan" (F13). The existing WhatsApp confirmation dialog is kept, opened from the menu.

### O10. Acara list

Diagnosis: events are entities with eight attributes, rendered as a `dl` per card (`event-overview.tsx:40-110`) in an `auto-fit` card grid (`event-management.tsx:372`). Every card repeats the same warning paragraph and two stacked buttons. Editing happens in a form further down the same page, chosen through a separate select "Acara yang akan diubah" (`:430`). A permanent callout reports that data loaded (`:225`).

Fix (reference: Cal.com event types, Stripe products):

- `PageHeader` title "Acara", description "Jadwal memakai WIB." (muted, via the `description` prop), actions: icon button refresh (`variant="ghost" size="icon"`, `aria-label="Muat ulang"`) and primary "Buat acara".
- A table using the O7 spec:

| Column | Content |
|---|---|
| Acara | Name `font-medium`; second line muted: venue name |
| Status | Aktif / Nonaktif badge |
| Jadwal | `14 Feb 2027, 10.00–12.00`; muted "Belum diisi" when empty; `whitespace-nowrap` |
| Undangan | number, right-aligned |
| Hadir | confirmed guests, right-aligned |
| Materi | two small outline badges: Parkir, Susunan acara, each with a state dot (terbit / draf / belum) |
| (actions) | "…": Ubah, Atur materi, Hapus (destructive, opens the existing confirm dialog) |

- Below `md`: hide Jadwal, Undangan, Materi; the second line under the name becomes date · venue.
- Editing and creating open in a right `Sheet` (`sm:max-w-xl`, sticky footer with "Batal" and "Simpan acara") rendered by the same component with its existing state. Delete the "Acara yang akan diubah" select. Closing a dirty sheet asks through the existing `ConfirmationDialog`.
- The "Kode acara tidak dapat diubah…" paragraph appears once, as helper text under the code field in the sheet and in the delete dialog.
- "Data acara telah dimuat." stays only as an `sr-only` live region. Errors keep a visible `Alert`.
- Empty state: centred block, icon, "Belum ada acara", one sentence, button "Buat acara".

---

## 3. Additional findings — decided fixes

| ID | Fix |
|---|---|
| F10 | `mx-auto max-w-[1400px]` on `main`; `px-4 md:px-6 lg:px-8`, `py-6` (current `md:px-10 md:pt-10` wastes space at 768). |
| F13 | Ucapan uses the O7 table and O9 menu. Remove the UUID line (`message-list.tsx:223`); the name is the link. Date column `whitespace-nowrap w-36`. Message text `line-clamp-2 max-w-md`. |
| F15 | Sidebar becomes an off-canvas sheet below `lg` (1024) instead of below `md`: change the mobile breakpoint used by `ui/sidebar.tsx`. |
| F16 | Laporan: page-level `Tabs` "Katering" / "RSVP" so each tab has one filter row and one primary action. Tables per O7 with short headers (Perkiraan, Penyesuaian, Total, Check-in, Sebagian, Langsung) and a `Tooltip` for the long meaning. "Simpan jumlah tamu sebagai versi resmi" is a normal-width button in the tab header. Batas waktu RSVP moves to Pengaturan (its own small card on Acara or a settings page), not a collapsed card on top of reports. |
| F17 | H1 = invitation name with status badges beside it; actions slot: "Ubah" (outline) and "…" (Salin tautan, Siapkan WhatsApp, Arsipkan, Hapus). Anchor nav becomes real `Tabs` (Ringkasan, Tamu, Aktivitas, Pengaturan). Guest rows use the "…" menu. One "back" (the breadcrumb). |
| F19 | Read the couple name from the session/tenant payload; no hardcoded tenant strings in components. |
| F21, F22 | Header action slot only accepts `Button`s. All page descriptions go through `PageHeader description`. |
| F23 | Neutral `Alert`: `rounded-lg border bg-muted/40 px-4 py-3 text-sm` with a leading icon, no `border-s-4`. Empty states use a dedicated `EmptyState` (icon, title "Belum ada {objek}", one sentence, button), per glossary §3. |
| F24 | Forms: `max-w-md` fields. Staff list is an O7 table; reload button removed (data refreshes after mutations); pagination hidden when there is one page. |
| F27 | Remove the length hint from the login form. |
| F28 | Covered by O6 (`h-9 rounded-md` everywhere). |
| Sidebar groups | "Perencanaan" has one item. Regroup: Dashboard (no group label); **Tamu**: Undangan, RSVP, Ucapan, Laporan; **Pengaturan**: Acara, Materi acara, Musik, Staf. |
| Type scale | Fix to: H1 `text-2xl font-semibold tracking-tight`; section H2 `text-base font-semibold`; body `text-sm`; meta `text-xs text-muted-foreground`. Remove `text-xl font-bold` H2s (`event-management.tsx:364`) and `text-lg` H2s. |
| Cards | A Card is for a self-contained object (stat, form section). Tables, toolbars and page sections are not wrapped in Cards. Never a bordered box inside a Card. |

---

## 4. Naming revisions

| Where | Old | New | Glossary impact |
|---|---|---|---|
| Nav, H1, metadata | Ringkasan | **Dashboard** | **Dilarang §6** + §2 line 41 + §5 lines 87, 95, 96 + `tests/copy-guard.test.ts` must change |
| Links | Kembali ke Ringkasan | Kembali ke Dashboard | §5 line 96 |
| Loading text | Memuat ringkasan… | removed (skeleton) | §5 line 95 |
| Nav | Musik undangan | Musik | `Musik Undangan` (capital U) is in §6; "Musik" alone is fine. Page H1 stays "Musik undangan" |
| Nav group | Perencanaan | removed (Laporan joins Tamu) | none |
| Import H1 | Impor undangan | Impor undangan (keep; "Impor" is the correct Indonesian form) | none; matches §5 line 94 |
| Breadcrumb leaf | — | Impor, Buat, Detail, Ubah | new terms, add to §3 |
| Table header | Tamu diundang | Tamu | KPI label stays "Tamu diundang" (§5 line 133) |
| Table header | Riwayat pembukaan | Dibuka | none |
| Table header | Aksi | visually hidden | none |
| Row control | Riwayat dan batas waktu | removed | none |
| Filter | Terapkan filter | removed (auto-apply) | check §3 patterns mention |
| Filter | Atur ulang semua / Atur ulang filter | Reset | new English term; add to §2 |
| Filter | Filter lainnya | Filter | none |
| Filter | Cari undangan (label) | placeholder "Cari undangan…" + `aria-label` | none |
| Page size | Per halaman + Tampilkan | "25 / halaman" select | none |
| Undangan card | Ringkasan undangan aktif | removed | none |
| Detail H1 | Detail undangan | {nama undangan} | none |
| Detail nav | Ringkasan · Bagikan · Tamu dan acara · Aktivitas dan RSVP · Pengaturan lanjutan | Ringkasan · Tamu · Aktivitas · Pengaturan | none ("Ringkasan" as a tab is fine) |
| Acara | Acara baru | Buat acara | §3 "kata kerja + objek" |
| Acara | Muat ulang data acara | icon, `aria-label` "Muat ulang" | none |
| Acara | Atur acara | Ubah | §3 line 64 |
| Acara | Acara yang akan diubah | removed | none |
| Acara | Data acara telah dimuat. | visually hidden | none |
| Ucapan action | Sembunyikan ucapan / Hapus tanda sembunyi | Sembunyikan / Tampilkan | check §5 before changing |
| Ucapan badge | Tidak disembunyikan / Disembunyikan | Tampil / Tersembunyi | check §5 before changing |
| Archived row | Tidak tersedia untuk undangan yang diarsipkan | removed (disabled menu items) | none |
| Laporan | Simpan jumlah tamu sebagai versi resmi | Simpan versi resmi | none |
| Staf | Muat ulang daftar staf | removed | none |

No other proposed term touches the Dilarang list. English terms introduced: Dashboard, Reset. "Filter", "Email", "Check-in", "RSVP" are already in use.

---

## 5. Performance

### Measurements

Local, production build, mock API on loopback, 1280 px, cold cache per route (CDP):

| Route | TTFB ms | FCP ms | JS KB | Total KB | Reqs | Client API reqs | DOM nodes |
|---|---|---|---|---|---|---|---|
| Dashboard | 9 | 48 | 217 | 273 | 16 | 0 | 222 |
| Undangan | 13 | 120 | 239 | 309 | 19 | 0 | 1518 |
| Detail undangan | 13 | 64 | 251 | 311 | 19 | 0 | 377 |
| Buat undangan | 12 | 84 | 253 | 415 | 20 | 0 | 320 |
| Impor | 12 | 52 | 251 | 306 | 19 | 0 | 220 |
| RSVP | 12 | 88 | 231 | 291 | 18 | 0 | 448 |
| Ucapan | 13 | 88 | 234 | 293 | 18 | 0 | 496 |
| Acara | 9 | 52 | 240 | 295 | 19 | 1 | 280 |
| Materi acara | 8 | 84 | 246 | 300 | 19 | 1 | 162 |
| Laporan | 12 | 52 | 242 | 303 | 24 | 5 | 461 |
| Musik | 8 | 44 | 233 | 286 | 19 | 1 | 185 |
| Staf | 10 | 104 | 232 | 286 | 19 | 1 | 184 |

CSS 16 KB and one 29 KB font on every route. All 18 routes are dynamic. Server render with a zero-latency API is ~10 ms.

Production (admin.heyjo.my.id, measured by the coordinator, headless Chromium 1440 px):

- First cold `/login`: TTFB 3.9 s (TLS + cold start).
- Warm hard loads: TTFB 380–480 ms, DCL < 520 ms, network idle 0.9–2.1 s. Slowest: Laporan (idle 2.1 s), Detail (1.6 s), Acara and Materi acara (~1.5 s).
- Sidebar soft navigation: Undangan and RSVP ~400 ms with 2 RSC requests. **Acara and Dashboard are full page loads**: 15–18 requests, idle ~1.3 s.

### Root causes, by impact

1. **No feedback during navigation.** No `loading.tsx`; `(protected)/layout.tsx:13` and every page `await getServerSession()` before anything streams, so each click shows the old page for 400–800 ms. This is the "heavy" feeling.
2. **Forced full reloads** to and from `/events` and `/event-content` (`admin-navigation.tsx:117-118`): ~1.3 s and 15–18 requests instead of ~400 ms and 2.
3. **Client fetch after hydration** on Acara, Materi acara, Laporan (5 requests), Musik, Staf, RSVP policy: shell paints empty, then data arrives one round trip later. Explains idle 1.5–2.1 s on exactly those pages.
4. **Sequential session then data** on server pages: data fetch starts only after `/auth/me` returns; Impor awaits `Promise.all` for events + deadline hint outside Suspense (`invitations/import/page.tsx:20-23`).
5. **Prefetch disabled on all 50 links** (`prefetch={false}`), so nothing is warm on hover/viewport.
6. **Oversized DOM on Undangan** (1,518 nodes for 25 rows, about 60 per row) from force-mounted collapsibles and a per-row sharing component; FCP 120 ms is the worst locally. The O7–O9 redesign removes most of it.

Not a cause: bundle size (217–253 KB transferred JS, flat across routes), CSS, fonts, server render time.

### Fixes, in priority order

1. **Route-level skeletons.** Add `app/(protected)/loading.tsx` (PageHeader skeleton + content block) and specific ones for `invitations`, `rsvps`, `messages` (toolbar + 10 skeleton rows at 52 px), `invitations/[id]` (header + tabs + two blocks), `reports`, `events`. Use shadcn `Skeleton`. Replace all seven text Suspense fallbacks with the same skeleton components. Add `app/(protected)/error.tsx` with a retry button. Skeleton heights must match final layout (no layout shift).
2. **Pending feedback on nav links.** Sidebar items use `useLinkStatus` (Next 16) to swap the item icon for a `Loader2 animate-spin` after 150 ms pending, and set `aria-busy`. Filter and pagination navigations wrap `router.push` in `useTransition` and dim the table (`opacity-60 transition-opacity`).
3. **Remove the `eventEditor` full-load rule.** Replace with an in-app unsaved-changes guard: a small `UnsavedChangesProvider` in `AdminShell` exposing `setDirty(boolean)`. Sidebar links, breadcrumb links and the user menu call `guard(event)` in `onClick`: when dirty, `preventDefault` and open the existing `ConfirmationDialog` ("Buang perubahan yang belum disimpan?"), then `router.push` on confirm. Keep `beforeunload` for tab close/refresh and add a `popstate` handler for the back button. Then delete `eventEditor` and `fullLoad` (`admin-navigation.tsx:69-71,117-118`) so every sidebar item is a `<Link>`.
4. **Parallel server fetches.** In each page start the data promise before awaiting the session (`const data = getX(); const session = await getServerSession();`), attach a no-op `.catch` so an early rejection is handled, and pass the promise into the Suspense child. The API enforces auth itself, so this only removes one sequential round trip. On Impor, move `getEvents()` + `getImportDeadlineHint()` into a Suspense child.
5. **No client double-fetch.** Acara, Materi acara, Laporan, Musik, Staf, RSVP policy: fetch on the server in the page (inside Suspense, `Promise.all` for Laporan's five calls) and pass `initialData` to the client component; the component keeps its existing reload function for after mutations and skips the mount fetch when `initialData` exists.
6. **Prefetch the sidebar.** Remove `prefetch={false}` from the nine sidebar links only (with `loading.tsx` present, a prefetch of a dynamic route fetches just the skeleton boundary, so it is cheap). Leave table-row links unprefetched.
7. **Cold start.** The 3.9 s first hit is infrastructure (container sleep / TLS). Keep one instance warm or add a health-check ping; outside this front-end work.

Targets: sidebar click shows skeleton in < 100 ms; no full document load inside the app; zero client API requests on first paint for all list pages; Laporan network idle < 1.0 s in production.

---

## 6. Task breakdown

Ordered so each task is shippable alone. Every task: screenshots at 375 / 768 / 1280 / 1920 attached to the PR, copy-guard and existing E2E green.

1. **Shell, wayfinding, naming.** `mx-auto` + new paddings, header `h-12`, real breadcrumb map, remove "Kembali ke …" links, sidebar regroup, sidebar off-canvas below `lg`, Dashboard rename incl. glossary §2/§5/§6 and copy-guard, tenant name from session.
   Accept: `/invitations/import` shows `Tamu / Undangan / Impor` with Undangan a working link; at 1920 left and right gutters are equal; no "Ringkasan" as nav/H1; copy-guard passes with `Dashboard` allowed.
2. **Navigation performance.** `loading.tsx` + `error.tsx`, skeleton components, `useLinkStatus` pending state, unsaved-changes guard replacing `eventEditor`, sidebar prefetch.
   Accept: with network throttled to Slow 4G every sidebar click shows a skeleton within 100 ms; Network panel shows no document request when moving between Dashboard, Acara, Materi acara; dirty event form still blocks navigation, back and tab close.
3. **Form controls and toolbar.** `h-9 rounded-md` controls, single focus system in InputGroup, search attributes, new filter toolbar (tabs, popover, auto-apply, Reset) for Undangan, RSVP, Ucapan.
   Accept: focused search shows exactly one outline (screenshot at 2x zoom); `autocomplete="off"` and `type="search"` in the DOM; no "Terapkan filter" button; changing a select updates the URL and results without a submit.
4. **Data table pattern + Undangan.** Shared table styles, badge semantics, pagination footer, "…" row menu, remove inline history, responsive columns, `StatCard` + 4-card row.
   Accept: every row is 52 px (±4) at 1280 with any mock data; no header wraps at 1280; no horizontal scroll at 375; exactly one action control per row; expanding nothing changes row height; KPI grid is 2 columns at 375/768 and 4 at 1280/1920; DOM nodes on `/invitations` < 900.
5. **Apply the pattern to RSVP, Ucapan, Staf, Dashboard.** Same table, toolbar, menu, empty states; Dashboard uses `StatCard`.
   Accept: no filled primary button inside any table row; no raw UUID on screen; empty lists show the `EmptyState` block and no pagination.
6. **Acara redesign.** Table + Sheet editor, row menu, empty state, server-provided initial data.
   Accept: `/events` at 1280 fits three events above the fold (page height < 800 px); at 375 page height < 900 px; no "Acara yang akan diubah" select; zero client API requests on first paint.
7. **Detail, Impor, Laporan.** Detail header with name + tabs + action menu; Impor dropzone and single primary; Laporan tabs, short headers, server-side initial data, parallel fetches.
   Accept: detail H1 equals the invitation name; one primary button per screen on all three; Laporan first paint makes zero client API requests; no table header wraps at 1280.
8. **Polish pass.** Type scale, Card rules, neutral Alert style, login hint, stale comments; full re-shoot of all routes and widths and a side-by-side review against this document.
   Accept: every finding ID in section 1 is closed or explicitly deferred with a reason.

---

## 7. Not verified

- The email autocomplete dropdown was not reproduced (headless Chromium has no saved form data); the diagnosis rests on the measured missing attributes and the OWNER's screenshot.
- Production was not accessed by this audit; production numbers are the coordinator's. Where the 380–480 ms warm TTFB is spent (edge, origin, API) is unknown: add a `Server-Timing` header before tuning further.
- All data is mock data (English fixture names, 27 invitations). Long Indonesian names, 200+ rows and real event counts were not exercised.
- Not screenshotted: event edit form state, dialogs (delete, WhatsApp, archive), toast states, error states, `/checkin`, non-OWNER roles, dark mode, keyboard-only flow, screen reader.
- The shadcn skill could not load its project info (`npx shadcn info` fails at the monorepo root without `-c apps/admin-web`); component specs here follow `components.json` (radix-nova, neutral, lucide) and the existing `components/ui` files.
- Colour contrast of the proposed emerald/amber badge tints was not measured.
