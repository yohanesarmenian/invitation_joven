# Admin owner recovery

Operator-only procedures for the protected primary owner. They run from a private
shell with database access. No HTTP route, hidden account or shared password exists
for these cases. The dashboard never resets, disables or demotes the primary owner.

## Primary owner lost their password

Use this only when the primary owner cannot sign in and has no working session.
A signed-in primary owner changes the password from the dashboard instead.

1. Confirm the request with the owner out of band. Record who asked, who ran it and when.
2. Take and verify a backup (see `PRODUCTION-COOLIFY.md`, "Backup, restore and rollback").
3. Open the private API terminal (production image) and run:

   ```sh
   node ops/deploy/recover-owner-password.mjs
   ```

   Local or disposable database:

   ```sh
   pnpm --filter api admin:recover-owner-password
   ```

4. Type a temporary password (15 to 128 characters) twice. Nothing is echoed. Piped
   stdin also works for scripted rehearsals. Never pass it in env, argv or shell history.
5. Give the temporary password to the owner through a private channel. At the next
   login the dashboard forces a new password before anything else.

The command:

- finds the account by the `is_primary_owner` flag, never by email or row order;
- stores a new Argon2id hash and sets `must_change_password`;
- revokes every session of that account in the same transaction;
- writes one `OWNER_PASSWORD_RECOVERED` activity row in the same transaction;
- refuses with exit code 1 when no primary owner exists (see "No primary owner" below).

Pipe the password once, on one line, or type it at the prompt. Multi-line input is refused.

Evidence: the activity row (actor and target are the primary owner) plus the operator log
from step 1. The temporary password is never logged or stored in plain text.

## Migration `20261216090000_admin_multi_role` aborted

The migration marks the single ACTIVE `OWNER` as primary. It aborts when the data is
ambiguous, for example two owners, a disabled owner, or staff with no owner. An empty
install passes and `bootstrap-owner.mjs` later creates the primary owner.

The abort is atomic. The schema stays as before, and the old images keep working.
Prisma records the migration as failed, which blocks later deploys.

1. Keep ingress in maintenance. Do not start new images.
2. Inspect, read only: `SELECT id, role, status FROM admin_users ORDER BY created_at;`
3. Decide with the owner which single account is the primary owner. Fix the data with
   a reviewed statement, for example demoting a second owner. Take a backup first.
4. Mark the failed attempt as rolled back, then deploy again:

   ```sh
   prisma migrate resolve --rolled-back 20261216090000_admin_multi_role
   ```

This is the one approved use of `migrate resolve` for this migration, and only after the
fix in step 3. Never pick the owner by email, name or creation order in a script.

## No primary owner

This happens only when an OWNER was inserted after the migration without the new
bootstrap, for example by a previous image's `bootstrap-owner.mjs` on an empty install.
Recovery, promotion and revocation all refuse until a primary exists.

1. Take a backup. Inspect, read only:
   `SELECT id, roles, status, is_primary_owner FROM admin_users ORDER BY created_at;`
2. Decide with the owner which ACTIVE `{OWNER}` account is primary, then run the reviewed
   statement with that id:

   ```sql
   UPDATE admin_users SET is_primary_owner = true WHERE id = '<reviewed id>';
   ```

The database accepts this only for an ACTIVE `{OWNER}` account and only while no other
primary exists. It never lets a primary flag be cleared.

## Rollback compatibility

The migration only adds columns, enum values, constraints and a trigger. The old
single `role` column stays, and the trigger keeps it in sync with `roles`:

- New images write `roles`; the trigger derives `role` (OWNER, then INVITATION_MANAGER,
  then GUEST_MANAGER, then CHECKIN_STAFF) so previous images read a valid role.
- Previous images write only `role`; the trigger copies it into `roles`.
- A previous image treats a sender-only account as CHECKIN_STAFF, which has no usable
  routes today. Do not assign INVITATION_SENDER while a rollback to a pre-migration
  image is still possible.
- A previous image cannot change the primary owner flag. A primary owner it tries to
  disable or demote is rejected by the database.

- A previous image cannot read the new activity actions. Once any staff or owner
  activity row exists, its activity history page fails to load (Prisma rejects the
  unknown enum value). Every other page keeps working. The template actions added on
  14 December set the same precedent.
- A previous image has no primary-owner rule. Every OWNER, primary or additional, gets
  the single-owner powers that image grants. The database still refuses to disable or
  demote the primary.
- A non-owner with several roles keeps only the derived single role in a previous image.

## Recovering from a bad release

Roll forward. Fix the image and deploy again. The migration has no down script, and
undoing it by hand loses audit history.

1. If an image must go back first, redeploy the previous image only. Leave the database
   as it is. The points under "Rollback compatibility" then apply.
2. Do not restore a pre-migration backup to undo the release. It discards every write
   since then: RSVPs, template deletions, staff changes and their activity rows. Use a
   restore only for data loss, with the owner's approval.
3. Never delete or edit activity rows to make a previous image's history page load.
   Redeploy the fixed image instead.
4. A role assigned since the release stays in `roles`. Undo it from the staff page in a
   fixed image, which records the change. The new roles apply on the account's next request.
   Removing OWNER also ends its sessions.

Dropping the old `role` column is a separate, later migration after 9 January 2027.
