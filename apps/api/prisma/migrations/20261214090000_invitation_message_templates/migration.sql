ALTER TYPE "admin_activity_action" ADD VALUE 'MESSAGE_TEMPLATE_CREATED';
ALTER TYPE "admin_activity_action" ADD VALUE 'MESSAGE_TEMPLATE_UPDATED';
ALTER TYPE "admin_activity_action" ADD VALUE 'MESSAGE_TEMPLATE_ARCHIVED';
ALTER TYPE "admin_activity_action" ADD VALUE 'MESSAGE_TEMPLATE_RESTORED';

-- Named WhatsApp templates. Archived, never deleted, so a name always identifies one template.
-- name_key is the API's NFKC, lower-cased, whitespace-collapsed name.
CREATE TABLE "message_templates" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_key" TEXT NOT NULL,
    "side" "invitation_side",
    "body" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "message_templates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "message_templates_name_length" CHECK (char_length("name") BETWEEN 1 AND 80),
    CONSTRAINT "message_templates_body_length" CHECK (char_length("body") BETWEEN 1 AND 4000)
);

CREATE UNIQUE INDEX "message_templates_name_key_key" ON "message_templates"("name_key");

-- At most one default per side.
CREATE TABLE "message_template_side_defaults" (
    "side" "invitation_side" NOT NULL,
    "message_template_id" UUID NOT NULL,
    CONSTRAINT "message_template_side_defaults_pkey" PRIMARY KEY ("side"),
    CONSTRAINT "message_template_side_defaults_message_template_id_fkey" FOREIGN KEY ("message_template_id") REFERENCES "message_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- Nullable without a default: existing invitations keep the general template.
ALTER TABLE "invitations" ADD COLUMN "message_template_id" UUID;
CREATE INDEX "invitations_message_template_id_idx" ON "invitations"("message_template_id");
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_message_template_id_fkey" FOREIGN KEY ("message_template_id") REFERENCES "message_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "admin_activity_events" ADD COLUMN "message_template_id" UUID;
ALTER TABLE "admin_activity_events" ADD CONSTRAINT "admin_activity_events_message_template_id_fkey" FOREIGN KEY ("message_template_id") REFERENCES "message_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Compared as text: a new enum value cannot be referenced in the transaction that adds it.
-- Keeps every rule of 20261213090000_admin_bulk_delete and adds the template target.
ALTER TABLE "admin_activity_events" DROP CONSTRAINT "admin_activity_events_target";
ALTER TABLE "admin_activity_events" ADD CONSTRAINT "admin_activity_events_target" CHECK (
    CASE
        WHEN "action"::text = 'IMPORT_COMMITTED'
            THEN "import_batch_id" IS NOT NULL AND "invitation_id" IS NULL AND "deleted_count" IS NULL AND "message_template_id" IS NULL
        WHEN "action"::text = 'GUEST_MESSAGES_DELETED'
            THEN "deleted_count" IS NOT NULL AND "deleted_count" > 0 AND "invitation_id" IS NULL AND "import_batch_id" IS NULL AND "message_template_id" IS NULL
        WHEN "action"::text IN ('MESSAGE_TEMPLATE_CREATED', 'MESSAGE_TEMPLATE_UPDATED', 'MESSAGE_TEMPLATE_ARCHIVED', 'MESSAGE_TEMPLATE_RESTORED')
            THEN "message_template_id" IS NOT NULL AND "invitation_id" IS NULL AND "import_batch_id" IS NULL AND "deleted_count" IS NULL
        ELSE "invitation_id" IS NOT NULL AND "import_batch_id" IS NULL AND "deleted_count" IS NULL AND "message_template_id" IS NULL
    END
);
