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

    // Non-open-web sources (e.g. linkedin-ads) still route directly to Treg
    await routed.collect({ name: "Acme" }, "linkedin-ads", {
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

    // Without a factual judge configured, free-form news must fail closed (0 signals saved).
    const unverifiedSummary = await runSpaceSignalMonitor({
      prisma: prisma as never,
      collector,
      spaceId: "ws-1",
      organizationId: "org-1",
      signalTypeIds: ["noticias"],
      now: new Date("2026-12-01T12:00:00.000Z"),
    });
    expect(unverifiedSummary.signalsRecorded).toBe(0);
    expect(createdSignals).toHaveLength(0);

    // With a factual judge approving the concrete company event, the signal is recorded cleanly.
    const verifiedSummary = await runSpaceSignalMonitor({
      prisma: prisma as never,
      collector,
      spaceId: "ws-1",
      organizationId: "org-1",
      signalTypeIds: ["noticias"],
      now: new Date("2026-12-01T12:00:00.000Z"),
      proseFactJudge: async () => ({
        text: JSON.stringify({
          isAboutTargetCompany: true,
          isConcreteCompanyEvent: true,
          eventDate: "2026-11-23",
          confidence: 0.9,
          summary: "Acme Industrial abriu nova filial na região Sul.",
          rejectReason: null,
        }),
      }),
    });

    expect(verifiedSummary.accountsChecked).toBe(1);
    expect(verifiedSummary.signalsRecorded).toBe(1);
    expect(createdChecks.length).toBeGreaterThanOrEqual(1);
    expect(createdSignals).toHaveLength(1);
    expect(createdSignals[0]).toMatchObject({
      spaceId: "ws-1",
      accountId: "acc-1",
      typeId: "noticias",
      dedupeKey: "news:fresh-1",
    });
  });

  it("extracts English, Portuguese, ISO, BR, and relative publication dates accurately", async () => {
    const { extractPublishedDate } = await import("./searxng-firecrawl-signal-collector.js");
    const now = new Date("2026-12-01T12:00:00.000Z");
    expect(extractPublishedDate("Mar 5, 2025 · Real benefits of microservices", now)).toBe(
      "2025-03-05",
    );
    expect(extractPublishedDate("Sep 27, 2024 · Uber architecture", now)).toBe("2024-09-27");
    expect(extractPublishedDate("Nov 5, 2025 · Saga design pattern", now)).toBe("2025-11-05");
    expect(extractPublishedDate("Publicado em 5 de março de 2025", now)).toBe("2025-03-05");
    expect(extractPublishedDate("1º de dezembro de 2026", now)).toBe("2026-12-01");
    expect(extractPublishedDate("Atualizado há 3 dias", now)).toBe("2026-11-28");
    expect(extractPublishedDate("Posted 2 days ago", now)).toBe("2026-11-29");
  });

  it("keeps looping across strategies and falls back to Engine #2 when Engine #1 only returns unrelated hits", async () => {
    const engine1 = {
      describe: () => ({
        id: "searxng",
        contractVersion: "1",
        adapterVersion: "0.1.0",
        capabilities: { search: true, keyless: true, native: false },
      }),
      search: vi.fn(async () => [
        {
          url: "https://theserverside.com/microservices",
          title: "11 real benefits of microservices",
          snippet: "Mar 5, 2025 · Generic tutorial about microservices.",
          source: "searxng",
        },
      ]),
    };
    const engine2 = {
      describe: () => ({
        id: "web-fallback",
        contractVersion: "1",
        adapterVersion: "0.1.0",
        capabilities: { search: true, keyless: true, native: false },
      }),
      search: vi.fn(async () => [
        {
          url: "https://nexotech.gupy.io/jobs/999",
          title: "Desenvolvedor Backend Sênior - Nexo Tech Consultoria",
          snippet: "Publicado há 2 dias · Vaga aberta na Nexo Tech em São Paulo, Brasil.",
          engine: "web-fallback",
        },
      ]),
    };
    const collector = new SearxngFirecrawlSignalCollector({
      search: engine1,
      fallbackSearch: engine2,
      extractor: { extract: vi.fn(async () => null) },
      now: () => new Date("2026-12-01T12:00:00.000Z"),
    });

    const routed = routeSignalCollectors({
      treg: {
        collect: vi.fn(async () => ({
          sourceId: "gupy-jobs" as const,
          items: [],
          costMicros: 0,
        })),
      },
      searxngFirecrawl: collector,
    });

    // Works for gupy-jobs even with NO Apify collector connected!
    const res = await routed.collect(
      { name: "Nexo Tech Desenvolvimento De Sistemas Ltda", domain: "nexotech.example" },
      "gupy-jobs",
      { organizationId: "org-1", spaceId: "ws-1" },
    );

    expect(res.error).toBeUndefined();
    expect(engine1.search.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(engine2.search).toHaveBeenCalled();
    expect(res.items).toHaveLength(1);
    expect(res.items[0]?.url).toBe("https://nexotech.gupy.io/jobs/999");
    expect(res.items[0]?.publishedAt).toBe("2026-11-29");
    expect(res.strategiesTried?.some((s) => s.startsWith("web_engine2:"))).toBe(true);
  });
});
