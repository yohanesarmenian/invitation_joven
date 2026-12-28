import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Headers,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Put,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import { ApiErrorEnvelopeDto } from "../common/api-error.dto.js";
import { PublicInvitationResponseDto } from "./dto/public-invitation.dto.js";
import {
  EditPublicRsvpDietaryRequestDto,
  mapEditPublicRsvpDietaryRequest,
  mapSubmitPublicRsvpRequest,
  PublicRsvpMutationResponseDto,
  PublicRsvpReadResponseDto,
  SubmitPublicRsvpRequestDto,
} from "./dto/public-rsvp.dto.js";
import { isInvitationNotAvailableError } from "./invitation-not-available.error.js";
import { PUBLIC_LINK_PARAM } from "./public-link-param.js";
import { PublicInvitationService } from "./public-invitation.service.js";
import { isPublicRsvpDomainError } from "./public-rsvp.errors.js";
import { PublicRsvpService } from "./public-rsvp.service.js";

// invitation-web sets this only when the guest's own request was a page view
// (not a link preview, HEAD or prefetch). Every other read leaves the open
// aggregates untouched.
const INVITATION_OPEN_HEADER = "x-invitation-open";

@ApiTags("Public Invitations")
@Controller("api/public/invitations")
export class PublicInvitationController {
  constructor(
    @Inject(PublicInvitationService)
    private readonly publicInvitationService: PublicInvitationService,
    @Inject(PublicRsvpService)
    private readonly publicRsvpService: PublicRsvpService,
  ) {}

  @Get(":publicCredential")
  @ApiOperation({ summary: "Retrieve a public invitation" })
  @ApiParam(PUBLIC_LINK_PARAM)
  @ApiOkResponse({ type: PublicInvitationResponseDto })
  @ApiNotFoundResponse({
    description: "Invitation unavailable.",
    type: ApiErrorEnvelopeDto,
  })
  async retrievePublicInvitation(
    @Param("publicCredential") publicCredential: string,
    @Headers(INVITATION_OPEN_HEADER) openMarker: string | undefined,
  ): Promise<PublicInvitationResponseDto> {
    try {
      return await this.publicInvitationService.retrievePublicInvitation(
        publicCredential,
        openMarker === "1",
      );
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

  @Get(":publicCredential/rsvp")
  @ApiOperation({ summary: "Retrieve public RSVP state" })
  @ApiParam(PUBLIC_LINK_PARAM)
  @ApiOkResponse({ type: PublicRsvpReadResponseDto })
  @ApiNotFoundResponse({
    description: "Invitation unavailable.",
    type: ApiErrorEnvelopeDto,
  })
  @ApiUnprocessableEntityResponse({
    description: "RSVP_NOT_REQUIRED when the OWNER turned off guest RSVP.",
    type: ApiErrorEnvelopeDto,
  })
  async retrievePublicRsvp(
    @Param("publicCredential") publicCredential: string,
  ): Promise<PublicRsvpReadResponseDto> {
    try {
      return await this.publicRsvpService.retrievePublicRsvp(publicCredential);
    } catch (error) {
      this.rethrowPublicRsvpError(error);
    }
  }

  @Put(":publicCredential/rsvp")
  @ApiOperation({ summary: "Create or update public RSVP" })
  @ApiParam(PUBLIC_LINK_PARAM)
  @ApiBody({ type: SubmitPublicRsvpRequestDto })
  @ApiOkResponse({ type: PublicRsvpMutationResponseDto })
  @ApiBadRequestResponse({
    description: "Invalid request payload.",
    type: ApiErrorEnvelopeDto,
  })
  @ApiNotFoundResponse({
    description: "Invitation unavailable.",
    type: ApiErrorEnvelopeDto,
  })
  @ApiConflictResponse({
    description: "RSVP version conflict.",
    type: ApiErrorEnvelopeDto,
  })
  @ApiUnprocessableEntityResponse({
    description: "RSVP domain validation failed.",
    type: ApiErrorEnvelopeDto,
  })
  async submitPublicRsvp(
    @Param("publicCredential") publicCredential: string,
    @Body() body: unknown,
  ): Promise<PublicRsvpMutationResponseDto> {
    try {
      return await this.publicRsvpService.submitPublicRsvp(
        mapSubmitPublicRsvpRequest(publicCredential, body),
      );
    } catch (error) {
      this.rethrowPublicRsvpError(error);
    }
  }

  @Patch(":publicCredential/rsvp")
  @ApiOperation({ summary: "Edit dietary notes on the saved accepted RSVP" })
  @ApiParam(PUBLIC_LINK_PARAM)
  @ApiBody({ type: EditPublicRsvpDietaryRequestDto })
  @ApiOkResponse({ type: PublicRsvpMutationResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  @ApiUnprocessableEntityResponse({ type: ApiErrorEnvelopeDto })
  async editPublicRsvpDietary(
    @Param("publicCredential") publicCredential: string,
    @Body() body: unknown,
  ): Promise<PublicRsvpMutationResponseDto> {
    try {
      return await this.publicRsvpService.editPublicRsvpDietary(
        mapEditPublicRsvpDietaryRequest(publicCredential, body),
      );
    } catch (error) {
      this.rethrowPublicRsvpError(error);
    }
  }

  private rethrowPublicRsvpError(error: unknown): never {
    if (isInvitationNotAvailableError(error)) {
      throw new NotFoundException({
        code: error.code,
        details: error.details,
        message: error.message,
      });
    }

    if (isPublicRsvpDomainError(error)) {
      const response = {
        code: error.code,
        details: error.details,
        message: error.message,
      };

      if (error.httpStatus === 409) {
        throw new ConflictException(response);
      }

      throw new UnprocessableEntityException(response);
    }

    if (error instanceof BadRequestException) {
      throw error;
    }

    throw error;
  }
}
