import type { AdapterContext, WebSearchHit, WebSearchProvider } from "@althius/adapter-kit";
import type { CnpjBaseResult } from "@althius/db";
import { createLogger, createTestSink, getLogger, installLogger } from "@althius/logging";
import { describe, expect, it, vi } from "vitest";
import type { FoundCompany } from "./discovery-provider.js";
import type { MapSource } from "./platform-maps-discovery.js";
import { MapsFirstDiscovery } from "./platform-maps-discovery.js";
import { SearxngWebSearchProvider } from "./searxng-web-search.js";
import {
  createKeyedWebSearch,
  TavilyWebSearchProvider,
  WebSearchError,
} from "./tavily-web-search.js";
import {
  companiesOfWebHits,
  createDiscoveryWebSearch,
  createWebSearchCache,
  nameOfTitle,
  resolveWebSearchMaxPerRun,
  SEARXNG_COOLDOWN_MS,
  SearxngCircuitBreaker,
  WEB_SEARCH_CACHE_TTL_MS,
  webCompanySource,
} from "./web-search-discovery.js";

const context: AdapterContext = {
  operationId: "op",
  traceId: "trace",
  spaceId: "ws",
  userId: "user",
  signal: new AbortController().signal,
};

const row = (patch: Partial<CnpjBaseResult>): CnpjBaseResult => ({
  cnpj: "11222333000181",
  root: "11222333",
  headOffice: true,
  tradeName: null,
  openedAt: "2019-05-02",
  mainCnae: "6911701",
  secondaryCnaes: [],
  state: "SP",
  cityCode: "7107",
  street: "RUA A",
  number: "10",
  complement: null,
  district: "CENTRO",
  districtKey: "centro",
  postalCode: "01001000",
  phone: null,
  cityName: "SAO PAULO",
  legalName: "SILVA E SOUZA ADVOGADOS",
  size: "01",
  capital: 1000,
  simples: true,
  mei: false,
  ...patch,
});

/** Law firms as the web and the registry know them: each site holds the registry's name. */
const FIRMS = [
  {
    site: "torressantiago.adv.br",
    title: "Torres Santiago | Advocacia empresarial",
    legal: "TORRES E SANTIAGO ADVOGADOS ASSOCIADOS",
  },
  {
    site: "almeidaprado.adv.br",
    title: "Almeida Prado Advogados - Home",
    legal: "ALMEIDA PRADO SOCIEDADE DE ADVOGADOS",
  },
  {
    site: "nogueiralima.com.br",
    title: "Início - Nogueira Lima Advocacia",
    legal: "NOGUEIRA LIMA ADVOGADOS",
  },
  {
    site: "barretofontes.adv.br",
    title: "Barreto Fontes Advogados",
    legal: "BARRETO FONTES ADVOCACIA",
  },
];
const registryRows = FIRMS.map((firm, index) =>
  row({ cnpj: `${index + 1}1222333000181`, root: `${index + 1}1222333`, legalName: firm.legal }),
);
const hitsOf = (firms: typeof FIRMS): WebSearchHit[] =>
  firms.map((firm) => ({ url: `https://www.${firm.site}/`, title: firm.title, snippet: "" }));

function search(answer: (query: string, signal?: AbortSignal) => Promise<WebSearchHit[]>) {
  const queries: string[] = [];
  const provider: WebSearchProvider = {
    describe: () => ({
      id: "fake",
      contractVersion: "1",
      adapterVersion: "0",
      capabilities: { search: true },
    }),
    search: async (request) => {
      queries.push(request.query);
      return answer(request.query, request.signal);
    },
  };
  return { provider, queries };
}

