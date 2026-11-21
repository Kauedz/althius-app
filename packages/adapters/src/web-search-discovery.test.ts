import type { AdapterContext, WebSearchHit, WebSearchProvider } from "@althius/adapter-kit";
import type { CnpjBaseResult } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import type { FoundCompany } from "./discovery-provider.js";
import { type MapSource, MapsFirstDiscovery } from "./platform-maps-discovery.js";
import {
  createKeyedWebSearch,
  TavilyWebSearchProvider,
  type WebSearchError,
} from "./tavily-web-search.js";
import { companiesOfWebHits, nameOfTitle, webCompanySource } from "./web-search-discovery.js";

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

  it("keeps the map for what only the map knows, such as a rating", async () => {
    const web = search(async () => hitsOf(FIRMS));
    const { provider, asked } = discovery(webCompanySource({ search: web.provider }));
    await provider.search({ ...criteria, minRating: 4 }, 3, undefined, undefined, {
      spaceId: "ws",
      target: 3,
    });
    expect(asked).toHaveLength(1);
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
