import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { convertArtifactToSocialJpeg, SocialImageValidationError } from "./social-image.js";

async function makePng(
  width: number,
  height: number,
  channels: 3 | 4 = 3,
  alpha = 1,
): Promise<Uint8Array> {
  return sharp({
    create: {
      width,
      height,
      channels,
      background: channels === 4 ? { r: 240, g: 32, b: 80, alpha } : { r: 240, g: 32, b: 80 },
    },
  })
    .png()
    .toBuffer();
}

describe("convertArtifactToSocialJpeg", () => {
  it("flattens PNG alpha onto white and upscales narrow images to width 1080", async () => {
    const pngWithAlpha = await makePng(600, 600, 4, 0.5);
    const jpeg = await convertArtifactToSocialJpeg(pngWithAlpha, "art-alpha:jpeg");
    const meta = await sharp(Buffer.from(jpeg)).metadata();

    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(1080);
    expect(meta.height).toBe(1080);
    expect(meta.channels).toBe(3);
    expect(meta.hasAlpha).toBe(false);
    expect(jpeg.byteLength).toBeLessThanOrEqual(8 * 1024 * 1024);

    // Cache hit returns the exact cached buffer for the same key.
    const cached = await convertArtifactToSocialJpeg(new Uint8Array([0]), "art-alpha:jpeg");
    expect(cached).toBe(jpeg);
  });

  it("downscales 3000px wide images to 1440px and preserves 4:5 (1080x1350)", async () => {
    const wide = await makePng(3000, 3000);
    const convertedWide = await convertArtifactToSocialJpeg(wide);
    const wideMeta = await sharp(Buffer.from(convertedWide)).metadata();
    expect(wideMeta.format).toBe("jpeg");
    expect(wideMeta.width).toBe(1440);
    expect(wideMeta.height).toBe(1440);
    expect(convertedWide.byteLength).toBeLessThanOrEqual(8 * 1024 * 1024);

    const portrait = await makePng(1080, 1350);
    const convertedPortrait = await convertArtifactToSocialJpeg(portrait);
    const portraitMeta = await sharp(Buffer.from(convertedPortrait)).metadata();
    expect(portraitMeta.width).toBe(1080);
    expect(portraitMeta.height).toBe(1350);
  });

  it("rejects out-of-range aspect ratios instead of silently cropping", async () => {
    const tooTall = await makePng(900, 1200); // 3:4 = 0.75 < 0.80 (4:5)
    await expect(convertArtifactToSocialJpeg(tooTall)).rejects.toThrow(SocialImageValidationError);

    const tooWide = await makePng(2400, 1000); // 2.4:1 > 1.91:1
    await expect(convertArtifactToSocialJpeg(tooWide)).rejects.toThrow(SocialImageValidationError);
  });
});
