import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  adminInvitationSides,
  type AdminInvitationSide,
} from "./admin-read.dto.js";

export const MAX_MESSAGE_TEMPLATE_NAME_LENGTH = 80;
export const MAX_MESSAGE_TEMPLATE_BODY_LENGTH = 4000;

export class GeneralMessageTemplateDto {
  @ApiProperty({ type: String })
  template!: string;
}

export class MessageTemplateItemDto {
  @ApiProperty({ format: "uuid", type: String })
  id!: string;

  @ApiProperty({
    maxLength: MAX_MESSAGE_TEMPLATE_NAME_LENGTH,
    minLength: 1,
    type: String,
  })
  name!: string;

  @ApiProperty({
    description: "null = every side.",
    enum: adminInvitationSides,
    nullable: true,
    type: String,
  })
  side!: AdminInvitationSide | null;

  @ApiProperty({
    maxLength: MAX_MESSAGE_TEMPLATE_BODY_LENGTH,
    minLength: 1,
    type: String,
  })
  body!: string;

  @ApiProperty({ minimum: 1, type: Number })
  version!: number;

  @ApiProperty({ format: "date-time", nullable: true, type: String })
  archivedAt!: string | null;

  @ApiProperty({
    description: "Invitations of any status assigned to this template.",
    minimum: 0,
    type: Number,
  })
  assignedCount!: number;

  @ApiProperty({ enum: adminInvitationSides, isArray: true, type: String })
  isDefaultFor!: AdminInvitationSide[];

  @ApiProperty({ format: "date-time", type: String })
  createdAt!: string;

  @ApiProperty({ format: "date-time", type: String })
  updatedAt!: string;
}

export class MessageTemplateSideDefaultsDto {
  @ApiProperty({ format: "uuid", nullable: true, type: String })
  GROOM!: string | null;

  @ApiProperty({ format: "uuid", nullable: true, type: String })
  BRIDE!: string | null;

  @ApiProperty({ format: "uuid", nullable: true, type: String })
  SHARED!: string | null;
}

export class MessageTemplateLibraryDto {
  @ApiProperty({ type: () => GeneralMessageTemplateDto })
  general!: GeneralMessageTemplateDto;

  @ApiProperty({ type: () => [MessageTemplateItemDto] })
  templates!: MessageTemplateItemDto[];

  @ApiProperty({ type: () => MessageTemplateSideDefaultsDto })
  sideDefaults!: MessageTemplateSideDefaultsDto;
}

export class CreateMessageTemplateRequestDto {
  @ApiProperty({
    maxLength: MAX_MESSAGE_TEMPLATE_NAME_LENGTH,
    minLength: 1,
    type: String,
  })
  name!: string;

  @ApiPropertyOptional({
    enum: adminInvitationSides,
    nullable: true,
    type: String,
  })
  side?: AdminInvitationSide | null;

  @ApiProperty({
    maxLength: MAX_MESSAGE_TEMPLATE_BODY_LENGTH,
    minLength: 1,
    type: String,
  })
  body!: string;
}

export class DeleteMessageTemplateRequestDto {
  @ApiProperty({ minimum: 1, type: Number })
  expectedVersion!: number;
}

export class UpdateMessageTemplateRequestDto {
  @ApiProperty({ minimum: 1, type: Number })
  expectedVersion!: number;

  @ApiPropertyOptional({
    maxLength: MAX_MESSAGE_TEMPLATE_NAME_LENGTH,
    minLength: 1,
    type: String,
  })
  name?: string;

  @ApiPropertyOptional({
    enum: adminInvitationSides,
    nullable: true,
    type: String,
  })
  side?: AdminInvitationSide | null;

  @ApiPropertyOptional({
    maxLength: MAX_MESSAGE_TEMPLATE_BODY_LENGTH,
    minLength: 1,
    type: String,
  })
  body?: string;

  @ApiPropertyOptional({
    description: "An archived template accepts only archived: false.",
    type: Boolean,
  })
  archived?: boolean;
}

export class UpdateMessageTemplateResponseDto extends MessageTemplateItemDto {
  @ApiProperty({
    description: "Sides whose default this request removed (archiving).",
    enum: adminInvitationSides,
    isArray: true,
    type: String,
  })
  clearedDefaultSides!: AdminInvitationSide[];
}

export class SetMessageTemplateSideDefaultRequestDto {
  @ApiProperty({ format: "uuid", nullable: true, type: String })
  messageTemplateId!: string | null;
}

export class AssignMessageTemplateInvitationDto {
  @ApiProperty({ format: "uuid", type: String })
  id!: string;

  @ApiProperty({ format: "date-time", type: String })
  expectedUpdatedAt!: string;
}

export class AssignMessageTemplateRequestDto {
  @ApiProperty({
    maxItems: 100,
    minItems: 1,
    type: () => [AssignMessageTemplateInvitationDto],
  })
  invitations!: AssignMessageTemplateInvitationDto[];

  @ApiProperty({
    description: "null clears the assignment.",
    format: "uuid",
    nullable: true,
    type: String,
  })
  messageTemplateId!: string | null;
}

export class AssignMessageTemplateResponseDto {
  @ApiProperty({ minimum: 0, type: Number })
  updatedCount!: number;
}

export class MessageExportSummaryDto {
  @ApiProperty({ minimum: 0, type: Number })
  count!: number;
}
