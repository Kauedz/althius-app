import type { WebSearchHit, WebSearchProvider } from "@althius/adapter-kit";
import { DiscoveryCriteriaSchema } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import type { PageExtractor } from "./firecrawl-client.js";
import {
  companyDomainsFromJobUrl,
  extractJobPostingsFromText,
  isRejectedCompanyName,
  jobPagePriority,
} from "./job-posting-extract.js";
import {
  buildSignalDiscoveryQueries,
  JOB_BOARDS,
  jobRoleQueryVariants,
  parseJobListing,
  parsePostedDateFromText,
  SearxngFirecrawlDiscovery,
} from "./searxng-firecrawl-discovery.js";

const now = new Date("2026-11-25T15:00:00.000Z");

describe("parsePostedDateFromText", () => {
  it("reads ISO, Brazilian and relative dates", () => {
    expect(
      parsePostedDateFromText("Publicada em 2026-11-20", now)?.toISOString().slice(0, 10),
    ).toBe("2026-11-20");
    expect(
      parsePostedDateFromText("Publicada em 20/11/2026", now)?.toISOString().slice(0, 10),
    ).toBe("2026-11-20");
    expect(
      parsePostedDateFromText("Vaga de 20 de novembro de 2026", now)?.toISOString().slice(0, 10),
    ).toBe("2026-11-20");
    expect(parsePostedDateFromText("há 2 dias", now)?.toISOString().slice(0, 10)).toBe(
      "2026-11-23",
    );
    expect(parsePostedDateFromText("Posted 3 days ago", now)?.toISOString().slice(0, 10)).toBe(
      "2026-11-22",
    );
    expect(parsePostedDateFromText("ontem", now)?.toISOString().slice(0, 10)).toBe("2026-11-24");
    expect(parsePostedDateFromText("sem data visível", now)).toBeUndefined();
  });
});

describe("buildSignalDiscoveryQueries", () => {
  it("builds keyword queries for job boards, role variants and a careers query", () => {
    const criteria = DiscoveryCriteriaSchema.parse({
      query: "vendas",
      jobRoles: ["vendas"],
      state: "SP",
      signal: "abertura-de-vagas",
      postedWithin: "7d",
    });
    const variants = jobRoleQueryVariants(criteria);
    expect(variants).toEqual(
      expect.arrayContaining(["vendas", "comercial", "SDR", "consultor de vendas"]),
    );
    const queries = buildSignalDiscoveryQueries(criteria, JOB_BOARDS);
    const ids = [...new Set(queries.map((item) => item.board.id))];
    expect(ids).toEqual(
      expect.arrayContaining([
        "gupy",
        "vagas",
        "infojobs",
        "indeed",
        "catho",
        "solides",
        "linkedin",
        "careers",
      ]),
    );
    expect(
      queries.some(
        (item) =>
          item.board.id === "gupy" &&
          item.query.includes("gupy.io") &&
          item.query.includes("vaga de"),
      ),
    ).toBe(true);
    expect(
      queries.some((item) => item.query.match(/vendas/i) && item.query.match(/S[aã]o Paulo|SP/)),
    ).toBe(true);
    expect(queries.some((item) => item.query.includes("trabalhe conosco"))).toBe(true);
    expect(queries.every((item) => item.timeRange === "week")).toBe(true);
    expect(queries.every((item) => !item.query.toLowerCase().includes("site:"))).toBe(true);
    expect(queries.every((item) => !item.query.toLowerCase().includes("apify"))).toBe(true);
  });
});

describe("parseJobListing", () => {
  it("reads a LinkedIn title, a date and a CNPJ from the page", () => {
    const company = parseJobListing(
      {
        title: "Analista de Vendas - ACME Ltda | LinkedIn",
        url: "https://www.linkedin.com/jobs/view/123",
        snippet: "Publicada há 2 dias em Campinas, SP",
        markdown: "Empresa: ACME Ltda\nCNPJ 12.345.678/0001-95\nPublicada em 20/11/2026",
      },
      { signalId: "abertura-de-vagas", source: "linkedin" },
    );
    expect(company?.name).toBe("ACME Ltda");
    expect(company?.evidence?.phrase).toBe("Analista de Vendas");
    expect(company?.evidence?.source).toBe("linkedin");
    expect(company?.evidence?.url).toBe("https://www.linkedin.com/jobs/view/123");
    expect(company?.cnpj).toBe("12345678000195");
    expect(company?.evidence?.publishedAt?.slice(0, 10)).toBe("2026-11-20");
    expect(company?.state).toBe("SP");
  });
});

function hit(over: Partial<WebSearchHit> = {}): WebSearchHit {
  return {
    title: "Analista de Vendas - ACME Ltda | LinkedIn",
    url: "https://www.linkedin.com/jobs/view/123",
    snippet: "Publicada em 20/11/2026 em São Paulo, SP",
    ...over,
  };
}

