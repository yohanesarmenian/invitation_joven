-- Raise the uploaded MP3 limit from 5 MiB to 10 MiB. Existing rows already satisfy the wider check.
ALTER TABLE "invitation_music"
    DROP CONSTRAINT "invitation_music_upload",
    ADD CONSTRAINT "invitation_music_upload" CHECK (
        ("uploaded_id" IS NULL AND "uploaded_bytes" IS NULL) OR
        ("uploaded_id" IS NOT NULL AND "uploaded_bytes" IS NOT NULL AND
            octet_length("uploaded_bytes") BETWEEN 1 AND 10485760)
    );
