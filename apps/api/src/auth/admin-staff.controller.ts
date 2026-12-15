import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import { clientAddress } from "../common/client-address.js";
import type { RequestWithAdminContext } from "../common/admin-security.guard.js";
import { ApiErrorEnvelopeDto } from "../common/api-error.dto.js";
import { AdminStaffService } from "./admin-staff.service.js";
import {
  AdminStaffDto,
  AdminStaffListResponseDto,
  AdminStaffProvisionResponseDto,
  CreateAdminStaffRequestDto,
  ResetAdminStaffPasswordRequestDto,
  UpdateAdminStaffRequestDto,
  UpdateAdminStaffRolesRequestDto,
  mapCreateAdminStaffRequest,
  mapResetAdminStaffPasswordRequest,
  mapUpdateAdminStaffRequest,
  mapUpdateAdminStaffRolesRequest,
} from "./dto/admin-staff.dto.js";

type StaffRequest = RequestWithAdminContext & { ip?: string };

function actorOf(request: StaffRequest) {
  const user = request.admin?.user;
  if (user === undefined) {
    throw new Error("Admin context missing after security guard.");
  }
  return user;
}

const clientOf = (request: StaffRequest) =>
  clientAddress(request.headers ?? {}, request.ip);

@ApiTags("Admin Staff")
@Controller("api/admin/staff")
export class AdminStaffController {
  constructor(
    @Inject(AdminStaffService)
    private readonly staffService: AdminStaffService,
  ) {}

  @Get()
  @ApiOperation({
    summary: "List every admin account, the primary owner first",
  })
  @ApiQuery({ name: "page", required: false, type: Number })
  @ApiQuery({ name: "pageSize", required: false, type: Number })
  @ApiQuery({
    enum: ["ACTIVE", "DISABLED"],
    name: "status",
    required: false,
  })
  @ApiQuery({
    enum: [
      "OWNER",
      "INVITATION_MANAGER",
      "INVITATION_SENDER",
      "GUEST_MANAGER",
      "CHECKIN_STAFF",
    ],
    name: "role",
    required: false,
  })
  @ApiOkResponse({ type: AdminStaffListResponseDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  async listStaff(
    @Query() query: Record<string, unknown>,
  ): Promise<AdminStaffListResponseDto> {
    return this.staffService.listStaff(query);
  }

  @Post()
  @ApiOperation({ summary: "Provision a staff account" })
  @ApiBody({ type: CreateAdminStaffRequestDto })
  @ApiCreatedResponse({ type: AdminStaffProvisionResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  async createStaff(
    @Req() request: StaffRequest,
    @Body() body: unknown,
  ): Promise<AdminStaffProvisionResponseDto> {
    return this.staffService.createStaff(
      actorOf(request),
      mapCreateAdminStaffRequest(body),
    );
  }

  @Patch(":staffId")
  @ApiParam({ name: "staffId", format: "uuid", type: String })
  @ApiOperation({
    summary: "Activate or deactivate an account",
    description:
      "Owner accounts: primary owner only, with confirmationPassword. Deactivation ends the account's sessions.",
  })
  @ApiBody({ type: UpdateAdminStaffRequestDto })
  @ApiOkResponse({ type: AdminStaffDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({
    description: "STAFF_STALE: reload and retry.",
    type: ApiErrorEnvelopeDto,
  })
  @ApiUnprocessableEntityResponse({
    description: "REAUTH_FAILED",
    type: ApiErrorEnvelopeDto,
  })
  @ApiTooManyRequestsResponse({ type: ApiErrorEnvelopeDto })
  async updateStaffStatus(
    @Req() request: StaffRequest,
    @Param("staffId") staffId: string,
    @Body() body: unknown,
  ): Promise<AdminStaffDto> {
    return this.staffService.updateStaffStatus(
      actorOf(request),
      staffId,
      mapUpdateAdminStaffRequest(body),
      clientOf(request),
    );
  }

  @Put(":staffId/roles")
  @ApiParam({ name: "staffId", format: "uuid", type: String })
  @ApiOperation({
    summary: "Replace an account's roles",
    description:
      "Granting or revoking OWNER: primary owner only, with confirmationPassword. Revoking OWNER ends the account's sessions; other role edits do not.",
  })
  @ApiBody({ type: UpdateAdminStaffRolesRequestDto })
  @ApiOkResponse({ type: AdminStaffDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({
    description: "STAFF_STALE, or the account cannot become an owner yet.",
    type: ApiErrorEnvelopeDto,
  })
  @ApiUnprocessableEntityResponse({
    description: "REAUTH_FAILED",
    type: ApiErrorEnvelopeDto,
  })
  @ApiTooManyRequestsResponse({ type: ApiErrorEnvelopeDto })
  async updateStaffRoles(
    @Req() request: StaffRequest,
    @Param("staffId") staffId: string,
    @Body() body: unknown,
  ): Promise<AdminStaffDto> {
    return this.staffService.updateStaffRoles(
      actorOf(request),
      staffId,
      mapUpdateAdminStaffRolesRequest(body),
      clientOf(request),
    );
  }

  @Post(":staffId/reset-password")
  @ApiParam({ name: "staffId", format: "uuid", type: String })
  @HttpCode(200)
  @ApiOperation({
    summary: "Reset an account password",
    description:
      "Owner accounts: primary owner only, with confirmationPassword. Ends the account's sessions.",
  })
  @ApiBody({ type: ResetAdminStaffPasswordRequestDto })
  @ApiOkResponse({ type: AdminStaffProvisionResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({
    description: "STAFF_STALE: reload and retry.",
    type: ApiErrorEnvelopeDto,
  })
  @ApiUnprocessableEntityResponse({
    description: "REAUTH_FAILED",
    type: ApiErrorEnvelopeDto,
  })
  @ApiTooManyRequestsResponse({ type: ApiErrorEnvelopeDto })
  async resetStaffPassword(
    @Req() request: StaffRequest,
    @Param("staffId") staffId: string,
    @Body() body: unknown,
  ): Promise<AdminStaffProvisionResponseDto> {
    return this.staffService.resetStaffPassword(
      actorOf(request),
      staffId,
      mapResetAdminStaffPasswordRequest(body),
      clientOf(request),
    );
  }
}
