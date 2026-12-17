import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { AdminRoles } from "../auth/admin-roles.decorator.js";
import type { RequestWithAdminContext } from "../common/admin-security.guard.js";
import { ApiErrorEnvelopeDto } from "../common/api-error.dto.js";
import { AdminRole } from "../generated/prisma/client.js";
import { adminActor } from "./admin-activity.js";
import {
  InvitationReminderConfirmRequestDto,
  InvitationReminderDto,
  InvitationReminderPreparedDto,
} from "./dto/invitation-reminder.dto.js";
import { InvitationReminderService } from "./invitation-reminder.service.js";

const INELIGIBLE =
  "The invitation is archived, already answered, or past its initial RSVP deadline.";

@ApiTags("Admin invitation reminders")
@AdminRoles(AdminRole.OWNER)
@ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
@ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
@ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
@Controller("api/admin/invitations")
export class InvitationReminderController {
  constructor(
    @Inject(InvitationReminderService)
    private readonly reminders: InvitationReminderService,
  ) {}

  @Get(":invitationId/reminders")
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary:
      "The RSVP reminder message, link, number, and history; never cache or log it",
  })
  @ApiOkResponse({ type: InvitationReminderPreparedDto })
  @ApiConflictResponse({ description: INELIGIBLE, type: ApiErrorEnvelopeDto })
  prepared(
    @Param("invitationId") invitationId: string,
  ): Promise<InvitationReminderPreparedDto> {
    return this.reminders.prepared(invitationId);
  }

  @Post(":invitationId/reminders")
  @HttpCode(200)
  @ApiOperation({
    summary:
      "Record that the owner sent a reminder; a repeated operationId returns the first record",
  })
  @ApiBody({ type: InvitationReminderConfirmRequestDto })
  @ApiOkResponse({ type: InvitationReminderDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({
    description: `${INELIGIBLE} Also when the operationId belongs to another invitation or admin.`,
    type: ApiErrorEnvelopeDto,
  })
  confirm(
    @Param("invitationId") invitationId: string,
    @Body() body: unknown,
    @Req() request: RequestWithAdminContext,
  ): Promise<InvitationReminderDto> {
    return this.reminders.confirm(invitationId, body, adminActor(request));
  }
}
