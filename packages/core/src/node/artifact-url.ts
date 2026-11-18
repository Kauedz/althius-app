import { createHmac, timingSafeEqual } from "node:crypto";

export const ARTIFACT_DOWNLOAD_PATH_PREFIX = "/api/artifacts/";
export const ARTIFACT_DOWNLOAD_DEFAULT_TTL_MS = 15 * 60_000;
const MAX_ARTIFACT_DOWNLOAD_TTL_MS = ARTIFACT_DOWNLOAD_DEFAULT_TTL_MS;
export type ArtifactDownloadFormat = "jpeg";
const ARTIFACT_REF_PATTERN =
  /^(?:artifact:\/\/|(?:[^?#\s]+\/)?attachments\/)([a-zA-Z0-9_-]{8,})(?:\.[a-z0-9]+)?$/i;

/** Parse an `artifact://<id>` or `[.../ ]attachments/<id>[.ext]` reference into its artifact id. */
export function parseArtifactRef(value: string): string | undefined {
  const trimmed = value.trim();
  if (/^https?:\/\//i.test(trimmed)) return undefined;
  const match = ARTIFACT_REF_PATTERN.exec(trimmed);
  return match?.[1] || undefined;
}

function artifactSigningKey(secret: string): Buffer {
  return createHmac("sha256", secret).update("althius-artifact-download-v1").digest();
}

function artifactTokenSignature(
  secret: string,
  artifactId: string,
  expiresAtMs: number,
  fmt?: ArtifactDownloadFormat,
): string {
  const payload = fmt ? `${artifactId}:${expiresAtMs}:${fmt}` : `${artifactId}:${expiresAtMs}`;
  return createHmac("sha256", artifactSigningKey(secret)).update(payload).digest("base64url");
}

/**
 * Build a short-lived HMAC-signed URL so an approved external connector (such as
 * Instagram or Canva) can fetch a run's artifact without holding user cookies.
 */
export function signArtifactDownloadUrl(input: {
  baseUrl: string;
  secret: string;
  artifactId: string;
  expiresInMs?: number;
  format?: ArtifactDownloadFormat;
  now?: number;
}): string | undefined {
  const trimmedBase = input.baseUrl.trim().replace(/\/+$/, "");
  const secret = input.secret.trim();
  const artifactId = input.artifactId.trim();
  if (!trimmedBase || !secret || !/^[a-zA-Z0-9_-]{8,}$/.test(artifactId)) return undefined;
  let origin: string;
  try {
    origin = new URL(trimmedBase).origin;
  } catch {
    return undefined;
  }
  const now = input.now ?? Date.now();
  const ttl = Math.min(
    Math.max(1_000, input.expiresInMs ?? ARTIFACT_DOWNLOAD_DEFAULT_TTL_MS),
    MAX_ARTIFACT_DOWNLOAD_TTL_MS,
  );
  const exp = Math.floor(now + ttl);
  const url = new URL(`${ARTIFACT_DOWNLOAD_PATH_PREFIX}${encodeURIComponent(artifactId)}`, origin);
  if (input.format === "jpeg") url.searchParams.set("fmt", "jpeg");
  url.searchParams.set("exp", String(exp));
  url.searchParams.set(
    "sig",
    artifactTokenSignature(secret, artifactId, exp, input.format === "jpeg" ? "jpeg" : undefined),
  );
  return url.toString();
}

/** Verify a signed artifact download token in constant time. */
export function verifyArtifactDownloadToken(input: {
  secret: string;
  artifactId: string;
  exp: string | null | undefined;
  sig: string | null | undefined;
  fmt?: string | null | undefined;
  now?: number;
}): boolean {
  const secret = input.secret.trim();
  const artifactId = input.artifactId.trim();
  const expRaw = input.exp?.trim() ?? "";
  const sig = input.sig?.trim() ?? "";
  const fmtRaw = input.fmt?.trim() ?? "";
  if (fmtRaw !== "" && fmtRaw !== "jpeg") return false;
  if (!secret || !/^[a-zA-Z0-9_-]{8,}$/.test(artifactId) || !/^\d+$/.test(expRaw) || !sig) {
    return false;
  }
  const expiresAtMs = Number(expRaw);
  const now = input.now ?? Date.now();
  if (
    !Number.isSafeInteger(expiresAtMs) ||
    expiresAtMs < now ||
    expiresAtMs > now + MAX_ARTIFACT_DOWNLOAD_TTL_MS
  ) {
    return false;
  }
  const expected = Buffer.from(
    artifactTokenSignature(secret, artifactId, expiresAtMs, fmtRaw === "jpeg" ? "jpeg" : undefined),
    "utf8",
  );
  const actual = Buffer.from(sig, "utf8");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
