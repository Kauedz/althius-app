import { describe, expect, it, vi } from "vitest";
import { reconcileActorHealth } from "./actor-health.js";

describe("reconcileActorHealth", () => {
  it("checks due actors via free Apify Store API and auto-disables dead primaries when reserves exist", async () => {
    const update = vi.fn(async () => ({}));
    const deleteMany = vi.fn(async () => ({ count: 2 }));
    const prisma = {
      discoveryActor: {
        findUnique: vi.fn(async () => ({ id: "exists" })),
        upsert: vi.fn(async () => ({})),
        findMany: vi.fn(async () => [
          {
            id: "a1",
            signal: "anuncios-meta",
            actorId: "curious_coder~facebook-ads-library-scraper",
            enabled: true,
            lastHealthAt: null,
          },
          {
            id: "a2",
            signal: "anuncios-meta",
            actorId: "apify~facebook-ads-scraper",
            enabled: true,
            lastHealthAt: null,
          },
        ]),
        update,
      },
      discoveryScrapeRun: { deleteMany },
    };
    const fetcher = vi.fn(async (url: string) =>
      url.includes("curious_coder")
        ? new Response(JSON.stringify({ data: { isDeprecated: true } }), { status: 200 })
        : new Response(JSON.stringify({ data: { isDeprecated: false } }), { status: 200 }),
    );
    const result = await reconcileActorHealth({
      prisma: prisma as never,
      fetcher: fetcher as never,
    });
    expect(result).toEqual({ checked: 2, failed: 1, purgedRuns: 2 });
    expect(update).toHaveBeenCalledWith({
      where: { id: "a1" },
      data: expect.objectContaining({
        lastHealthOk: false,
        healthNote: "deprecated_in_store",
        enabled: false,
      }),
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: "a2" },
      data: expect.objectContaining({ lastHealthOk: true, healthNote: "ok" }),
    });
  });
});
