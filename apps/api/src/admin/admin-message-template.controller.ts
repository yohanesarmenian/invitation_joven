import { inviterFilters } from "./inviter.js";
import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Put,
  Query,
  StreamableFile,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiProperty,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { AdminRoles } from "../auth/admin-roles.decorator.js";
import { validationError } from "../auth/auth-errors.js";
import { ApiErrorEnvelopeDto } from "../common/api-error.dto.js";
import { PrismaService } from "../database/prisma.service.js";
import { AdminRole } from "../generated/prisma/client.js";
import { GUEST_WORKBOOK_MIME } from "../imports/guest-import-workbook.js";
import {
  AdminReadService,
  buildMessageExportWhere,
} from "./admin-read.service.js";
import { adminInvitationSideFilters } from "./dto/admin-read.dto.js";
import { MessageExportSummaryDto } from "./dto/message-templates.dto.js";
import {
  buildInvitationMessageWorkbook,
  INVITATION_MESSAGES_FILENAME,
} from "./invitation-message-workbook.js";

export const MAX_MESSAGE_TEMPLATE_LENGTH = 4000;

export const DEFAULT_MESSAGE_TEMPLATE = `Dear [Nama],

Dengan penuh sukacita dan atas kasih serta penyertaan Tuhan, kami ingin mengundang untuk hadir dan turut berbagi kebahagiaan dalam rangkaian acara pernikahan kami:

Angelina Desandra Adventa & Yohanes Armenian Putra
Sabtu, 9 Januari 2027

Informasi lengkap mengenai waktu, tempat, dan detail acara dapat dilihat melalui link berikut:
[LINK UNDANGAN]

Harap konfirmasi kehadiran kalian paling lambat tanggal 25 Desember 2026. dan jangan lupa tunjukkan konfirmasi kehadiran nanti ya! 😊

Terima kasih dan sampai jumpa di hari bahagia kami! 🫶🏽`;

class MessageTemplateDto {
  @ApiProperty({
    type: String,
    minLength: 1,
    maxLength: MAX_MESSAGE_TEMPLATE_LENGTH,
  })
  template!: string;
}

@ApiTags("Invitation message template")
@AdminRoles(AdminRole.OWNER)
@ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
@ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
@Controller("api/admin/message-template")
export class AdminMessageTemplateController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AdminReadService) private readonly reads: AdminReadService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: MessageTemplateDto })
  async read(): Promise<MessageTemplateDto> {
    const stored = await this.prisma.invitationMessageTemplate.findUnique({
      where: { id: 1 },
    });
    return { template: stored?.template ?? DEFAULT_MESSAGE_TEMPLATE };
  }

  @Put()
  @Header("Cache-Control", "no-store")
  @ApiBody({ type: MessageTemplateDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiOkResponse({ type: MessageTemplateDto })
  async save(@Body() body: unknown): Promise<MessageTemplateDto> {
    const template =
      body && typeof body === "object" && Object.keys(body).length === 1
        ? (body as Partial<MessageTemplateDto>).template
        : undefined;
    if (
      typeof template !== "string" ||
      !template.trim() ||
      template.length > MAX_MESSAGE_TEMPLATE_LENGTH ||
      template.includes("\0") // Postgres text rejects NUL; keep it a 400.
    )
      validationError();
    const saved = await this.prisma.invitationMessageTemplate.upsert({
      where: { id: 1 },
      create: { id: 1, template },
      update: { template },
    });
    return { template: saved.template };
  }

  // Public URLs are bearer credentials: OWNER-only like public-url, never cached or logged.
  @Get("export.xlsx")
  @Header("Cache-Control", "no-store")
  @ApiQuery({ enum: inviterFilters, name: "inviter", required: false })
  @ApiQuery({ enum: adminInvitationSideFilters, name: "side", required: false })
  @ApiQuery({
    description: "Message template id, or UNASSIGNED.",
    name: "messageTemplate",
    required: false,
    type: String,
  })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiOkResponse({
    content: {
      [GUEST_WORKBOOK_MIME]: { schema: { type: "string", format: "binary" } },
    },
  })
  async export(
    @Query() query: Record<string, unknown>,
  ): Promise<StreamableFile> {
    const where = buildMessageExportWhere(query);
    const [{ template }, invitations] = await Promise.all([
      this.read(),
      this.reads.listInvitationLinks(where),
    ]);
    return new StreamableFile(
      await buildInvitationMessageWorkbook(template, invitations),
      {
        type: GUEST_WORKBOOK_MIME,
        disposition: `attachment; filename="${INVITATION_MESSAGES_FILENAME}"`,
      },
    );
  }

  @Get("export/summary")
  @Header("Cache-Control", "no-store")
  @ApiQuery({ enum: inviterFilters, name: "inviter", required: false })
  @ApiQuery({ enum: adminInvitationSideFilters, name: "side", required: false })
  @ApiQuery({
    description: "Message template id, or UNASSIGNED.",
    name: "messageTemplate",
    required: false,
    type: String,
  })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiOkResponse({ type: MessageExportSummaryDto })
  async exportSummary(
    @Query() query: Record<string, unknown>,
  ): Promise<MessageExportSummaryDto> {
    return {
      count: await this.reads.countInvitations(buildMessageExportWhere(query)),
    };
  }
}
