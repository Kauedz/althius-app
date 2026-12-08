import { BRAZIL_STATES, DiscoveryCriteriaSchema } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  brazilAddress,
  cascadePreRegistryReason,
  companyOf,
  companyOfJob,
  companyOfJobCard,
  companyOfPlace,
  costMicrosOf,
  fitsProfile,
  fitsRegistry,
  inPlace,
  isSizeUnconfirmed,
  jobRowsOf,
  RoutedDiscovery,
  registryRejectionReason,
} from "./discovery-provider.js";

const criteria = (over: Record<string, unknown> = {}) =>
  DiscoveryCriteriaSchema.parse({ query: "transportadoras", ...over });

const credentials = async () => ({ baseUrl: "https://data.example/", token: "tok" });

function answering(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return vi.fn(
    async () => new Response(JSON.stringify(body), { status, headers }),
  ) as unknown as typeof fetch;
}

describe("costMicrosOf", () => {
  it("header wins over charged_micro and cost_micro", () => {
    const response = new Response("{}", { headers: { "X-Treg-Cost-Micro": "1200" } });
    expect(costMicrosOf(response, { _treg: { charged_micro: 50, cost_micro: 7 } })).toBe(1200);
  });

  it("without header, charged_micro wins over cost_micro", () => {
    const response = new Response("{}");
    expect(costMicrosOf(response, { _treg: { charged_micro: 50, cost_micro: 7 } })).toBe(50);
  });

  it("without header or charged_micro, cost_micro is used", () => {
    const response = new Response("{}");
    expect(costMicrosOf(response, { _treg: { cost_micro: 7 } })).toBe(7);
  });

  it("returns undefined when none says, and ignores invalid string", () => {
    const response = new Response("{}");
    expect(costMicrosOf(response, {})).toBeUndefined();
    const badResponse = new Response("{}", { headers: { "X-Treg-Cost-Micro": "abc" } });
    expect(costMicrosOf(badResponse, {})).toBeUndefined();
  });
});

describe("jobRowsOf", () => {
  it("reads rows from results, rows, output.results, and empty object", () => {
    expect(jobRowsOf({ results: [{ title: "X" }] })).toEqual([{ title: "X" }]);
    expect(jobRowsOf({ rows: [{ title: "Y" }] })).toEqual([{ title: "Y" }]);
    expect(jobRowsOf({ output: { results: [{ title: "Z" }] } })).toEqual([{ title: "Z" }]);
    expect(jobRowsOf({})).toEqual([]);
  });
});

describe("companyOf", () => {
  it("reads the common names a source gives a company's fields", () => {
    expect(
      companyOf({
        company_name: "Acme Cargas",
        website: "https://www.Acme.example/pt",
        industries: ["Logística"],
        location: { city: "Recife", state: "PE", country_code: "BR" },
      }),
    ).toEqual({
      name: "Acme Cargas",
      domain: "acme.example",
      industry: "Logística",
      city: "Recife",
      state: "PE",
      country: "BR",
    });
    expect(
      companyOf({ name: "Beta", domain: "beta.example", industry: "Frete", city: "Santos" }),
    ).toEqual({
      name: "Beta",
      domain: "beta.example",
      industry: "Frete",
      city: "Santos",
    });
  });

  it("reads a source that names the company `organization`, as one that lists only sites does", () => {
    expect(companyOf({ organization: "Acme", domain: "acme.example", emails_count: 4 })).toEqual({
      name: "Acme",
      domain: "acme.example",
    });
  });

  it("keeps a company that has only a site, using the site as its name", () => {
    expect(companyOf({ domain: "x.example" })).toEqual({ name: "x.example", domain: "x.example" });
  });

  it("drops a row with no name and no site, a row that is not an object, and a site that is not one", () => {
    expect(companyOf({ emails_count: 3 })).toBeNull();
    expect(companyOf("nope")).toBeNull();
    expect(companyOf(null)).toBeNull();
    expect(companyOf({ name: "Gama", website: "not a site" })).toEqual({ name: "Gama" });
  });

  it("takes no person from a row, whatever it carries", () => {
    const company = companyOf({
      name: "Acme",
      domain: "acme.example",
      email: "ana@acme.example",
      phone: "11999990000",
      contacts: [{ name: "Ana" }],
    });
    expect(company).toEqual({ name: "Acme", domain: "acme.example" });
  });
});

