import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import sharp from "sharp";

let decode: (bytes: Uint8Array) => Promise<Buffer>;
test.beforeAll(() => {
  const directory = process.env.CABINET_TEST_LIB_ROOT ?? resolve(__dirname, "../../lib/partner-cabinet");
  decode = (createRequire(__filename)(resolve(directory, "image.ts")) as { decodeLockerImage: typeof decode }).decodeLockerImage;
});
const input = (width = 12, height = 8) => sharp({ create: { width, height, channels: 3, background: { r: 12, g: 34, b: 56 } } });
const rejected = (bytes: Uint8Array) => expect(decode(bytes)).rejects.toMatchObject({ status: 400, code: "INVALID_IMAGE" });

test("actual Sharp PNG and JPEG inputs decode and re-encode to bounded static WebP", async () => {
  for (const bytes of [await input().png().toBuffer(), await input().jpeg().toBuffer()]) {
    const result = await decode(bytes);
    const metadata = await sharp(result).metadata();
    expect(metadata).toMatchObject({ format: "webp", width: 12, height: 8 });
    expect(metadata.pages ?? 1).toBe(1);
    expect(result.length).toBeLessThanOrEqual(2 * 1024 * 1024);
    expect(result.equals(bytes)).toBe(false);
  }
});

test("actual decoder auto-rotates and removes EXIF, embedded identity metadata and ICC", async () => {
  const bytes = await input(20, 10).withMetadata({
    orientation: 6, exif: { IFD0: { Artist: "Synthetic test author", Copyright: "Synthetic private metadata" } },
  }).jpeg().toBuffer();
  expect((await sharp(bytes).metadata()).exif).toBeDefined();
  const result = await decode(bytes);
  const metadata = await sharp(result).metadata();
  expect(metadata).toMatchObject({ format: "webp", width: 10, height: 20 });
  expect(metadata.exif).toBeUndefined();
  expect(metadata.icc).toBeUndefined();
  expect(metadata.orientation).toBeUndefined();
  expect(result.toString("latin1")).not.toContain("Synthetic test author");
});

test("decoder resizes accepted images inside2400px without enlarging small inputs", async () => {
  const result = await decode(await input(3200, 2).png().toBuffer());
  const metadata = await sharp(result).metadata();
  expect(metadata.width).toBe(2400);
  expect(metadata.height).toBeLessThanOrEqual(2400);
  expect(result.length).toBeLessThanOrEqual(2 * 1024 * 1024);
});

test("SVG, HTML, unsupported formats and truncated trusted magic fail closed", async () => {
  const png = await input().png().toBuffer();
  for (const bytes of [
    Buffer.alloc(0), Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"),
    Buffer.from("<html>not an image</html>"), Buffer.from("GIF89a"), png.subarray(0, 24),
    Buffer.from([255, 216, 255]), Buffer.from("RIFF0000WEBP"),
  ]) await rejected(bytes);
});

test("4MiB input,6000px dimension and20Mpx decode limits are enforced", async () => {
  const oversized = Buffer.alloc(4 * 1024 * 1024 + 1);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(oversized);
  await rejected(oversized);
  await rejected(await input(6001, 1).png().toBuffer());
  await rejected(await input(4500, 4500).png().toBuffer());
});
