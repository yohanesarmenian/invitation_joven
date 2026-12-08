import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Inject, Injectable } from "@nestjs/common";
import { conflict, notFound, validationError } from "../auth/auth-errors.js";
import { PrismaService } from "../database/prisma.service.js";
import { InvitationStatus } from "../generated/prisma/client.js";
import { isInvitationNotAvailableError } from "../invitations/invitation-not-available.error.js";
import { resolvePublicLookupHash } from "../invitations/public-credential-resolver.js";
import { CredentialService } from "../security/credential.service.js";
import { verifyMusicDecodes } from "./mp3-upload.js";
import {
  InvitationMusicTrack,
  type SaveInvitationMusicDto,
} from "./invitation-music.dto.js";

const musicId = 1;
const state = {
  version: true,
  enabled: true,
  volume: true,
  track: true,
  uploadedId: true,
} as const;
const defaultAudio = new URL(
  "../../assets/heyjo-piano-strings.wav",
  import.meta.url,
);

function parseSettings(input: unknown): SaveInvitationMusicDto {
  if (!input || typeof input !== "object" || Object.keys(input).length !== 4) {
    validationError();
  }
  const { version, enabled, volume, track } =
    input as Partial<SaveInvitationMusicDto>;
  if (
    typeof version !== "number" ||
    !Number.isInteger(version) ||
    version < 1 ||
    version >= 2147483647 ||
    typeof enabled !== "boolean" ||
    typeof volume !== "number" ||
    !Number.isInteger(volume) ||
    volume < 0 ||
    volume > 100 ||
    (track !== InvitationMusicTrack.Default &&
      track !== InvitationMusicTrack.Uploaded)
  ) {
    validationError();
  }
  return { version, enabled, volume, track };
}

@Injectable()
export class InvitationMusicService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CredentialService) private readonly credentials: CredentialService,
  ) {}

  async requireActiveInvitation(credential: string) {
    const publicTokenHash = await resolvePublicLookupHash(
      this.prisma,
      this.credentials,
      credential,
    ).catch((error: unknown) => {
      if (isInvitationNotAvailableError(error)) notFound();
      throw error;
    });
    const invitation = await this.prisma.invitation.findUnique({
      where: { publicTokenHash },
      select: { status: true },
    });
    if (invitation?.status !== InvitationStatus.ACTIVE) notFound();
  }

  publicSnapshot() {
    return this.read().then(({ enabled, track, uploadedId, volume }) => ({
      track: enabled ? (track === "default" ? "default" : uploadedId) : null,
      volume,
    }));
  }

  read() {
    return this.prisma.invitationMusic.findUniqueOrThrow({
      where: { id: musicId },
      select: state,
    });
  }

  async save(input: unknown, bytes?: Buffer) {
    const { version, ...settings } = parseSettings(input);
    if (bytes && settings.track !== InvitationMusicTrack.Uploaded)
      validationError();
    if (bytes) await verifyMusicDecodes(bytes);
    const [saved] = await this.prisma.invitationMusic.updateManyAndReturn({
      where: {
        id: musicId,
        version,
        ...(!bytes && settings.track === InvitationMusicTrack.Uploaded
          ? { uploadedId: { not: null } }
          : {}),
      },
      data: {
        ...settings,
        version: { increment: 1 },
        ...(bytes
          ? { uploadedId: randomUUID(), uploadedBytes: new Uint8Array(bytes) }
          : {}),
      },
      select: state,
    });
    if (saved) return saved;
    if ((await this.read()).version !== version)
      conflict("Music settings have changed");
    validationError();
  }

  async audio(track: string, preview: boolean) {
    if (track === "default") {
      if (!preview && (await this.publicSnapshot()).track !== track) notFound();
      return { bytes: await readFile(defaultAudio), type: "audio/wav" };
    }
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(track))
      notFound();
    const row = await this.prisma.invitationMusic.findUnique({
      where: {
        id: musicId,
        uploadedId: track,
        ...(preview ? {} : { track: "uploaded", enabled: true }),
      },
      select: { uploadedBytes: true },
    });
    if (!row?.uploadedBytes) notFound();
    return { bytes: Buffer.from(row.uploadedBytes), type: "audio/mpeg" };
  }
}
