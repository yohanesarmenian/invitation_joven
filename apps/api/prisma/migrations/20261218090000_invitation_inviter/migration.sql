CREATE TYPE "invitation_inviter" AS ENUM ('FATHER', 'MOTHER', 'COUPLE');

ALTER TABLE "invitations" ADD COLUMN "inviter" "invitation_inviter";
