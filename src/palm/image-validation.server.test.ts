import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { validateAndNormalizePalmImage } from "./image-validation.server";

const image = (width: number, height: number, format: "jpeg" | "png" | "webp") =>
  sharp({ create: { width, height, channels: 3, background: "white" } })
    .toFormat(format)
    .toBuffer();
const url = (mime: string, bytes: Buffer) =>
  "data:image/" + mime + ";base64," + bytes.toString("base64");

describe("Palm server-side image decoding", () => {
  it.each(["jpeg", "png", "webp"] as const)("fully decodes and normalizes %s", async (format) => {
    const normalized = await validateAndNormalizePalmImage(
      url(format, await image(640, 640, format)),
    );
    const result = await sharp(Buffer.from(normalized.split(",")[1]!, "base64")).metadata();
    expect(result).toMatchObject({ format: "jpeg", width: 640, height: 640 });
  });

  it.each([
    "data:image/png;base64,",
    "data:image/jpeg;base64,////a",
    "data:image/jpeg;base64,@@==",
    "data:image/jpeg;base64,/x==",
    "data:image/gif;base64,R0lGODlh",
    "data:image/jpeg;base64,YQ==",
  ])("rejects malformed or unsupported payload %s", async (input) => {
    await expect(validateAndNormalizePalmImage(input)).rejects.toMatchObject({
      code: "validation_error",
    });
  });

  it("rejects mismatched signatures, truncated data and torn compressed pixels", async () => {
    const jpeg = await image(640, 640, "jpeg");
    const damaged = Buffer.concat([jpeg.subarray(0, 300), jpeg.subarray(-2)]);
    for (const input of [url("png", jpeg), url("jpeg", jpeg.subarray(0, -2)), url("jpeg", damaged)])
      await expect(validateAndNormalizePalmImage(input)).rejects.toMatchObject({
        code: "validation_error",
      });
  });

  it.each([
    [639, 640],
    [4097, 640],
    [2500, 2000],
  ])("rejects invalid dimensions %i × %i", async (width, height) => {
    await expect(
      validateAndNormalizePalmImage(url("png", await image(width, height, "png"))),
    ).rejects.toMatchObject({ code: "validation_error" });
  });

  it("rejects decoded byte counts over 10 MiB before decoding", async () => {
    await expect(
      validateAndNormalizePalmImage(url("jpeg", Buffer.alloc(10 * 1024 * 1024 + 1))),
    ).rejects.toMatchObject({ code: "validation_error" });
  });
});