function discovery(web: MapSource | undefined, mapPlaces: FoundCompany[] = []) {
  const asked: Parameters<MapSource>[0][] = [];
  const map: MapSource = async (request) => {
    asked.push(request);
    return mapPlaces;
  };
  const prisma = {
    // The registry's name indexes are built (as in production), so a site's name is looked up in it.
    $queryRaw: async (sql: TemplateStringsArray) =>
      sql.join("").includes("pg_index") ? [{ ready: 2 }] : registryRows,
    $executeRaw: async () => 0,
    discoveryCandidate: { findMany: async () => [] },
    discoveryExclusion: { findMany: async () => [] },
    targetAccount: { findMany: async () => [] },
  };
  return {
    provider: new MapsFirstDiscovery({ prisma: prisma as never, map, ...(web ? { web } : {}) }),
    asked,
  };
}

const criteria = { country: "BR", query: "escritório de advocacia", cities: ["São Paulo - SP"] };

describe("Tavily web search", () => {
  it("sends the key as a bearer token and reads titles, links and snippets", async () => {
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({
        results: [
          {
            url: "https://www.torressantiago.adv.br/",
            title: "Torres Santiago",
            content: "Advocacia",
          },
          { url: "ftp://example.test/file", title: "Not a page", content: "" },
        ],
      }),
    );
    const hits = await new TavilyWebSearchProvider({
      apiKey: "test-key",
      fetcher: fetcher as never,
    }).search({ query: "advocacia em São Paulo", maxResults: 50 }, context);
    expect(hits).toEqual([
      { url: "https://www.torressantiago.adv.br/", title: "Torres Santiago", snippet: "Advocacia" },
    ]);
    const init = fetcher.mock.calls[0]?.[1];
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer test-key");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      max_results: 20,
      search_depth: "basic",
    });
  });

  it("throws with the status, so the caller falls back", async () => {
    const fetcher = vi.fn(async () => new Response("no", { status: 401 }));
    await expect(
      new TavilyWebSearchProvider({ apiKey: "bad", fetcher: fetcher as never }).search(
        { query: "x" },
        context,
      ),
    ).rejects.toMatchObject({
      name: "WebSearchError",
      status: 401,
    } satisfies Partial<WebSearchError>);
  });

  it("is off without a provider or a key, and refuses an unknown provider", () => {
    expect(createKeyedWebSearch({})).toBeUndefined();
    expect(
      createKeyedWebSearch({ WEB_SEARCH_PROVIDER: "disabled", WEB_SEARCH_API_KEY: "k" }),
    ).toBeUndefined();
    expect(createKeyedWebSearch({ WEB_SEARCH_PROVIDER: "tavily" })).toBeUndefined();
    expect(
      createKeyedWebSearch({ WEB_SEARCH_PROVIDER: "tavily", WEB_SEARCH_API_KEY: "k" })?.describe()
        .id,
    ).toBe("tavily");
    expect(() =>
      createKeyedWebSearch({ WEB_SEARCH_PROVIDER: "other", WEB_SEARCH_API_KEY: "k" }),
    ).toThrow();
  });
});

describe("companies in web results", () => {
  it("takes the name from the title, one per site, and never a listing or directory page", () => {
    const companies = companiesOfWebHits(
      [
        ...hitsOf(FIRMS.slice(0, 2)),
        {
          url: "https://torressantiago.adv.br/contato",
          title: "Contato | Torres Santiago",
          snippet: "",
        },
        {
          url: "https://www.linkedin.com/company/x",
          title: "Escritório X | LinkedIn",
          snippet: "",
        },
        {
          url: "https://blog.example.com/top",
          title: "As 10 melhores advocacias de SP",
          snippet: "",
        },
      ],
      { name: "São Paulo", state: "SP" },
    );
    expect(companies.map((company) => [company.name, company.domain])).toEqual([
      ["Torres Santiago", "torressantiago.adv.br"],
      ["Almeida Prado Advogados", "almeidaprado.adv.br"],
    ]);
    expect(companies[0]?.location).toEqual({ city: "São Paulo", state: "SP" });
  });

  it("skips the words a site puts around its name", () => {
    expect(nameOfTitle("Início - Nogueira Lima Advocacia", "nogueiralima.com.br")).toBe(
      "Nogueira Lima Advocacia",
    );
  });
});

