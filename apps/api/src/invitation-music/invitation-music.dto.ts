import { ApiProperty } from "@nestjs/swagger";

export enum InvitationMusicTrack {
  Default = "default",
  Uploaded = "uploaded",
}

export class SaveInvitationMusicDto {
  @ApiProperty({ type: "integer", minimum: 1 })
  version!: number;

  @ApiProperty({ type: Boolean })
  enabled!: boolean;

  @ApiProperty({ type: "integer", minimum: 0, maximum: 100 })
  volume!: number;

  @ApiProperty({ type: String, enum: InvitationMusicTrack })
  track!: InvitationMusicTrack;
}

export class AdminInvitationMusicDto extends SaveInvitationMusicDto {
  @ApiProperty({ type: String, nullable: true, format: "uuid" })
  uploadedId!: string | null;
}

export class PublicInvitationMusicDto {
  @ApiProperty({ type: String, nullable: true })
  track!: string | null;

  @ApiProperty({ type: "integer", minimum: 0, maximum: 100 })
  volume!: number;
}
