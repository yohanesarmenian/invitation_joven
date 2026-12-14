# Invitation message templates (multi-template WhatsApp messaging)

Base: `origin/master` 69b5fabbd1bc2a45660681e0b694d0d9c10f2080. Worktree `invitation-message-templates`, branch `yohanesarmenian/invitation-message-templates`. Local only: no commit, push, PR, deploy, or live database.

## Goal

The OWNER keeps many named WhatsApp message templates (for example "Orang Tua Pria" or "Kerabat Mama"), assigns one per invitation household, and shares or exports personalized messages per template. Guest collection stays independent: invitations import and exist without any template.

## Data shape (the source of truth)

### General template (unchanged)

`invitation_message_template` (singleton id 1) stays exactly as it is, and so does `GET/PUT /api/admin/message-template`. It is the **Templat umum**: an explicit, labeled fallback for invitations with no assignment. The migration moves no data and assigns nothing, so historical invitations keep sending today's message.

### New tables (migration `20261214090000_invitation_message_templates`)

```
message_templates
  id           uuid pk
  name         text   not null  CHECK char_length(name) BETWEEN 1 AND 80   -- trimmed, inner whitespace collapsed by the API
  name_key     text   not null  UNIQUE                                     -- API: name.normalize("NFKC").toLocaleLowerCase("id-ID")
  side         invitation_side null                                        -- null = "Semua pihak"
  body         text   not null  CHECK char_length(body) BETWEEN 1 AND 4000
  version      int    not null default 1                                   -- optimistic concurrency, bumped on every change
  archived_at  timestamptz null
  created_at, updated_at timestamptz

message_template_side_defaults
  side                 invitation_side pk                                  -- at most one default per side
  message_template_id  uuid not null fk -> message_templates ON DELETE RESTRICT

invitations.message_template_id  uuid null fk -> message_templates ON DELETE RESTRICT, indexed

admin_activity_action += MESSAGE_TEMPLATE_CREATED, MESSAGE_TEMPLATE_UPDATED, MESSAGE_TEMPLATE_ARCHIVED, MESSAGE_TEMPLATE_RESTORED
admin_activity_events.message_template_id uuid null fk -> message_templates ON DELETE RESTRICT
admin_activity_events_target CHECK rebuilt with CASE "action"::text (a new enum value cannot be referenced in the transaction that adds it),
keeping every rule of 20261213090000_admin_bulk_delete:
  IMPORT_COMMITTED          -> import_batch_id set; invitation_id, deleted_count, message_template_id null
  GUEST_MESSAGES_DELETED    -> deleted_count > 0; invitation_id, import_batch_id, message_template_id null
  MESSAGE_TEMPLATE_*        -> message_template_id set; invitation_id, import_batch_id, deleted_count null
  else                      -> invitation_id set; import_batch_id, deleted_count, message_template_id null
```

Templates are never deleted, only archived. Names are unique across active **and** archived templates, so a name always identifies one template.

### Compatibility (one rule, used everywhere)

`compatible(template, side) = template.side === null || side === null || template.side === side`

It applies to assignment (single, bulk, import), side defaults (`template.side ∈ {null, thatSide}`), and the one-time sharing override. Editing an invitation's side or a template's side so that an existing assignment becomes incompatible is rejected (409), never auto-cleared.

### Rendering (one fill per runtime + parity test, as today)

`fillMessageTemplate(body, { name, link })` with `name = greetingName ?? displayName`. The template used is: one-time override ?? assigned template (even when archived) ?? Templat umum. Preview, clipboard, WhatsApp link, and export all go through this rule.

## API contract (all new routes OWNER-only unless stated)