describe("the web before the map", () => {
  it("does not run the map when the web already finds the number asked", async () => {
    const web = search(async () => hitsOf(FIRMS));
    const { provider, asked } = discovery(webCompanySource({ search: web.provider }));
    const found = await provider.search(criteria, 3, undefined, undefined, {
      spaceId: "ws",
      target: 3,
    });
    expect(asked).toHaveLength(0);
    expect(found.length).toBeGreaterThanOrEqual(3);
    expect(found.every((company) => company.cnpj)).toBe(true);
    expect(web.queries).toEqual(["escritório de advocacia em São Paulo SP"]);
  });

  it("runs the map as before when there is no web search key", async () => {
    const { provider, asked } = discovery(undefined);
    await provider.search(criteria, 3, undefined, undefined, { spaceId: "ws", target: 3 });
    expect(asked).toHaveLength(1);
  });

  it("falls back to the map when the web search times out", async () => {
    const web = search(
      (_query, signal) =>
        new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason))),
    );
    const { provider, asked } = discovery(
      webCompanySource({ search: web.provider, timeoutMs: 10 }),
    );
    await provider.search(criteria, 3, undefined, undefined, { spaceId: "ws", target: 3 });
    expect(asked).toHaveLength(1);
  });

  it("falls back to the map when the web finds nothing", async () => {
    const web = search(async () => []);
    const { provider, asked } = discovery(webCompanySource({ search: web.provider }));
    await provider.search(criteria, 3, undefined, undefined, { spaceId: "ws", target: 3 });
    expect(asked).toHaveLength(1);
  });

  it("asks the map only for what the web left short, and keeps only what the registry confirms", async () => {
    const web = search(async () => [
      ...hitsOf(FIRMS.slice(0, 1)),
      { url: "https://desconhecida.com.br/", title: "Desconhecida Consultoria", snippet: "" },
    ]);
    const { provider, asked } = discovery(webCompanySource({ search: web.provider }));
    const found = await provider.search(criteria, 3, undefined, undefined, {
      spaceId: "ws",
      target: 3,
    });
    expect(asked).toHaveLength(1);
    expect(found.map((company) => company.domain)).toEqual(["torressantiago.adv.br"]);
  });

  it("leaves a rating to the Maps rating step of the run, so the map is not asked while the web is enough", async () => {
    const web = search(async () => hitsOf(FIRMS));
    const { provider, asked } = discovery(webCompanySource({ search: web.provider }));
    const found = await provider.search({ ...criteria, minRating: 4 }, 3, undefined, undefined, {
      spaceId: "ws",
      target: 3,
    });
    // A company with no rating yet is kept for the run to rate; only a rating below the filter drops one.
    expect(found.length).toBeGreaterThan(0);
    expect(asked).toHaveLength(0);
  });
});

describe("what the web saves, measured on local fixtures", () => {
  // Searches as people ask them: how many companies, and how many own sites the web gives back in that city.
  const FIXTURES = [
    { target: 3, sites: 4 },
    { target: 4, sites: 4 },
    { target: 2, sites: 3 },
    { target: 5, sites: 2 },
    { target: 3, sites: 0 },
  ];

  it("skips the map run on every search the web already answers", async () => {
    let mapRuns = 0;
    let mapRunsWithoutWeb = 0;
    for (const fixture of FIXTURES) {
      const web = search(async () => hitsOf(FIRMS.slice(0, fixture.sites)));
      const withWeb = discovery(webCompanySource({ search: web.provider }));
      await withWeb.provider.search(criteria, fixture.target, undefined, undefined, {
        spaceId: "ws",
        target: fixture.target,
      });
      mapRuns += withWeb.asked.length;
      const without = discovery(undefined);
      await without.provider.search(criteria, fixture.target, undefined, undefined, {
        spaceId: "ws",
        target: fixture.target,
      });
      mapRunsWithoutWeb += without.asked.length;
    }
    // Three of the five are answered by the web alone; the two it leaves short still get the map.
    expect(mapRunsWithoutWeb).toBe(5);
    expect(mapRuns).toBe(2);
  });
});

