CREATE TYPE "invitation_side" AS ENUM ('GROOM', 'BRIDE', 'SHARED');

-- Nullable without a default: existing invitations stay "Belum ditentukan".
ALTER TABLE "invitations"
ADD COLUMN "side" "invitation_side";

CREATE INDEX "invitations_side_idx" ON "invitations"("side");
