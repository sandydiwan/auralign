import assert from "node:assert/strict";
import sharp from "sharp";

const width = 640;
const height = 720;
const formats = ["jpeg", "png", "webp"];

async function main() {
  console.log(
    JSON.stringify({
      platform: process.platform,
      architecture: process.arch,
      runtime: process.version,
      sharp: sharp.versions.sharp,
      libvips: sharp.versions.vips,
    }),
  );
  assert.equal(sharp.versions.sharp, "0.35.6");
  assert.ok(sharp.versions.vips);

  for (const format of formats) {
    const encoded = await sharp({ create: { width, height, channels: 3, background: "#357abc" } })
      .toFormat(format)
      .toBuffer();
    assert.ok(encoded.length > 0);
    const decoder = sharp(encoded, { failOn: "warning", limitInputPixels: 4_194_304 });
    assert.equal((await decoder.metadata()).format, format);
    const decoded = await decoder.raw().toBuffer({ resolveWithObject: true });
    assert.equal(decoded.info.width, width);
    assert.equal(decoded.info.height, height);
    assert.equal(decoded.data.length, width * height * decoded.info.channels);
    await assert.rejects(
      sharp(encoded.subarray(0, Math.floor(encoded.length / 2)), { failOn: "warning" })
        .raw()
        .toBuffer(),
    );
    console.log(format + ": decoded " + width + " × " + height + "; truncated image rejected");
  }
  await assert.rejects(
    sharp(Buffer.from("not image bytes"), { failOn: "warning" }).raw().toBuffer(),
  );
  console.log("Invalid image rejected. Sharp smoke test passed.");
}

main().catch((error) => {
  console.error("Sharp smoke test failed:", error);
  process.exitCode = 1;
});