function namedProvider(
  id: string,
  answer: (query: string, signal?: AbortSignal) => Promise<WebSearchHit[]>,
) {
  const queries: string[] = [];
  const provider: WebSearchProvider = {
    describe: () => ({
      id,
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: { search: true },
    }),
    search: async (request) => {
      queries.push(request.query);
      return answer(request.query, request.signal);
    },
  };
  return { provider, queries };
}

describe("discovery web search env configuration", () => {
  it("resolves searxng primary, tavily fallback, off mode, and max per run", () => {
    expect(createDiscoveryWebSearch({})).toBeUndefined();
    expect(createDiscoveryWebSearch({ WEB_SEARCH_PROVIDER: "off" })).toBeUndefined();
    expect(createDiscoveryWebSearch({ WEB_SEARCH_PROVIDER: "disabled" })).toBeUndefined();

    const searxOnly = createDiscoveryWebSearch({
      WEB_SEARCH_PROVIDER: "searxng",
      SEARXNG_URL: "http://searxng:8080",
      WEB_SEARCH_FALLBACK: "off",
      WEB_SEARCH_API_KEY: "tvly-unused",
      WEB_SEARCH_MAX_PER_RUN: "4",
    });
    expect(searxOnly?.primary.describe().id).toBe("searxng");
    expect(searxOnly?.fallback).toBeUndefined();
    expect(searxOnly?.maxPerRun).toBe(4);

    const searxWithFallback = createDiscoveryWebSearch({
      WEB_SEARCH_PROVIDER: "searxng",
      WEB_SEARCH_FALLBACK: "tavily",
      WEB_SEARCH_API_KEY: "tvly-key",
    });
    expect(searxWithFallback?.primary.describe().id).toBe("searxng");
    expect(searxWithFallback?.fallback?.describe().id).toBe("tavily");
    expect(searxWithFallback?.maxPerRun).toBe(6);

    const searxNoKey = createDiscoveryWebSearch({
      WEB_SEARCH_PROVIDER: "searxng",
      WEB_SEARCH_FALLBACK: "tavily",
    });
    expect(searxNoKey?.primary.describe().id).toBe("searxng");
    expect(searxNoKey?.fallback).toBeUndefined();

    const tavilyPrimary = createDiscoveryWebSearch({
      WEB_SEARCH_PROVIDER: "tavily",
      WEB_SEARCH_API_KEY: "tvly-key",
    });
    expect(tavilyPrimary?.primary.describe().id).toBe("tavily");
    expect(tavilyPrimary?.fallback).toBeUndefined();

    expect(resolveWebSearchMaxPerRun({ WEB_SEARCH_MAX_PER_RUN: "0" })).toBe(0);
    expect(resolveWebSearchMaxPerRun({ WEB_SEARCH_MAX_PER_RUN: "999" })).toBe(20);
    expect(resolveWebSearchMaxPerRun({ WEB_SEARCH_MAX_PER_RUN: "bad" })).toBe(6);

    expect(() => createDiscoveryWebSearch({ WEB_SEARCH_PROVIDER: "unknown" })).toThrow();
    expect(() =>
      createDiscoveryWebSearch({ WEB_SEARCH_PROVIDER: "searxng", WEB_SEARCH_FALLBACK: "unknown" }),
    ).toThrow();
  });
});

