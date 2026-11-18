import type { ArtifactStore } from "@althius/adapter-kit";
import { createAdapterContext } from "@althius/adapter-kit";
import { PUBLISHED_PAGE_CSP } from "@althius/core";
import { parsePublishedBundle } from "@althius/core/node/published-pages";
import type { PrismaClient } from "@althius/db";
import { runAsSystem } from "@althius/db";
import type { Hono } from "hono";

const SLUG_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 120;

interface RateEntry {
  windowStart: number;
  count: number;
}

function clientIpKey(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = headers.get("x-real-ip")?.trim();
  return forwarded || realIp || "local";
}

function normalizeAssetPath(rawPath: string | undefined): string | null {
  if (!rawPath) return "index.html";
  const stripped = rawPath.replace(/^\/+/, "");
  if (!stripped) return "index.html";
  if (stripped.includes("\0") || stripped.includes("\\") || stripped.includes("..")) {
    return null;
  }
  return stripped;
}

export function mountPublishedPagesRoute(
  app: Hono,
  deps: {
    prisma: PrismaClient;
    artifacts: ArtifactStore;
    enabled: boolean;
    now?: () => number;
  },
): void {
  const rateBuckets = new Map<string, RateEntry>();
  const now = deps.now ?? Date.now;

  const allowRate = (key: string): boolean => {
    const t = now();
    const current = rateBuckets.get(key);
    if (!current || t - current.windowStart >= RATE_WINDOW_MS) {
      if (rateBuckets.size > 4_000) rateBuckets.clear();
      rateBuckets.set(key, { windowStart: t, count: 1 });
      return true;
    }
    if (current.count >= RATE_MAX_REQUESTS) return false;
    current.count += 1;
    return true;
  };

  const handleRequest = async (
    c: Parameters<Parameters<Hono["get"]>[1]>[0],
    assetSubpath?: string,
  ) => {
    if (!deps.enabled) return c.notFound();
    const slug = c.req.param("slug") ?? "";
    if (!SLUG_PATTERN.test(slug)) return c.notFound();

    const rateKey = `${clientIpKey(c.req.raw.headers)}:${slug}`;
    if (!allowRate(rateKey)) {
      return c.text("Rate limit exceeded", 429, { "Cache-Control": "no-store" });
    }

    const assetPath = normalizeAssetPath(assetSubpath);
    if (!assetPath) return c.notFound();

    const row = await runAsSystem("published-page-public-read", () =>
      deps.prisma.publishedPage.findFirst({
        where: { slug, status: "live" },
        select: { id: true, spaceId: true, botId: true, storageKey: true },
      }),
    );
    if (!row) return c.notFound();

    let bundleBytes: Uint8Array;
    try {
      const adapterContext = createAdapterContext(
        { spaceId: row.spaceId, userId: "published-public" },
        row.botId,
        `published-serve:${row.id}`,
        c.req.raw.signal,
      );
      bundleBytes = await deps.artifacts.get(row.storageKey, adapterContext);
    } catch {
      return c.notFound();
    }

    let file: { mimeType: string; bytes: Uint8Array } | undefined;
    try {
      const bundleMap = parsePublishedBundle(bundleBytes);
      file = bundleMap.get(assetPath);
    } catch {
      return c.notFound();
    }
    if (!file) return c.notFound();

    return new Response(new Uint8Array(file.bytes), {
      status: 200,
      headers: {
        "Content-Type": file.mimeType,
        "Content-Security-Policy": PUBLISHED_PAGE_CSP,
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow",
        "Cache-Control": "public, max-age=60",
      },
    });
  };

  app.get("/api/p/:slug", (c) => handleRequest(c));
  app.get("/api/p/:slug/*", (c) => {
    const slug = c.req.param("slug") ?? "";
    const prefix = `/api/p/${slug}/`;
    const reqPath = new URL(c.req.url).pathname;
    const remainder = reqPath.startsWith(prefix) ? reqPath.slice(prefix.length) : "";
    return handleRequest(c, remainder);
  });
}
