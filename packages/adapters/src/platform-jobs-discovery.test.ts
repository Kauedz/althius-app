import type { CnpjBaseResult } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import type { SearchStats } from "./discovery-provider.js";
import { PlatformJobsDiscovery } from "./platform-jobs-discovery.js";

const baseRow = (patch: Partial<CnpjBaseResult>): CnpjBaseResult => ({
  cnpj: "11222333000181",
  root: "11222333",
  headOffice: true,
  tradeName: "TRANSLOG",
  openedAt: "2015-01-01",
  mainCnae: "4930202",
  secondaryCnaes: [],
  state: "SP",
  cityCode: "6291",
  street: null,
  number: null,
  complement: null,
  district: null,
  districtKey: null,
  postalCode: null,
  phone: null,
  cityName: "CAMPINAS",
  legalName: "TRANSLOG TRANSPORTES LTDA",
  size: "03",
  capital: null,
  simples: false,
  mei: false,
  ...patch,
});

/** Apify's run endpoints: a run that starts finished, and its dataset with `rows`. */
function apify(rows: unknown[]) {
  return vi.fn(async (url: string) =>
    url.includes("/runs?")
      ? Response.json({ data: { id: "run", status: "SUCCEEDED", defaultDatasetId: "ds" } })
      : Response.json(rows),
  );
}

const runsStarted = (fetcher: ReturnType<typeof apify>) =>
  fetcher.mock.calls.filter(([url]) => String(url).includes("/runs?")).length;

function jobs(rows: unknown[], base: CnpjBaseResult[]) {
  const fetcher = apify(rows);
  const prisma = {
    $queryRaw: async () => base,
    $executeRaw: async () => 0,
    discoveryCandidate: { findMany: async () => [] },
    discoveryExclusion: { findMany: async () => [] },
    targetAccount: { findMany: async () => [] },
  };
  const provider = new PlatformJobsDiscovery({
    prisma: prisma as never,
    token: async () => "fake-token",
    fetcher: fetcher as never,
  });
  return { provider, fetcher };
}

/** The text of a tagged raw query with its nested fragments written out, to read what would be asked of the registry. */
function textOf(strings: ReadonlyArray<string>, values: unknown[]): string {
  return strings
    .map((part, index) => {
      const value = values[index] as { strings?: string[]; values?: unknown[] } | undefined;
      return `${part}${value?.strings ? textOf(value.strings, value.values ?? []) : ""}`;
    })
    .join("");
}

/** A registry whose name indexes are built (or not): it answers the check, and the name lookup with `base`. */
function registry(base: CnpjBaseResult[], indexed: boolean) {
  const asked: string[] = [];
  const prisma = {
    $queryRaw: async (strings: ReadonlyArray<string>, ...values: unknown[]) => {
      const text = textOf(strings, values);
      asked.push(text);
      return text.includes("indisvalid") ? [{ ready: indexed ? 2 : 0 }] : base;
    },
    $executeRaw: async () => 0,
    discoveryCandidate: { findMany: async () => [] },
    discoveryExclusion: { findMany: async () => [] },
    targetAccount: { findMany: async () => [] },
  };
  return { prisma, asked };
}

