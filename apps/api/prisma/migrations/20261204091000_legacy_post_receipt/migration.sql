-- Set once when a private legacy message is first edited into a wish.
ALTER TABLE "guest_messages" ADD COLUMN "legacy_post_hash" TEXT;