describe("SearXNG primary -> Tavily reserve -> Apify fallback", () => {
  it.each([
    [
      "HTTP 403 (json disabled)",
      async () => Promise.reject(new WebSearchError("403", 403, "http")),
    ],
    ["captcha", async () => Promise.reject(new WebSearchError("captcha", 429, "captcha"))],
    [
      "timeout",
      (_q: string, signal?: AbortSignal) =>
        new Promise<WebSearchHit[]>((_, reject) =>
          signal?.addEventListener("abort", () => reject(signal.reason)),
        ),
    ],
    ["empty results", async () => []],
  ])(
    "falls back from SearXNG to Tavily on %s and skips Apify when Tavily answers",
    async (_label, searxBehavior) => {
      const searx = namedProvider("searxng", searxBehavior);
      const tavily = namedProvider("tavily", async () => hitsOf(FIRMS));
      const source = webCompanySource({
        search: searx.provider,
        fallback: tavily.provider,
        timeoutMs: 15,
        cache: false,
        batchDelayMs: 0,
      });
      const { provider, asked } = discovery(source);
      const found = await provider.search(criteria, 3, undefined, undefined, {
        spaceId: "ws",
        target: 3,
      });
      expect(searx.queries).toHaveLength(1);
      expect(tavily.queries).toHaveLength(1);
      expect(asked).toHaveLength(0);
      expect(found.length).toBeGreaterThanOrEqual(3);
    },
  );

  it("falls back to Apify when SearXNG returns 403 and Tavily also fails", async () => {
    const searxFetcher = vi.fn(async () => new Response("Forbidden", { status: 403 }));
    const tavilyFetcher = vi.fn(async () => new Response("Unavailable", { status: 503 }));
    const source = webCompanySource({
      search: new SearxngWebSearchProvider({ fetcher: searxFetcher as never }),
      fallback: new TavilyWebSearchProvider({ apiKey: "k", fetcher: tavilyFetcher as never }),
      cache: false,
      batchDelayMs: 0,
    });
    const { provider, asked } = discovery(source);
    await provider.search(criteria, 3, undefined, undefined, { spaceId: "ws", target: 3 });
    expect(searxFetcher).toHaveBeenCalledTimes(1);
    expect(tavilyFetcher).toHaveBeenCalledTimes(1);
    expect(asked).toHaveLength(1);
  });

  it("falls back to Apify when SearXNG is empty and Tavily is disabled", async () => {
    const searx = namedProvider("searxng", async () => []);
    const source = webCompanySource({
      search: searx.provider,
      cache: false,
      batchDelayMs: 0,
    });
    const { provider, asked } = discovery(source);
    await provider.search(criteria, 3, undefined, undefined, { spaceId: "ws", target: 3 });
    expect(searx.queries).toHaveLength(1);
    expect(asked).toHaveLength(1);
  });
});

