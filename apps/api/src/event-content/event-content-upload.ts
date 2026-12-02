import sharp from "sharp";
import { validationError } from "../auth/auth-errors.js";
import { MAX_VENUE_ASSET_BYTES } from "./event-content.validation.js";

// Venue uploads support only JPEG, PNG and WebP through sharp.
sharp.block({ operation: ["VipsForeignLoadSvg"] });

const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);
const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

function matchesRasterSignature(
  buffer: Buffer,
  format: "jpeg" | "png" | "webp",
): boolean {
  switch (format) {
    case "jpeg":
      return buffer.subarray(0, JPEG_SIGNATURE.length).equals(JPEG_SIGNATURE);
    case "png":
      return buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);
    case "webp":
      return (
        buffer.subarray(0, 4).toString("latin1") === "RIFF" &&
        buffer.subarray(8, 12).toString("latin1") === "WEBP"
      );
  }
}

export async function normalizeVenueUpload(source: {
  buffer: Buffer;
  filename: string;
  mimetype: string;
}) {
  const { buffer, filename, mimetype } = source;
  if (!buffer.length || buffer.length > MAX_VENUE_ASSET_BYTES)
    validationError();
  const ext = /\.([a-z]+)$/i.exec(filename)?.[1]?.toLowerCase();
  if (ext === "pdf") {
    if (
      mimetype !== "application/pdf" ||
      !/^%PDF-1\.[0-9]/.test(buffer.subarray(0, 8).toString("ascii")) ||
      !/%%EOF\s*$/.test(buffer.subarray(-1024).toString("latin1"))
    )
      validationError();
    return { kind: "PDF", mimeType: "application/pdf", bytes: buffer } as const;
  }
  const expected =
    ext === "jpg" || ext === "jpeg"
      ? "jpeg"
      : ext === "png"
        ? "png"
        : ext === "webp"
          ? "webp"
          : null;
  if (
    !expected ||
    mimetype !== `image/${expected}` ||
    !matchesRasterSignature(buffer, expected)
  ) {
    validationError();
  }
  try {
    const image = sharp(buffer, {
      limitInputPixels: 20_000_000,
      failOn: "warning",
    });
    const metadata = await image.metadata();
    if (
      metadata.format !== expected ||
      (metadata.pages ?? 1) > 1 ||
      !metadata.width ||
      !metadata.height
    )
      validationError();
    const bytes = await image.rotate().png().toBuffer();
    if (bytes.length > MAX_VENUE_ASSET_BYTES) validationError();
    return { kind: "IMAGE", mimeType: "image/png", bytes } as const;
  } catch {
    validationError();
  }
}
