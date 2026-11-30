import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Req,
  Res,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiProduces,
  ApiResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import type {
  FastifyMultipartBaseOptions,
  Multipart,
} from "@fastify/multipart";
import { AdminRoles } from "../auth/admin-roles.decorator.js";
import { validationError } from "../auth/auth-errors.js";
import { ApiErrorEnvelopeDto } from "../common/api-error.dto.js";
import { AdminRole } from "../generated/prisma/client.js";
import {
  AdminInvitationMusicDto,
  PublicInvitationMusicDto,
  SaveInvitationMusicDto,
} from "./invitation-music.dto.js";
import { InvitationMusicService } from "./invitation-music.service.js";
import { MAX_MUSIC_BYTES, normalizeMusicUpload } from "./mp3-upload.js";

type UploadRequest = {
  parts(options: FastifyMultipartBaseOptions): AsyncIterable<Multipart>;
};
type AudioReply = {
  headers(value: Record<string, string>): AudioReply;
  header(name: string, value: string): AudioReply;
  type(value: string): AudioReply;
  code(status: number): AudioReply;
  send(payload?: Buffer): void;
};

function sendAudio(
  reply: AudioReply,
  audio: { bytes: Buffer; type: string },
  range?: string,
) {
  const { bytes, type } = audio;
  const size = bytes.length;
  reply.headers({
    "Cache-Control": "no-store",
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox; default-src 'none'",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  if (!range) return reply.type(type).send(bytes);

  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (match && (match[1] || match[2])) {
    const start = match[1]
      ? Number(match[1])
      : Math.max(size - Number(match[2]), 0);
    const end =
      match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    if (start <= end && start < size) {
      return reply
        .code(206)
        .type(type)
        .header("Content-Range", `bytes ${start}-${end}/${size}`)
        .send(bytes.subarray(start, end + 1));
    }
  }
  return reply.code(416).header("Content-Range", `bytes */${size}`).send();
}

@ApiTags("Invitation music")
@AdminRoles(AdminRole.OWNER)
@ApiUnauthorizedResponse({ type: ApiErrorEnvelopeDto })
@ApiForbiddenResponse({ type: ApiErrorEnvelopeDto })
@Controller("api/admin/invitation-music")
export class AdminInvitationMusicController {
  constructor(
    @Inject(InvitationMusicService)
    private readonly music: InvitationMusicService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: AdminInvitationMusicDto })
  read() {
    return this.music.read();
  }

  @Put()
  @Header("Cache-Control", "no-store")
  @ApiBody({ type: SaveInvitationMusicDto })
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  @ApiOkResponse({ type: AdminInvitationMusicDto })
  save(@Body() input: unknown) {
    return this.music.save(input);
  }

  @Post("upload")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiConsumes("multipart/form-data")
  @ApiBadRequestResponse({ type: ApiErrorEnvelopeDto })
  @ApiConflictResponse({ type: ApiErrorEnvelopeDto })
  @ApiBody({
    schema: {
      type: "object",
      required: ["settings", "file"],
      properties: {
        settings: {
          type: "string",
          description: "JSON SaveInvitationMusicDto",
        },
        file: { type: "string", format: "binary" },
      },
    },
  })
  @ApiOkResponse({ type: AdminInvitationMusicDto })
  async upload(@Req() request: UploadRequest) {
    let settings: unknown;
    let bytes: Buffer | undefined;
    try {
      for await (const part of request.parts({
        limits: {
          fileSize: MAX_MUSIC_BYTES + 1,
          files: 1,
          fields: 1,
          parts: 3,
          fieldSize: 512,
        },
      })) {
        if (
          part.type === "field" &&
          part.fieldname === "settings" &&
          !part.valueTruncated &&
          typeof part.value === "string"
        ) {
          settings = JSON.parse(part.value);
        } else if (part.type === "file" && part.fieldname === "file") {
          bytes = normalizeMusicUpload(
            await part.toBuffer(),
            part.filename,
            part.mimetype,
          );
        } else {
          validationError();
        }
      }
    } catch {
      validationError();
    }
    if (!bytes) validationError();
    return this.music.save(settings, bytes);
  }

  @Get("audio/:track")
  @ApiParam({ name: "track", type: String })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiProduces("audio/wav", "audio/mpeg")
  @ApiResponse({ status: 200, schema: { type: "string", format: "binary" } })
  @ApiResponse({ status: 206, schema: { type: "string", format: "binary" } })
  async audio(
    @Param("track") track: string,
    @Headers("range") range: string | undefined,
    @Res() reply: AudioReply,
  ) {
    sendAudio(reply, await this.music.audio(track, true), range);
  }
}

@ApiTags("Invitation music")
@ApiParam({
  name: "publicCredential",
  schema: { type: "string", minLength: 43, maxLength: 43 },
})
@Controller("api/public/invitations/:publicCredential/music")
export class PublicInvitationMusicController {
  constructor(
    @Inject(InvitationMusicService)
    private readonly music: InvitationMusicService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: PublicInvitationMusicDto })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  async read(@Param("publicCredential") credential: string) {
    await this.music.requireActiveInvitation(credential);
    return this.music.publicSnapshot();
  }

  @Get(":track")
  @ApiParam({ name: "track", type: String })
  @ApiNotFoundResponse({ type: ApiErrorEnvelopeDto })
  @ApiProduces("audio/wav", "audio/mpeg")
  @ApiResponse({ status: 200, schema: { type: "string", format: "binary" } })
  @ApiResponse({ status: 206, schema: { type: "string", format: "binary" } })
  async audio(
    @Param("publicCredential") credential: string,
    @Param("track") track: string,
    @Headers("range") range: string | undefined,
    @Res() reply: AudioReply,
  ) {
    await this.music.requireActiveInvitation(credential);
    sendAudio(reply, await this.music.audio(track, false), range);
  }
}
