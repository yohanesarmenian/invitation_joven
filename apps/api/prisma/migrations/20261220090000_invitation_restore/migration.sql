-- OWNER decision 2026-12-18: archive is reversible. Restoring an invitation records INVITATION_RESTORED.
-- Additive only: the admin_activity_events_target CHECK already accepts it as an invitation-scoped action.
ALTER TYPE "admin_activity_action" ADD VALUE 'INVITATION_RESTORED';
