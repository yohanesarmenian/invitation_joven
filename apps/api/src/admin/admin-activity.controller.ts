import { Controller, Get, Inject, Query } from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { AdminRoles } from "../auth/admin-roles.decorator.js";
import { validationError } from "../auth/auth-errors.js";
import {
  buildAdminPageMetadata,
  parseAdminPagination,
} from "../common/admin-query.js";
import { ApiErrorEnvelopeDto } from "../common/api-error.dto.js";
import { PrismaService } from "../database/prisma.service.js";
import { AdminActivityAction, AdminRole } from "../generated/prisma/client.js";
import { AdminPageMetadataDto } from "./dto/admin-read.dto.js";

const QUERY_FIELDS = new Set(["page", "pageSize"]);

class AdminActivityActorDto {
  @ApiProperty({ format: "uuid", type: String })
  id!: string;

  @ApiProperty({ type: String })
  email!: string;

  @ApiProperty({ enum: AdminRole, type: String })
  role!: AdminRole;
}

class AdminActivityImportBatchDto {
  @ApiProperty({ format: "uuid", type: String })
  id!: string;

  @ApiProperty({ minimum: 0, type: Number })
  rowCount!: number;

  @ApiProperty({ minimum: 0, type: Number })
  createdInvitationCount!: number;

  @ApiProperty({ minimum: 0, type: Number })
  createdInviteeCount!: number;

  @ApiProperty({ minimum: 0, type: Number })
  warningCount!: number;
}

class AdminActivityMessageTemplateDto {
  @ApiProperty({ format: "uuid", type: String })
  id!: string;

  @ApiProperty({
    description:
      "Current template name, or its final name once permanently deleted.",
    type: String,
  })
  name!: string;

  @ApiProperty({
    description: "True once the template was permanently deleted.",
    type: Boolean,
  })
  deleted!: boolean;
}

class AdminActivityTargetAdminUserDto {
  @ApiProperty({ format: "uuid", type: String })
  id!: string;

  @ApiProperty({ type: String })
  email!: string;
}

export class AdminActivityItemDto {
  @ApiProperty({ format: "uuid", type: String })
  id!: string;

  @ApiProperty({ format: "date-time", type: String })
  occurredAt!: string;

  @ApiProperty({ enum: AdminActivityAction, type: String })
  action!: AdminActivityAction;

  @ApiProperty({ type: () => AdminActivityActorDto })
  actor!: AdminActivityActorDto;

  @ApiProperty({
    description:
      "Role the actor held when the change was made; the current role is on actor.",
    enum: AdminRole,
    type: String,
  })
  actorRole!: AdminRole;

  @ApiProperty({ format: "uuid", nullable: true, type: String })
  invitationId!: string | null;

  @ApiProperty({ nullable: true, type: () => AdminActivityImportBatchDto })
  importBatch!: AdminActivityImportBatchDto | null;

  @ApiProperty({
    nullable: true,
    type: () => AdminActivityMessageTemplateDto,
  })
  messageTemplate!: AdminActivityMessageTemplateDto | null;

  @ApiProperty({
    description:
      "Names of the invitation or message template fields an update changed.",
    isArray: true,
    type: String,
  })
  changedFields!: string[];

  @ApiProperty({
    description: "How many rows a bulk delete removed; null for other actions.",
    minimum: 1,
    nullable: true,
    type: Number,
  })
  deletedCount!: number | null;

  @ApiProperty({
    description:
      "Staff and ownership events: the account whose access changed.",
    nullable: true,
    type: () => AdminActivityTargetAdminUserDto,
  })
  targetAdminUser!: AdminActivityTargetAdminUserDto | null;

  @ApiProperty({
    description:
      "Role changes only: the account's roles before and after. Empty otherwise.",
    enum: AdminRole,
    isArray: true,
    type: String,
  })
  previousRoles!: AdminRole[];

  @ApiProperty({ enum: AdminRole, isArray: true, type: String })
  newRoles!: AdminRole[];
}

export class AdminActivityListResponseDto {
  @ApiProperty({ isArray: true, type: () => AdminActivityItemDto })
  items!: AdminActivityItemDto[];

  @ApiProperty({ type: () => AdminPageMetadataDto })
  page!: AdminPageMetadataDto;
}

@ApiTags("Admin")
@AdminRoles(AdminRole.OWNER)
@Controller("api/admin/activity")
export class AdminActivityController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({
    summary:
      "List successful invitation, import, bulk Ucapan delete, template, and staff access changes, newest first. Opaque IDs, counts, and role names only.",
  })
  @ApiQuery({ name: "page", required: false, type: Number })
  @ApiQuery({ name: "pageSize", required: false, type: Number })
  @ApiOkResponse({ type: AdminActivityListResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
  @ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
  async listActivity(
    @Query() query: Record<string, unknown>,
  ): Promise<AdminActivityListResponseDto> {
    if (Object.keys(query).some((key) => !QUERY_FIELDS.has(key))) {
      validationError();
    }
    const page = parseAdminPagination(query);
    const [totalItems, events] = await this.prisma.$transaction([
      this.prisma.adminActivityEvent.count(),
      this.prisma.adminActivityEvent.findMany({
        orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
        skip: page.skip,
        take: page.pageSize,
        select: {
          action: true,
          actor: { select: { email: true, id: true, role: true } },
          actorRole: true,
          changedFields: true,
          deletedCount: true,
          id: true,
          importBatch: {
            select: {
              createdInvitationCount: true,
              createdInviteeCount: true,
              id: true,
              rowCount: true,
              warningCount: true,
            },
          },
          invitationId: true,
          messageTemplateId: true,
          newRoles: true,
          occurredAt: true,
          previousRoles: true,
          targetAdminUser: { select: { email: true, id: true } },
        },
      }),
    ]);
    const templates = await this.templateNames(events);

    return {
      items: events.map(({ messageTemplateId, ...event }) => ({
        ...event,
        messageTemplate:
          messageTemplateId === null
            ? null
            : (templates.get(messageTemplateId) ?? null),
        occurredAt: event.occurredAt.toISOString(),
      })),
      page: buildAdminPageMetadata(page, totalItems),
    };
  }

  /** Live templates first, then the deletion event's name: a delete commits both at once. */
  private async templateNames(
    events: readonly { messageTemplateId: string | null }[],
  ): Promise<Map<string, AdminActivityMessageTemplateDto>> {
    const ids = [...new Set(events.flatMap((e) => e.messageTemplateId ?? []))];
    if (ids.length === 0) return new Map();
    const live = await this.prisma.messageTemplate.findMany({
      select: { id: true, name: true },
      where: { id: { in: ids } },
    });
    const names = new Map(
      live.map(({ id, name }) => [id, { deleted: false, id, name }]),
    );
    const gone = ids.filter((id) => !names.has(id));
    if (gone.length === 0) return names;
    const deletions = await this.prisma.adminActivityEvent.findMany({
      select: { messageTemplateId: true, messageTemplateName: true },
      where: {
        action: AdminActivityAction.MESSAGE_TEMPLATE_DELETED,
        messageTemplateId: { in: gone },
      },
    });
    for (const { messageTemplateId, messageTemplateName } of deletions) {
      names.set(messageTemplateId!, {
        deleted: true,
        id: messageTemplateId!,
        name: messageTemplateName!,
      });
    }
    return names;
  }
}
