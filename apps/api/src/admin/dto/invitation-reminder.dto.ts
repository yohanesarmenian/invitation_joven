import { ApiProperty } from "@nestjs/swagger";

export class InvitationReminderDto {
  @ApiProperty({
    description: "The operationId that recorded this reminder.",
    format: "uuid",
    type: String,
  })
  id!: string;

  @ApiProperty({ format: "date-time", type: String })
  sentAt!: string;
}

export class InvitationReminderPreparedDto {
  @ApiProperty({
    description:
      "Fixed reminder with the greeting, link, and effective WIB deadline when set. Contains the bearer link; never log it.",
    type: String,
  })
  message!: string;

  @ApiProperty({ description: "Bearer link; never log it.", type: String })
  publicUrl!: string;

  @ApiProperty({
    description: 'WhatsApp number as E.164 digits without "+", or null.',
    nullable: true,
    type: String,
  })
  recipientPhone!: string | null;

  @ApiProperty({
    description: "Confirmed reminders, newest first.",
    type: [InvitationReminderDto],
  })
  history!: InvitationReminderDto[];
}

export class InvitationReminderConfirmRequestDto {
  @ApiProperty({
    description:
      "Client-generated; reuse it on retry so one send records once.",
    format: "uuid",
    type: String,
  })
  operationId!: string;
}