describe("inPlace", () => {
  it("drops a company with no place given when state is specified", () => {
    expect(inPlace({ name: "A" }, criteria({ state: "PE" }))).toBe(false);
  });

  it("drops a company with empty place when city is specified", () => {
    expect(inPlace({ name: "A" }, criteria({ city: "São Paulo" }))).toBe(false);
  });

  it("filters state: SP with 3 companies: São Paulo – SP, Sao Paulo, SP, and Rio de Janeiro, RJ", () => {
    const sp1 = { name: "A", city: "São Paulo – SP" };
    const sp2 = { name: "B", city: "Sao Paulo, SP" };
    const rj = { name: "C", city: "Rio de Janeiro, RJ" };
    const crit = criteria({ state: "SP" });

    expect(inPlace(sp1, crit)).toBe(true);
    expect(inPlace(sp2, crit)).toBe(true);
    expect(inPlace(rj, crit)).toBe(false);
  });

  it("lets the vacancy UF decide, even when the CNPJ sede is in the requested state", () => {
    const company = {
      name: "Empresa Mista",
      city: "Rio de Janeiro",
      state: "RJ",
      location: { city: "São Paulo", state: "SP" },
    };
    expect(inPlace(company, criteria({ state: "SP" }))).toBe(false);
    expect(inPlace(company, criteria({ state: "RJ" }))).toBe(true);
    expect(inPlace(company, criteria({ state: "MG" }))).toBe(false);
  });

  it("resolves Greater and region names before applying the UF cut", () => {
    expect(inPlace({ name: "A", city: "Greater Rio de Janeiro" }, criteria({ state: "RJ" }))).toBe(
      true,
    );
    expect(inPlace({ name: "A", city: "Greater Rio de Janeiro" }, criteria({ state: "SP" }))).toBe(
      false,
    );
    expect(inPlace({ name: "A", city: "Greater Natal" }, criteria({ state: "RN" }))).toBe(true);
    expect(inPlace({ name: "A", city: "Greater Natal" }, criteria({ state: "SP" }))).toBe(false);
    expect(inPlace({ name: "A", city: "Greater Natal" }, criteria({ state: "PB" }))).toBe(false);
    expect(
      inPlace({ name: "A", city: "Região Metropolitana de Natal" }, criteria({ state: "RN" })),
    ).toBe(true);
    expect(
      inPlace({ name: "A", city: "Região Metropolitana de Natal" }, criteria({ state: "PB" })),
    ).toBe(false);
  });

  it("drops a company the search placed in another state, city or country", () => {
    expect(inPlace({ name: "A", state: "SP" }, criteria({ state: "PE" }))).toBe(false);
    expect(inPlace({ name: "A", city: "Santos" }, criteria({ city: "Recife" }))).toBe(false);
    expect(inPlace({ name: "A", country: "AR" }, criteria())).toBe(false);
  });

  it("ignores case and accents when comparing a city", () => {
    expect(inPlace({ name: "A", city: "SAO PAULO" }, criteria({ city: "São Paulo" }))).toBe(true);
    expect(inPlace({ name: "A", city: "são paulo" }, criteria({ city: "São Paulo" }))).toBe(true);
  });
});

