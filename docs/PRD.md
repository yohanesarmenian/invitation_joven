# Product Requirements Document

## Owner-approved event content administration

OWNER can manage parking and rundown per existing Event, upload supporting images/PDFs, save drafts, preview, explicitly publish and hide. Draft changes do not alter a current published snapshot. Storage survives application restarts and is included in database backups. Guests receive only current published content/assets for their eligible active Events. CHECKIN_STAFF has no access. This does not add a theme builder, generic CMS, Event editing, or automatic publication. Contract and original-design/REA evidence boundary: `EVENT-CONTENT-ADMIN.md`.

## Product Objective

Create a personal wedding invitation platform that lets invited households open a personalized invitation, RSVP with accurate household and event headcount information, receive a household QR pass as part of an accepted RSVP transaction, and check in at eligible wedding events. The OWNER uses an internal admin interface to manage invitations, invitees, RSVP state, guest messages, imports, check-in, and reporting.

## Users

- Guest: a person who receives a personalized invitation URL as part of a household/group.
- Household/group: the invitation unit represented by one Invitation.
- OWNER: the single effective MVP administrator.
- Venue check-in operator: the OWNER or trusted person using the admin check-in surface.

## Confirmed Requirements

### Public invitation experience

- Guests access a personalized URL using a deterministic server-derived bearer credential.
- Public URLs must not expose sequential database IDs, token hashes, token versions, or admin-only data.
- A valid active invitation URL may reveal only the household invitation information needed for the public experience.
- Archived invitations deny public access with a generic not-available response.
- The guest can open a closed-envelope screen, view the opened cover, then continue to the long-form invitation.
- On valid active public invitation load, the system updates invitation open aggregates: first opened time, last opened time, and open count.
- The long-form invitation should preserve the Figma content journey:
  1. Guest greeting
  2. Bride
  3. Groom
  4. Wedding date
  5. Holy Matrimony
  6. Wedding Reception
  7. Dress Code
  8. RSVP and Dietary Information
  9. Pre-wedding gallery
  10. Bible verse / quote
  11. Guest message
  12. Closing
  13. Credit/footer
- Guests can submit a message/wish associated with their active invitation.
- Guests can return to the invitation after RSVP confirmation or message confirmation.

### Household and invitee behavior

- One Invitation equals one household or invited group.
- One Invitation has exactly one named Invitee (OWNER decision 2026-12-18). A couple is written as one name, for example "Budi & Sisca"; there is never a separate name for each person.
- Children are a count only, never named Invitees.
- Optional unnamed adult companion is represented as `PLUS_ONE`.
- Optional unnamed/additional children are represented as `ADDITIONAL_CHILD`.
- `Invitation.max_additional_children` is the household's expected count of unnamed/additional children ("Jumlah anak"). Admin labels it "Perkiraan jumlah anak". It prefills the RSVP child count and is not a cap; guests may report 0 up to `max(5, stored)` (OWNER decision 2026-12-17).
- Invitation status is `ACTIVE` or `ARCHIVED`.
- Admin product behavior should archive, not normally hard-delete, invitations.
- Archiving preserves invitees, RSVP, messages, check-in passes, check-in records, and reporting history.

### Event eligibility

- Initial events must support at least Holy Matrimony and Wedding Reception.
- Events are data, not hard-coded checkbox labels.
- `InvitationEvent` is authoritative for which events a household may attend.
- Guests may RSVP only to events for which the invitation is eligible.
- The frontend must hide or disable ineligible event choices.
- The backend must enforce event eligibility regardless of frontend behavior.

### RSVP behavior

