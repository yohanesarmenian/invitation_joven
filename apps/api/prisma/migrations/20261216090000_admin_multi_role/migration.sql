-- Multiple OWNERs with one protected primary, and multi-role staff. Expand step only:
-- "role" stays as a trigger-maintained projection so a rolled-back image keeps working.
-- New enum values are compared as text: they cannot be referenced in the transaction that adds them.

ALTER TYPE "admin_role" ADD VALUE 'INVITATION_SENDER';
ALTER TYPE "admin_activity_action" ADD VALUE 'STAFF_CREATED';
ALTER TYPE "admin_activity_action" ADD VALUE 'STAFF_ROLES_CHANGED';
ALTER TYPE "admin_activity_action" ADD VALUE 'STAFF_DISABLED';
ALTER TYPE "admin_activity_action" ADD VALUE 'STAFF_ENABLED';
ALTER TYPE "admin_activity_action" ADD VALUE 'STAFF_PASSWORD_RESET';
ALTER TYPE "admin_activity_action" ADD VALUE 'OWNER_GRANTED';
ALTER TYPE "admin_activity_action" ADD VALUE 'OWNER_REVOKED';
ALTER TYPE "admin_activity_action" ADD VALUE 'OWNER_PASSWORD_RECOVERED';

-- OWNER alone, or a non-empty, duplicate-free set of staff roles.
CREATE FUNCTION "admin_roles_valid"(roles "admin_role"[]) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
    -- coalesce: array_ndims('{}') is NULL, and a NULL CHECK result would pass.
    SELECT coalesce(
        array_ndims(roles) = 1
            AND cardinality(roles) > 0
            AND array_position(roles, NULL) IS NULL
            AND cardinality(roles) = (SELECT count(DISTINCT r) FROM unnest(roles) AS r)
            AND (NOT ('OWNER' = ANY (roles)) OR cardinality(roles) = 1),
        false)
$$;

-- What a pre-multi-role image may read: a sender-only account projects to a retired role with no capability.
CREATE FUNCTION "admin_legacy_role"(roles "admin_role"[]) RETURNS "admin_role"
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE
        WHEN 'OWNER' = ANY (roles) THEN 'OWNER'::"admin_role"
        WHEN 'INVITATION_MANAGER' = ANY (roles) THEN 'INVITATION_MANAGER'::"admin_role"
        WHEN 'GUEST_MANAGER' = ANY (roles) THEN 'GUEST_MANAGER'::"admin_role"
        ELSE 'CHECKIN_STAFF'::"admin_role"
    END
$$;

ALTER TABLE "admin_users"
    ADD COLUMN "roles" "admin_role"[],
    ADD COLUMN "is_primary_owner" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "access_version" INTEGER NOT NULL DEFAULT 1;
UPDATE "admin_users" SET "roles" = ARRAY["role"];
ALTER TABLE "admin_users"
    ALTER COLUMN "roles" SET NOT NULL,
    -- Was OWNER. The trigger below overwrites it on every write, so this only removes the unsafe default.
    ALTER COLUMN "role" SET DEFAULT 'CHECKIN_STAFF';

-- Mark the one existing owner primary. Anything else is ambiguous and must be resolved by an operator first;
-- ownership is never inferred from emails, names, or row order.
DO $$
DECLARE
    user_count integer;
    owner_count integer;
    active_owner_count integer;
BEGIN
    SELECT count(*),
           count(*) FILTER (WHERE "role" = 'OWNER'),
           count(*) FILTER (WHERE "role" = 'OWNER' AND "status" = 'ACTIVE')
      INTO user_count, owner_count, active_owner_count
      FROM "admin_users";

    IF user_count = 0 THEN
        RETURN; -- Empty install: bootstrap creates the primary.
    END IF;

    IF owner_count <> 1 OR active_owner_count <> 1 THEN
        RAISE EXCEPTION 'admin_multi_role: expected exactly one ACTIVE OWNER to mark primary, found % OWNER (% ACTIVE) among % admin users. See docs/ADMIN-OWNER-RECOVERY.md.',
            owner_count, active_owner_count, user_count;
    END IF;

    UPDATE "admin_users" SET "is_primary_owner" = true WHERE "role" = 'OWNER';
END $$;

ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_roles_valid" CHECK ("admin_roles_valid"("roles"));
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_primary_owner_active"
    CHECK (NOT "is_primary_owner" OR ("roles" = ARRAY['OWNER']::"admin_role"[] AND "status" = 'ACTIVE'));
CREATE UNIQUE INDEX "admin_users_single_primary_owner" ON "admin_users" ((true)) WHERE "is_primary_owner";

