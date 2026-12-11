ALTER TYPE "admin_role" ADD VALUE 'INVITATION_MANAGER';

CREATE TYPE "admin_activity_action" AS ENUM (
    'INVITATION_CREATED',
    'INVITATION_UPDATED',
    'INVITATION_DELETED',
    'INVITATION_ARCHIVED',
    'INVITATION_LINK_ROTATED',
    'INVITATION_EVENTS_REPLACED',
    'INVITEE_CREATED',
    'INVITEE_UPDATED',
    'INVITEE_DELETED',
    'IMPORT_COMMITTED'
);

-- Successful mutations only. Opaque IDs and field names; never guest data, filenames, or links.
-- invitation_id has no foreign key so the entry outlives a deleted invitation.
CREATE TABLE "admin_activity_events" (
    "id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_admin_user_id" UUID NOT NULL,
    "actor_role" "admin_role" NOT NULL,
    "action" "admin_activity_action" NOT NULL,
    "invitation_id" UUID,
    "import_batch_id" UUID,
    "changed_fields" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    CONSTRAINT "admin_activity_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "admin_activity_events_target" CHECK (
        ("action" = 'IMPORT_COMMITTED' AND "import_batch_id" IS NOT NULL AND "invitation_id" IS NULL)
        OR ("action" <> 'IMPORT_COMMITTED' AND "invitation_id" IS NOT NULL AND "import_batch_id" IS NULL)
    ),
    CONSTRAINT "admin_activity_events_actor_admin_user_id_fkey" FOREIGN KEY ("actor_admin_user_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "admin_activity_events_import_batch_id_fkey" FOREIGN KEY ("import_batch_id") REFERENCES "guest_import_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "admin_activity_events_occurred_at_id_idx" ON "admin_activity_events"("occurred_at" DESC, "id" DESC);
CREATE INDEX "admin_activity_events_actor_admin_user_id_occurred_at_idx" ON "admin_activity_events"("actor_admin_user_id", "occurred_at");