function searchOf(hits: WebSearchHit[]): WebSearchProvider {
  return {
    describe: () => ({ id: "searxng" }) as never,
    search: vi.fn(async () => hits),
  };
}

const extractor: PageExtractor = {
  extract: vi.fn(async () => ({
    url: "https://www.linkedin.com/jobs/view/123",
    title: "Analista de Vendas - ACME Ltda",
    markdown: "Empresa: ACME Ltda\nPublicada em 20/11/2026 em São Paulo, SP",
    source: "http" as const,
  })),
};

describe("JobPosting JSON-LD and company-name guards", () => {
  it("reads hiringOrganization, datePosted and jobLocation from schema.org JSON-LD", () => {
    const html = `<script type="application/ld+json">
      {"@context":"https://schema.org","@type":"JobPosting","title":"Executivo de Vendas",
       "datePosted":"2026-11-20","hiringOrganization":{"@type":"Organization","name":"ACME Ltda","url":"https://acme.com.br"},
       "jobLocation":{"@type":"Place","address":{"@type":"PostalAddress","addressLocality":"Campinas","addressRegion":"SP"}}}
    </script>`;
    const posting = extractJobPostingsFromText(html)[0];
    expect(posting).toMatchObject({
      title: "Executivo de Vendas",
      companyName: "ACME Ltda",
      datePosted: "2026-11-20",
      city: "Campinas",
      state: "SP",
      companyUrl: "https://acme.com.br",
    });
    const company = parseJobListing(
      {
        title: "Executivo de Vendas | Gupy",
        url: "https://acme.gupy.io/job/abc",
        snippet: "Vaga em Campinas",
        markdown: html,
      },
      { signalId: "abertura-de-vagas", source: "gupy" },
    );
    expect(company?.name).toBe("ACME Ltda");
    expect(company?.evidence?.publishedAt?.slice(0, 10)).toBe("2026-11-20");
    expect(company?.city).toBe("Campinas");
    expect(company?.state).toBe("SP");
  });

  it("rejects listing aggregator titles and place names as companies", () => {
    expect(isRejectedCompanyName("Santana/SP")).toBe(true);
    expect(isRejectedCompanyName("São Paulo, SP")).toBe(true);
    expect(isRejectedCompanyName("LinkedIn")).toBe(true);
    expect(isRejectedCompanyName("ACME Ltda")).toBe(false);
    expect(
      parseJobListing(
        {
          title: "Vendas - Santana/SP | Gupy",
          url: "https://portal.gupy.io/job/x",
          snippet: "Vagas em Santana/SP",
        },
        { signalId: "abertura-de-vagas", source: "gupy" },
      ),
    ).toBeNull();
  });

  it("rejects real-estate aggregators and 'à venda' listings as companies", () => {
    expect(
      parseJobListing(
        {
          title: "14.833 imóveis à venda em Itatiba",
          url: "https://imoveis.trovit.com.br/index/it/itatiba",
          snippet: "Casas e apartamentos à venda em Itatiba, SP",
        },
        { signalId: "abertura-de-vagas", source: "carreiras" },
      ),
    ).toBeNull();
    expect(isRejectedCompanyName("Trovit")).toBe(true);
    expect(jobPagePriority("https://imoveis.trovit.com.br/index/it/itatiba")).toBe(0);
  });

  it("derives Receita lookup domains from a Gupy subdomain and scores job pages", () => {
    expect(companyDomainsFromJobUrl("https://acme-digital.gupy.io/job/123")).toEqual(
      expect.arrayContaining(["acme-digital.com.br", "acmedigital.com.br"]),
    );
    expect(jobPagePriority("https://acme.gupy.io/job/123")).toBeGreaterThan(
      jobPagePriority("https://www.linkedin.com/jobs/search/?keywords=vendas"),
    );
    expect(jobPagePriority("https://www.linkedin.com/jobs/search/?keywords=vendas")).toBe(0);
  });
});

