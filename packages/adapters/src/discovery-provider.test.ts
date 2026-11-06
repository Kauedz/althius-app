import { DiscoveryCriteriaSchema } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import { companyOf, inPlace, RoutedDiscovery } from "./discovery-provider.js";

const criteria = (over: Record<string, unknown> = {}) =>
  DiscoveryCriteriaSchema.parse({ query: "transportadoras", ...over });

const credentials = async () => ({ baseUrl: "https://data.example/", token: "tok" });

function answering(body: unknown, status = 200) {
  return vi.fn(
    async () => new Response(JSON.stringify(body), { status }),
  ) as unknown as typeof fetch;
}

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
  it("keeps a company with no place given, so a lead is not lost for lacking one", () => {
    expect(inPlace({ name: "A" }, criteria({ state: "PE" }))).toBe(true);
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

describe("RoutedDiscovery", () => {
  it("asks the service for the description with the place in it, in the country, with a spending ceiling", async () => {
    const fetcher = answering({ output: { companies: [] } });
    await new RoutedDiscovery({ credentials, fetcher }).search(
      criteria({ query: "transportadoras", city: "Recife", state: "pe" }),
      7,
    );
    const [url, init] = (fetcher as unknown as { mock: { calls: [string, RequestInit][] } }).mock
      .calls[0]!;
    expect(url).toBe("https://data.example/call/treg.companies.search");
    expect(JSON.parse(String(init.body))).toEqual({
      q: "transportadoras Recife PE",
      country: "BR",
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
          { name: "Beta", domain: "beta.example" },
          { name: "Gama", domain: "gama.example" },
        ],
      },
      _treg: { cost_micro: 1234 },
    });
    const onCost = vi.fn();
    const found = await new RoutedDiscovery({ credentials, fetcher }).search(
      criteria({ state: "PE" }),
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
    }).search(criteria(), 5);
    expect(found).toEqual([]);
  });

  it("throws a retryable error with the status when the service is down", async () => {
    await expect(
      new RoutedDiscovery({ credentials, fetcher: answering({}, 503) }).search(criteria(), 5),
    ).rejects.toMatchObject({ status: 503 });
  });

  it("says it is not set up when the operator has no key, without calling anything", async () => {
    const fetcher = vi.fn();
    await expect(
      new RoutedDiscovery({
        credentials: async () => undefined,
        fetcher: fetcher as unknown as typeof fetch,
      }).search(criteria(), 5),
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
        criteria(),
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
      criteria({ state: "PE" }),
      5,
      undefined,
      onStats,
    );
    expect(onStats).toHaveBeenCalledWith({ returned: 3, named: 2, inPlace: 1 });
  });
});
