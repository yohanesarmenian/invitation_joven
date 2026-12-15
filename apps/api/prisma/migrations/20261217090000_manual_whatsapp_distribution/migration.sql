-- Manual WhatsApp distribution: per-invitation recipient number and a sender work queue.
-- Additive only, so a rolled-back image keeps working: it never reads the new column, table, or enum values.

ALTER TYPE "admin_activity_action" ADD VALUE 'DISTRIBUTION_ASSIGNED';
ALTER TYPE "admin_activity_action" ADD VALUE 'DISTRIBUTION_MARKED_SENT';
ALTER TYPE "admin_activity_action" ADD VALUE 'DISTRIBUTION_SKIPPED';
ALTER TYPE "admin_activity_action" ADD VALUE 'DISTRIBUTION_RESET';

-- E.164 digits without "+": country code first, 8 to 15 digits in total.
ALTER TABLE "invitations"
    ADD COLUMN "recipient_phone" TEXT,
    ADD CONSTRAINT "invitations_recipient_phone_format"
        CHECK ("recipient_phone" ~ '^[1-9][0-9]{7,14}$');

CREATE TYPE "distribution_status" AS ENUM ('PENDING', 'SENT', 'SKIPPED');

CREATE TABLE "invitation_distributions" (
    "invitation_id" UUID NOT NULL,
    "assignee_admin_user_id" UUID,
    "status" "distribution_status" NOT NULL DEFAULT 'PENDING',
    "version" INTEGER NOT NULL DEFAULT 0,
    "sent_at" TIMESTAMPTZ(6),
    "sent_by_admin_user_id" UUID,
    "sent_link_version" INTEGER,
    "opened_at" TIMESTAMPTZ(6),
    "opened_by_admin_user_id" UUID,
    "last_operation_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "invitation_distributions_pkey" PRIMARY KEY ("invitation_id"),
    CONSTRAINT "invitation_distributions_version_valid" CHECK ("version" >= 0),
    -- A SENT row always says when, by whom, and which link; no other status carries them.
    CONSTRAINT "invitation_distributions_sent_complete" CHECK (
        ("status" = 'SENT') = (
            "sent_at" IS NOT NULL
            AND "sent_by_admin_user_id" IS NOT NULL
            AND "sent_link_version" IS NOT NULL
        )
    ),
    CONSTRAINT "invitation_distributions_opened_complete" CHECK (
        ("opened_at" IS NULL) = ("opened_by_admin_user_id" IS NULL)
    )
);

CREATE INDEX "invitation_distributions_assignee_admin_user_id_status_idx"
    ON "invitation_distributions"("assignee_admin_user_id", "status");

ALTER TABLE "invitation_distributions" ADD CONSTRAINT "invitation_distributions_invitation_id_fkey"
    FOREIGN KEY ("invitation_id") REFERENCES "invitations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- RESTRICT: an account that sent or holds invitations is disabled, never deleted.
ALTER TABLE "invitation_distributions" ADD CONSTRAINT "invitation_distributions_assignee_admin_user_id_fkey"
    FOREIGN KEY ("assignee_admin_user_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invitation_distributions" ADD CONSTRAINT "invitation_distributions_sent_by_admin_user_id_fkey"
    FOREIGN KEY ("sent_by_admin_user_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invitation_distributions" ADD CONSTRAINT "invitation_distributions_opened_by_admin_user_id_fkey"
    FOREIGN KEY ("opened_by_admin_user_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
