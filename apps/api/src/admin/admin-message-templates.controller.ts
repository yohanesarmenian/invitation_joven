import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Req,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { AdminRoles } from "../auth/admin-roles.decorator.js";
import type { RequestWithAdminContext } from "../common/admin-security.guard.js";
import { ApiErrorEnvelopeDto } from "../common/api-error.dto.js";
import { AdminRole } from "../generated/prisma/client.js";
import { adminActor } from "./admin-activity.js";
import { adminInvitationSides } from "./dto/admin-read.dto.js";
import {
  CreateMessageTemplateRequestDto,
  DeleteMessageTemplateRequestDto,
  MessageTemplateItemDto,
  MessageTemplateLibraryDto,
  MessageTemplateSideDefaultsDto,
  SetMessageTemplateSideDefaultRequestDto,
  UpdateMessageTemplateRequestDto,
  UpdateMessageTemplateResponseDto,
} from "./dto/message-templates.dto.js";
import { MessageTemplateService } from "./message-templates.js";

@ApiTags("Invitation message template")
@AdminRoles(AdminRole.OWNER)
@ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
@ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
@Controller("api/admin/message-templates")
export class AdminMessageTemplatesController {
  constructor(
    @Inject(MessageTemplateService)
    private readonly templates: MessageTemplateService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "List named message templates and side defaults" })
  @ApiOkResponse({ type: MessageTemplateLibraryDto })
  list(): Promise<MessageTemplateLibraryDto> {
    return this.templates.list();
  }

  @Post()
  @ApiOperation({ summary: "Create a named message template" })
  @ApiBody({ type: CreateMessageTemplateRequestDto })
  @ApiCreatedResponse({ type: MessageTemplateItemDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  create(
    @Body() body: unknown,
    @Req() request: RequestWithAdminContext,
  ): Promise<MessageTemplateItemDto> {
    return this.templates.create(body, adminActor(request));
  }

  @Patch(":id")
  @HttpCode(200)
  @ApiOperation({ summary: "Edit, archive, or restore a message template" })
  @ApiParam({ name: "id", format: "uuid", type: String })
  @ApiBody({ type: UpdateMessageTemplateRequestDto })
  @ApiOkResponse({ type: UpdateMessageTemplateResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  update(
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() request: RequestWithAdminContext,
  ): Promise<UpdateMessageTemplateResponseDto> {
    return this.templates.update(id, body, adminActor(request));
  }

  @Delete(":id")
  @HttpCode(204)
  @ApiOperation({
    summary:
      "Permanently delete an archived message template no invitation or side default uses",
  })
  @ApiParam({ name: "id", format: "uuid", type: String })
  @ApiBody({ type: DeleteMessageTemplateRequestDto })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  remove(
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() request: RequestWithAdminContext,
  ): Promise<void> {
    return this.templates.remove(id, body, adminActor(request));
  }

  @Put("side-defaults/:side")
  @HttpCode(200)
  @ApiOperation({ summary: "Set or clear the default template of a side" })
  @ApiParam({ enum: adminInvitationSides, name: "side", type: String })
  @ApiBody({ type: SetMessageTemplateSideDefaultRequestDto })
  @ApiOkResponse({ type: MessageTemplateSideDefaultsDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  setSideDefault(
    @Param("side") side: string,
    @Body() body: unknown,
    @Req() request: RequestWithAdminContext,
  ): Promise<MessageTemplateSideDefaultsDto> {
    return this.templates.setSideDefault(side, body, adminActor(request));
  }
}
