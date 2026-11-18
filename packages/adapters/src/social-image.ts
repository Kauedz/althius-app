import { AttachmentValidationError, looksLikeSvgBytes, sanitizeSvgBytes } from "@althius/core";

const MIN_SOCIAL_ASPECT_RATIO = 4 / 5 - 0.005;
const MAX_SOCIAL_ASPECT_RATIO = 1.91 + 0.005;
const MIN_SOCIAL_WIDTH_PX = 1080;
const MAX_SOCIAL_WIDTH_PX = 1440;
const MAX_SOCIAL_JPEG_BYTES = 8 * 1024 * 1024;
const MAX_CACHE_ENTRIES = 50;

const convertedJpegCache = new Map<string, Uint8Array>();

/** Raised when an image cannot satisfy social publishing requirements (e.g. aspect ratio or size). */
export class SocialImageValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SocialImageValidationError";
  }
}

function rememberCachedJpeg(cacheKey: string, bytes: Uint8Array): void {
  if (convertedJpegCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = convertedJpegCache.keys().next().value;
    if (oldest) convertedJpegCache.delete(oldest);
  }
  convertedJpegCache.set(cacheKey, bytes);
}

/**
 * Convert an image artifact (PNG, WebP, GIF, or JPEG) into an Instagram-safe opaque JPEG:
 * 1080–1440px wide, no alpha channel (flattened onto white), aspect ratio within 4:5 to 1.91:1,
 * and at most 8 MB. Rejects out-of-range aspect ratios instead of silently cropping.
 */
export async function convertArtifactToSocialJpeg(
  bytes: Uint8Array,
  cacheKey?: string,
  mimeType?: string,
): Promise<Uint8Array> {
  if (cacheKey) {
    const cached = convertedJpegCache.get(cacheKey);
    if (cached) return cached;
  }

  let inputBytes = bytes;
  if (mimeType === "image/svg+xml" || looksLikeSvgBytes(bytes)) {
    try {
      inputBytes = sanitizeSvgBytes(bytes);
    } catch (error) {
      if (error instanceof AttachmentValidationError) {
        throw new SocialImageValidationError(error.message);
      }
      throw error;
    }
  }

  // sharp is a native addon; load it lazily only when converting media.
  const { default: sharp } = await import("sharp");
  let metadata: { width?: number; height?: number };
  try {
    metadata = await sharp(Buffer.from(inputBytes)).metadata();
  } catch {
    throw new SocialImageValidationError("Artifact is not a supported image for JPEG conversion.");
  }

  const width = metadata.width;
  const height = metadata.height;
  if (!width || !height) {
    throw new SocialImageValidationError("Image dimensions could not be read.");
  }

  const ratio = width / height;
  if (ratio < MIN_SOCIAL_ASPECT_RATIO || ratio > MAX_SOCIAL_ASPECT_RATIO) {
    throw new SocialImageValidationError(
      `Image aspect ratio (${width}x${height}) is outside Instagram's supported 4:5 to 1.91:1 range.`,
    );
  }

  const targetWidth = Math.min(MAX_SOCIAL_WIDTH_PX, Math.max(MIN_SOCIAL_WIDTH_PX, width));
  let output = await sharp(Buffer.from(inputBytes))
    .rotate()
    .flatten({ background: "#ffffff" })
    .resize({ width: targetWidth, withoutEnlargement: false })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();

  if (output.byteLength > MAX_SOCIAL_JPEG_BYTES) {
    output = await sharp(Buffer.from(inputBytes))
      .rotate()
      .flatten({ background: "#ffffff" })
      .resize({ width: targetWidth, withoutEnlargement: false })
      .jpeg({ quality: 70, mozjpeg: true })
      .toBuffer();
  }

  if (output.byteLength > MAX_SOCIAL_JPEG_BYTES) {
    throw new SocialImageValidationError("Converted JPEG exceeds the 8 MB limit.");
  }

  const result = new Uint8Array(output);
  if (cacheKey) rememberCachedJpeg(cacheKey, result);
  return result;
}