describe("companies hiring, through the platform's job search", () => {
  const posting = (company: string, title: string) => ({
    companyName: company,
    title,
    city: "Campinas",
    state: "SP",
    jobUrl: "https://example.test/vaga",
  });

  it("finds each company hiring once, told apart in the registry with its facts", async () => {
    const { provider, fetcher } = jobs(
      [posting("Translog", "Motorista"), posting("Translog", "Motorista carreteiro")],
      [baseRow({})],
    );
    const found = await provider.search(
      // With the activity named, the registry tells the company by its name among those of that activity.
      {
        country: "BR",
        signal: "abertura-de-vagas",
        jobRoles: ["Motorista"],
        cnaes: ["4930202"],
        sizes: ["epp"],
      },
      5,
      undefined,
      undefined,
      { spaceId: "ws" },
    );
    // One LinkedIn run for every role, and one Gupy run per role, at once.
    expect(runsStarted(fetcher)).toBe(2);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      cnpj: "11222333000181",
      // The reason is the posting, not what the registry says of the company.
      evidence: { typeId: "abertura-de-vagas", phrase: "Motorista", source: "vagas" },
      profile: { size: "epp" },
    });
  });

  it("searches similar sales titles and drops postings that still name another field", async () => {
    const rows = [
      posting("VendasTech", "Consultor de vendas"),
      posting("PreVenda", "Pré-vendas"),
      posting("TechTI", "Gerente de TI"),
    ];
    const bodies: Record<string, unknown>[] = [];
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/runs?")) {
        bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return Response.json({ data: { id: "run", status: "SUCCEEDED", defaultDatasetId: "ds" } });
      }
      return Response.json(rows);
    });
    const prisma = registry(
      [
        baseRow({
          cnpj: "11222333000181",
          root: "11222333",
          tradeName: "VENDASTECH",
          legalName: "VENDASTECH TECNOLOGIA LTDA",
        }),
        baseRow({
          cnpj: "22333444000182",
          root: "22333444",
          tradeName: "PREVENDA",
          legalName: "PREVENDA SOLUCOES LTDA",
        }),
        baseRow({
          cnpj: "33444555000183",
          root: "33444555",
          tradeName: "TECHTI",
          legalName: "TECHTI LTDA",
        }),
      ],
      true,
    ).prisma;
    const found = await new PlatformJobsDiscovery({
      prisma: prisma as never,
      token: async () => "fake-token",
      fetcher: fetcher as never,
    }).search({ country: "BR", signal: "abertura-de-vagas", jobRoles: ["vendas em geral"] }, 5);

    expect(found.map((company) => company.cnpj).sort()).toEqual([
      "11222333000181",
      "22333444000182",
    ]);
    const linkedinInput = bodies.find((body) => Array.isArray(body.urls));
    const urls = linkedinInput?.urls as string[] | undefined;
    expect(urls?.some((url) => url.includes("keywords=vendas"))).toBe(true);
    expect(urls?.some((url) => url.includes("keywords=executivo+de+contas"))).toBe(true);
    expect(urls?.some((url) => url.includes("keywords=SDR"))).toBe(true);
  });

  it("searches the plan's terms on every source and leaves out its negatives", async () => {
    const rows = [posting("VendasTech", "Inside Sales"), posting("Varejao", "Inside Sales Varejo")];
    const bodies: Record<string, unknown>[] = [];
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/runs?")) {
        bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return Response.json({ data: { id: "run", status: "SUCCEEDED", defaultDatasetId: "ds" } });
      }
      return Response.json(rows);
    });
    const { prisma } = registry(
      [
        baseRow({ cnpj: "11222333000181", root: "11222333", tradeName: "VENDASTECH" }),
        baseRow({ cnpj: "55666777000185", root: "55666777", tradeName: "VAREJAO" }),
      ],
      true,
    );
    const found = await new PlatformJobsDiscovery({
      prisma: prisma as never,
      token: async () => "fake-token",
      fetcher: fetcher as never,
    }).search(
      {
        country: "BR",
        signal: "abertura-de-vagas",
        jobRoles: ["SDR"],
        rolePlan: {
          family: "sales",
          terms: ["inside sales", "pré-vendas", "growth"],
          negatives: ["varejo"],
        },
      },
      5,
    );

    expect(found.map((company) => company.cnpj)).toEqual(["11222333000181"]);
    const urls = bodies.find((body) => Array.isArray(body.urls))?.urls as string[];
    expect(urls.map((url) => new URL(url).searchParams.get("keywords"))).toEqual([
      "inside sales",
      "pré-vendas",
    ]);
    expect(bodies.filter((body) => "searchTerm" in body).map((body) => body.searchTerm)).toEqual([
      "inside sales",
      "pré-vendas",
    ]);
  });

  it("asks each source for the window, leaves older postings out and keeps the undated ones", async () => {
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    const rows = [
      { ...posting("VendasTech", "Consultor de vendas"), publishedAt: daysAgo(2) },
      { ...posting("Antiga", "Consultor de vendas"), publishedAt: daysAgo(12) },
      posting("PreVenda", "Pré-vendas"),
    ];
    const bodies: Record<string, unknown>[] = [];
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/runs?")) {
        bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return Response.json({ data: { id: "run", status: "SUCCEEDED", defaultDatasetId: "ds" } });
      }
      return Response.json(rows);
    });
    const hashes: string[] = [];
    const { prisma } = registry(
      [
        baseRow({ cnpj: "11222333000181", root: "11222333", tradeName: "VENDASTECH" }),
        baseRow({ cnpj: "44555666000184", root: "44555666", tradeName: "ANTIGA" }),
        baseRow({ cnpj: "22333444000182", root: "22333444", tradeName: "PREVENDA" }),
      ],
      true,
    );
    const provider = new PlatformJobsDiscovery({
      prisma: {
        ...prisma,
        discoveryScrapeRun: {
          findFirst: async ({ where }: { where: { queryHash: string } }) => {
            hashes.push(where.queryHash);
            return null;
          },
          create: async () => ({}),
        },
      } as never,
      token: async () => "fake-token",
      fetcher: fetcher as never,
    });
    const stats: SearchStats[] = [];
    const criteria = {
      country: "BR",
      signal: "abertura-de-vagas",
      jobRoles: ["vendas em geral"],
      postedWithin: "7d" as const,
    };
    const found = await provider.search(criteria, 5, undefined, (s) => stats.push(s));

    expect(found.map((company) => company.cnpj).sort()).toEqual([
      "11222333000181",
      "22333444000182",
    ]);
    // Every source answers the same rows here, so the old posting leaves once per source that listed it.
    expect(stats[0]?.left?.posted).toBeGreaterThan(0);
    const urls = bodies.find((body) => Array.isArray(body.urls))?.urls as string[];
    expect(urls.every((url) => new URL(url).searchParams.get("f_TPR") === "r604800")).toBe(true);

    await provider.search({ ...criteria, postedWithin: "30d" }, 5);
    expect(hashes).toHaveLength(2);
    expect(hashes[0]).not.toBe(hashes[1]);
  });

  it("leaves out a company the registry cannot confirm when registry facts were asked", async () => {
    const { provider } = jobs([posting("Desconhecida", "Motorista")], []);
    const found = await provider.search(
      { country: "BR", signal: "abertura-de-vagas", jobRoles: ["Motorista"], sizes: ["epp"] },
      5,
    );
    expect(found).toEqual([]);
  });

  it("asks nothing without roles, and says it is not set up without the platform's key", async () => {
    const { provider, fetcher } = jobs([], []);
    expect(await provider.search({ country: "BR", signal: "abertura-de-vagas" }, 5)).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
    const keyless = new PlatformJobsDiscovery({
      prisma: {} as never,
      token: async () => undefined,
    });
    await expect(
      keyless.search({ country: "BR", signal: "abertura-de-vagas", jobRoles: ["Motorista"] }, 5),
    ).rejects.toThrow("not set up");
  });

  describe("with no activity chosen", () => {
    const search = (prisma: unknown) =>
      new PlatformJobsDiscovery({
        prisma: prisma as never,
        token: async () => "fake-token",
        fetcher: apify([posting("Translog", "Motorista")]) as never,
      }).search(
        { country: "BR", signal: "abertura-de-vagas", jobRoles: ["Motorista"], sizes: ["epp"] },
        5,
        undefined,
        undefined,
        { spaceId: "ws" },
      );

    it("tells the company by its name in the city once the registry's name indexes are built", async () => {
      const { prisma, asked } = registry([baseRow({})], true);
      const found = await search(prisma);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ cnpj: "11222333000181", profile: { size: "epp" } });
      const lookup = asked.find((text) => text.includes("ILIKE"));
      expect(lookup).toContain(`e."tradeName" ILIKE ANY`);
      expect(lookup).toContain(`c."legalName" ILIKE ANY`);
    });

    it("never reads the registry by name before the indexes are built, and leaves the company out", async () => {
      const { prisma, asked } = registry([baseRow({})], false);
      expect(await search(prisma)).toEqual([]);
      expect(asked.some((text) => text.includes("ILIKE"))).toBe(false);
    });

    it("drops ATS boards and mismatched job titles, while confirming remote jobs in the requested state", async () => {
      const prisma = registry([baseRow({ state: "SP" })], true).prisma;
      const fetcher = apify([
        { companyName: "abler Vagas", title: "Motorista", city: "Campinas", state: "SP" },
        {
          companyName: "Translog",
          title: "Estagiário Administrativo",
          city: "Campinas",
          state: "SP",
        },
        { companyName: "Translog", title: "Motorista", city: "Remoto" },
      ]);
      const found = await new PlatformJobsDiscovery({
        prisma: prisma as never,
        token: async () => "fake-token",
        fetcher: fetcher as never,
      }).search(
        { country: "BR", signal: "abertura-de-vagas", jobRoles: ["Motorista"], state: "SP" },
        5,
      );
      expect(found).toHaveLength(1);
      expect(found[0]?.cnpj).toBe("11222333000181");
    });
  });
});
