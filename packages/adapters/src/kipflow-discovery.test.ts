import { brlToCostMicros, type DiscoveryCriteria } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import { EnrichmentCallError } from "./enrichment.js";
import {
  companyOfKipflow,
  completedByFilters,
  KIPFLOW_ECOMMERCE_SEARCH,
  KIPFLOW_FLEET_SEARCH,
  KipflowDiscovery,
  withKipflowFirst,
} from "./kipflow-discovery.js";

const criteria = (own: Partial<DiscoveryCriteria>): DiscoveryCriteria =>
  ({ country: "BR", cnaes: ["4120400"], ...own }) as DiscoveryCriteria;

const row = (n: number, own: Record<string, unknown> = {}) => ({
  cnpj: `${String(10_000_000 + n)}000100`.padEnd(14, "0").slice(0, 14),
  legal_name: `EMPRESA ${n} LTDA`,
  trade_name: `CONSTRUTORA ${n}`,
  registration_status: "ATIVA",
  activity_start_date: "2015-03-02T00:00:00",
  simples_nacional: false,
  mei: false,
  tax_regime: "LUCRO PRESUMIDO",
  activities: [
    {
      is_primary: true,
      code: "4120400",
      formatted_code: "4120-4/00",
      description: "Construção de edifícios",
    },
  ],
  location: {
    street: "RUA DAS FLORES",
    number: "100",
    neighborhood: "CENTRO",
    city: "SAO PAULO",
    state_code: "SP",
    postal_code: "01310100",
    latitude: -23.55,
    longitude: -46.63,
  },
  digital_presence: {
    websites: [
      { url: "https://www.baixa.com.br", confidence_score: 0.2 },
      { url: "https://www.construtora.com.br/contato", confidence_score: 0.9 },
    ],
    social_profiles: [],
  },
  ...own,
});

type Call = {
  url: string;
  body: {
    $filter: unknown;
    $page: number;
    $size: number;
    datasets: string[];
    vehicles_size?: number;
  };
};

/** The service, answering each page in turn with what the test gives, and remembering what it was asked. */
function service(pages: unknown[][], cost?: number) {
  const calls: Call[] = [];
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    calls.push({ url, body });
    const data = pages[body.$page] ?? [];
    return new Response(JSON.stringify({ success: true, data, ...(cost ? { cost } : {}) }), {
      status: 200,
    });
  });
  return { fetcher, calls };
}

function discovery(
  fetcher: unknown,
  extra: Partial<ConstructorParameters<typeof KipflowDiscovery>[0]> = {},
  known: string[] = [],
) {
  const prisma = {
    discoveryCandidate: {
      findMany: vi.fn(async () => known.map((root) => ({ cnpjRoot: root }))),
    },
    discoveryExclusion: { findMany: vi.fn(async () => []) },
    targetAccount: { findMany: vi.fn(async () => []) },
  };
  return new KipflowDiscovery({
    prisma: prisma as never,
    token: async () => "kf-key",
    fetcher: fetcher as never,
    ...extra,
  });
}

describe("a company of the service's answer", () => {
  it("becomes a company found, with its CNPJ, its surest site and its address", () => {
    const company = companyOfKipflow(row(1));
    expect(company).toMatchObject({
      name: "Construtora 1",
      cnpj: "10000001000100",
      domain: "construtora.com.br",
      industry: "Construção de edifícios",
      city: "Sao Paulo",
      state: "SP",
      country: "BR",
      taxRegime: "presumido",
      location: {
        street: "Rua Das Flores",
        number: "100",
        district: "Centro",
        postalCode: "01310100",
        latitude: -23.55,
        longitude: -46.63,
      },
      profile: {
        cnae: { code: "4120400", description: "Construção de edifícios" },
        simples: false,
        mei: false,
        openedAt: "2015-03-02",
        registryStatus: "ATIVA",
      },
    });
  });

  it("is dropped without a CNPJ of fourteen digits", () => {
    expect(companyOfKipflow(row(1, { cnpj: "123" }))).toBeNull();
    expect(companyOfKipflow({})).toBeNull();
    expect(companyOfKipflow(null)).toBeNull();
  });

  it("falls back to the legal name, and says nothing about a regime it cannot tell", () => {
    const company = companyOfKipflow(
      row(2, { trade_name: null, tax_regime: "LUCRO PRESUMIDO/REAL", digital_presence: null }),
    );
    expect(company?.name).toBe("Empresa 2 Ltda");
    expect(company?.taxRegime).toBeUndefined();
    expect(company?.domain).toBeUndefined();
  });

  it("is a Simples company when the registry says it opted for it", () => {
    expect(companyOfKipflow(row(3, { simples_nacional: true, tax_regime: null }))?.taxRegime).toBe(
      "simples",
    );
  });
});

