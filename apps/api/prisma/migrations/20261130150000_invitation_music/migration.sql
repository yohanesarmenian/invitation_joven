CREATE TABLE "invitation_music" (
    "id" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "volume" INTEGER NOT NULL DEFAULT 20,
    "track" TEXT NOT NULL DEFAULT 'default',
    "uploaded_id" UUID,
    "uploaded_bytes" BYTEA,
    CONSTRAINT "invitation_music_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "invitation_music_singleton" CHECK ("id" = 1),
    CONSTRAINT "invitation_music_volume" CHECK ("volume" BETWEEN 0 AND 100),
    CONSTRAINT "invitation_music_track" CHECK (
        "track" = 'default' OR ("track" = 'uploaded' AND "uploaded_id" IS NOT NULL)
    ),
    CONSTRAINT "invitation_music_upload" CHECK (
        ("uploaded_id" IS NULL AND "uploaded_bytes" IS NULL) OR
        ("uploaded_id" IS NOT NULL AND "uploaded_bytes" IS NOT NULL AND
            octet_length("uploaded_bytes") BETWEEN 1 AND 5242880)
    )
);

INSERT INTO "invitation_music" ("id") VALUES (1);