- RSVP statuses include `PENDING`, `ACCEPTED`, and `DECLINED`.
- Guests may create and update RSVP up to and including the RSVP cutoff instant. After the cutoff, both create and update are rejected; public invitation retrieval remains available.
- The cutoff is the persisted `Invitation.rsvpDeadlineAt`. The Phase 5 public baseline is `25 December 2026, 23:59:59 Asia/Jakarta` (`2026-12-25T16:59:59Z`).
- Phase 5 defines no public post-deadline override. The OWNER post-deadline override is the separate authenticated admin contract, locked in Phase 8 Slice 8D0: `PUT /api/admin/invitations/{invitationId}/rsvp`. It requires an OWNER session, CSRF, a mandatory reason, and `expectedVersion`, and it records the acting OWNER.
- OWNER may override RSVP when needed. The override may pass the public deadline, but it must satisfy every other RSVP rule: invitation active, event eligibility, attendee composition, capacity and plus-one limits, the canonical accept/decline transitions, the check-in pass lifecycle, and version concurrency.
- Backend validation is authoritative.
- Frontend validation is UX assistance only.
- RSVP uses optimistic versioning. Public reads return `version`; mutations require `expectedVersion`; mismatches return `409 RSVP_VERSION_CONFLICT`.
- `expectedVersion: null` means create-only and fails if an RSVP row already exists. An existing RSVP requires the exact persisted `version`. Empty RSVP rows are not pre-created.
- An `ACCEPTED` RSVP must select at least one eligible attending event.
- `RSVPAttendee` represents the current attendee composition for the RSVP overall.
- `RSVPEventSelection` represents household event intent and expected count for one event.
- Event expected counts may differ from each other and may be lower than total RSVP attendee quantity.
- If an event is not attended, its expected count must be `0`.
- If an event is attended, its expected count must be at least `1` and no more than total RSVP attendee quantity.
- MVP does not require knowing exactly which named person attends which event.
- `Joyfully Accept` and `Regretfully Decline` are mutually exclusive states even if the Figma visual resembles checkboxes.
- RSVP captures household-level dietary notes/requirements: optional, trimmed, maximum 500 characters after trimming, with an empty value stored as `null` and cleared to `null` on decline.
- Hadir without guest RSVP (OWNER decision 28 December 2026): for an invitation whose guest is already known to attend, the OWNER records Hadir with its sessions and counts and turns off guest RSVP for that invitation. It is off by default. The guest sees the normal invitation with no RSVP form, deadline or edit action, and the server refuses guest RSVP writes. The invitation's share message is its assigned template with the RSVP paragraphs removed (OWNER decision 29 December 2026), or a fixed warm invitation when it has none or the template cannot be adapted safely; either way it has no RSVP wording. The answer counts toward catering like any Hadir answer. Arrival is recorded in the physical guest book; QR and check-in stay retired. Recording Tidak hadir, or the OWNER unticking the option, gives the guest the form back. The OWNER can also mark many selected invitations at once from the invitation list, after checking the per-session counts, and can set it per row in the simple Excel import (column N, Tanpa RSVP). Neither path overwrites an existing answer. See [OPEN-QUESTIONS.md](OPEN-QUESTIONS.md) for the defaults.

### QR and check-in

- Invitation public credential and check-in credential are separate credentials.
- MVP uses one active check-in QR/pass per accepted invitation/household.
- Accepted RSVP must create or retain required CheckinPass state in the same transaction as RSVP persistence.
- Accepted to Declined revokes the active check-in pass atomically.
- Declined to Accepted issues a new check-in pass atomically.
- Revoked check-in credentials must never become valid again.
- QR payload must not expose internal database UUIDs alone, token hashes, or token versions.
- QR validation is read/validation only and does not create attendance records.
- `CheckinRecord` is created only by explicit confirmation.
- `CheckinRecord.attendee_count` is actual household attendance count for one event.
- Manual and QR confirmation must use the same backend domain service after invitation resolution.
- Duplicate confirmed attendance is prevented by unique `Invitation + Event`.
- Venue check-in is operated only by authenticated admin identities: `OWNER` or `CHECKIN_STAFF`.
- `CHECKIN_STAFF` accounts are individual venue-operator accounts with limited permissions. They are not shared OWNER credentials and are not anonymous scanner access.
- Check-in records must identify the actual authenticated operator who confirmed attendance.
- After any `CheckinRecord` exists for an invitation, public RSVP mutation and OWNER RSVP override for that invitation are blocked with `RSVP_LOCKED_AFTER_CHECKIN`. Read-only RSVP access remains available.

### Archived invitation behavior

When `Invitation.status = ARCHIVED`:

- Public invitation access is denied.
- Public RSVP read/write is denied.
- Guest message submission is denied.
- QR validation/check-in is denied.
- Existing credentials do not become usable while archived.
- Public APIs return generic `404 INVITATION_NOT_AVAILABLE`.
- OWNER admin APIs may still view historical data.
- Active dashboard metrics exclude archived invitations by default and show archived count separately.
- Reports may include archived invitations through an explicit filter.
- Archive is reversible (OWNER decision 2026-12-18). The OWNER can restore ("Pulihkan") an archived invitation to `ACTIVE`; the unrotated public link works again. This supersedes the "terminal" wording in the admin frontend list below.