describe("what the filters the service answered say about the company", () => {
  const company = companyOfKipflow(row(1, { simples_nacional: undefined, mei: undefined }))!;

  it("puts the size, Simples, MEI and office the search asked, which the answer does not carry", () => {
    const done = completedByFilters(
      company,
      criteria({ sizes: ["epp"], simples: true, mei: false, branch: "matriz" }),
    );
    expect(done.profile).toMatchObject({
      size: "epp",
      simples: true,
      mei: false,
      branch: "matriz",
    });
  });

  it("leaves a size unconfirmed when several were asked, and never invents one for MEI", () => {
    expect(
      completedByFilters(company, criteria({ sizes: ["me", "epp"] })).profile?.size,
    ).toBeUndefined();
    expect(completedByFilters(company, criteria({ sizes: ["mei"] })).profile?.size).toBeUndefined();
  });

  it("writes the city as the person did, with its accents", () => {
    const done = completedByFilters(company, criteria({ cities: ["São Paulo - SP"] }));
    expect(done.city).toBe("São Paulo");
    expect(done.location?.city).toBe("São Paulo");
  });
});

describe("the search by the company data service", () => {
  it("asks the filter, a first page sized by what is missing and the two datasets, with the key in a header", async () => {
    const { fetcher, calls } = service([[row(1), row(2)]]);
    const found = await discovery(fetcher).search(criteria({ state: "SP" }), 2);
    expect(found.map((company) => company.cnpj)).toEqual(["10000001000100", "10000002000100"]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toContain("/v2/companies/search");
    expect(calls[0]!.body.$page).toBe(0);
    expect(calls[0]!.body.$size).toBe(5);
    expect(calls[0]!.body.datasets).toEqual(["address", "digital_presence"]);
    expect((fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toMatchObject({
      "X-API-Key": "kf-key",
    });
  });

  it("reads the next page when the first, once the companies the workspace has are left out, did not give enough", async () => {
    // 5 asked: the first page is of 7 (a spare for what is already known), 4 of them known; 2 are missing, so a page of 5.
    const first = Array.from({ length: 7 }, (_, i) => row(i + 1));
    const second = Array.from({ length: 5 }, (_, i) => row(i + 8));
    const { fetcher, calls } = service([first, second]);
    const found = await discovery(fetcher, {}, [
      "10000001",
      "10000002",
      "10000003",
      "10000004",
    ]).search(criteria({}), 5, undefined, undefined, { spaceId: "ws", target: 5 });
    expect(calls.map((call) => [call.body.$page, call.body.$size])).toEqual([
      [0, 7],
      [1, 5],
    ]);
    expect(found).toHaveLength(5);
  });

  it("stops on a page that came back shorter than asked: the filter has no more", async () => {
    const { fetcher, calls } = service([[row(1), row(2)], [row(3)]]);
    const found = await discovery(fetcher).search(criteria({}), 5, undefined, undefined, {
      spaceId: "ws",
      target: 5,
    });
    expect(calls).toHaveLength(1);
    expect(found).toHaveLength(2);
  });

  it("never reads more than three pages, since every company returned is billed", async () => {
    // Everything listed is already in the workspace, so the search keeps asking for more, up to its limit.
    const page = (from: number) => Array.from({ length: 7 }, (_, i) => row(from + i));
    const roots = Array.from({ length: 28 }, (_, i) => String(10_000_001 + i));
    const { fetcher, calls } = service([page(1), page(8), page(15), page(22)]);
    const found = await discovery(fetcher, {}, roots).search(
      criteria({}),
      5,
      undefined,
      undefined,
      {
        spaceId: "ws",
        target: 5,
      },
    );
    expect(calls).toHaveLength(3);
    expect(found).toEqual([]);
  });

  it("leaves out companies the workspace already has, and says how many", async () => {
    const { fetcher } = service([[row(1), row(2), row(3)]]);
    const onStats = vi.fn();
    const found = await discovery(fetcher, {}, ["10000002"]).search(
      criteria({}),
      3,
      undefined,
      onStats,
      { spaceId: "ws", target: 3 },
    );
    expect(found.map((company) => company.cnpj?.slice(0, 8))).toEqual(["10000001", "10000003"]);
    expect(onStats).toHaveBeenCalledWith({
      returned: 3,
      named: 3,
      inPlace: 3,
      left: { known: 1 },
    });
  });

  it("pays for and leaves out the companies without a site when one was asked, since the service cannot filter by it", async () => {
    const noSite = (n: number) =>
      row(n, { digital_presence: { websites: [], social_profiles: [] } });
    const { fetcher } = service([[row(1), noSite(2), noSite(3), row(4)]]);
    const onStats = vi.fn();
    const found = await discovery(fetcher).search(
      criteria({ hasWebsite: true }),
      2,
      undefined,
      onStats,
      { spaceId: "ws", target: 2 },
    );
    expect(found.map((company) => company.cnpj?.slice(0, 8))).toEqual(["10000001", "10000004"]);
    expect(onStats).toHaveBeenCalledWith(
      expect.objectContaining({ returned: 4, left: { no_site: 2 } }),
    );
    // The filter sent does not ask for a site: the service refuses it.
    const sent = JSON.stringify(
      (fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].body,
    );
    expect(sent).not.toContain("sites");
  });

  it("stops at the number the person asked for", async () => {
    const { fetcher } = service([Array.from({ length: 6 }, (_, i) => row(i + 1))]);
    const found = await discovery(fetcher).search(criteria({}), 3, undefined, undefined, {
      spaceId: "ws",
      target: 3,
    });
    expect(found).toHaveLength(3);
  });

  it("tells the cost of each page, in reais turned into the ledger's unit, to the search and to the provider tally", async () => {
    const { fetcher } = service([[row(1), row(2)]], 0.24);
    const onCost = vi.fn();
    const onProviderCost = vi.fn();
    await discovery(fetcher).search(criteria({}), 2, onCost, undefined, {
      spaceId: "ws",
      onProviderCost,
    });
    expect(onCost).toHaveBeenCalledWith(brlToCostMicros(0.24));
    expect(onProviderCost).toHaveBeenCalledWith("kipflow", brlToCostMicros(0.24));
  });

  it("asks nothing of a workspace whose month's ceiling has no room, and tells the limit", async () => {
    const { fetcher } = service([[row(1)]]);
    const failure = await discovery(fetcher, {
      budget: { hold: async () => null },
      organizationOf: async () => "org",
    })
      .search(criteria({}), 1, undefined, undefined, { spaceId: "ws" })
      .catch((error: unknown) => error);
    expect((failure as EnrichmentCallError).kind).toBe("limit_reached");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("stops between pages when the ceiling has no room for the next one, keeping what was found", async () => {
    const first = Array.from({ length: 7 }, (_, i) => row(i + 1));
    const { fetcher, calls } = service([first, first], 0.5);
    const settled: number[] = [];
    let asked = 0;
    const found = await discovery(
      fetcher,
      {
        budget: {
          hold: async () => {
            asked += 1;
            return asked === 1
              ? { settle: async (micros: number) => void settled.push(micros) }
              : null;
          },
        },
        organizationOf: async () => "org",
      },
      ["10000003", "10000004", "10000005", "10000006", "10000007"],
    ).search(criteria({}), 5, undefined, undefined, { spaceId: "ws", target: 5 });
    expect(calls).toHaveLength(1);
    expect(found).toHaveLength(2);
    // What the page really cost is what the hold is ended with.
    expect(settled).toEqual([brlToCostMicros(0.5)]);
  });

  it("is not set up without a key", async () => {
    const { fetcher } = service([[]]);
    const failure = await discovery(fetcher, { token: async () => undefined })
      .search(criteria({}), 1)
      .catch((error: unknown) => error);
    expect((failure as EnrichmentCallError).kind).toBe("not_configured");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("covers a search by activity only when it has a key", async () => {
    const { fetcher } = service([[]]);
    expect(await discovery(fetcher).covers(criteria({}))).toBe(true);
    expect(await discovery(fetcher).covers(criteria({ minRating: 4 }))).toBe(false);
    expect(await discovery(fetcher, { token: async () => undefined }).covers(criteria({}))).toBe(
      false,
    );
  });

  it("lets a refusal for payment out, so the search can go on to the other sources", async () => {
    const fetcher = vi.fn(async () => new Response("{}", { status: 402 }));
    const failure = await discovery(fetcher)
      .search(criteria({}), 1)
      .catch((error: unknown) => error);
    expect((failure as EnrichmentCallError).kind).toBe("out_of_balance");
  });
});

describe("the company data service in front of the other sources", () => {
  const found = (name: string) => [{ name, cnpj: "11111111000191" }];
  function setup(options: {
    covers?: boolean;
    baseCovers?: boolean;
    kipflowSearch?: () => Promise<unknown[]>;
  }) {
    const others = { search: vi.fn(async () => found("others")) };
    const kipflow = {
      covers: vi.fn(async () => options.covers ?? true),
      search: vi.fn(options.kipflowSearch ?? (async () => found("kipflow"))),
    };
    const base = { covers: vi.fn(async () => options.baseCovers ?? true) };
    return {
      others,
      kipflow,
      base,
      router: withKipflowFirst(others as never, kipflow as never, base),
    };
  }
  const names = (companies: unknown[]) =>
    companies.map((company) => (company as { name: string }).name);

  it("answers what the imported registry cannot: a site and the taxation", async () => {
    const { router, kipflow, others } = setup({ baseCovers: true });
    expect(names(await router.search(criteria({ hasWebsite: true }), 5))).toEqual(["kipflow"]);
    expect(names(await router.search(criteria({ taxRegimes: ["real"] }), 5))).toEqual(["kipflow"]);
    expect(kipflow.search).toHaveBeenCalledTimes(2);
    expect(others.search).not.toHaveBeenCalled();
  });

  it("leaves the head count to the company base, which holds an estimate for it", async () => {
    const { router, kipflow, others } = setup({ baseCovers: true });
    expect(names(await router.search(criteria({ employeesMin: 20 }), 5))).toEqual(["others"]);
    expect(kipflow.search).not.toHaveBeenCalled();
    expect(others.search).toHaveBeenCalledTimes(1);
  });

  it("answers a search by activity in a place the registry does not hold", async () => {
    const { router } = setup({ baseCovers: false });
    expect(names(await router.search(criteria({ state: "AM" }), 5))).toEqual(["kipflow"]);
  });

  it("leaves to the registry what it answers free", async () => {
    const { router, kipflow, others } = setup({ baseCovers: true });
    expect(names(await router.search(criteria({ state: "SP", sizes: ["me"] }), 5))).toEqual([
      "others",
    ]);
    expect(kipflow.search).not.toHaveBeenCalled();
    expect(others.search).toHaveBeenCalledTimes(1);
  });

  it("leaves to the other sources a search the service cannot answer, or one with a source chosen", async () => {
    const without = setup({ covers: false, baseCovers: false });
    expect(names(await without.router.search(criteria({ hasWebsite: true }), 5))).toEqual([
      "others",
    ]);
    const chosen = setup({});
    expect(
      names(await chosen.router.search(criteria({ hasWebsite: true, via: "registry" }), 5)),
    ).toEqual(["others"]);
    expect(chosen.kipflow.covers).not.toHaveBeenCalled();
  });

  it.each([
    ["not set up", new EnrichmentCallError("not_configured", "x")],
    ["out of balance", new EnrichmentCallError("out_of_balance", "x")],
    ["unavailable", new EnrichmentCallError("unavailable", "x")],
    ["an unknown failure", new Error("boom")],
  ])("goes on to the other sources when the service is %s", async (_name, error) => {
    const { router, others } = setup({
      kipflowSearch: async () => {
        throw error;
      },
    });
    expect(names(await router.search(criteria({ hasWebsite: true }), 5))).toEqual(["others"]);
    expect(others.search).toHaveBeenCalledTimes(1);
  });

  it("does not ask the other sources again when the service found nobody", async () => {
    const { router, others } = setup({ kipflowSearch: async () => [] });
    expect(await router.search(criteria({ hasWebsite: true }), 5)).toEqual([]);
    expect(others.search).not.toHaveBeenCalled();
  });
});

describe("the searches for the companies that have a fleet, or an online store", () => {
  /** A company as these searches answer it (measured): the company, and what is searched for beside it. */
  const company = (n: number) => ({ ...row(n), digital_presence: undefined });
  const fleetRow = (n: number, total = 22) => ({
    company: company(n),
    fleet: { total_vehicles: total, vehicles: [] },
  });
  const shopRow = (n: number, urls: string[]) => ({
    company: company(n),
    ecommerces: urls.map((url) => ({
      url,
      online: null,
      probability: 0.9,
      ecommerce_technologies: ["VTEX"],
    })),
  });

  const fleet = (fetcher: unknown, known: string[] = [], extra: Record<string, unknown> = {}) =>
    discovery(fetcher, { variant: KIPFLOW_FLEET_SEARCH, ...extra }, known);
  const shops = (fetcher: unknown, known: string[] = []) =>
    discovery(fetcher, { variant: KIPFLOW_ECOMMERCE_SEARCH }, known);
  const signal = (id: string, own: Partial<DiscoveryCriteria> = {}) =>
    criteria({ signal: id, ...own });

  it("lists the companies with a fleet, from the fleet search, with the size of the fleet as the reason", async () => {
    const { fetcher, calls } = service([[fleetRow(1, 22), fleetRow(2, 1)]]);
    const found = await fleet(fetcher).search(
      signal("frota", { state: "SP" }),
      2,
      undefined,
      undefined,
      {
        spaceId: "ws",
        target: 2,
      },
    );
    expect(found.map((c) => c.evidence?.phrase)).toEqual([
      "Frota de 22 veículos",
      "Frota de 1 veículo",
    ]);
    expect(found[0]?.evidence).toMatchObject({ typeId: "frota", source: "Dados de empresas" });
    expect(new URL(calls[0]!.url).pathname).toBe("/v2/companies/fleet/search");
    // One vehicle is the least the service lists, and the datasets are the address and the site.
    expect(calls[0]!.body).toMatchObject({
      vehicles_size: 1,
      datasets: ["address", "digital_presence"],
    });
    expect(found[0]).toMatchObject({ cnpj: expect.any(String), city: "Sao Paulo", state: "SP" });
  });

  it("asks a page of exactly what is missing, so the dear companies are never more than the person asked for", async () => {
    const { fetcher, calls } = service([[fleetRow(1)], [fleetRow(2)], [fleetRow(3)]]);
    const found = await fleet(fetcher).search(
      signal("frota", { state: "SP" }),
      3,
      undefined,
      undefined,
      {
        spaceId: "ws",
        target: 3,
      },
    );
    expect(found).toHaveLength(3);
    // Each page is as long as what was missing, and a short page does not end the search: the service drops, free,
    // the companies that have no fleet.
    expect(calls.map((call) => [call.body.$page, call.body.$size])).toEqual([
      [0, 3],
      [1, 2],
      [2, 1],
    ]);
  });

  it("goes on past an empty page, which is only companies with no fleet, up to ten pages", async () => {
    const empties = Array.from({ length: 12 }, () => [] as unknown[]);
    const { fetcher, calls } = service(empties);
    const found = await fleet(fetcher).search(
      signal("frota", { state: "SP" }),
      1,
      undefined,
      undefined,
      {
        spaceId: "ws",
        target: 1,
      },
    );
    expect(found).toEqual([]);
    expect(calls).toHaveLength(10);
  });

  it("never asks a page of more than five companies for the fleet, which costs R$ 3,84 each", async () => {
    const { fetcher, calls } = service([[]]);
    await fleet(fetcher).search(signal("frota", { state: "SP" }), 50, undefined, undefined, {
      spaceId: "ws",
      target: 50,
    });
    expect(calls[0]!.body.$size).toBe(5);
  });

  it("asks nothing, and lists nothing, for a fleet with no activity or place to start from", async () => {
    const { fetcher } = service([[fleetRow(1)]]);
    const none = signal("frota", { cnaes: undefined });
    expect(await fleet(fetcher).search(none, 1)).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
    expect(await fleet(fetcher).covers(none)).toBe(false);
    expect(await fleet(fetcher).covers(signal("frota", { state: "SP" }))).toBe(true);
    // Another signal is not its search.
    expect(await fleet(fetcher).covers(signal("loja-virtual", { state: "SP" }))).toBe(false);
  });

  it("lists the companies with an online store, with the site of the store and how many stores they have", async () => {
    const { fetcher, calls } = service([
      [
        shopRow(1, ["https://www.loja-um.com.br/"]),
        shopRow(2, ["https://loja-dois.com.br", "https://outra.com.br"]),
      ],
    ]);
    const found = await shops(fetcher).search(signal("loja-virtual"), 2, undefined, undefined, {
      spaceId: "ws",
      target: 2,
    });
    expect(found.map((c) => c.domain)).toEqual(["loja-um.com.br", "loja-dois.com.br"]);
    expect(found.map((c) => c.evidence?.phrase)).toEqual([
      "Loja virtual em loja-um.com.br",
      "Loja virtual em loja-dois.com.br e mais 1",
    ]);
    expect(new URL(calls[0]!.url).pathname).toBe("/v2/companies/ecommerces/search");
    expect(calls[0]!.body.datasets).toEqual(["address"]);
    expect(calls[0]!.body.vehicles_size).toBeUndefined();
  });

  it("reads the cost the service charged for a fleet or a store, which is by what it returns", async () => {
    const { fetcher } = service([[fleetRow(1)]], 3.91);
    const onProviderCost = vi.fn();
    await fleet(fetcher).search(signal("frota", { state: "SP" }), 1, undefined, undefined, {
      spaceId: "ws",
      target: 1,
      onProviderCost,
    });
    expect(onProviderCost).toHaveBeenCalledWith("kipflow", brlToCostMicros(3.91));
  });

  it("leaves out the companies the workspace already has, though they were paid for", async () => {
    const { fetcher } = service([[fleetRow(1), fleetRow(2)]]);
    const onStats = vi.fn();
    const found = await fleet(fetcher, ["10000001"]).search(
      signal("frota", { state: "SP" }),
      2,
      undefined,
      onStats,
      { spaceId: "ws", target: 2 },
    );
    expect(found.map((c) => c.cnpj?.slice(0, 8))).toEqual(["10000002"]);
    expect(onStats).toHaveBeenCalledWith(expect.objectContaining({ left: { known: 1 } }));
  });
});
