import { setImmediate } from "node:timers/promises";
import { MPEGDecoder } from "mpg123-decoder";
import { validationError } from "../auth/auth-errors.js";

export const MAX_MUSIC_BYTES = 10 * 1024 * 1024;
const musicTypes = new Set([
  "audio/mpeg",
  "audio/mp3",
  "application/octet-stream",
]);
const mpeg1BitRates = [
  0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320,
];
const mpeg2BitRates = [
  0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160,
];
const sampleRates = [44100, 48000, 32000];

function audioStart(bytes: Buffer) {
  if (bytes.toString("ascii", 0, 3) !== "ID3") return 0;
  const version = bytes[3] ?? 0;
  if (bytes.length < 10 || version < 2 || version > 4) validationError();
  let size = 0;
  for (const value of bytes.subarray(6, 10)) {
    if (value & 0x80) validationError();
    size = (size << 7) | value;
  }
  return 10 + size + (version === 4 && (bytes[5] ?? 0) & 0x10 ? 10 : 0);
}

function validateSideInformation(
  bytes: Buffer,
  start: number,
  end: number,
  header: number,
  highRate: boolean,
) {
  const mono = ((header >>> 6) & 3) === 3;
  const sideStart = start + ((header & 0x10000) === 0 ? 6 : 4);
  const sideLength = highRate ? (mono ? 17 : 32) : mono ? 9 : 17;
  if (sideStart + sideLength > end) validationError();

  // A Layer III granule contains at most 288 pairs of spectral values.
  // Some decoders conceal invalid side information by emitting silence.
  const granules = (mono ? 1 : 2) * (highRate ? 2 : 1);
  const granuleBits = highRate ? 59 : 63;
  let bigValuesBit = highRate ? (mono ? 30 : 32) : mono ? 21 : 22;
  for (let index = 0; index < granules; index++, bigValuesBit += granuleBits) {
    const word = bytes.readUInt16BE(sideStart + Math.floor(bigValuesBit / 8));
    const bigValues = (word >>> (7 - (bigValuesBit % 8))) & 511;
    if (bigValues > 288) validationError();
  }
}

export function normalizeMusicUpload(
  bytes: Buffer,
  filename: string,
  mimeType: string,
) {
  if (
    bytes.length > MAX_MUSIC_BYTES ||
    !/\.mp3$/i.test(filename) ||
    !musicTypes.has(mimeType)
  ) {
    validationError();
  }
  const start = audioStart(bytes);
  const tagAt = bytes.length - 128;
  const end =
    tagAt >= start && bytes.toString("ascii", tagAt, tagAt + 3) === "TAG"
      ? tagAt
      : bytes.length;
  let frames = 0;
  for (let offset = start; offset < end; frames++) {
    if (offset + 4 > end) validationError();
    const header = bytes.readUInt32BE(offset);
    const version = (header >>> 19) & 3;
    const layer = (header >>> 17) & 3;
    const highRate = version === 3;
    const bitRate = (highRate ? mpeg1BitRates : mpeg2BitRates)[
      (header >>> 12) & 15
    ];
    const sampleRate =
      (sampleRates[(header >>> 10) & 3] ?? 0) /
      (highRate ? 1 : version === 2 ? 2 : 4);
    if (
      header >>> 21 !== 0x7ff ||
      version === 1 ||
      layer !== 1 ||
      !bitRate ||
      !sampleRate
    ) {
      validationError();
    }
    const nextOffset =
      offset +
      Math.floor(((highRate ? 144000 : 72000) * bitRate) / sampleRate) +
      ((header >>> 9) & 1);
    if (nextOffset > end) validationError();
    validateSideInformation(bytes, offset, nextOffset, header, highRate);
    offset = nextOffset;
  }
  if (frames < 2) validationError();
  return bytes.subarray(start, end);
}

export async function verifyMusicDecodes(bytes: Buffer) {
  const decoder = new MPEGDecoder({ enableGapless: false });
  await decoder.ready;
  let totalSamples = 0;
  const chunkSize = 16_384;
  try {
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      const { errors, samplesDecoded } = decoder.decode(
        bytes.subarray(offset, offset + chunkSize),
      );
      if (errors.length) validationError();
      totalSamples += samplesDecoded;
      await setImmediate();
    }
    if (!totalSamples) validationError();
  } finally {
    decoder.free();
  }
}
