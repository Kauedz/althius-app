import {
  serializePublishedBundle,
  validatePublishedBundle,
} from "@althius/core/node/published-pages";
import { call } from "@orpc/server";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { mountPublishedPagesRoute } from "./published-pages.js";
import { createRouter, type RouterDeps } from "./router.js";

describe("F7 published pages public HTTP route and RPC", () => {
  it("returns 404 on /api/p/:slug when PUBLISHED_APPS_ENABLED is false", async () => {
    const app = new Hono();
    mountPublishedPagesRoute(app, {
      prisma: {} as never,
      artifacts: {} as never,
      enabled: false,
    });
    const res = await app.request("/api/p/abcdefghijklmnop");
    expect(res.status).toBe(404);
  });

  it("serves live bundles with sandbox CSP (without allow-same-origin) and nosniff, and 404s once unpublished", async () => {
    const bundle = validatePublishedBundle(
      [
        {
          path: "index.html",
          bytes: Buffer.from("<!doctype html><h1>Public</h1><script>1</script>"),
        },
        { path: "app.js", bytes: Buffer.from("console.log('ok');") },
      ],
      [],
    );
    const serialized = serializePublishedBundle(bundle);
    let status: "live" | "unpublished" = "live";
    const row = {
      id: "page-1",
      spaceId: "space-1",
      botId: "bot-1",
      storageKey: "art-bundle-1",
      slug: "abcdefghijklmnop",
      title: "KPI Dashboard",
      access: "link",
      get status() {
        return status;
      },
      fileCount: bundle.fileCount,
      totalBytes: bundle.totalBytes,
      contentHash: bundle.contentHash,
      publishedAt: new Date("2026-11-18T12:00:00Z"),
      unpublishedAt: null as Date | null,
      bot: { name: "Analyst" },
    };

    const prisma = {
      publishedPage: {
        findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
          if (where.slug === row.slug && (!where.status || where.status === status)) return row;
          if (where.OR && where.spaceId === row.spaceId) return row;
          return null;
        }),
        findMany: vi.fn(async ({ where }: { where: { spaceId: string } }) =>
          where.spaceId === row.spaceId ? [row] : [],
        ),
        update: vi.fn(async () => {
          status = "unpublished";
          row.unpublishedAt = new Date("2026-11-18T12:05:00Z");
          return row;
        }),
      },
    };
    const artifacts = {
      get: vi.fn(async (key: string) => {
        if (key === "art-bundle-1") return serialized;
        throw new Error("missing");
      }),
    };

    const app = new Hono();
    mountPublishedPagesRoute(app, {
      prisma: prisma as never,
      artifacts: artifacts as never,
      enabled: true,
    });

    const htmlRes = await app.request("/api/p/abcdefghijklmnop");
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get("content-security-policy")).toBe("sandbox allow-scripts");
    expect(htmlRes.headers.get("content-security-policy")).not.toContain("allow-same-origin");
    expect(htmlRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(htmlRes.headers.get("x-frame-options")).toBe("DENY");
    expect(htmlRes.headers.get("referrer-policy")).toBe("no-referrer");
    expect(htmlRes.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(await htmlRes.text()).toContain("Public");

    const jsRes = await app.request("/api/p/abcdefghijklmnop/app.js");
    expect(jsRes.status).toBe(200);
    expect(jsRes.headers.get("content-type")).toContain("javascript");

    // Traversal or unknown asset returns 404
    const missRes = await app.request("/api/p/abcdefghijklmnop/missing.js");
    expect(missRes.status).toBe(404);

    // Unpublish via RPC (another space gets NOT_FOUND, owner space unpublishes cleanly)
    const router = createRouter({
      prisma,
      env: {
        publishedAppsEnabled: true,
        apiUrl: "https://app.example.com",
      },
    } as unknown as RouterDeps);

    await expect(
      call(
        router.publishedPages.unpublish,
        { id: "page-1" },
        { context: { actor: { userId: "u2", spaceId: "space-2" } } as never },
      ),
    ).rejects.toThrow();

    const listOwn = await call(router.publishedPages.list, undefined, {
      context: { actor: { userId: "u1", spaceId: "space-1" } } as never,
    });
    expect(listOwn).toHaveLength(1);

    const unpublished = await call(
      router.publishedPages.unpublish,
      { id: "page-1" },
      { context: { actor: { userId: "u1", spaceId: "space-1" } } as never },
    );
    expect(unpublished.status).toBe("unpublished");

    // Once unpublished, public URL immediately returns 404
    const afterRes = await app.request("/api/p/abcdefghijklmnop");
    expect(afterRes.status).toBe(404);
  });

  it("blocks publishedPages RPC when flag is disabled", async () => {
    const router = createRouter({
      prisma: {},
      env: { publishedAppsEnabled: false },
    } as unknown as RouterDeps);
    await expect(
      call(router.publishedPages.list, undefined, {
        context: { actor: { userId: "u1", spaceId: "space-1" } } as never,
      }),
    ).rejects.toThrow();
  });
});
