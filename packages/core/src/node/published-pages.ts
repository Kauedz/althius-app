import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { redactSecrets } from "../events.js";
import { MAX_PUBLISHED_FILES, MAX_PUBLISHED_TOTAL_BYTES } from "../published-pages.js";

const STATIC_MIME_BY_EXT: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

const TEXT_EXTENSIONS = new Set([
  ".html",
  ".htm",
  ".css",
  ".js",
  ".mjs",
  ".json",
  ".svg",
  ".txt",
  ".csv",
  ".map",
]);

const LITERAL_SECRET_PATTERNS = [
  /\bsk-(?:live|test|proj)-[A-Za-z0-9_-]{12,}/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\be2b_[A-Za-z0-9_-]{16,}/,
  /\bapify_api_[A-Za-z0-9_-]{16,}/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
];

export type PublishedBundleErrorCode =
  | "INVALID_BUNDLE"
  | "UNSAFE_TYPE"
  | "LIMIT_EXCEEDED"
  | "SECRET_DETECTED";

export class PublishedBundleError extends Error {
  constructor(
    public readonly code: PublishedBundleErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "PublishedBundleError";
  }
}

export interface ValidatedPublishedFile {
  path: string;
  mimeType: string;
  bytes: Uint8Array;
  sha256: string;
}

export interface ValidatedPublishedBundle {
  files: ValidatedPublishedFile[];
  fileCount: number;
  totalBytes: number;
  contentHash: string;
}

function normalizeBundlePath(rawPath: string): string {
  if (!rawPath || rawPath.includes("\0") || rawPath.includes("\\")) {
    throw new PublishedBundleError("INVALID_BUNDLE", "Invalid published file path");
  }
  const stripped = rawPath.replace(/^(?:\.\/)+/, "");
  if (!stripped || stripped.startsWith("/")) {
    throw new PublishedBundleError("INVALID_BUNDLE", "Published file paths must be relative");
  }
  const normalized = path.posix.normalize(stripped);
  if (
    !normalized ||
    normalized === "." ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    normalized.startsWith("/")
  ) {
    throw new PublishedBundleError("INVALID_BUNDLE", "Published file path escapes bundle root");
  }
  return normalized;
}

export function validatePublishedBundle(
  entries: ReadonlyArray<{ path: string; bytes: Uint8Array }>,
  knownSecrets: readonly string[],
): ValidatedPublishedBundle {
  if (entries.length === 0) {
    throw new PublishedBundleError("INVALID_BUNDLE", "Published bundle cannot be empty");
  }
  if (entries.length > MAX_PUBLISHED_FILES) {
    throw new PublishedBundleError(
      "LIMIT_EXCEEDED",
      `Published bundle exceeds file count limit of ${MAX_PUBLISHED_FILES}`,
    );
  }

  const seen = new Set<string>();
  let totalBytes = 0;
  const files: ValidatedPublishedFile[] = [];

  for (const entry of entries) {
    const normalized = normalizeBundlePath(entry.path);
    if (seen.has(normalized)) {
      throw new PublishedBundleError("INVALID_BUNDLE", `Duplicate file path: ${normalized}`);
    }
    seen.add(normalized);

    const ext = path.posix.extname(normalized).toLowerCase();
    const mimeType = STATIC_MIME_BY_EXT[ext];
    if (!mimeType) {
      throw new PublishedBundleError(
        "UNSAFE_TYPE",
        `Unsupported file type for published page: ${normalized}`,
      );
    }

    totalBytes += entry.bytes.byteLength;
    if (totalBytes > MAX_PUBLISHED_TOTAL_BYTES) {
      throw new PublishedBundleError(
        "LIMIT_EXCEEDED",
        `Published bundle exceeds size limit of ${MAX_PUBLISHED_TOTAL_BYTES} bytes`,
      );
    }

    if (TEXT_EXTENSIONS.has(ext)) {
      const text = Buffer.from(entry.bytes).toString("utf8");
      if (knownSecrets.length > 0 && redactSecrets(text, knownSecrets) !== text) {
        throw new PublishedBundleError(
          "SECRET_DETECTED",
          `Refused to publish because ${normalized} contains a configured secret`,
        );
      }
      for (const pattern of LITERAL_SECRET_PATTERNS) {
        if (pattern.test(text)) {
          throw new PublishedBundleError(
            "SECRET_DETECTED",
            `Refused to publish because ${normalized} contains a secret or credential pattern`,
          );
        }
      }
    }

    const sha256 = createHash("sha256").update(entry.bytes).digest("hex");
    files.push({ path: normalized, mimeType, bytes: entry.bytes, sha256 });
  }

  if (!seen.has("index.html")) {
    throw new PublishedBundleError("INVALID_BUNDLE", "Published bundle must include index.html");
  }

  files.sort((a, b) => a.path.localeCompare(b.path));
  const manifest = createHash("sha256");
  for (const file of files) {
    manifest.update(`${file.path}:${file.sha256}\n`);
  }

  return {
    files,
    fileCount: files.length,
    totalBytes,
    contentHash: manifest.digest("hex"),
  };
}

export function generatePublishedSlug(): string {
  return randomBytes(12).toString("base64url");
}

interface SerializedPublishedBundle {
  version: 1;
  files: Array<{ path: string; mimeType: string; base64: string }>;
}

export function serializePublishedBundle(bundle: ValidatedPublishedBundle): Uint8Array {
  const payload: SerializedPublishedBundle = {
    version: 1,
    files: bundle.files.map((file) => ({
      path: file.path,
      mimeType: file.mimeType,
      base64: Buffer.from(file.bytes).toString("base64"),
    })),
  };
  return Buffer.from(JSON.stringify(payload), "utf8");
}

export function parsePublishedBundle(
  rawBytes: Uint8Array,
): Map<string, { mimeType: string; bytes: Uint8Array }> {
  const parsed = JSON.parse(Buffer.from(rawBytes).toString("utf8")) as SerializedPublishedBundle;
  if (parsed?.version !== 1 || !Array.isArray(parsed.files)) {
    throw new Error("Invalid published page bundle");
  }
  const map = new Map<string, { mimeType: string; bytes: Uint8Array }>();
  for (const file of parsed.files) {
    map.set(file.path, {
      mimeType: file.mimeType,
      bytes: Buffer.from(file.base64, "base64"),
    });
  }
  return map;
}