describe("the company search, outside Brazil", () => {
  const abroad = (over: Record<string, unknown> = {}) => criteria({ country: "PT", ...over });

  it("asks the service for the description with the place in it, in the country, with a spending ceiling", async () => {
    const fetcher = answering({ output: { companies: [] } });
    await new RoutedDiscovery({ credentials, fetcher }).search(
      abroad({ query: "transportadoras", city: "Lisboa", state: "li" }),
      7,
    );
    const [url, init] = (fetcher as unknown as { mock: { calls: [string, RequestInit][] } }).mock
      .calls[0]!;
    expect(url).toBe("https://data.example/call/treg.companies.search");
    expect(JSON.parse(String(init.body))).toEqual({
      q: "transportadoras Lisboa LI",
      country: "PT",
      limit: 7,
    });
    expect(init.headers).toMatchObject({
      "X-Treg-Token": "tok",
      "X-Treg-Route-Max-Cost": "0.04",
    });
  });

  it("returns the companies, in place, up to the limit, and says what the search cost", async () => {
    const fetcher = answering({
      output: {
        companies: [
          { name: "Acme", domain: "acme.example", state: "PE" },
          { name: "Fora", domain: "fora.example", state: "SP" },
          { name: "Beta", domain: "beta.example", state: "PE" },
          { name: "Gama", domain: "gama.example" },
        ],
      },
      _treg: { cost_micro: 1234 },
    });
    const onCost = vi.fn();
    const found = await new RoutedDiscovery({ credentials, fetcher }).search(
      abroad({ state: "PE" }),
      2,
      onCost,
    );
    expect(found.map((company) => company.name)).toEqual(["Acme", "Beta"]);
    expect(onCost).toHaveBeenCalledWith(1234);
  });

  it("answers an empty list when nothing matched", async () => {
    const found = await new RoutedDiscovery({
      credentials,
      fetcher: answering({ output: { companies: [] } }),
    }).search(abroad(), 5);
    expect(found).toEqual([]);
  });

  it("throws a retryable error with the status when the service is down", async () => {
    await expect(
      new RoutedDiscovery({ credentials, fetcher: answering({}, 503) }).search(abroad(), 5),
    ).rejects.toMatchObject({ status: 503 });
  });

  it("says it is not set up when the operator has no key, without calling anything", async () => {
    const fetcher = vi.fn();
    await expect(
      new RoutedDiscovery({
        credentials: async () => undefined,
        fetcher: fetcher as unknown as typeof fetch,
      }).search(abroad(), 5),
    ).rejects.toThrow("Enrichment is not set up");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("finds the list under the names sources commonly use, and in the raw answer", async () => {
    for (const body of [
      { output: { results: [{ name: "A", domain: "a.example" }] } },
      { output: { data: [{ organization: "B", domain: "b.example" }] } },
      { output: {}, raw: { companies: [{ name: "C", domain: "c.example" }] } },
    ]) {
      const found = await new RoutedDiscovery({ credentials, fetcher: answering(body) }).search(
        abroad(),
        5,
      );
      expect(found).toHaveLength(1);
    }
  });

  it("says what each step kept, so an empty answer can say where the companies were lost", async () => {
    const fetcher = answering({
      output: {
        companies: [
          { name: "Em PE", domain: "pe.example", state: "PE" },
          { name: "Em SP", domain: "sp.example", state: "SP" },
          { emails_count: 3 },
        ],
      },
    });
    const onStats = vi.fn();
    await new RoutedDiscovery({ credentials, fetcher }).search(
      abroad({ state: "PE" }),
      5,
      undefined,
      onStats,
    );
    expect(onStats).toHaveBeenCalledWith({ returned: 3, named: 2, inPlace: 1 });
  });
});

describe("a search by the signal of job postings", () => {
  const posting = (over: Record<string, unknown> = {}) => ({
    title: "Analista de comércio exterior",
    url: "https://jobs.example/1",
    date_posted: "2026-11-05",
    description: "Falar com Maria Souza, maria@acme.example, 11 99999-0000",
    company: {
      name: "Acme Cargas",
      domain: "acme.example",
      industry: "Logistics",
      hq: { city: "Santos", country_code: "BR" },
    },
    ...over,
  });
  const jobs = (over: Record<string, unknown> = {}) =>
    criteria({ signal: "abertura-de-vagas", jobRoles: ["Analista de comércio exterior"], ...over });

  it("is a company with the posting as its evidence: its title and its link, never its text", () => {
    const company = companyOfJob(posting(), "abertura-de-vagas");
    expect(company).toEqual({
      name: "Acme Cargas",
      domain: "acme.example",
      industry: "Logistics",
      city: "Santos",
      country: "BR",
      evidence: {
        typeId: "abertura-de-vagas",
        phrase: "Analista de comércio exterior",
        source: "vagas",
        url: "https://jobs.example/1",
        publishedAt: "2026-11-05T00:00:00.000Z",
      },
    });
    expect(JSON.stringify(company)).not.toContain("Maria");
    expect(JSON.stringify(company)).not.toContain("maria@");
  });

  it("drops a posting with no company or no title, and a link that is not a web address", () => {
    expect(companyOfJob({ title: "X" }, "abertura-de-vagas")).toBeNull();
    expect(companyOfJob(posting({ title: "" }), "abertura-de-vagas")).toBeNull();
    const odd = companyOfJob(posting({ url: "javascript:alert(1)" }), "abertura-de-vagas");
    expect(odd?.evidence).not.toHaveProperty("url");
  });

  it("reads job postings in real format with company_name and location.city", () => {
    const row = {
      title: "Engenheiro de processos",
      company_name: "Empresa Exemplo",
      url: "https://jobs.exemplo.com.br/1",
      date_posted: "2026-11-10 11:10:53+01",
      location: { city: "Indaiatuba", country_code: "BR" },
    };
    const company = companyOfJob(row, "abertura-de-vagas");
    expect(company).toEqual({
      name: "Empresa Exemplo",
      city: "Indaiatuba",
      country: "BR",
      evidence: {
        typeId: "abertura-de-vagas",
        phrase: "Engenheiro de processos",
        source: "vagas",
        url: "https://jobs.exemplo.com.br/1",
        publishedAt: "2026-11-10T10:10:53.000Z",
      },
    });
    expect(companyOfJob({ title: "Engenheiro" }, "abertura-de-vagas")).toBeNull();
  });

  it("asks the job search for the roles, reads more postings than companies wanted and ceilings the spend", async () => {
    const fetcher = answering({ output: { results: [posting()] } });
    await new RoutedDiscovery({ credentials, fetcher }).search(jobs(), 5);
    const [url, init] = (fetcher as unknown as { mock: { calls: [string, RequestInit][] } }).mock
      .calls[0]!;
    expect(url).toBe("https://data.example/call/blitzapi.jobs.search");
    expect(JSON.parse(String(init.body))).toEqual({
      job: {
        title: { include: ["Analista de comércio exterior"] },
        location: { country_code: { include: ["BR"] } },
      },
      max_results: 15,
    });
    expect(init.headers).toMatchObject({ "X-Treg-Route-Max-Cost": "0.04" });
  });

  it("returns companies from first source in real format (results array at top) with BR location", async () => {
    const fetcher = answering({
      results: [
        {
          title: "Engenheiro de processos",
          company_name: "Empresa Exemplo",
          url: "https://jobs.exemplo.com.br/1",
          location: { city: "Indaiatuba", country_code: "BR" },
        },
      ],
    });
    const found = await new RoutedDiscovery({ credentials, fetcher }).search(
      jobs({ jobRoles: ["Engenheiro de processos"] }),
      5,
    );
    expect(found.map((c) => c.name)).toEqual(["Empresa Exemplo"]);
    const [url, init] = (fetcher as unknown as { mock: { calls: [string, RequestInit][] } }).mock
      .calls[0]!;
    expect(url).toBe("https://data.example/call/blitzapi.jobs.search");
    expect(JSON.parse(String(init.body)).job.location.country_code.include).toEqual(["BR"]);
  });

  it("falls back to second source when first has no company, calling crawl4ai with month and Brazil", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ output: { results: [] } }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            rows: [
              {
                title: "Analista de comércio exterior",
                company: "Empresa Exemplo",
                location: "Campinas, São Paulo, Brazil",
                posted_on: "2026-11-01",
              },
            ],
          }),
          { status: 200 },
        ),
      );
    const found = await new RoutedDiscovery({
      credentials,
      fetcher: fetcher as unknown as typeof fetch,
    }).search(jobs(), 5);
    expect(found.map((c) => c.name)).toEqual(["Empresa Exemplo"]);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const [url, init] = (fetcher as unknown as { mock: { calls: [string, RequestInit][] } }).mock
      .calls[1]!;
    expect(url).toBe("https://data.example/call/crawl4ai.linkedin.search.jobs");
    expect(JSON.parse(String(init.body))).toEqual({
      query: "Analista de comércio exterior",
      location: "Brazil",
      posted: "month",
      limit: 50,
    });
  });

  it("sends state name in second source when state is specified without city", async () => {
    const stateName = BRAZIL_STATES.find((s) => s.code === "SP")!.name;
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ results: [] }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            rows: [
              {
                title: "Analista de comércio exterior",
                company: "Empresa Exemplo",
                location: "Campinas, São Paulo, Brazil",
              },
            ],
          }),
          { status: 200 },
        ),
      );
    await new RoutedDiscovery({
      credentials,
      fetcher: fetcher as unknown as typeof fetch,
    }).search(jobs({ state: "SP" }), 5);
    const [, init] = (fetcher as unknown as { mock: { calls: [string, RequestInit][] } }).mock
      .calls[1]!;
    expect(JSON.parse(String(init.body)).location).toBe(stateName);
  });

  it("does not call second source when first source has matching company", async () => {
    const fetcher = answering({ output: { results: [posting()] } });
    const found = await new RoutedDiscovery({ credentials, fetcher }).search(jobs(), 5);
    expect(found.length).toBe(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("does not throw when first source responds 402 but second source finds companies", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Payment required" }), { status: 402 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            rows: [
              {
                title: "Analista de comércio exterior",
                company: "Empresa Exemplo",
                location: "Campinas, São Paulo, Brazil",
              },
            ],
          }),
          { status: 200 },
        ),
      );
    const found = await new RoutedDiscovery({
      credentials,
      fetcher: fetcher as unknown as typeof fetch,
    }).search(jobs(), 5);
    expect(found.map((c) => c.name)).toEqual(["Empresa Exemplo"]);
  });

  it("returns companies and does not throw when first source is 402, second source ok on 1st role and 402 on 2nd", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Payment required" }), { status: 402 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            rows: [
              {
                title: "Analista de comércio exterior",
                company: "Empresa Exemplo",
                location: "Campinas, São Paulo, Brazil",
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Payment required" }), { status: 402 }),
      );
    const found = await new RoutedDiscovery({
      credentials,
      fetcher: fetcher as unknown as typeof fetch,
    }).search(
      DiscoveryCriteriaSchema.parse({
        ...jobs(),
        jobRoles: ["Analista de comércio exterior", "Comprador internacional"],
      }),
      5,
    );
    expect(found.map((c) => c.name)).toEqual(["Empresa Exemplo"]);
  });

  it("throws with status 402 when both sources respond 402", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Payment required" }), { status: 402 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Payment required" }), { status: 402 }),
      );
    await expect(
      new RoutedDiscovery({
        credentials,
        fetcher: fetcher as unknown as typeof fetch,
      }).search(jobs(), 5),
    ).rejects.toMatchObject({ status: 402 });
  });

  it("calls second source at most 3 times for 3 or 4 roles", async () => {
    const fetcher = vi
      .fn()
      .mockImplementation(
        async () => new Response(JSON.stringify({ results: [], rows: [] }), { status: 200 }),
      );
    await new RoutedDiscovery({
      credentials,
      fetcher: fetcher as unknown as typeof fetch,
    }).search(jobs({ jobRoles: ["R1", "R2", "R3", "R4"] }), 5);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it("onStats sums returned rows across both sources and is called once", async () => {
    const onStats = vi.fn();
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ results: [{ title: "R1" }] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            rows: [
              {
                title: "Analista de comércio exterior",
                company: "Empresa Exemplo",
                location: "Campinas, São Paulo, Brazil",
              },
            ],
          }),
          { status: 200 },
        ),
      );
    await new RoutedDiscovery({
      credentials,
      fetcher: fetcher as unknown as typeof fetch,
    }).search(jobs(), 5, undefined, onStats);
    expect(onStats).toHaveBeenCalledTimes(1);
    expect(onStats).toHaveBeenCalledWith({ returned: 2, named: 1, inPlace: 1 });
  });

  it("makes one company of many postings, drops those placed elsewhere and says what each step kept", async () => {
    const fetcher = answering({
      output: {
        results: [
          posting(),
          posting({ url: "https://jobs.example/2" }),
          posting({
            company: {
              name: "Outra",
              domain: "outra.example",
              hq: { city: "Recife", country_code: "BR" },
            },
          }),
          posting({
            company: {
              name: "Fora",
              domain: "fora.example",
              hq: { city: "Santos", country_code: "AR" },
            },
          }),
        ],
      },
    });
    const onStats = vi.fn();
    const found = await new RoutedDiscovery({ credentials, fetcher }).search(
      jobs({ city: "Santos" }),
      10,
      undefined,
      onStats,
    );
    expect(found.map((company) => company.name)).toEqual(["Acme Cargas"]);
    expect(onStats).toHaveBeenCalledWith({ returned: 4, named: 4, inPlace: 1 });
  });

  it("returns companies hiring for the roles without dropping them for lack of website or phone before cascade", async () => {
    const fetcher = answering({
      output: {
        results: [
          posting({
            company: {
              name: "Empresa Sem Contato",
              industry: "Serviços",
              hq: { city: "Santos", country_code: "BR" },
            },
          }),
        ],
      },
    });
    const onStats = vi.fn();
    const found = await new RoutedDiscovery({ credentials, fetcher }).search(
      jobs({ hasWebsite: true, hasPhone: true, city: "Santos" }),
      10,
      undefined,
      onStats,
    );
    expect(found.map((c) => c.name)).toEqual(["Empresa Sem Contato"]);
    expect(onStats).toHaveBeenCalledWith({ returned: 1, named: 1, inPlace: 1 });
  });

  it("keeps only companies posting several of the roles when the signal asks for a growing team", async () => {
    const fetcher = answering({
      output: {
        results: [
          posting(),
          posting({ url: "https://jobs.example/2" }),
          posting({ url: "https://jobs.example/3" }),
          posting({
            company: { name: "Outra", domain: "outra.example", hq: { country_code: "BR" } },
          }),
        ],
      },
    });
    const found = await new RoutedDiscovery({ credentials, fetcher }).search(
      jobs({ signal: "crescimento-de-equipes" }),
      10,
    );
    expect(found.map((company) => company.name)).toEqual(["Acme Cargas"]);
  });

  it("looks for nothing, and spends nothing, when no role was chosen", async () => {
    const fetcher = vi.fn();
    const found = await new RoutedDiscovery({
      credentials,
      fetcher: fetcher as unknown as typeof fetch,
    }).search(criteria({ signal: "abertura-de-vagas" }), 5);
    expect(found).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("a signal with no recipe searches as a plain description would", async () => {
    const fetcher = answering({ output: { data: { items: [] } } });
    await new RoutedDiscovery({ credentials, fetcher }).search(criteria({ signal: "rodadas" }), 5);
    const [url] = (fetcher as unknown as { mock: { calls: [string][] } }).mock.calls[0]!;
    expect(url).toBe("https://data.example/call/anyapi.google.serp.maps");
  });
});

