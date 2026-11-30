import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module.js";
import { SecurityModule } from "../security/security.module.js";
import {
  AdminInvitationMusicController,
  PublicInvitationMusicController,
} from "./invitation-music.controller.js";
import { InvitationMusicService } from "./invitation-music.service.js";

@Module({
  imports: [DatabaseModule, SecurityModule],
  controllers: [
    AdminInvitationMusicController,
    PublicInvitationMusicController,
  ],
  providers: [InvitationMusicService],
})
export class InvitationMusicModule {}
