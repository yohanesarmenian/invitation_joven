-- No row means the API serves its built-in default template.
CREATE TABLE "invitation_message_template" (
    "id" INTEGER NOT NULL,
    "template" TEXT NOT NULL,
    CONSTRAINT "invitation_message_template_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "invitation_message_template_singleton" CHECK ("id" = 1),
    CONSTRAINT "invitation_message_template_length" CHECK (
        char_length("template") BETWEEN 1 AND 4000
    )
);