### Guest import

- CSV and XLSX are supported for guest import.
- Import flow is Upload -> Parse -> Validate -> Detect possible duplicates -> Preview -> Admin decision -> Commit.
- Preview is not a committed `GuestImportBatch`.
- Import must not immediately insert records after upload.
- Import is create-only: it creates new invitations and never updates, upserts, or merges an existing household.
- One source spreadsheet row is one household and equals one invitation, so row selection is household selection.
- Possible duplicates may warn in preview but must not be silently merged.
- True uniqueness violations are errors.
- MVP commit is all-or-nothing for selected validated rows.
- Invitation creation, invitee creation, event eligibility, and credential-version/hash initialization occur in the same import commit transaction.
- Import does not pre-create RSVP state; an imported household follows the same lazy RSVP lifecycle as an invitation created one at a time.
- Successful committed import retains `GuestImportBatch` provenance, and a failed attempt creates none.
- Import operational limits are 5 MiB per upload and 500 household data rows.
- The import surface is `/invitations/import`, reached from Invitations; it is not a separate top-level admin section.

### Reporting

MVP reporting must support:

- Total invitations.
- Active and archived invitations.
- Invitations opened based on aggregate tracking fields.
- RSVP pending, accepted, declined.
- Expected attendee/headcount total from `RSVPAttendee`.
- Expected attendees per event from `RSVPEventSelection`.
- Adults/children derived from RSVPAttendee type (the named guest and `PLUS_ONE` are adults; `ADDITIONAL_CHILD` quantity is children).
- Dietary notes/requirements.
- Checked-in households.
- Checked-in attendee count from `CheckinRecord`.
- Check-in totals per event.
- Not-yet-arrived accepted invitations.

Initial export format is CSV. XLSX reporting/export is out of scope for MVP. XLSX remains supported for guest import.

## Admin Experience

The admin frontend must provide:

- OWNER login and logout.
- CHECKIN_STAFF login and logout for venue operators.
- An operational dashboard showing invitation status counts, opened-active count, RSVP status counts, and expected attendance by event. Broader reporting metrics and charts are Phase 11, not Phase 8.
- Invitation list with status, RSVP status, eligibility, opened aggregates, and search/filter controls.
- Invitation detail.
- Create and edit invitation.
- Archive invitation. Archive is terminal in Phase 8: it removes public access while preserving all admin history, and there is no unarchive action.
- Editing the invitation's one named guest (name and optional label). Names are not added or deleted separately.
- Event eligibility configuration.
- Expected child count ("Jumlah anak") and plus-one configuration.
- Copy invitation URL by protected backend re-derivation.
- Regenerate invitation URL by incrementing the public credential version **and** replacing the stored credential hash together. Incrementing the version alone invalidates nothing, because credential lookup resolves by hash and never consults the version. Old links stop working immediately, and regeneration cannot be undone.
- RSVP overview and detail.
- RSVP administrative override, which may operate after the public RSVP deadline and always records the OWNER and a reason.
- Guest message listing and hide/unhide moderation.
- CSV/XLSX guest import with validation preview. Phase 9.
- QR/check-in interface. Phase 10.
- Manual guest lookup fallback. Phase 10.
- Staff account management for OWNER to create, disable/reactivate, reset credentials, and revoke staff sessions. Phase 10.
- CSV reports/export. Phase 11.

MVP check-in introduces two admin roles:

- `OWNER`: full existing admin access, scanner access, and staff account management.
- `CHECKIN_STAFF`: scanner-only venue operation. Staff can authenticate, read their own minimal session profile, log out, change their own password, select an active Event for check-in, validate QR credentials, search households for manual check-in, and confirm QR/manual check-in. Staff must not access dashboard, invitations, RSVPs, imports, messages, reports, token rotation, invitee management, event management, staff management, OWNER management, or system configuration.

The first OWNER is still created by an operator-only command, not through self-registration, signup, or a network bootstrap flow. Public staff self-registration is not part of the MVP. Multiple simultaneous sessions are allowed, and logout ends only the current session unless an account-management action revokes sessions.