describe("the map as the first step of a search in Brazil", () => {
  const place = (over: Record<string, unknown> = {}) => ({
    name: "Construtora Alfa",
    category: "Construtora",
    address: "R. Barão de Jaguara, 1481 - Centro, Campinas - SP, 13015-002, Brasil",
    latitude: -22.9064,
    longitude: -47.0616,
    rating: 4.6,
    reviewCount: 87,
    phone: "(19) 3333-4444",
    website: "https://www.alfa.example/",
    url: "https://www.google.com/maps/place/?q=place_id:abc",
    ...over,
  });
  const answer = (items: unknown[]) => ({ output: { found: true, data: { items } } });

  it("reads a Brazilian address in its parts", () => {
    expect(
      brazilAddress("R. Barão de Jaguara, 1481 - Centro, Campinas - SP, 13015-002, Brasil"),
    ).toEqual({
      street: "R. Barão de Jaguara",
      number: "1481",
      district: "Centro",
      city: "Campinas",
      state: "SP",
      postalCode: "13015002",
    });
  });

  it("is a company with the exact point, the address, and what the listing says", () => {
    expect(companyOfPlace(place())).toEqual({
      name: "Construtora Alfa",
      domain: "alfa.example",
      industry: "Construtora",
      city: "Campinas",
      state: "SP",
      country: "BR",
      location: {
        street: "R. Barão de Jaguara",
        number: "1481",
        district: "Centro",
        city: "Campinas",
        state: "SP",
        postalCode: "13015002",
        latitude: -22.9064,
        longitude: -47.0616,
      },
      profile: {
        phone: "(19) 3333-4444",
        rating: 4.6,
        reviews: 87,
        category: "Construtora",
        mapsUrl: "https://www.google.com/maps/place/?q=place_id:abc",
      },
    });
  });

  it("reads an address that starts with the company's own name, as the map writes it", () => {
    const company = companyOfPlace(
      place({
        address:
          "Construtora Alfa, R. Barão de Jaguara, 1481 - Centro, Campinas - SP, 13015-002, Brasil",
      }),
    );
    expect(company?.location).toMatchObject({ street: "R. Barão de Jaguara", number: "1481" });
  });

  it("reads the count of reviews under either name the sources use", () => {
    expect(
      companyOfPlace(place({ reviewCount: undefined, review_count: 12 }))?.profile,
    ).toMatchObject({
      reviews: 12,
    });
  });

  it("keeps out a phone the source masked", () => {
    expect(companyOfPlace(place({ phone: "[phone]" }))?.profile).not.toHaveProperty("phone");
  });

  it("searches the map in each city named, and keeps one company per site", async () => {
    const fetcher = vi.fn(
      async () => new Response(JSON.stringify(answer([place(), place({ name: "Alfa de novo" })]))),
    ) as unknown as typeof fetch;
    const found = await new RoutedDiscovery({ credentials, fetcher }).search(
      criteria({ query: "construtora", state: "SP", cities: ["Campinas", "Sorocaba"] }),
      5,
    );
    const calls = (fetcher as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0]?.[0]).toBe("https://data.example/call/anyapi.google.serp.maps");
    // In Portuguese, so the categories read as people here write them.
    expect(JSON.parse(String(calls[0]?.[1].body))).toEqual({
      query: "construtora",
      location: "Campinas, SP, Brasil",
      limit: 15,
      language: "pt",
    });
    expect(calls[0]?.[1].headers).toMatchObject({ "X-Treg-Route-Max-Cost": "0.005" });
    expect(found).toHaveLength(1);
  });

  it("looks across the state, or Brazil, when no city is named", async () => {
    const fetcher = vi.fn(
      async () => new Response(JSON.stringify(answer([]))),
    ) as unknown as typeof fetch;
    await new RoutedDiscovery({ credentials, fetcher }).search(
      criteria({ query: "x", state: "PE" }),
      5,
    );
    await new RoutedDiscovery({ credentials, fetcher }).search(criteria({ query: "x" }), 5);
    const locations = (
      fetcher as unknown as { mock: { calls: [string, RequestInit][] } }
    ).mock.calls.map(([, init]) => JSON.parse(String(init.body)).location);
    expect(locations).toEqual(["Pernambuco, Brasil", "Brasil"]);
  });

  it("searches the map for each CNAE chosen, by its description, when nothing else describes the companies", async () => {
    const fetcher = vi.fn(
      async () => new Response(JSON.stringify(answer([]))),
    ) as unknown as typeof fetch;
    await new RoutedDiscovery({ credentials, fetcher }).search(
      DiscoveryCriteriaSchema.parse({
        cnaes: ["0111301", "0111302"],
        state: "RS",
        cities: ["Pelotas"],
      }),
      5,
    );
    const bodies = (
      fetcher as unknown as { mock: { calls: [string, RequestInit][] } }
    ).mock.calls.map(([, init]) => JSON.parse(String(init.body)));
    expect(bodies.map((body) => [body.query, body.location])).toEqual([
      ["Cultivo de arroz", "Pelotas, RS, Brasil"],
      ["Cultivo de milho", "Pelotas, RS, Brasil"],
    ]);
  });

  it("looks in each neighborhood named, inside its city", async () => {
    const fetcher = vi.fn(
      async () => new Response(JSON.stringify(answer([]))),
    ) as unknown as typeof fetch;
    await new RoutedDiscovery({ credentials, fetcher }).search(
      criteria({ query: "x", state: "SP", cities: ["Campinas"], districts: ["Centro", "Cambuí"] }),
      5,
    );
    const locations = (
      fetcher as unknown as { mock: { calls: [string, RequestInit][] } }
    ).mock.calls.map(([, init]) => JSON.parse(String(init.body)).location);
    expect(locations).toEqual(["Centro, Campinas, SP, Brasil", "Cambuí, Campinas, SP, Brasil"]);
  });

  it("asks for at most the 20 places one map search gives", async () => {
    const fetcher = vi.fn(
      async () => new Response(JSON.stringify(answer([]))),
    ) as unknown as typeof fetch;
    await new RoutedDiscovery({ credentials, fetcher }).search(criteria({ query: "x" }), 25);
    const [, init] = (fetcher as unknown as { mock: { calls: [string, RequestInit][] } }).mock
      .calls[0]!;
    expect(JSON.parse(String(init.body)).limit).toBe(20);
  });
});

