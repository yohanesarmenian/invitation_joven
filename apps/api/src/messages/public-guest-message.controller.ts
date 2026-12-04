import {
  Body,
  Controller,
  Get,
  Headers,
  Header,
  Inject,
  NotFoundException,
  Param,
  Post,
  Put,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiCreatedResponse,
  ApiConflictResponse,
  ApiHeader,
  ApiOkResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from "@nestjs/swagger";
import { ApiErrorEnvelopeDto } from "../common/api-error.dto.js";
import { isInvitationNotAvailableError } from "../invitations/invitation-not-available.error.js";
import {
  mapSubmitPublicGuestMessageRequest,
  parseSubmissionId,
  SUBMISSION_ID_PATTERN,
  PublicGuestMessageResponseDto,
  SubmitPublicGuestMessageRequestDto,
} from "./dto/public-guest-message.dto.js";
import { PublicGuestMessageService } from "./public-guest-message.service.js";

import {
  parseWish,
  PublicWishesDto,
  SavePublicWishDto,
} from "./dto/public-wishes.dto.js";

const PUBLIC_CREDENTIAL_PARAM = {
  name: "publicCredential",
  required: true,
  schema: {
    maxLength: 43,
    minLength: 43,
    pattern: "^[A-Za-z0-9_-]{43}$",
    type: "string",
  },
} as const;

@ApiTags("Public Guest Messages")
@Controller("api/public/invitations")
export class PublicGuestMessageController {
  constructor(
    @Inject(PublicGuestMessageService)
    private readonly publicGuestMessageService: PublicGuestMessageService,
  ) {}

  @Get(":publicCredential/wishes")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Read own wish and published wishes" })
  @ApiParam(PUBLIC_CREDENTIAL_PARAM)
  @ApiOkResponse({ type: PublicWishesDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  readWishes(
    @Param("publicCredential") credential: string,
  ): Promise<PublicWishesDto> {
    return this.withAvailableInvitation(() =>
      this.publicGuestMessageService.readWishes(credential),
    );
  }

  @Put(":publicCredential/wishes")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Create or edit the invitation's wish" })
  @ApiParam(PUBLIC_CREDENTIAL_PARAM)
  @ApiBody({ type: SavePublicWishDto })
  @ApiOkResponse({ type: PublicWishesDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({
    description:
      "Stale revision, changed submission, or multiple legacy messages.",
    type: ApiErrorEnvelopeDto,
  })
  saveWish(
    @Param("publicCredential") credential: string,
    @Body() body: unknown,
  ): Promise<PublicWishesDto> {
    return this.withAvailableInvitation(() =>
      this.publicGuestMessageService.saveWish(credential, parseWish(body)),
    );
  }

  @Post(":publicCredential/messages")
  @ApiConflictResponse({
    description: "This invitation already has a message.",
    type: ApiErrorEnvelopeDto,
  })
  @ApiOperation({ summary: "Submit a public guest message" })
  @ApiParam(PUBLIC_CREDENTIAL_PARAM)
  @ApiBody({ type: SubmitPublicGuestMessageRequestDto })
  @ApiCreatedResponse({ type: PublicGuestMessageResponseDto })
  @ApiBadRequestResponse({
    description: "Invalid request payload.",
    type: ApiErrorEnvelopeDto,
  })
  @ApiNotFoundResponse({
    description: "Invitation unavailable.",
    type: ApiErrorEnvelopeDto,
  })
  async submitPublicGuestMessage(
    @Param("publicCredential") publicCredential: string,
    @Body() body: unknown,
  ): Promise<PublicGuestMessageResponseDto> {
    return this.withAvailableInvitation(() =>
      this.publicGuestMessageService.submitPublicGuestMessage(
        mapSubmitPublicGuestMessageRequest(publicCredential, body),
      ),
    );
  }

  @Get(":publicCredential/messages/receipt")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Verify one guest message receipt" })
  @ApiParam(PUBLIC_CREDENTIAL_PARAM)
  @ApiHeader({
    name: "x-message-submission-id",
    required: true,
    schema: { type: "string", format: "uuid", pattern: SUBMISSION_ID_PATTERN },
  })
  @ApiOkResponse({ type: PublicGuestMessageResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  readReceipt(
    @Param("publicCredential") publicCredential: string,
    @Headers("x-message-submission-id") submissionId: unknown,
  ): Promise<PublicGuestMessageResponseDto> {
    return this.withAvailableInvitation(() =>
      this.publicGuestMessageService.readReceipt(
        publicCredential,
        parseSubmissionId(submissionId),
      ),
    );
  }

  private async withAvailableInvitation<T>(
    operation: () => Promise<T>,
  ): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (isInvitationNotAvailableError(error)) {
        throw new NotFoundException({
          code: error.code,
          details: error.details,
          message: error.message,
        });
      }

      throw error;
    }
  }
}
