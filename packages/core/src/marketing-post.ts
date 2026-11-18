const PRIVATE_IPV4 = /^(?:10\.|127\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.|0\.)/;

/**
 * Checks that `rawUrl` is a public HTTPS URL reachable by external platforms
 * (Meta/Instagram, LinkedIn) to fetch media artifacts. Rejects HTTP, localhost,
 * loopback IPv6, private RFC1918/link-local IPs, and `.local`/`.internal` hosts.
 */
export function isPublicApiUrl(rawUrl: string | null | undefined): boolean {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase();
  if (!host) return false;
  if (
    host === "localhost" ||
    host === "::1" ||
    host === "[::1]" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    PRIVATE_IPV4.test(host)
  ) {
    return false;
  }
  return host.includes(".");
}

export type PostHashPayloadInput = {
  channelId: string | null;
  platform: string;
  format: string;
  title: string | null;
  caption: string;
  hashtags: readonly string[];
  assets: ReadonlyArray<{
    artifactId: string | null;
    url: string | null;
    mimeType: string;
    order: number;
  }>;
};

/**
 * Deterministic canonical JSON payload hashed on approval (`approvedHash`).
 * Deliberately excludes `scheduledAt` so human rescheduling keeps approval valid.
 */
export function canonicalPostApprovalPayload(input: PostHashPayloadInput): string {
  return JSON.stringify({
    channelId: input.channelId ?? null,
    platform: input.platform,
    format: input.format,
    title: input.title ?? null,
    caption: input.caption,
    hashtags: [...input.hashtags],
    assets: [...input.assets]
      .sort((a, b) => a.order - b.order)
      .map((asset) => ({
        artifactId: asset.artifactId ?? null,
        url: asset.url ?? null,
        mimeType: asset.mimeType,
        order: asset.order,
      })),
  });
}
