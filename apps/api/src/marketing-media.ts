import type { ArtifactStore } from "@althius/adapter-kit";
import type { Actor, MarketingMediaUploadResult, MarketingPostPlatform } from "@althius/contracts";
import {
  checkMarketingMedia,
  inferMarketingMediaType,
  MARKETING_MEDIA_MAX_IMAGE_BYTES,
  MARKETING_MEDIA_MAX_VIDEO_BYTES,
  MARKETING_MEDIA_UPLOAD_PATH,
  MARKETING_POST_PLATFORMS,
} from "@althius/contracts";
import { AttachmentValidationError } from "@althius/core";
import type { PrismaClient } from "@althius/db";
import { runAsTenant } from "@althius/db";
import type { Hono } from "hono";
import { createMarketingMediaArtifact } from "./artifacts.js";
import { cancelBody } from "./http-body.js";

const MAX_BODY_BYTES = Math.max(MARKETING_MEDIA_MAX_IMAGE_BYTES, MARKETING_MEDIA_MAX_VIDEO_BYTES);

const ERRORS = {
  type: "Use a JPEG or PNG image, or an MP4 video (MOV is accepted for Instagram).",
  empty: "The file is empty.",
  too_large_image: `Images can be at most ${MARKETING_MEDIA_MAX_IMAGE_BYTES / (1024 * 1024)} MB.`,
  too_large_video: `Videos can be at most ${MARKETING_MEDIA_MAX_VIDEO_BYTES / (1024 * 1024)} MB.`,
} as const;

/** The file's leading bytes must match the type the client declared. */
export function sniffMarketingMediaType(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (bytes.length >= 12 && String.fromCharCode(...bytes.subarray(4, 8)) === "ftyp") {
    const brand = String.fromCharCode(...bytes.subarray(8, 12));
    return brand === "qt  " ? "video/quicktime" : "video/mp4";
  }
  return null;
}

async function readBounded(body: ReadableStream<Uint8Array>, maxBytes: number) {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        cancelBody(reader);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function decodeFileName(raw: string | null): string {
  if (!raw) return "media";
  try {
    const safe = [...decodeURIComponent(raw)]
      .map((ch) => (ch.charCodeAt(0) < 32 || ch === "/" || ch === "\\" ? "_" : ch))
      .join("")
      .trim();
    return safe || "media";
  } catch {
    return "media";
  }
}

/**
 * `POST /api/marketing/media`: the raw file as the request body (content-type = its media type,
 * `x-file-name` = URL-encoded name, optional `x-marketing-platform`). A raw body, not base64 in
 * an RPC call, so the browser can report upload progress and videos fit.
 * Stores an Artifact; publish time signs a short-lived public URL for it.
 */
export function mountMarketingMediaRoute(
  app: Hono,
  deps: {
    prisma: PrismaClient;
    artifacts: ArtifactStore;
    enabled: () => boolean;
  },
  authenticate: (request: Request) => Promise<Actor | null>,
) {
  app.post(MARKETING_MEDIA_UPLOAD_PATH, async (c) => {
    const request = c.req.raw;
    if (!deps.enabled()) {
      cancelBody(request.body);
      return c.json({ error: "Not found" }, 404);
    }
    const actor = await authenticate(request);
    if (!actor) {
      cancelBody(request.body);
      return c.json({ error: "Unauthorized" }, 401);
    }
    const reported = request.headers.get("content-type")?.split(";")[0] ?? "";
    const name = decodeFileName(request.headers.get("x-file-name"));
    const mimeType = inferMarketingMediaType(name, reported);
    const platformHeader = request.headers.get("x-marketing-platform") ?? "instagram";
    const platform = (MARKETING_POST_PLATFORMS as readonly string[]).includes(platformHeader)
      ? (platformHeader as MarketingPostPlatform)
      : "instagram";
    const declared = Number(request.headers.get("content-length") ?? Number.NaN);
    if (!request.body || !Number.isFinite(declared)) {
      cancelBody(request.body);
      return c.json({ error: ERRORS.empty }, 411);
    }
    const early = checkMarketingMedia({ platform, mimeType, size: declared });
    if (!early.ok) {
      cancelBody(request.body);
      return c.json(
        { error: ERRORS[early.code], code: early.code },
        early.code === "type" ? 415 : 413,
      );
    }
    const bytes = await readBounded(request.body, MAX_BODY_BYTES);
    if (!bytes) return c.json({ error: ERRORS.too_large_video, code: "too_large_video" }, 413);
    const check = checkMarketingMedia({ platform, mimeType, size: bytes.byteLength });
    if (!check.ok) {
      return c.json(
        { error: ERRORS[check.code], code: check.code },
        check.code === "type" ? 415 : 413,
      );
    }
    const sniffed = sniffMarketingMediaType(bytes);
    const consistent =
      sniffed === mimeType || (sniffed === "video/mp4" && mimeType === "video/quicktime");
    if (!consistent) return c.json({ error: ERRORS.type, code: "type" }, 415);
    try {
      const artifact = await runAsTenant(actor, () =>
        createMarketingMediaArtifact({ prisma: deps.prisma, artifacts: deps.artifacts }, actor, {
          name,
          mimeType,
          bytes,
        }),
      );
      const result: MarketingMediaUploadResult = {
        artifactId: artifact.id,
        name: artifact.name,
        mimeType,
        size: artifact.size,
        kind: check.kind,
      };
      return c.json(result);
    } catch (error) {
      if (error instanceof AttachmentValidationError) {
        return c.json({ error: error.message }, 409);
      }
      throw error;
    }
  });
}
