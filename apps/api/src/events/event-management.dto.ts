import { ApiProperty } from "@nestjs/swagger";

export class EventFieldsDto {
  @ApiProperty({
    type: String,
    maxLength: 80,
    pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$",
  })
  slug!: string;
  @ApiProperty({ type: String, maxLength: 200 }) name!: string;
  @ApiProperty({ type: String, nullable: true, maxLength: 2000 })
  description!: string | null;
  @ApiProperty({ type: String, format: "date-time", nullable: true })
  startsAt!: string | null;
  @ApiProperty({ type: String, format: "date-time", nullable: true })
  endsAt!: string | null;
  @ApiProperty({ type: String, nullable: true, maxLength: 300 })
  venueName!: string | null;
  @ApiProperty({ type: String, nullable: true, maxLength: 2000 })
  address!: string | null;
  @ApiProperty({ type: String, nullable: true, maxLength: 2048 })
  googleMapsUrl!: string | null;
  @ApiProperty({ type: "integer", minimum: 0, maximum: 2147483647 })
  displayOrder!: number;
  @ApiProperty({ type: Boolean }) isActive!: boolean;
  @ApiProperty({ type: Boolean }) rsvpRequired!: boolean;
}
export class SaveEventDto extends EventFieldsDto {
  @ApiProperty({ type: "integer", minimum: 1 }) expectedVersion!: number;
}
export class EventUsageDto {
  @ApiProperty({ type: "integer" }) invitations!: number;
  @ApiProperty({ type: "integer" }) rsvps!: number;
  @ApiProperty({ type: "integer" }) checkins!: number;
}
export class ManagedEventDto extends EventFieldsDto {
  @ApiProperty({ type: String, format: "uuid" }) id!: string;
  @ApiProperty({ type: "integer" }) version!: number;
  @ApiProperty({ type: EventUsageDto }) usage!: EventUsageDto;
}
export const materialStates = [
  "missing",
  "draft",
  "published",
  "changed",
  "unavailable",
] as const;
export type MaterialState = (typeof materialStates)[number];

export class EventOverviewDto {
  @ApiProperty({ type: "integer", minimum: 0 })
  activeEligibleHouseholds!: number;
  @ApiProperty({ type: "integer", minimum: 0 }) acceptedHouseholds!: number;
  @ApiProperty({ type: "integer", minimum: 0 }) confirmedPeople!: number;
  @ApiProperty({ enum: materialStates, enumName: "EventMaterialState" })
  parking!: MaterialState;
  @ApiProperty({ enum: materialStates, enumName: "EventMaterialState" })
  rundown!: MaterialState;
}

export class ManagedEventOverviewDto extends ManagedEventDto {
  @ApiProperty({ type: EventOverviewDto }) overview!: EventOverviewDto;
}

export class ManagedEventsDto {
  @ApiProperty({ type: [ManagedEventOverviewDto] })
  items!: ManagedEventOverviewDto[];
}