-- Keeps "role" and "roles" consistent whichever one a writer knows, never clears the primary flag,
-- and bumps access_version when an owner's decision would go stale: roles, status, or an issued
-- temporary password. A staff member changing their own password or logging in does not bump it.
CREATE FUNCTION "admin_users_sync_access"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW."roles" IS NULL THEN
            NEW."roles" := ARRAY[NEW."role"];
        END IF;
    ELSE
        -- Never cleared. Setting it stays possible for the reviewed repair in docs/ADMIN-OWNER-RECOVERY.md;
        -- the unique index still allows only one.
        IF OLD."is_primary_owner" AND NEW."is_primary_owner" IS NOT TRUE THEN
            RAISE EXCEPTION 'admin_users: the primary owner cannot change' USING ERRCODE = 'check_violation';
        END IF;
        IF NEW."role" IS DISTINCT FROM OLD."role" AND NEW."roles" IS NOT DISTINCT FROM OLD."roles" THEN
            NEW."roles" := ARRAY[NEW."role"]; -- A writer that only knows "role".
        END IF;
        IF NEW."roles" IS DISTINCT FROM OLD."roles"
            OR NEW."status" IS DISTINCT FROM OLD."status"
            OR (NEW."must_change_password" AND (NEW."password_hash" IS DISTINCT FROM OLD."password_hash"
                OR OLD."must_change_password" IS NOT TRUE)) THEN
            NEW."access_version" := OLD."access_version" + 1;
        END IF;
    END IF;
    -- The CHECKs below, raised first: a CHECK failure logs the whole row, password_hash included.
    IF NEW."is_primary_owner" IS NULL OR NEW."access_version" IS NULL OR NEW."status" IS NULL
        OR NEW."must_change_password" IS NULL OR NEW."password_hash" IS NULL THEN
        RAISE EXCEPTION 'admin_users: access fields cannot be null' USING ERRCODE = 'not_null_violation';
    END IF;
    IF NOT "admin_roles_valid"(NEW."roles") THEN
        RAISE EXCEPTION 'admin_users: invalid role set' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."is_primary_owner" AND NOT (NEW."roles" = ARRAY['OWNER']::"admin_role"[] AND NEW."status" = 'ACTIVE') THEN
        RAISE EXCEPTION 'admin_users: the primary owner must stay an active owner' USING ERRCODE = 'check_violation';
    END IF;
    NEW."role" := "admin_legacy_role"(NEW."roles");
    RETURN NEW;
END
$$;
CREATE TRIGGER "admin_users_sync_access" BEFORE INSERT OR UPDATE ON "admin_users"
    FOR EACH ROW EXECUTE FUNCTION "admin_users_sync_access"();

ALTER TABLE "admin_activity_events"
    ADD COLUMN "target_admin_user_id" UUID,
    ADD COLUMN "previous_roles" "admin_role"[] NOT NULL DEFAULT ARRAY[]::"admin_role"[],
    ADD COLUMN "new_roles" "admin_role"[] NOT NULL DEFAULT ARRAY[]::"admin_role"[];
ALTER TABLE "admin_activity_events" ADD CONSTRAINT "admin_activity_events_target_admin_user_id_fkey"
    FOREIGN KEY ("target_admin_user_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "admin_activity_events_target_admin_user_id_occurred_at_idx"
    ON "admin_activity_events"("target_admin_user_id", "occurred_at");

-- Keeps every rule of 20261215090000_message_template_delete and adds the access branch.
-- Only access events name a target account.
ALTER TABLE "admin_activity_events" DROP CONSTRAINT "admin_activity_events_target";
ALTER TABLE "admin_activity_events" ADD CONSTRAINT "admin_activity_events_target" CHECK (
    CASE
        WHEN "action"::text = 'IMPORT_COMMITTED'
            THEN "import_batch_id" IS NOT NULL AND "invitation_id" IS NULL AND "deleted_count" IS NULL AND "message_template_id" IS NULL AND "message_template_name" IS NULL AND "target_admin_user_id" IS NULL
        WHEN "action"::text = 'GUEST_MESSAGES_DELETED'
            THEN "deleted_count" IS NOT NULL AND "deleted_count" > 0 AND "invitation_id" IS NULL AND "import_batch_id" IS NULL AND "message_template_id" IS NULL AND "message_template_name" IS NULL AND "target_admin_user_id" IS NULL
        WHEN "action"::text = 'MESSAGE_TEMPLATE_DELETED'
            THEN "message_template_id" IS NOT NULL AND "message_template_name" IS NOT NULL AND "invitation_id" IS NULL AND "import_batch_id" IS NULL AND "deleted_count" IS NULL AND "target_admin_user_id" IS NULL
        WHEN "action"::text IN ('MESSAGE_TEMPLATE_CREATED', 'MESSAGE_TEMPLATE_UPDATED', 'MESSAGE_TEMPLATE_ARCHIVED', 'MESSAGE_TEMPLATE_RESTORED')
            THEN "message_template_id" IS NOT NULL AND "message_template_name" IS NULL AND "invitation_id" IS NULL AND "import_batch_id" IS NULL AND "deleted_count" IS NULL AND "target_admin_user_id" IS NULL
        WHEN "action"::text IN ('STAFF_CREATED', 'STAFF_ROLES_CHANGED', 'STAFF_DISABLED', 'STAFF_ENABLED', 'STAFF_PASSWORD_RESET', 'OWNER_GRANTED', 'OWNER_REVOKED', 'OWNER_PASSWORD_RECOVERED')
            THEN "target_admin_user_id" IS NOT NULL AND "invitation_id" IS NULL AND "import_batch_id" IS NULL AND "deleted_count" IS NULL AND "message_template_id" IS NULL AND "message_template_name" IS NULL
        ELSE "invitation_id" IS NOT NULL AND "import_batch_id" IS NULL AND "deleted_count" IS NULL AND "message_template_id" IS NULL AND "message_template_name" IS NULL AND "target_admin_user_id" IS NULL
    END
);

-- Role snapshots exist only where access changed, and always describe a valid set.
ALTER TABLE "admin_activity_events" ADD CONSTRAINT "admin_activity_events_access_roles" CHECK (
    CASE
        WHEN "action"::text = 'STAFF_CREATED'
            THEN cardinality("previous_roles") = 0 AND "admin_roles_valid"("new_roles")
        WHEN "action"::text IN ('STAFF_ROLES_CHANGED', 'OWNER_GRANTED', 'OWNER_REVOKED')
            THEN "admin_roles_valid"("previous_roles") AND "admin_roles_valid"("new_roles")
        ELSE cardinality("previous_roles") = 0 AND cardinality("new_roles") = 0
    END
);