describe("SearxngFirecrawlDiscovery", () => {
  const criteria = DiscoveryCriteriaSchema.parse({
    signal: "abertura-de-vagas",
    jobRoles: ["vendas"],
    query: "vendas",
    state: "SP",
    postedWithin: "7d",
    country: "BR",
  });

  it("searches job boards in parallel, extracts a bounded number of pages, and keeps recent postings", async () => {
    const search = searchOf([hit()]);
    const provider = new SearxngFirecrawlDiscovery({
      search,
      extractor,
      kind: "jobs",
      listingFetch: "none",
      now: () => now.getTime(),
      maxPages: 20,
    });
    const stats: Array<Record<string, unknown>> = [];
    const found = await provider.search(criteria, 10, undefined, (item) => stats.push(item));
    expect(search.search).toHaveBeenCalled();
    expect((search.search as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThanOrEqual(5);
    expect(extractor.extract).toHaveBeenCalled();
    expect(found[0]?.name).toBe("ACME Ltda");
    expect(found[0]?.evidence?.typeId).toBe("abertura-de-vagas");
    expect(stats[0]).toMatchObject({ named: 1, returned: 1 });
  });

  it("drops postings older than postedWithin and does not call Apify", async () => {
    const search = searchOf([
      hit({
        title: "Vendedor - Velha Ltda | LinkedIn",
        url: "https://www.linkedin.com/jobs/view/old",
        snippet: "Publicada em 01/01/2025 em São Paulo, SP",
      }),
    ]);
    const provider = new SearxngFirecrawlDiscovery({
      search,
      extractor: { extract: vi.fn(async () => null) },
      kind: "jobs",
      listingFetch: "none",
      now: () => now.getTime(),
    });
    const stats: Array<{ left?: Record<string, number> }> = [];
    const found = await provider.search(criteria, 10, undefined, (item) => stats.push(item));
    expect(found).toEqual([]);
    expect(stats[0]?.left?.posted).toBe(1);
  });

  it("keeps a posting with no parseable date so verification can mark it não verificado", async () => {
    const search = searchOf([
      hit({
        title: "Vendedor - Nova Ltda | LinkedIn",
        url: "https://www.linkedin.com/jobs/view/new",
        snippet: "Vaga em São Paulo, SP",
      }),
    ]);
    const provider = new SearxngFirecrawlDiscovery({
      search,
      extractor: { extract: vi.fn(async () => null) },
      kind: "jobs",
      listingFetch: "none",
      now: () => now.getTime(),
    });
    const found = await provider.search(criteria, 10);
    expect(found[0]?.name).toBe("Nova Ltda");
    expect(found[0]?.evidence?.publishedAt).toBeUndefined();
  });

  it("caps page extraction at 20 even when more hits arrive", async () => {
    const hits = Array.from({ length: 30 }, (_, index) =>
      hit({
        title: `Analista de Vendas - Empresa ${index} | LinkedIn`,
        url: `https://www.linkedin.com/jobs/view/${index}`,
      }),
    );
    const extract = vi.fn(async () => null);
    const provider = new SearxngFirecrawlDiscovery({
      search: searchOf(hits),
      extractor: { extract },
      kind: "jobs",
      listingFetch: "none",
      now: () => now.getTime(),
      maxPages: 20,
    });
    await provider.search(criteria, 10);
    expect(extract).toHaveBeenCalledTimes(20);
  });

  it("forwards SearXNG timeRange and attaches a CNPJ from the Gupy subdomain emailDomain index", async () => {
    const search = searchOf([
      hit({
        title: "Executivo de Vendas | Gupy",
        url: "https://acme.gupy.io/job/99",
        snippet: "Vaga em São Paulo, SP",
      }),
    ]);
    const extract = vi.fn(async () => ({
      url: "https://acme.gupy.io/job/99",
      title: "Executivo de Vendas",
      markdown: `{"@type":"JobPosting","title":"Executivo de Vendas","datePosted":"2026-11-20",
        "hiringOrganization":{"name":"ACME Ltda"},
        "jobLocation":{"address":{"addressLocality":"São Paulo","addressRegion":"SP"}}}`,
      source: "http" as const,
    }));
    const byDomain = vi.fn(async (domain: string) =>
      domain === "acme.com.br"
        ? [
            {
              cnpj: "12345678000195",
              legalName: "ACME LTDA",
              city: "São Paulo",
              state: "SP",
              domain: "acme.com.br",
              headOffice: true,
            },
          ]
        : [],
    );
    const provider = new SearxngFirecrawlDiscovery({
      search,
      extractor: { extract },
      kind: "jobs",
      listingFetch: "none",
      now: () => now.getTime(),
      registry: { byDomain, byNamePlace: vi.fn(async () => null) },
    });
    const found = await provider.search(criteria, 10);
    expect((search.search as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toMatchObject({
      timeRange: "week",
    });
    expect(byDomain).toHaveBeenCalledWith("acme.com.br");
    expect(found[0]?.cnpj).toBe("12345678000195");
    expect(found[0]?.name).toBe("ACME LTDA");
    expect(found[0]?.evidence?.publishedAt?.slice(0, 10)).toBe("2026-11-20");
  });

  it("throws when every SearXNG query fails, so the run is an error and not a silent drop", async () => {
    const search: WebSearchProvider = {
      describe: () => ({ id: "searxng" }) as never,
      search: vi.fn(async () => {
        throw new Error("SearXNG down");
      }),
    };
    const provider = new SearxngFirecrawlDiscovery({
      search,
      extractor: { extract: vi.fn(async () => null) },
      kind: "jobs",
      listingFetch: "none",
      now: () => now.getTime(),
    });
    await expect(provider.search(criteria, 10)).rejects.toThrow(/SearXNG signal search failed/);
  });
});