| Route                                                                   | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/admin/message-templates`                                      | `{ general: { template }, templates: [{ id, name, side, body, version, archivedAt, assignedCount, isDefaultFor: Side[], createdAt, updatedAt }], sideDefaults: { GROOM, BRIDE, SHARED: uuid \| null } }`. `no-store`. Cap 200 templates (create returns 409 `MESSAGE_TEMPLATE_LIMIT` past it).                                                                                                                                                                      |
| `POST /api/admin/message-templates`                                     | `{ name, side, body }` → 201 template. 409 `MESSAGE_TEMPLATE_NAME_TAKEN`. Duplicate is done client-side by pre-filling this form.                                                                                                                                                                                                                                                                                                                                   |
| `PATCH /api/admin/message-templates/:id`                                | `{ expectedVersion, name?, side?, body?, archived? }` → 200 template. 409 `MESSAGE_TEMPLATE_CHANGED` (version), `MESSAGE_TEMPLATE_NAME_TAKEN`, `MESSAGE_TEMPLATE_SIDE_IN_USE` (side change would make an assignment or side default incompatible). Archiving keeps every assignment and removes the template from any side default; the response lists `clearedDefaultSides`. Editing an archived template other than `archived:false` is 409.                      |
| `PUT /api/admin/message-templates/side-defaults/:side`                  | `{ messageTemplateId: uuid \| null }` → `sideDefaults`. Template must be active and compatible.                                                                                                                                                                                                                                                                                                                                                                     |
| `POST /api/admin/invitations/message-template`                          | `{ invitations: [{ id, expectedUpdatedAt }] (1..100, distinct), messageTemplateId: uuid \| null }` → `{ updatedCount }`. All or nothing: 404 if any id is missing, 409 if any invitation changed since `expectedUpdatedAt`, is archived, or is incompatible, or the template is archived. Bumps `updatedAt` (monotonic) only on rows whose value changes. One `INVITATION_UPDATED` activity row per changed invitation with `changedFields: ["messageTemplateId"]`. |
| Invitation create/update                                                | Accept optional `messageTemplateId` (OWNER only; INVITATION_MANAGER sending the key gets 403). Same compatibility rule. Update keeps `expectedUpdatedAt`. `changedFields` includes `messageTemplateId`.                                                                                                                                                                                                                                                             |
| Invitation list/detail                                                  | OWNER responses gain `messageTemplate: { id, name, side, archived } \| null`. The manager view whitelist excludes it. List filter `messageTemplate=<uuid>\|UNASSIGNED` is OWNER-only (manager → 403).                                                                                                                                                                                                                                                               |
| `GET /api/admin/message-template/export.xlsx?side=&messageTemplate=`    | Existing export, now filtered (`side`: GROOM/BRIDE/SHARED/UNASSIGNED; `messageTemplate`: uuid/UNASSIGNED; both optional). Active invitations only. Columns `Nama, Pihak, Templat, Link undangan, Pesan`; unassigned rows say `Templat umum`, archived templates say `<name> (diarsipkan)`. Formula-injection protection kept.                                                                                                                                       |
| `GET /api/admin/message-template/export/summary?side=&messageTemplate=` | `{ count }` built from the same `where` as the export.                                                                                                                                                                                                                                                                                                                                                                                                              |
| Template events in `GET /api/admin/activity`                            | Items carry `messageTemplate: { id, name } \| null`. No bodies, links, or guest data anywhere in activity.                                                                                                                                                                                                                                                                                                                                                          |

## Import

Simple format gains a 9th optional column **`Templat Pesan`** (after `Pihak`). Workbooks with 7 or 8 columns stay valid; legacy and v2 formats are unchanged.

- The generated simple workbook adds hidden sheet `Pilihan templat` with `[name, id]` rows for active templates (OWNER download only; INVITATION_MANAGER gets the column without names). Column I gets a list dropdown pointing at it with `errorStyle: "warning"`, so a new name can still be typed. With no templates the sheet is empty and the column has no dropdown. `readSimpleSheet` accepts 2 or 3 sheets, where the third must be `Pilihan templat`, and never makes template changes a "re-download" error.
- Like `Pihak`, the value belongs to the first row of a household. A different non-empty value on a member row is an error.
- `POST /api/admin/imports/validate` (multipart) gains optional fields `defaultSide`, `defaultMessageTemplateId`, `messageTemplateMappings` (JSON object of `rawName → uuid | null`). INVITATION_MANAGER sending either template field gets 403.

Resolution per household (OWNER):

1. Side = row `Pihak` ?? `defaultSide` ?? null.
2. Template:
   1. Explicit row name → look up by `name_key` among all templates; a mapping for that raw name overrides the lookup (mapping to `null` = explicitly unassigned).
      - active and compatible → that template (`source: ROW` or `MAPPING`).
      - not found → error "tidak ditemukan"; if the workbook's hidden sheet binds that name to an id whose current name differs → error "telah diganti namanya menjadi …"; if the name now belongs to a different id than the binding → error "merujuk ke templat lain" (ambiguous); archived → error "diarsipkan"; incompatible → error naming both sides. Never fall through to steps 2–4.
   2. Else `defaultMessageTemplateId` if compatible (`IMPORT_DEFAULT`).
   3. Else the side default for the resolved side (`SIDE_DEFAULT`).
   4. Else unassigned (`null`).

- Preview rows expose `parsed.side`, `parsed.messageTemplate: { id, name } | null`, `parsed.messageTemplateSource`, and the response lists `unresolvedMessageTemplates: [{ rawName, reason, rowNumbers, suggestion?: { id, name } }]` for the mapping UI.
- INVITATION_MANAGER: never chooses a template (no row names, mappings or import default) and never sees one. The owner's side default for the resolved side still applies, unseen, so manager imports match manager-created invitations; it is in the row snapshot, so a default changed before commit gives `IMPORT_PREVIEW_STALE`. A non-empty `Templat Pesan` is a row **warning** ("diabaikan, hanya pemilik yang menetapkan templat") that needs the usual acknowledgment.
- Each stored row keeps a template snapshot (id, name_key, side, archived, source, and for `SIDE_DEFAULT`/unassigned rows the side default id at preview time). Commit revalidates selected rows inside the existing transaction; any difference → `IMPORT_PREVIEW_STALE`. Duplicate detection, replay protection, fingerprints, and the household lock stay as they are.

## Admin web

- **Templat Pesan page** (`/settings/message-template`): template library. Templat umum card (the existing editor). Filters by side and Aktif/Diarsipkan. Each template shows name, side, assigned count (link to `/invitations?messageTemplate=<id>`), default badges, and actions Edit, Duplikat, Arsipkan/Pulihkan. Side-defaults section with one select per side. Archive confirmation states the assigned count, that those invitations keep this message, and which side defaults get cleared, with a link to reassign.
- **Template editor**: one `MessageTemplateForm` component (name, side, body, placeholder help, character count, live preview with a synthetic recipient) used by `/settings/message-template/new`, `/settings/message-template/[id]`, and an import-page dialog. Conflict (409) states are explicit.
- **Invitations**: OWNER sees the template name under each row, can filter by template or `Belum ada templat`, and picks a template in the create/edit forms (compatible options only).
- **Bulk assignment** ("Templat…"): `MessageTemplateBulkAssign`, an action in its own file. It receives the page's rows (`{id, name, side, updatedAt, messageTemplate}`), reads the selection with `useSelection()` and never decides what is selected. OWNER only, and shown only when the library has templates. One dialog, "Templat pesan", covers assign, replace and clear: a select lists the active templates that fit at least one selected row plus "Templat umum (kosongkan templat)". A template that misses any selected side is refused with the reason. It never applies to a subset. The summary shows the affected count, how many already have a different template and how many stay unchanged, then the all-or-nothing endpoint is called with each row's `expectedUpdatedAt`. Success clears the selection.
- **Selection**: master's `components/bulk-actions.tsx` (`BulkActions`, `SelectAllRows`, `SelectRow`, one toolbar) is the only selection system. The first pick locks the mode: an active row means archive, an archived row means permanent delete, so a selection is never mixed. The selection resets when the page, sort or filter changes (keyed on the list URL). `MessageTemplateBulkAssign` mounts through the `actions` prop, which shows only in archive mode, before "Arsipkan…". The count then reads "N dipilih" without "untuk diarsipkan", keeping the 320px toolbar to one button more. INVITATION_MANAGER gets no selection. Archive, delete, CSRF, session-ended and concurrency handling are master's, unchanged. The Ucapan page keeps its own behaviour.
- **Manager side change**: when the API refuses a manager's side change because the owner set a side-specific template, the edit form tells the manager to ask the owner and never names the template.
- **Sharing** (detail panel and row dialog): shows recipient, side, selected template (assigned by default; Templat umum when unassigned, labeled as such), and the rendered message. A select allows a one-time compatible override that is never saved. Copy and Buka WhatsApp keep the existing stale checks (link version, recipient, template body) and also check that the assignment did not change. Text says copying or opening WhatsApp is not proof of delivery.
- **Export**: the download control gets Pihak and Templat filters, shows the matching count from `/export/summary`, then downloads with the same query.
- **Import**: optional import-level Pihak and Templat Pesan defaults (templates only for OWNER), preview columns for the resolved side and template (with source), an "unresolved templates" panel with a mapping select per name and a "Buat templat" dialog. Changing a default or mapping, or creating a template, re-runs the preview with the still-selected file.
- **Activity**: labels for the four template actions, and `messageTemplateId` in changed fields shows as "Templat pesan".

## Coordination

- Integrated on master `dd74a95` (bulk delete #162, CI suite allocation #163, bulk archive #164, session reliability #165, design system #166). Master added no migration after `20261213090000_admin_bulk_delete`; bulk archive writes ordinary `INVITATION_ARCHIVED` rows. This migration (`20261214090000`) rebuilds `admin_activity_events_target` as the union of master's rules plus `MESSAGE_TEMPLATE_*`/`message_template_id`. `ActivityTarget` in `admin-activity.ts` holds both variants. An upgrade from `dd74a95` with seeded bulk-delete and bulk-archive activity was checked: every row was kept, and crossed targets are rejected.
- The earlier mixed-selection design and its tests were dropped in favour of master's locked-mode `BulkActions`; master's bulk delete and archive specs are unchanged. The commit adds no admin E2E spec files, so `ops/deploy/ci-admin-suites.json` is unchanged.
- Mind 4 (`admin-ui-consistency`) restyles most admin components. New UI lives in new files. Edits to shared files (`guest-import.tsx`, `import-preview.tsx`, `invitation-list.tsx`, `invitation-filters.tsx`, forms, settings page) stay small. Use master's `components/ui/*` only.
