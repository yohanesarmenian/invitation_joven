import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  isRecord,
  parseAuthorName,
  parseMessage,
  validationError,
} from "./public-guest-message.dto.js";

const modes = ["INVITATION", "CUSTOM", "ANONYMOUS"] as const;
export type WishNameMode = (typeof modes)[number];

export class SavePublicWishDto {
  @ApiProperty({ type: String, maxLength: 1000 })
  message: string;

  @ApiProperty({ enum: modes, type: String })
  nameMode: WishNameMode;

  @ApiPropertyOptional({
    type: String,
    maxLength: 100,
    description: "Required for CUSTOM.",
  })
  authorName?: string;

  @ApiProperty({ type: "integer", minimum: 0 })
  expectedRevision: number;

  @ApiProperty({ type: String, format: "uuid" })
  submissionId: string;
}

export class WishCardDto {
  @ApiProperty({ type: String })
  message: string;

  @ApiProperty({ type: String, nullable: true })
  authorName: string | null;
}

export class OwnWishDto extends WishCardDto {
  @ApiProperty({ type: String, enum: [...modes, null], nullable: true })
  nameMode: WishNameMode | null;

  @ApiProperty({ type: "integer", minimum: 1 })
  revision: number;

  @ApiProperty({ type: Boolean })
  published: boolean;
}

export class PublicWishesDto {
  @ApiProperty({ type: () => OwnWishDto, nullable: true })
  own: OwnWishDto | null;

  @ApiProperty({ type: Boolean })
  multipleLegacy: boolean;

  @ApiProperty({ type: () => [WishCardDto] })
  cards: WishCardDto[];
}

const fields = new Set([
  "message",
  "nameMode",
  "authorName",
  "expectedRevision",
  "submissionId",
]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseWish(body: unknown): SavePublicWishDto {
  if (!isRecord(body) || Object.keys(body).some((key) => !fields.has(key)))
    validationError();
  const { expectedRevision, nameMode, submissionId } = body;
  if (
    (nameMode !== "CUSTOM" &&
      nameMode !== "INVITATION" &&
      nameMode !== "ANONYMOUS") ||
    typeof expectedRevision !== "number" ||
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision < 0 ||
    typeof submissionId !== "string" ||
    !uuid.test(submissionId) ||
    (body.authorName !== undefined && typeof body.authorName !== "string")
  )
    validationError();

  const authorName = parseAuthorName(body.authorName);
  if (nameMode === "CUSTOM" && !authorName) validationError();
  return {
    expectedRevision,
    nameMode,
    submissionId: submissionId.toLowerCase(),
    message: parseMessage(body.message),
    ...(nameMode === "CUSTOM" && authorName ? { authorName } : {}),
  };
}
