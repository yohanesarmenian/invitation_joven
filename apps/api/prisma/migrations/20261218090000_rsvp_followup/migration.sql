-- A public contact is opt-in. Never use the invitation recipient's number as a default.
ALTER TABLE "wedding_rsvp_policy"
    ADD COLUMN "rsvp_contact_phone" TEXT,
    ADD CONSTRAINT "wedding_rsvp_policy_contact_phone_format"
        CHECK ("rsvp_contact_phone" ~ '^[1-9][0-9]{7,14}$');

-- Manual confirmations only. Do not retain message text, tokens or phone numbers.
CREATE TABLE "invitation_reminders" (
    "id" UUID NOT NULL,
    "invitation_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "sent_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "invitation_reminders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "invitation_reminders_invitation_id_fkey"
        FOREIGN KEY ("invitation_id") REFERENCES "invitations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "invitation_reminders_actor_id_fkey"
        FOREIGN KEY ("actor_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "invitation_reminders_invitation_id_sent_at_idx" ON "invitation_reminders"("invitation_id", "sent_at");
CREATE INDEX "invitation_reminders_actor_id_idx" ON "invitation_reminders"("actor_id");