describe("the ICP filters", () => {
  const company = {
    name: "Alfa",
    domain: "alfa.example",
    profile: {
      rating: 4.2,
      reviews: 30,
      phone: "1",
      size: "me" as const,
      cnae: { code: "4120400", description: "" },
    },
  };

  it("filters by rating, reviews, site and phone from the map", () => {
    expect(fitsProfile(company, criteria({ minRating: 4 }))).toBe(true);
    expect(fitsProfile(company, criteria({ minRating: 4.5 }))).toBe(false);
    expect(fitsProfile(company, criteria({ minReviews: 50 }))).toBe(false);
    expect(fitsProfile({ ...company, domain: undefined }, criteria({ hasWebsite: true }))).toBe(
      true,
    );
    expect(fitsProfile({ ...company, profile: {} }, criteria({ hasPhone: true }))).toBe(true);
    expect(fitsProfile({ ...company, profile: {} }, criteria({ minRating: 4.5 }))).toBe(true);
  });

  const confirmed = {
    ...company,
    cnpj: "11222333000181",
    location: { city: "Campinas", state: "SP", district: "Centro" },
    profile: {
      ...company.profile,
      secondaryCnaes: [{ code: "4930202", description: "Transporte rodoviário de carga" }],
      branch: "matriz" as const,
      openedAt: "2015-03-02",
      simples: true,
      mei: false,
    },
  };

  it("filters by size and CNAE, main or secondary, from the registry", () => {
    expect(fitsRegistry(confirmed, criteria({ sizes: ["me", "epp"] }))).toBe(true);
    expect(fitsRegistry(confirmed, criteria({ sizes: ["demais"] }))).toBe(false);
    expect(fitsRegistry(confirmed, criteria({ cnaes: ["41"] }))).toBe(true);
    expect(fitsRegistry(confirmed, criteria({ cnaes: ["47"] }))).toBe(false);
    expect(fitsRegistry(confirmed, criteria({ cnaes: ["4930202"] }))).toBe(true);
    expect(fitsRegistry(confirmed, criteria({ cnaes: ["4930202"], cnaeScope: "primary" }))).toBe(
      false,
    );
  });

  it("filters by head office or branch, opening date, Simples and MEI", () => {
    expect(fitsRegistry(confirmed, criteria({ branch: "matriz" }))).toBe(true);
    expect(fitsRegistry(confirmed, criteria({ branch: "filial" }))).toBe(false);
    expect(fitsRegistry(confirmed, criteria({ openedFrom: "2015-01-01" }))).toBe(true);
    expect(fitsRegistry(confirmed, criteria({ openedFrom: "2016-01-01" }))).toBe(false);
    expect(fitsRegistry(confirmed, criteria({ openedTo: "2014-12-31" }))).toBe(false);
    expect(fitsRegistry(confirmed, criteria({ simples: true }))).toBe(true);
    expect(fitsRegistry(confirmed, criteria({ simples: false }))).toBe(false);
    expect(fitsRegistry(confirmed, criteria({ mei: false }))).toBe(true);
    expect(fitsRegistry(confirmed, criteria({ mei: true }))).toBe(false);
  });

  it("keeps a company in play when website or phone is missing, and still drops a proven miss on other filters", () => {
    expect(fitsRegistry(confirmed, criteria({ hasWebsite: true }))).toBe(true);
    expect(fitsRegistry({ ...confirmed, domain: undefined }, criteria({ hasWebsite: true }))).toBe(
      true,
    );
    expect(fitsRegistry(confirmed, criteria({ hasPhone: true }))).toBe(true);
    expect(
      fitsRegistry(
        { ...confirmed, profile: { ...confirmed.profile, phone: undefined } },
        criteria({ hasPhone: true }),
      ),
    ).toBe(true);
  });

  it("keeps unconfirmed registry facts for review, and drops only a proven contradiction", () => {
    const unknown = { name: "Sem registro", location: { city: "Campinas", state: "SP" } };
    expect(fitsRegistry(unknown, criteria({}))).toBe(true);
    expect(fitsRegistry(unknown, criteria({ sizes: ["epp"] }))).toBe(true);
    expect(isSizeUnconfirmed(unknown, criteria({ sizes: ["epp"] }))).toBe(true);
    const withCnpjNoSize = {
      name: "Com CNPJ sem porte",
      cnpj: "11222333000181",
      location: { city: "Campinas", state: "SP" },
      profile: {},
    };
    expect(isSizeUnconfirmed(withCnpjNoSize, criteria({ sizes: ["epp"] }))).toBe(true);
    expect(fitsRegistry(withCnpjNoSize, criteria({ sizes: ["epp"] }))).toBe(true);
    expect(isSizeUnconfirmed(confirmed, criteria({ sizes: ["epp"] }))).toBe(false);
    for (const filter of [
      { cnaes: ["41"] },
      { sizes: ["epp"] },
      { capitalMin: 50_000 },
      { branch: "matriz" },
      { openedFrom: "2015-01-01" },
      { simples: true },
      { mei: false },
      { sizes: ["epp"], cnaes: ["41"] },
    ]) {
      expect(fitsRegistry(unknown, criteria(filter))).toBe(true);
    }
    expect(fitsRegistry(confirmed, criteria({ sizes: ["demais"] }))).toBe(false);
    expect(
      fitsRegistry(
        { ...confirmed, profile: { ...confirmed.profile, capital: 100_000 } },
        criteria({ capitalMin: 50_000 }),
      ),
    ).toBe(true);
    expect(
      fitsRegistry(
        { ...confirmed, profile: { ...confirmed.profile, capital: 10_000 } },
        criteria({ capitalMin: 50_000 }),
      ),
    ).toBe(false);
  });

  it("keeps a company the registry placed in another state or city out, once the cascade read where it is", () => {
    expect(fitsRegistry(confirmed, criteria({ state: "SP" }))).toBe(true);
    expect(fitsRegistry(confirmed, criteria({ state: "RS" }))).toBe(false);
    expect(fitsRegistry(confirmed, criteria({ state: "SP", cities: ["campinas"] }))).toBe(true);
    expect(fitsRegistry(confirmed, criteria({ state: "SP", cities: ["Sorocaba"] }))).toBe(false);
    expect(fitsRegistry({ name: "Sem lugar" }, criteria({ state: "RS" }))).toBe(true);
  });

  it("keeps only the neighborhoods named, and never the cities or neighborhoods left out", () => {
    expect(fitsRegistry(confirmed, criteria({ districts: ["centro"] }))).toBe(true);
    expect(fitsRegistry(confirmed, criteria({ districts: ["Cambuí"] }))).toBe(false);
    expect(fitsRegistry({ ...confirmed, location: {} }, criteria({ districts: ["Centro"] }))).toBe(
      true,
    );
    expect(fitsRegistry(confirmed, criteria({ excludeCities: ["campinas"] }))).toBe(false);
    expect(fitsRegistry(confirmed, criteria({ excludeDistricts: ["Centro"] }))).toBe(false);
    expect(fitsRegistry(confirmed, criteria({ excludeDistricts: ["Cambuí"] }))).toBe(true);
  });
  it("drops abertura, rating and CNAE only when the data contradicts the filter", () => {
    expect(
      fitsRegistry(
        { ...confirmed, profile: { ...confirmed.profile, openedAt: undefined } },
        criteria({ openedFrom: "2020-01-01" }),
      ),
    ).toBe(true);
    expect(
      fitsRegistry(
        { ...confirmed, profile: { ...confirmed.profile, openedAt: "2019-12-31" } },
        criteria({ openedFrom: "2020-01-01" }),
      ),
    ).toBe(false);
    expect(
      fitsRegistry(
        { ...confirmed, profile: { ...confirmed.profile, rating: undefined } },
        criteria({ minRating: 4.5 }),
      ),
    ).toBe(true);
    expect(
      fitsRegistry(
        { ...confirmed, profile: { ...confirmed.profile, rating: 4.2 } },
        criteria({ minRating: 4.5 }),
      ),
    ).toBe(false);
    expect(
      cascadePreRegistryReason({ name: "Sem nota", profile: {} }, criteria({ minRating: 4.5 })),
    ).toBeNull();
    expect(
      cascadePreRegistryReason(
        { name: "Nota baixa", profile: { rating: 3 } },
        criteria({ minRating: 4.5 }),
      ),
    ).toBe("rating");
  });

  it("does not drop a Google advertiser that only has country=BR when the search is limited to a state", () => {
    const advertiser = { name: "BL Contabilidade", country: "BR" };
    const sp = criteria({
      state: "SP",
      country: "BR",
      hasWebsite: true,
      signal: "anuncios-google",
    });
    expect(cascadePreRegistryReason(advertiser, sp)).toBeNull();
    expect(registryRejectionReason(advertiser, sp)).toBeNull();
    expect(fitsRegistry(advertiser, sp)).toBe(true);
    expect(cascadePreRegistryReason({ name: "Firma do Rio", state: "RJ", country: "BR" }, sp)).toBe(
      "place",
    );
  });
});

describe("companyOfJobCard", () => {
  it("reads job card row into company with location and evidence", () => {
    const row = {
      title: "Engenheiro de processos",
      company: "Empresa Exemplo",
      location: "Campinas, São Paulo, Brazil",
      url: "https://jobs.exemplo.com.br/1",
      posted_on: "2026-11-01",
    };
    const company = companyOfJobCard(row, "abertura-de-vagas");
    expect(company).toEqual({
      name: "Empresa Exemplo",
      city: "Campinas",
      state: "SP",
      country: "BR",
      evidence: {
        typeId: "abertura-de-vagas",
        phrase: "Engenheiro de processos",
        source: "vagas",
        url: "https://jobs.exemplo.com.br/1",
        publishedAt: "2026-11-01T00:00:00.000Z",
      },
    });
    expect(company?.state).toBe("SP");
    expect(companyOfJobCard({ title: "X" }, "abertura-de-vagas")).toBeNull();
    expect(companyOfJobCard({ company: "Y" }, "abertura-de-vagas")).toBeNull();
  });
});
