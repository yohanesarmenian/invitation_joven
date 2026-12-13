ALTER TYPE "admin_activity_action" ADD VALUE 'GUEST_MESSAGES_DELETED';

-- A bulk Ucapan delete records only how many were removed: no message text, names, or IDs.
ALTER TABLE "admin_activity_events" ADD COLUMN "deleted_count" INTEGER;

-- Compared as text: a new enum value cannot be referenced in the transaction that adds it.
ALTER TABLE "admin_activity_events" DROP CONSTRAINT "admin_activity_events_target";
ALTER TABLE "admin_activity_events" ADD CONSTRAINT "admin_activity_events_target" CHECK (
    CASE "action"::text
        WHEN 'IMPORT_COMMITTED' THEN "import_batch_id" IS NOT NULL AND "invitation_id" IS NULL AND "deleted_count" IS NULL
        WHEN 'GUEST_MESSAGES_DELETED' THEN "deleted_count" IS NOT NULL AND "deleted_count" > 0 AND "invitation_id" IS NULL AND "import_batch_id" IS NULL
        ELSE "invitation_id" IS NOT NULL AND "import_batch_id" IS NULL AND "deleted_count" IS NULL
    END
);