describe("anti-blocking protections: cache, circuit breaker, concurrency, delay, cap, and logs", () => {
  it("caches non-empty queries for 24h in memory and expires them after 24h", async () => {
    let clock = 1_000_000;
    const searx = namedProvider("searxng", async () => hitsOf(FIRMS.slice(0, 2)));
    const source = webCompanySource({
      search: searx.provider,
      now: () => clock,
      batchDelayMs: 0,
    });
    const req = { query: "advocacia", places: [{ name: "São Paulo", state: "SP" }], limit: 5 };

    const first = await source(req);
    const second = await source(req);
    expect(first).toHaveLength(2);
    expect(second).toHaveLength(2);
    expect(searx.queries).toHaveLength(1);

    // Advance past 24 hours: cache entry expires and triggers a fresh lookup.
    clock += WEB_SEARCH_CACHE_TTL_MS + 1;
    await source(req);
    expect(searx.queries).toHaveLength(2);
  });

  it("does not cache empty results and reuses Postgres discoveryScrapeRun cache when available", async () => {
    const clock = 2_000_000;
    const stored: Array<{
      signal: string;
      actorId: string;
      queryHash: string;
      queryText: string;
      itemsJson: unknown;
      itemCount: number;
      costMicros: number;
      expiresAt: Date;
    }> = [];
    const prisma = {
      discoveryScrapeRun: {
        findFirst: vi.fn(
          async ({
            where,
          }: {
            where: { signal: string; queryHash: string; expiresAt: { gt: Date } };
          }) =>
            stored.find(
              (item) =>
                item.signal === where.signal &&
                item.queryHash === where.queryHash &&
                item.expiresAt > where.expiresAt.gt,
            ) ?? null,
        ),
        create: vi.fn(async ({ data }: { data: (typeof stored)[number] }) => {
          stored.push(data);
          return data;
        }),
      },
    };

    const cache1 = createWebSearchCache({ prisma: prisma as never, now: () => clock });
    const emptySearx = namedProvider("searxng", async () => []);
    const emptySource = webCompanySource({
      search: emptySearx.provider,
      cache: cache1,
      now: () => clock,
      batchDelayMs: 0,
    });
    await emptySource({
      query: "vazio",
      places: [{ name: "São Paulo", state: "SP" }],
      limit: 5,
    });
    expect(stored).toHaveLength(0);

    const searx1 = namedProvider("searxng", async () => hitsOf(FIRMS.slice(0, 1)));
    const source1 = webCompanySource({
      search: searx1.provider,
      cache: cache1,
      now: () => clock,
      batchDelayMs: 0,
    });
    await source1({
      query: "software",
      places: [{ name: "São Paulo", state: "SP" }],
      limit: 5,
    });
    expect(stored).toHaveLength(1);
    expect(stored[0]?.signal).toBe("web_search");
    expect(stored[0]?.actorId).toBe("searxng");
    expect(stored[0]?.costMicros).toBe(0);

    // A fresh cache instance (simulating another process) hits the Postgres row without querying SearXNG.
    const cache2 = createWebSearchCache({ prisma: prisma as never, now: () => clock });
    const searx2 = namedProvider("searxng", async () => []);
    const source2 = webCompanySource({
      search: searx2.provider,
      cache: cache2,
      now: () => clock,
      batchDelayMs: 0,
    });
    const res = await source2({
      query: "software",
      places: [{ name: "São Paulo", state: "SP" }],
      limit: 5,
    });
    expect(res).toHaveLength(1);
    expect(searx2.queries).toHaveLength(0);
  });

  it("disables SearXNG for 10 minutes after 3 consecutive empty searches and uses Tavily meanwhile", async () => {
    let clock = 5_000_000;
    let searxShouldReturnHits = false;
    const searx = namedProvider("searxng", async () =>
      searxShouldReturnHits ? hitsOf(FIRMS.slice(0, 2)) : [],
    );
    const tavily = namedProvider("tavily", async () => hitsOf(FIRMS.slice(0, 1)));
    const breaker = new SearxngCircuitBreaker({ now: () => clock });
    const source = webCompanySource({
      search: searx.provider,
      fallback: tavily.provider,
      breaker,
      cache: false,
      now: () => clock,
      batchDelayMs: 0,
    });

    const runCity = (city: string) =>
      source({ query: "advocacia", places: [{ name: city, state: "SP" }], limit: 5 });

    // 3 consecutive empty searches trip the breaker open for 10 minutes.
    await runCity("Campinas");
    await runCity("Santos");
    expect(breaker.isOpen()).toBe(false);
    await runCity("Sorocaba");
    expect(breaker.isOpen()).toBe(true);
    expect(searx.queries).toHaveLength(3);
    expect(tavily.queries).toHaveLength(3);

    // During the 10-minute cooldown, SearXNG is skipped completely and Tavily answers directly.
    clock += SEARXNG_COOLDOWN_MS - 1_000;
    const duringCooldown = await runCity("Ribeirão Preto");
    expect(duringCooldown).toHaveLength(1);
    expect(searx.queries).toHaveLength(3);
    expect(tavily.queries).toHaveLength(4);

    // After 10 minutes, SearXNG is tried again; a non-empty answer keeps it healthy.
    clock += 1_001;
    expect(breaker.isOpen()).toBe(false);
    searxShouldReturnHits = true;
    const afterCooldown = await runCity("Osasco");
    expect(afterCooldown).toHaveLength(2);
    expect(searx.queries).toHaveLength(4);
    expect(tavily.queries).toHaveLength(4);
  });

  it("resets the empty streak when a non-empty SearXNG result arrives", async () => {
    const breaker = new SearxngCircuitBreaker();
    expect(breaker.recordEmpty()).toBe(false);
    expect(breaker.recordEmpty()).toBe(false);
    breaker.recordSuccess();
    expect(breaker.recordEmpty()).toBe(false);
    expect(breaker.recordEmpty()).toBe(false);
    expect(breaker.isOpen()).toBe(false);
    expect(breaker.recordEmpty()).toBe(true);
    expect(breaker.isOpen()).toBe(true);
  });

  it("caps simultaneous searches, pauses between live batches, and enforces maxPerRun", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const delays: number[] = [];
    const searx = namedProvider("searxng", async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 10));
      inFlight -= 1;
      return hitsOf(FIRMS.slice(0, 1));
    });

    const source = webCompanySource({
      search: searx.provider,
      concurrency: 2,
      batchDelayMs: 250,
      maxPerRun: 5,
      cache: false,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });

    await source({
      query: "software",
      places: [
        { name: "São Paulo", state: "SP" },
        { name: "Campinas", state: "SP" },
        { name: "Santos", state: "SP" },
        { name: "Sorocaba", state: "SP" },
        { name: "Osasco", state: "SP" },
        { name: "Guarulhos", state: "SP" }, // 6th city cut by maxPerRun: 5
      ],
      limit: 5,
    });

    expect(searx.queries).toHaveLength(5);
    expect(maxInFlight).toBeLessThanOrEqual(2);
    // 5 cities in batches of 2 => 3 batches => 2 pauses between batches.
    expect(delays).toEqual([250, 250]);
  });

  it("logs provider, result count, and duration for every search", async () => {
    const previous = getLogger();
    const sink = createTestSink();
    installLogger(createLogger({ service: "api", level: "info", sinks: [sink] }));
    try {
      let clock = 10_000;
      const searx = namedProvider("searxng", async () => {
        clock += 42;
        return hitsOf(FIRMS.slice(0, 2));
      });
      const source = webCompanySource({
        search: searx.provider,
        now: () => clock,
        batchDelayMs: 0,
      });
      await source({
        query: "advocacia",
        places: [{ name: "São Paulo", state: "SP" }],
        limit: 5,
      });

      const event = sink.events.find((entry) => entry.message === "discovery web search");
      expect(event).toMatchObject({
        provider: "searxng",
        results: 2,
        durationMs: 42,
        cached: false,
        outcome: "ok",
      });
    } finally {
      installLogger(previous);
    }
  });
});

