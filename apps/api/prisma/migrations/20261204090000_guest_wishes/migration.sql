-- NULL is the original, private consent state. Existing rows retain their identities.
ALTER TABLE "guest_messages"
  ADD COLUMN "name_mode" TEXT,
  ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1,
  ADD CONSTRAINT "guest_messages_name_mode_check" CHECK (
    "name_mode" IN ('INVITATION', 'CUSTOM', 'ANONYMOUS')
  ),
  ADD CONSTRAINT "guest_messages_anonymous_check" CHECK (
    "name_mode" <> 'ANONYMOUS' OR "author_name" IS NULL
  ),
  ADD CONSTRAINT "guest_messages_revision_check" CHECK ("revision" > 0);

-- Existing invitations can have several private rows. Only one can opt in.
CREATE UNIQUE INDEX "guest_messages_one_opt_in" ON "guest_messages" ("invitation_id")
  WHERE "name_mode" IS NOT NULL;

CREATE TABLE "wish_submissions" (
  "message_id" UUID NOT NULL REFERENCES "guest_messages" ("id") ON UPDATE CASCADE ON DELETE CASCADE,
  "submission_id" UUID NOT NULL,
  "request_hash" TEXT NOT NULL,
  PRIMARY KEY ("message_id", "submission_id")
);
