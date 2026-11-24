import type { WebSearchProvider } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { routeSignalCollectors } from "./composio-apify-collector.js";
import type { PageExtractor } from "./firecrawl-client.js";
import {
  createSearxngFirecrawlSignalCollector,
  SearxngFirecrawlSignalCollector,
} from "./searxng-firecrawl-signal-collector.js";
import { runSpaceSignalMonitor } from "./signal-monitor-runner.js";
import type { SignalCollectorProvider } from "./treg-signal-collector.js";

describe("G31 SearXNG + Firecrawl self-hosted signal collector", () => {
  it("discovers URLs with SearXNG and extracts clean Markdown with Firecrawl at zero platform cost", async () => {
    const search: WebSearchProvider = {
      describe: () => ({
        id: "searxng",
        contractVersion: "1",
        adapterVersion: "0.1.0",
        capabilities: { search: true },
      }),
      search: vi.fn(async () => [
        {
          url: "https://valor.globo.com/acme-expansao",
          title: "Acme anuncia nova planta em Campinas",
          snippet: "Publicado em 2026-11-20. Expansao industrial.",
        },
      ]),
    };

    const extractor: PageExtractor = {
      extract: vi.fn(async () => ({
        url: "https://valor.globo.com/acme-expansao",
        title: "Acme anuncia nova planta industrial em Campinas",
        markdown:
          "# Acme anuncia nova planta\n\n2026-11-20 - A Acme Industrial investiu R$ 30 mi em nova unidade fabril em Campinas.",
        source: "firecrawl" as const,
      })),
    };

    const collector = new SearxngFirecrawlSignalCollector({ search, extractor });
    const result = await collector.collect(
      { name: "Acme Industrial", domain: "acme.com.br", topic: "expansao" },
      "news",
      { organizationId: "org-1", spaceId: "ws-1" },
    );

    expect(result.costMicros).toBe(0);
    expect(result.error).toBeUndefined();
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      sourceId: "news",
      url: "https://valor.globo.com/acme-expansao",
      publishedAt: "2026-11-20",
      confidence: 0.8,
    });
    expect(result.items[0]?.snippet).toContain("investiu R$ 30 mi");
  });

  it("routes web/news/serp signals to SearXNG + Firecrawl first and falls back to Treg only on failure", async () => {
    const selfHosted: SignalCollectorProvider = {
      collect: vi.fn(async (_t, sourceId) => ({
        sourceId,
        items: [
          {
            sourceId,
            url: "https://news.example.com/1",
            title: "Rodada Serie A",
            snippet: "Empresa captou R$ 15M",
            publishedAt: "2026-11-22",
            dedupeKey: "news:abc",
          },
        ],
        costMicros: 0,
      })),
    };
    const treg: SignalCollectorProvider = {
      collect: vi.fn(async (_t, sourceId) => ({
        sourceId,
        items: [],
        costMicros: 1_000,
      })),
    };

    const routed = routeSignalCollectors({ searxngFirecrawl: selfHosted, treg });
    const news = await routed.collect({ name: "Acme" }, "news", {
      organizationId: "org-1",
      spaceId: "ws-1",
    });
    expect(news.costMicros).toBe(0);
    expect(news.items).toHaveLength(1);
    expect(treg.collect).not.toHaveBeenCalled();

    // Non-web sources (e.g. meta-ads) still route directly to Treg
    await routed.collect({ name: "Acme" }, "meta-ads", {
      organizationId: "org-1",
      spaceId: "ws-1",
    });
    expect(treg.collect).toHaveBeenCalledTimes(1);
  });

  it("auto-enables from SEARXNG_URL env var and disables cleanly when off", () => {
    expect(createSearxngFirecrawlSignalCollector({})).toBeUndefined();
    expect(
      createSearxngFirecrawlSignalCollector({
        WEB_SEARCH_PROVIDER: "off",
        SEARXNG_URL: "http://searxng:8080",
      }),
    ).toBeUndefined();
    expect(
      createSearxngFirecrawlSignalCollector({ SEARXNG_URL: "http://searxng:8080" }),
    ).toBeInstanceOf(SearxngFirecrawlSignalCollector);
  });

  it("runs recurring space signal monitoring with tenant isolation, cooldown, and deduplication", async () => {
    const createdSignals: unknown[] = [];
    const createdChecks: unknown[] = [];
    const prisma = {
      targetAccount: {
        findMany: vi.fn(async () => [
          {
            id: "acc-1",
            spaceId: "ws-1",
            name: "Acme Industrial",
            domain: "acme.com.br",
            legalIdentifier: "11222333000181",
          },
        ]),
      },
      signalCheck: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(async (args: { data: unknown }) => {
          createdChecks.push(args.data);
          return args.data;
        }),
      },
      targetAccountSignal: {
        findMany: vi.fn(async () => [{ dedupeKey: "news:already-known" }]),
        create: vi.fn(async (args: { data: unknown }) => {
          createdSignals.push(args.data);
          return args.data;
        }),
      },
    };

    const collector: SignalCollectorProvider = {
      collect: vi.fn(async (_target, sourceId) => ({
        sourceId,
        costMicros: 0,
        items: [
          {
            sourceId,
            url: "https://news.example.com/old",
            title: "Antiga",
            snippet: "Ja registrada",
            publishedAt: null,
            dedupeKey: "news:already-known",
          },
          {
            sourceId,
            url: "https://news.example.com/fresh",
            title: "Nova filial",
            snippet: "Acme abre filial no Sul",
            publishedAt: "2026-11-23",
            dedupeKey: "news:fresh-1",
            confidence: 0.85,
          },
        ],
      })),
    };

    const summary = await runSpaceSignalMonitor({
      prisma: prisma as never,
      collector,
      spaceId: "ws-1",
      organizationId: "org-1",
      signalTypeIds: ["noticias"],
    });

    expect(summary.accountsChecked).toBe(1);
    expect(summary.signalsRecorded).toBe(1);
    expect(createdChecks).toHaveLength(1);
    expect(createdSignals).toHaveLength(1);
    expect(createdSignals[0]).toMatchObject({
      spaceId: "ws-1",
      accountId: "acc-1",
      typeId: "noticias",
      dedupeKey: "news:fresh-1",
    });
  });
});