describe("Stage 1 SearXNG + Firecrawl -> Stage 2 Receita DB", () => {
  it("extracts CNPJ, phone and Google rating via Firecrawl and matches local Receita DB with exact CNPJ", async () => {
    const web = search(async () => [
      {
        url: "https://www.torressantiago.adv.br/",
        title: "Torres Santiago | Advocacia empresarial",
        snippet: "Escritorio empresarial em Sao Paulo",
      },
    ]);
    const extractor = {
      extract: vi.fn(async () => ({
        url: "https://www.torressantiago.adv.br/",
        title: "Torres Santiago Advocacia",
        markdown:
          "# Torres Santiago\nCNPJ: 11.222.333/0001-81\nTelefone: (11) 98888-7777\nNota Google: 4,9 estrelas (42 avaliacoes)",
        source: "firecrawl" as const,
      })),
    };
    const { provider, asked } = discovery(webCompanySource({ search: web.provider, extractor }));
    const found = await provider.search(
      {
        country: "BR",
        query: "escrit?rio de advocacia",
        cities: ["S?o Paulo - SP"],
        hasWebsite: true,
        hasPhone: true,
        minRating: 4.5,
      },
      1,
      undefined,
      undefined,
      { spaceId: "ws", target: 1 },
    );
    expect(asked).toHaveLength(0);
    expect(extractor.extract).toHaveBeenCalledWith("https://www.torressantiago.adv.br/");
    expect(found).toHaveLength(1);
    expect(found[0]?.cnpj).toBe("11222333000181");
    expect(found[0]?.profile?.phone).toBe("11988887777");
    expect(found[0]?.profile?.rating).toBe(4.9);
    expect(found[0]?.profile?.simples).toBe(true);
    expect(found[0]?.profile?.size).toBe("me");
  });
});
