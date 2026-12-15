import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { AdminRoles } from "../auth/admin-roles.decorator.js";
import { forbidden } from "../auth/auth-errors.js";
import type { RequestWithAdminContext } from "../common/admin-security.guard.js";
import { ApiErrorEnvelopeDto } from "../common/api-error.dto.js";
import { AdminRole } from "../generated/prisma/client.js";
import { adminActor } from "./admin-activity.js";
import {
  DistributionAssignRequestDto,
  DistributionAssignResponseDto,
  DistributionListQueryDto,
  DistributionListResponseDto,
  DistributionPreparedDto,
  DistributionQueueResponseDto,
  DistributionSendersResponseDto,
  DistributionStateDto,
  DistributionStatusRequestDto,
  DistributionSummaryResponseDto,
} from "./dto/distribution.dto.js";
import {
  distributionScope,
  type DistributionScope,
  DistributionService,
} from "./distribution.service.js";

function scopeOf(request: RequestWithAdminContext): DistributionScope {
  const scope = request.admin && distributionScope(request.admin.user);
  // The route roles already admit only OWNER and INVITATION_SENDER.
  if (!scope) forbidden();
  return scope;
}

@ApiTags("Admin distribution")
@AdminRoles(AdminRole.OWNER)
@ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
@ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
@Controller("api/admin/distribution")
export class DistributionController {
  constructor(
    @Inject(DistributionService)
    private readonly distribution: DistributionService,
  ) {}

  @Get()
  @ApiOperation({
    summary: "List active invitations with their WhatsApp sending state",
  })
  @ApiQuery({ type: DistributionListQueryDto })
  @ApiOkResponse({ type: DistributionListResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  list(
    @Query() query: DistributionListQueryDto,
    @Req() request: RequestWithAdminContext,
  ): Promise<DistributionListResponseDto> {
    return this.distribution.list(
      query as Record<string, unknown>,
      adminActor(request).id,
    );
  }

  @Get("summary")
  @ApiOperation({ summary: "Sending progress totals and per-sender counts" })
  @ApiOkResponse({ type: DistributionSummaryResponseDto })
  summary(): Promise<DistributionSummaryResponseDto> {
    return this.distribution.summary();
  }

  @Get("senders")
  @ApiOperation({
    summary: "Active accounts that can be assigned invitations to send",
  })
  @ApiOkResponse({ type: DistributionSendersResponseDto })
  senders(): Promise<DistributionSendersResponseDto> {
    return this.distribution.senders();
  }

  @Post("assign")
  @HttpCode(200)
  @ApiOperation({
    summary: "Assign or unassign up to 100 invitations, all or nothing",
  })
  @ApiBody({ type: DistributionAssignRequestDto })
  @ApiOkResponse({ type: DistributionAssignResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({
    description:
      "DISTRIBUTION_CHANGED with details.invitationIds when any row is missing, archived, or stale; CONFLICT when a row is busy.",
    type: ApiErrorEnvelopeDto,
  })
  assign(
    @Body() body: unknown,
    @Req() request: RequestWithAdminContext,
  ): Promise<DistributionAssignResponseDto> {
    return this.distribution.assign(body, adminActor(request));
  }

  @Get("queue")
  @AdminRoles(AdminRole.OWNER, AdminRole.INVITATION_SENDER)
  @ApiOperation({ summary: "The caller's own sending queue" })
  @ApiOkResponse({ type: DistributionQueueResponseDto })
  queue(
    @Req() request: RequestWithAdminContext,
  ): Promise<DistributionQueueResponseDto> {
    return this.distribution.queue(adminActor(request).id);
  }

  @Get(":invitationId/prepared")
  @AdminRoles(AdminRole.OWNER, AdminRole.INVITATION_SENDER)
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary:
      "The personal message, link, and number to send; never cache or log it",
  })
  @ApiOkResponse({ type: DistributionPreparedDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  prepared(
    @Param("invitationId") invitationId: string,
    @Req() request: RequestWithAdminContext,
  ): Promise<DistributionPreparedDto> {
    return this.distribution.prepared(invitationId, scopeOf(request));
  }

  @Post(":invitationId/opened")
  @HttpCode(204)
  @AdminRoles(AdminRole.OWNER, AdminRole.INVITATION_SENDER)
  @ApiOperation({
    summary: "Mark that WhatsApp was opened; status and version stay unchanged",
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  async opened(
    @Param("invitationId") invitationId: string,
    @Req() request: RequestWithAdminContext,
  ): Promise<void> {
    await this.distribution.opened(
      invitationId,
      scopeOf(request),
      adminActor(request),
    );
  }

  @Put(":invitationId/status")
  @AdminRoles(AdminRole.OWNER, AdminRole.INVITATION_SENDER)
  @ApiOperation({ summary: "Record SENT, SKIPPED, or back to PENDING" })
  @ApiBody({ type: DistributionStatusRequestDto })
  @ApiOkResponse({ type: DistributionStateDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({
    description:
      "DISTRIBUTION_CHANGED with details {status, version, sentAt, sentByEmail} on a stale expectedVersion; CONFLICT when archived or the transition is not allowed.",
    type: ApiErrorEnvelopeDto,
  })
  setStatus(
    @Param("invitationId") invitationId: string,
    @Body() body: unknown,
    @Req() request: RequestWithAdminContext,
  ): Promise<DistributionStateDto> {
    return this.distribution.setStatus(
      invitationId,
      body,
      scopeOf(request),
      adminActor(request),
    );
  }
}
