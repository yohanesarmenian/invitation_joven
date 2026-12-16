import { Module } from "@nestjs/common";
import { EventManagementController } from "../events/event-management.controller.js";
import { EventManagementService } from "../events/event-management.service.js";
import { DatabaseModule } from "../database/database.module.js";
import { InvitationsModule } from "../invitations/invitations.module.js";
import { SecurityModule } from "../security/security.module.js";
import {
  AdminInviteeMutationController,
  AdminMessageMutationController,
  AdminMutationController,
} from "./admin-mutation.controller.js";
import { AdminActivityController } from "./admin-activity.controller.js";
import { AdminMessageTemplateController } from "./admin-message-template.controller.js";
import { AdminMessageTemplatesController } from "./admin-message-templates.controller.js";
import { AdminMutationService } from "./admin-mutation.service.js";
import { AdminReadController } from "./admin-read.controller.js";
import { AdminReadService } from "./admin-read.service.js";
import { DistributionController } from "./distribution.controller.js";
import { DistributionService } from "./distribution.service.js";
import { InvitationReminderController } from "./invitation-reminder.controller.js";
import { InvitationReminderService } from "./invitation-reminder.service.js";
import { MessageTemplateService } from "./message-templates.js";
import { PublicInvitationBaseUrlService } from "./public-invitation-base-url.service.js";

@Module({
  controllers: [
    AdminActivityController,
    EventManagementController,
    AdminInviteeMutationController,
    AdminMessageMutationController,
    AdminMessageTemplateController,
    AdminMessageTemplatesController,
    AdminMutationController,
    AdminReadController,
    DistributionController,
    InvitationReminderController,
  ],
  imports: [DatabaseModule, InvitationsModule, SecurityModule],
  providers: [
    EventManagementService,
    AdminMutationService,
    AdminReadService,
    DistributionService,
    InvitationReminderService,
    MessageTemplateService,
    PublicInvitationBaseUrlService,
  ],
  exports: [AdminReadService, PublicInvitationBaseUrlService],
})
export class AdminModule {}
