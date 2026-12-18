import sharp from "sharp";
import { AppError } from "../lib/app-error";

const maxBytes = 10 * 1024 * 1024;
const maxPixels = 2048 * 2048;
const maxDimension = 4096;
const pngSignature = Buffer.from("89504e470d0a1a0a", "hex");
const pngEnd = Buffer.from("0000000049454e44ae426082", "hex");
let pendingDecodes = 0;

function invalidImage(): never {
  throw new AppError(
    "validation_error",
    "Choose a complete JPEG, PNG, or WebP palm photo within the size and dimension limits.",
  );
}

function matchesFormat(bytes: Buffer, format: string) {
  if (format === "jpeg") {
    return (
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff &&
      bytes.at(-2) === 0xff &&
      bytes.at(-1) === 0xd9
    );
  }
  if (format === "png")
    return bytes.subarray(0, 8).equals(pngSignature) && bytes.subarray(-12).equals(pngEnd);
  return (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP" &&
    bytes.readUInt32LE(4) === bytes.length - 8
  );
}

export async function validateAndNormalizePalmImage(image: string) {
  if (image.length > 14_000_000) invalidImage();
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(image);
  if (!match?.[1] || !match[2] || match[2].length % 4 !== 0) invalidImage();
  const [, format, encoded] = match;
  const byteLength =
    (encoded.length / 4) * 3 - (encoded.endsWith("==") ? 2 : Number(encoded.endsWith("=")));
  if (!byteLength || byteLength > maxBytes) invalidImage();
  const bytes = Buffer.from(encoded, "base64");
  if (
    bytes.length !== byteLength ||
    bytes.toString("base64") !== encoded ||
    !matchesFormat(bytes, format)
  )
    invalidImage();

  if (pendingDecodes >= 2)
    throw new AppError("conflict", "The photo service is busy. Try again shortly.");
  pendingDecodes += 1;
  try {
    const decoder = sharp(bytes, {
      failOn: "warning",
      limitInputPixels: maxPixels,
      sequentialRead: true,
    });
    const { format: decodedFormat, width, height, pages } = await decoder.metadata();
    if (
      decodedFormat !== format ||
      !width ||
      !height ||
      (pages ?? 1) !== 1 ||
      Math.min(width, height) < 640 ||
      Math.max(width, height) > maxDimension ||
      width * height > maxPixels
    )
      invalidImage();
    // Re-encoding forces full pixel decoding and removes metadata before transmission.
    const normalized = await decoder
      .rotate()
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 94 })
      .timeout({ seconds: 5 })
      .toBuffer();
    if (!normalized.length || normalized.length > maxBytes) invalidImage();
    return "data:image/jpeg;base64," + normalized.toString("base64");
  } catch {
    return invalidImage();
  } finally {
    pendingDecodes -= 1;
  }
}