## Functional Requirements

### Public

- Retrieve active invitation by public credential.
- Update open aggregate tracking during active invitation load.
- Submit/update RSVP for the invitation with `expectedVersion`.
- Retrieve current RSVP/pass state for the invitation, including RSVP `version`.
- Submit guest message for an active invitation.
- Display QR pass only when RSVP and pass state allow it.

### Admin

- Authenticate OWNER and CHECKIN_STAFF.
- Manage sessions.
- Manage invitations and invitees.
- Manage event eligibility.
- Regenerate invitation public URL.
- Override RSVP with the same RSVP/pass lifecycle.
- Validate and commit imports.
- Validate QR/pass for a selected event.
- Confirm check-in with actual attendee count.
- Search manually for guests/households.
- Manage staff accounts as OWNER.
- View reports and export CSV.

## Non-Functional Requirements

### Local reporting and public enhancements (15 October 2026)

The owner authorized the gap backlog for local development. Reporting provides event summary, RSVP/dietary households, confirmed household/event attendance, and expected households not yet checked in. CSV files use those same four groupings and filters. Archived invitations are excluded by default and included only explicitly. Counts across events are attendance instances, never unique people. Actual named/adult/child attendance is unavailable and must not be inferred from RSVP composition.

Public additions use eligible API events: countdown to the next future start, per-event ICS calendar download, and an accessible gallery using existing photos. No invented event end/duration, parking instructions, or rundown. File-based parking/rundown content is optional: only validated `published` documents for events returned by the public API may appear, after Wedding Events and before Dress Code. Missing, invalid, draft, or ineligible content produces no section. Draft samples have a separate explicit development-only synthetic preview, never a guest-route override. OWNER may preview/copy a personal invitation message manually; there is no sending, contact storage, or delivery tracking. This does not authorize production publication.

- Mobile-first public invitation, centered narrow layout on larger screens.
- Public invitation should support approximately 320, 360, 375, 390, 412, 430, and 480 px mobile widths.
- Backend must be secure by default and avoid leaking sensitive credentials.
- Business state transitions must be transactionally safe.
- All invitation-scoped mutations must follow the shared Invitation row lock order.
- Check-in must be robust to simultaneous confirmations.
- Admin UI can be utilitarian and dense.
- Public UI should follow Figma visual direction rather than become a desktop dashboard.
- System should deploy to Docker/VPS/Coolify-style infrastructure.

## Acceptance Criteria

- A household can open a valid active personalized invitation URL without seeing other invitation data.
- Archived invitation credentials return generic `404 INVITATION_NOT_AVAILABLE` publicly.
- An accepted RSVP creates or retains one active household CheckinPass in the same transaction.
- A declined RSVP has no active CheckinPass after the transaction completes.
- Re-accepting after decline creates a new CheckinPass credential.
- Ineligible event RSVP choices are blocked by backend validation.
- Event expected counts obey `attending` and attendee-total validation rules.
- Stale RSVP update attempts return `409 RSVP_VERSION_CONFLICT`.
- Duplicate confirmation for the same invitation/event returns deterministic conflict.
- Import preview separates errors from warnings.
- Potential duplicates are not silently merged.
- Import commit is idempotent for the same preview and selection, and creates no duplicate invitation set on replay.
- Import never modifies or deletes an existing invitation, RSVP, message, pass, or check-in record.
- Archived invitations remain visible to OWNER and reportable with explicit archived filters.
- CSV export can be generated for MVP reporting data.

## Out of Scope

- Multi-tenant SaaS.
- Custom roles and per-user permission builders. Predefined role sets, additional owners and the protected primary owner are in scope since 16 December 2026.
- Primary ownership transfer.
- Payment, registry, marketing automation, CMS, theme builder, AI.
- Microservices and distributed infrastructure.
- XLSX report export in MVP.
- Raw scan-attempt audit table in MVP.
- Hard deletion through normal admin UI.

## Open Questions

See `OPEN-QUESTIONS.md`. The RSVP deadline value is resolved: `25 December 2026, 23:59:59 Asia/Jakarta` (`2026-12-25T16:59:59Z`), which precedes the displayed wedding date `09 January 2027`. Remaining items are tracked in `OPEN-QUESTIONS.md`.
