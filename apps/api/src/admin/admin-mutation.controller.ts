import {
  Body,
  ConflictException,
  Controller,
  Delete,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import { AdminRoles } from "../auth/admin-roles.decorator.js";
import type { RequestWithAdminContext } from "../common/admin-security.guard.js";
import { AdminRole } from "../generated/prisma/client.js";
import { adminActor } from "./admin-activity.js";
import {
  assertManagerInvitationBody,
  usesManagerView,
  managerInvitationDetail,
} from "./invitation-manager-view.js";
import { ApiErrorEnvelopeDto } from "../common/api-error.dto.js";
import { isPublicRsvpDomainError } from "../invitations/public-rsvp.errors.js";
import { AdminMutationService } from "./admin-mutation.service.js";
import {
  AdminGuestMessageItemDto,
  AdminInvitationDetailResponseDto,
  AdminInvitationPublicUrlResponseDto,
  AdminRsvpDetailResponseDto,
} from "./dto/admin-read.dto.js";
import {
  AssignInviterRequestDto,
  AssignSideAndInviterRequestDto,
  AssignSideRequestDto,
  AdminBulkArchiveRequestDto,
  AdminBulkArchiveResponseDto,
  AdminBulkDeleteRequestDto,
  AdminBulkDeleteResponseDto,
  AdminInviteeMutationDto,
  ArchiveAdminInvitationResponseDto,
  CreateAdminInvitationRequestDto,
  CreateAdminInvitationResponseDto,
  OverrideAdminRsvpRequestDto,
  RegenerateInvitationTokenRequestDto,
  ReplaceAdminInvitationEventsRequestDto,
  RsvpWithoutGuestApplyRequestDto,
  RsvpWithoutGuestApplyResponseDto,
  RsvpWithoutGuestEligibleItemDto,
  RsvpWithoutGuestFailedResultDto,
  RsvpWithoutGuestPreviewRequestDto,
  RsvpWithoutGuestPreviewResponseDto,
  RsvpWithoutGuestSavedResultDto,
  RsvpWithoutGuestSkippedItemDto,
  ReplaceAdminInvitationEventsResponseDto,
  UnarchiveAdminInvitationResponseDto,
  UpdateAdminGuestMessageRequestDto,
  UpdateAdminInviteeRequestDto,
  UpdateAdminInvitationRequestDto,
} from "./dto/admin-mutation.dto.js";
import {
  AssignMessageTemplateRequestDto,
  AssignMessageTemplateResponseDto,
} from "./dto/message-templates.dto.js";

@ApiTags("Admin")
@ApiExtraModels(
  RsvpWithoutGuestEligibleItemDto,
  RsvpWithoutGuestSkippedItemDto,
  RsvpWithoutGuestSavedResultDto,
  RsvpWithoutGuestFailedResultDto,
)
@Controller("api/admin/invitations")
export class AdminMutationController {
  constructor(
    @Inject(AdminMutationService)
    private readonly adminMutationService: AdminMutationService,
  ) {}

  @Post()
  @AdminRoles(AdminRole.OWNER, AdminRole.INVITATION_MANAGER)
  @ApiOperation({ summary: "Create admin invitation" })
  @ApiBody({ type: CreateAdminInvitationRequestDto })
  @ApiCreatedResponse({ type: CreateAdminInvitationResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  async createInvitation(
    @Body() body: CreateAdminInvitationRequestDto,
    @Req() request: RequestWithAdminContext,
  ): Promise<CreateAdminInvitationResponseDto> {
    if (usesManagerView(request)) assertManagerInvitationBody(body);
    const created = await this.adminMutationService.createInvitation(
      body,
      adminActor(request),
    );

    return usesManagerView(request)
      ? { ...created, invitation: managerInvitationDetail(created.invitation) }
      : created;
  }

  @Post("side")
  @HttpCode(200)
  @ApiOperation({
    summary: "Assign, replace, or clear the side of invitations",
  })
  @ApiBody({ type: AssignSideRequestDto })
  @ApiOkResponse({ type: AssignMessageTemplateResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  assignSide(
    @Body() body: AssignSideRequestDto,
    @Req() request: RequestWithAdminContext,
  ): Promise<AssignMessageTemplateResponseDto> {
    return this.adminMutationService.assignSide(body, adminActor(request));
  }

  @Post("side-and-inviter")
  @HttpCode(200)
  @ApiOperation({
    summary: "Set or clear both side and inviter in one transaction",
  })
  @ApiBody({ type: AssignSideAndInviterRequestDto })
  @ApiOkResponse({ type: AssignMessageTemplateResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  assignSideAndInviter(
    @Body() body: AssignSideAndInviterRequestDto,
    @Req() request: RequestWithAdminContext,
  ): Promise<AssignMessageTemplateResponseDto> {
    return this.adminMutationService.assignSideAndInviter(
      body,
      adminActor(request),
    );
  }

  @Post("inviter")
  @HttpCode(200)
  @ApiOperation({
    summary: "Assign, replace, or clear the inviter of invitations",
  })
  @ApiBody({ type: AssignInviterRequestDto })
  @ApiOkResponse({ type: AssignMessageTemplateResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  assignInviter(
    @Body() body: AssignInviterRequestDto,
    @Req() request: RequestWithAdminContext,
  ): Promise<AssignMessageTemplateResponseDto> {
    return this.adminMutationService.assignInviter(body, adminActor(request));
  }

  @Post("message-template")
  @HttpCode(200)
  @ApiOperation({
    summary: "Assign, replace, or clear the message template of invitations",
  })
  @ApiBody({ type: AssignMessageTemplateRequestDto })
  @ApiOkResponse({ type: AssignMessageTemplateResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  assignMessageTemplate(
    @Body() body: AssignMessageTemplateRequestDto,
    @Req() request: RequestWithAdminContext,
  ): Promise<AssignMessageTemplateResponseDto> {
    return this.adminMutationService.assignMessageTemplate(
      body,
      adminActor(request),
    );
  }

  @Patch(":invitationId")
  @AdminRoles(AdminRole.OWNER, AdminRole.INVITATION_MANAGER)
  @HttpCode(200)
  @ApiOperation({ summary: "Update admin invitation" })
  @ApiBody({ type: UpdateAdminInvitationRequestDto })
  @ApiOkResponse({ type: AdminInvitationDetailResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  async updateInvitation(
    @Param("invitationId") invitationId: string,
    @Body() body: UpdateAdminInvitationRequestDto,
    @Req() request: RequestWithAdminContext,
  ): Promise<AdminInvitationDetailResponseDto> {
    if (usesManagerView(request)) assertManagerInvitationBody(body);
    const detail = await this.adminMutationService.updateInvitation(
      invitationId,
      body,
      adminActor(request),
    );

    return usesManagerView(request)
      ? { ...detail, invitation: managerInvitationDetail(detail.invitation) }
      : detail;
  }

  @Post("bulk-archive")
  @HttpCode(200)
  @ApiOperation({
    summary: "Archive active invitations, all or nothing",
  })
  @ApiBody({ type: AdminBulkArchiveRequestDto })
  @ApiOkResponse({ type: AdminBulkArchiveResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  async bulkArchiveInvitations(
    @Body() body: AdminBulkArchiveRequestDto,
    @Req() request: RequestWithAdminContext,
  ): Promise<AdminBulkArchiveResponseDto> {
    return this.adminMutationService.bulkArchiveInvitations(
      body,
      adminActor(request),
    );
  }

  @Post("bulk-delete")
  @HttpCode(200)
  @ApiOperation({
    summary:
      "Permanently delete archived invitations and their related history, all or nothing",
  })
  @ApiBody({ type: AdminBulkDeleteRequestDto })
  @ApiOkResponse({ type: AdminBulkDeleteResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  async bulkDeleteInvitations(
    @Body() body: AdminBulkDeleteRequestDto,
    @Req() request: RequestWithAdminContext,
  ): Promise<AdminBulkDeleteResponseDto> {
    return this.adminMutationService.bulkDeleteInvitations(
      body,
      adminActor(request),
    );
  }

  @Post("rsvp-without-guest/preview")
  @HttpCode(200)
  @ApiOperation({
    summary:
      "Check which invitations can be marked Tanpa RSVP and prefill their answer",
  })
  @ApiBody({ type: RsvpWithoutGuestPreviewRequestDto })
  @ApiOkResponse({ type: RsvpWithoutGuestPreviewResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  previewRsvpWithoutGuest(
    @Body() body: RsvpWithoutGuestPreviewRequestDto,
  ): Promise<RsvpWithoutGuestPreviewResponseDto> {
    return this.adminMutationService.previewRsvpWithoutGuest(body);
  }

  @Post("rsvp-without-guest")
  @HttpCode(200)
  @ApiOperation({
    summary:
      "Record attending answers without a guest form, each invitation on its own; never overwrites an answer",
  })
  @ApiBody({ type: RsvpWithoutGuestApplyRequestDto })
  @ApiOkResponse({ type: RsvpWithoutGuestApplyResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  applyRsvpWithoutGuest(
    @Body() body: RsvpWithoutGuestApplyRequestDto,
    @Req() request: RequestWithAdminContext,
  ): Promise<RsvpWithoutGuestApplyResponseDto> {
    return this.adminMutationService.applyRsvpWithoutGuest(
      body,
      adminActor(request).id,
    );
  }

  @Delete(":invitationId")
  @HttpCode(204)
  @ApiOperation({
    summary: "Permanently delete an invitation and its related history",
  })
  @ApiParam({ name: "invitationId", format: "uuid", type: String })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  async deleteInvitation(
    @Param("invitationId") invitationId: string,
    @Req() request: RequestWithAdminContext,
  ): Promise<void> {
    await this.adminMutationService.deleteInvitation(
      invitationId,
      adminActor(request),
    );
  }

  @Post(":invitationId/archive")
  @HttpCode(200)
  @ApiOperation({ summary: "Archive admin invitation" })
  @ApiOkResponse({ type: ArchiveAdminInvitationResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  async archiveInvitation(
    @Param("invitationId") invitationId: string,
    @Body() body: Record<string, never>,
    @Req() request: RequestWithAdminContext,
  ): Promise<ArchiveAdminInvitationResponseDto> {
    return this.adminMutationService.archiveInvitation(
      invitationId,
      body,
      adminActor(request),
    );
  }

  @Post(":invitationId/unarchive")
  @HttpCode(200)
  @ApiOperation({ summary: "Restore an archived admin invitation" })
  @ApiOkResponse({ type: UnarchiveAdminInvitationResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  async unarchiveInvitation(
    @Param("invitationId") invitationId: string,
    @Body() body: Record<string, never>,
    @Req() request: RequestWithAdminContext,
  ): Promise<UnarchiveAdminInvitationResponseDto> {
    return this.adminMutationService.unarchiveInvitation(
      invitationId,
      body,
      adminActor(request),
    );
  }

  @Post(":invitationId/regenerate-token")
  @HttpCode(200)
  @ApiOperation({ summary: "Regenerate admin invitation public URL" })
  @ApiBody({ type: RegenerateInvitationTokenRequestDto })
  @ApiOkResponse({ type: AdminInvitationPublicUrlResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  async regenerateInvitationToken(
    @Param("invitationId") invitationId: string,
    @Body() body: RegenerateInvitationTokenRequestDto,
    @Req() request: RequestWithAdminContext,
  ): Promise<AdminInvitationPublicUrlResponseDto> {
    return this.adminMutationService.regenerateInvitationToken(
      invitationId,
      body,
      adminActor(request),
    );
  }

  @Put(":invitationId/events")
  @HttpCode(200)
  @ApiOperation({ summary: "Replace admin invitation eligibility" })
  @ApiBody({ type: ReplaceAdminInvitationEventsRequestDto })
  @ApiOkResponse({ type: ReplaceAdminInvitationEventsResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  async replaceInvitationEvents(
    @Param("invitationId") invitationId: string,
    @Body() body: ReplaceAdminInvitationEventsRequestDto,
    @Req() request: RequestWithAdminContext,
  ): Promise<ReplaceAdminInvitationEventsResponseDto> {
    return this.adminMutationService.replaceInvitationEvents(
      invitationId,
      body,
      adminActor(request),
    );
  }

  @Put(":invitationId/rsvp")
  @HttpCode(200)
  @ApiOperation({ summary: "Override admin RSVP" })
  @ApiBody({ type: OverrideAdminRsvpRequestDto })
  @ApiOkResponse({ type: AdminRsvpDetailResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnprocessableEntityResponse({ type: ApiErrorEnvelopeDto })
  async overrideRsvp(
    @Param("invitationId") invitationId: string,
    @Body() body: OverrideAdminRsvpRequestDto,
    @Req() request: RequestWithAdminContext,
  ): Promise<AdminRsvpDetailResponseDto> {
    const adminUserId = request.admin?.user.id;

    if (adminUserId === undefined) {
      throw new Error("Admin context missing after security guard.");
    }

    try {
      return await this.adminMutationService.overrideRsvp(
        invitationId,
        body,
        adminUserId,
      );
    } catch (error) {
      if (isPublicRsvpDomainError(error)) {
        const response = {
          code: error.code,
          details: error.details,
          message: error.message,
        };

        if (error.httpStatus === 409) {
          throw new ConflictException(response);
        }

        throw new UnprocessableEntityException(response);
      }

      throw error;
    }
  }
}

@ApiTags("Admin")
@Controller("api/admin/invitees")
export class AdminInviteeMutationController {
  constructor(
    @Inject(AdminMutationService)
    private readonly adminMutationService: AdminMutationService,
  ) {}

  @Patch(":inviteeId")
  @HttpCode(200)
  @ApiOperation({ summary: "Update admin invitee" })
  @ApiBody({ type: UpdateAdminInviteeRequestDto })
  @ApiOkResponse({ type: AdminInviteeMutationDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  async updateInvitee(
    @Param("inviteeId") inviteeId: string,
    @Body() body: UpdateAdminInviteeRequestDto,
    @Req() request: RequestWithAdminContext,
  ): Promise<AdminInviteeMutationDto> {
    return this.adminMutationService.updateInvitee(
      inviteeId,
      body,
      adminActor(request),
    );
  }
}

@ApiTags("Admin")
@Controller("api/admin/messages")
export class AdminMessageMutationController {
  constructor(
    @Inject(AdminMutationService)
    private readonly adminMutationService: AdminMutationService,
  ) {}

  @Patch(":messageId")
  @HttpCode(200)
  @ApiOperation({ summary: "Moderate admin guest message" })
  @ApiBody({ type: UpdateAdminGuestMessageRequestDto })
  @ApiOkResponse({ type: AdminGuestMessageItemDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  async updateGuestMessageVisibility(
    @Param("messageId") messageId: string,
    @Body() body: UpdateAdminGuestMessageRequestDto,
  ): Promise<AdminGuestMessageItemDto> {
    return this.adminMutationService.updateGuestMessageVisibility(
      messageId,
      body,
    );
  }

  @Post("bulk-delete")
  @HttpCode(200)
  @ApiOperation({
    summary:
      "Permanently delete guest messages, visible or hidden, all or nothing",
  })
  @ApiBody({ type: AdminBulkDeleteRequestDto })
  @ApiOkResponse({ type: AdminBulkDeleteResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  async bulkDeleteGuestMessages(
    @Body() body: AdminBulkDeleteRequestDto,
    @Req() request: RequestWithAdminContext,
  ): Promise<AdminBulkDeleteResponseDto> {
    return this.adminMutationService.bulkDeleteGuestMessages(
      body,
      adminActor(request),
    );
  }

  @Delete(":messageId")
  @HttpCode(204)
  @ApiOperation({ summary: "Permanently delete admin guest message" })
  @ApiParam({ name: "messageId", format: "uuid", type: String })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  async deleteGuestMessage(
    @Param("messageId") messageId: string,
  ): Promise<void> {
    await this.adminMutationService.deleteGuestMessage(messageId);
  }
}
