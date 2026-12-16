import { Controller, Get, Inject, Param, Query, Req } from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { AdminRoles } from "../auth/admin-roles.decorator.js";
import type { RequestWithAdminContext } from "../common/admin-security.guard.js";
import { ApiErrorEnvelopeDto } from "../common/api-error.dto.js";
import { AdminRole } from "../generated/prisma/client.js";
import {
  assertManagerInvitationQuery,
  usesManagerView,
  managerInvitationDetail,
  managerInvitationList,
} from "./invitation-manager-view.js";
import { AdminReadService } from "./admin-read.service.js";
import {
  adminEligibilityFilters,
  adminOpeningFilters,
  AdminDashboardResponseDto,
  AdminEventsResponseDto,
  AdminGuestMessageListQueryDto,
  AdminGuestMessageListResponseDto,
  AdminInvitationDetailResponseDto,
  AdminInvitationListQueryDto,
  AdminInvitationListResponseDto,
  AdminInvitationPublicUrlResponseDto,
  AdminRsvpDetailResponseDto,
  AdminRsvpListQueryDto,
  AdminRsvpListResponseDto,
} from "./dto/admin-read.dto.js";

@ApiTags("Admin")
@Controller("api/admin")
export class AdminReadController {
  constructor(
    @Inject(AdminReadService)
    private readonly adminReadService: AdminReadService,
  ) {}

  @Get("dashboard")
  @ApiOperation({ summary: "Get admin dashboard metrics" })
  @ApiOkResponse({ type: AdminDashboardResponseDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  async getDashboard(): Promise<AdminDashboardResponseDto> {
    return this.adminReadService.getDashboard();
  }

  @Get("events")
  @AdminRoles(AdminRole.OWNER, AdminRole.INVITATION_MANAGER)
  @ApiOperation({ summary: "List admin event catalog" })
  @ApiOkResponse({ type: AdminEventsResponseDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  async getEvents(): Promise<AdminEventsResponseDto> {
    return this.adminReadService.getEvents();
  }

  @Get("messages")
  @ApiOperation({ summary: "List admin guest messages" })
  @ApiOkResponse({ type: AdminGuestMessageListResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  async listGuestMessages(
    @Query() query: AdminGuestMessageListQueryDto,
  ): Promise<AdminGuestMessageListResponseDto> {
    return this.adminReadService.listGuestMessages(
      query as Record<string, unknown>,
    );
  }

  @Get("rsvps")
  @ApiOperation({ summary: "List admin RSVPs" })
  @ApiOkResponse({ type: AdminRsvpListResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  async listRsvps(
    @Query() query: AdminRsvpListQueryDto,
  ): Promise<AdminRsvpListResponseDto> {
    return this.adminReadService.listRsvps(query as Record<string, unknown>);
  }

  @Get("rsvps/:rsvpId")
  @ApiOperation({ summary: "Get admin RSVP detail" })
  @ApiOkResponse({ type: AdminRsvpDetailResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  async getRsvpDetail(
    @Param("rsvpId") rsvpId: string,
  ): Promise<AdminRsvpDetailResponseDto> {
    return this.adminReadService.getRsvpDetail(rsvpId);
  }

  @Get("invitations")
  @AdminRoles(AdminRole.OWNER, AdminRole.INVITATION_MANAGER)
  @ApiOperation({
    summary: "List admin invitations and the active invitation overview",
  })
  @ApiQuery({ type: AdminInvitationListQueryDto })
  @ApiQuery({
    name: "eligibility",
    enum: adminEligibilityFilters,
    required: false,
  })
  @ApiQuery({ name: "opening", enum: adminOpeningFilters, required: false })
  @ApiOkResponse({ type: AdminInvitationListResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  async listInvitations(
    @Query() query: AdminInvitationListQueryDto,
    @Req() request: RequestWithAdminContext,
  ): Promise<AdminInvitationListResponseDto> {
    const bag = query as Record<string, unknown>;

    if (!usesManagerView(request)) {
      return this.adminReadService.listInvitations(bag);
    }
    assertManagerInvitationQuery(bag);
    return managerInvitationList(
      await this.adminReadService.listInvitations(bag),
    );
  }

  @Get("invitations/:invitationId")
  @AdminRoles(AdminRole.OWNER, AdminRole.INVITATION_MANAGER)
  @ApiOperation({ summary: "Get admin invitation detail" })
  @ApiOkResponse({ type: AdminInvitationDetailResponseDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  async getInvitationDetail(
    @Param("invitationId") invitationId: string,
    @Req() request: RequestWithAdminContext,
  ): Promise<AdminInvitationDetailResponseDto> {
    const detail = await this.adminReadService.getInvitationDetail(
      invitationId,
      !usesManagerView(request),
    );

    return usesManagerView(request)
      ? { ...detail, invitation: managerInvitationDetail(detail.invitation) }
      : detail;
  }

  @Get("invitations/:invitationId/messages")
  @ApiOperation({ summary: "List admin guest messages for an invitation" })
  @ApiOkResponse({ type: AdminGuestMessageListResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  async listInvitationGuestMessages(
    @Param("invitationId") invitationId: string,
    @Query() query: AdminGuestMessageListQueryDto,
  ): Promise<AdminGuestMessageListResponseDto> {
    return this.adminReadService.listInvitationGuestMessages(
      invitationId,
      query as Record<string, unknown>,
    );
  }

  @Get("invitations/:invitationId/public-url")
  @AdminRoles(AdminRole.OWNER, AdminRole.INVITATION_MANAGER)
  @ApiOperation({ summary: "Get current public invitation URL" })
  @ApiOkResponse({ type: AdminInvitationPublicUrlResponseDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  async getInvitationPublicUrl(
    @Param("invitationId") invitationId: string,
  ): Promise<AdminInvitationPublicUrlResponseDto> {
    return this.adminReadService.getInvitationPublicUrl(invitationId);
  }
}
