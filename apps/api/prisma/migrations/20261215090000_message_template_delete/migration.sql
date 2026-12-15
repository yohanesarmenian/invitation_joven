ALTER TYPE "admin_activity_action" ADD VALUE 'MESSAGE_TEMPLATE_DELETED';

-- Activity outlives a permanently deleted template, as invitation_id outlives a deleted invitation:
-- the id stays without a foreign key and the deletion event keeps the final name. No body is stored.
ALTER TABLE "admin_activity_events" DROP CONSTRAINT "admin_activity_events_message_template_id_fkey";
ALTER TABLE "admin_activity_events" ADD COLUMN "message_template_name" TEXT;

-- Compared as text: a new enum value cannot be referenced in the transaction that adds it.
-- Keeps every rule of 20261214090000_invitation_message_templates; only the deletion event carries a name.
ALTER TABLE "admin_activity_events" DROP CONSTRAINT "admin_activity_events_target";
ALTER TABLE "admin_activity_events" ADD CONSTRAINT "admin_activity_events_target" CHECK (
    CASE
        WHEN "action"::text = 'IMPORT_COMMITTED'
            THEN "import_batch_id" IS NOT NULL AND "invitation_id" IS NULL AND "deleted_count" IS NULL AND "message_template_id" IS NULL AND "message_template_name" IS NULL
        WHEN "action"::text = 'GUEST_MESSAGES_DELETED'
            THEN "deleted_count" IS NOT NULL AND "deleted_count" > 0 AND "invitation_id" IS NULL AND "import_batch_id" IS NULL AND "message_template_id" IS NULL AND "message_template_name" IS NULL
        WHEN "action"::text = 'MESSAGE_TEMPLATE_DELETED'
            THEN "message_template_id" IS NOT NULL AND "message_template_name" IS NOT NULL AND "invitation_id" IS NULL AND "import_batch_id" IS NULL AND "deleted_count" IS NULL
        WHEN "action"::text IN ('MESSAGE_TEMPLATE_CREATED', 'MESSAGE_TEMPLATE_UPDATED', 'MESSAGE_TEMPLATE_ARCHIVED', 'MESSAGE_TEMPLATE_RESTORED')
            THEN "message_template_id" IS NOT NULL AND "message_template_name" IS NULL AND "invitation_id" IS NULL AND "import_batch_id" IS NULL AND "deleted_count" IS NULL
        ELSE "invitation_id" IS NOT NULL AND "import_batch_id" IS NULL AND "deleted_count" IS NULL AND "message_template_id" IS NULL AND "message_template_name" IS NULL
    END
);
