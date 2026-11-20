import { describe, expect, it, vi } from "vitest";
import type { DiscoveryProvider } from "./discovery-provider.js";
import { criteriaFromSearchInput, discoverySearch } from "./discovery-search-tool.js";

function mockPrisma() {
  const accounts: Array<{ spaceId: string; domain?: string; legalIdentifier?: string }> = [];
  const exclusions: Array<{ spaceId: string; domain?: string; cnpjRoot?: string }> = [];
  const candidates: Array<Record<string, unknown>> = [];

  return {
    accounts,
    exclusions,
    candidates,
    prisma: {
      targetAccount: {
        findFirst: vi.fn(async ({ where }: { where: { spaceId: string; OR?: unknown[] } }) => {
          return accounts.find((a) => a.spaceId === where.spaceId) ?? null;
        }),
      },
      discoveryExclusion: {
        findFirst: vi.fn(async () => null),
      },
      discoveryCandidate: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const row = {
            id: `cand-${candidates.length + 1}`,
            status: "new",
            location: null,
            accountId: null,
            legalIdentifier: null,
            createdByBotId: null,
            createdByUserId: null,
            createdAt: new Date(),
            ...data,
          };
          candidates.push(row);
          return row;
        }),
      },
      targetAccountSignal: {
        create: vi.fn(async () => ({})),
      },
      discoveryRound: {
        findUnique: vi.fn(async () => null),
        update: vi.fn(async () => ({})),
      },
    } as any,
  };
}

describe("discoverySearch", () => {
  it("asks for 3: source 1 brings 1, source 2 completes to 3", async () => {
    const { prisma } = mockPrisma();

    const provider1: DiscoveryProvider = {
      search: vi.fn(async () => [
        {
          name: "Empresa 1",
          domain: "empresa1.com.br",
          cnpj: "11222333000181",
          state: "SP",
          city: "São Paulo",
        },
      ]),
    };

    const provider2: DiscoveryProvider = {
      search: vi.fn(async () => [
        {
          name: "Empresa 2",
          domain: "empresa2.com.br",
          cnpj: "22333444000192",
          state: "SP",
          city: "São Paulo",
        },
        {
          name: "Empresa 3",
          domain: "empresa3.com.br",
          cnpj: "33444555000103",
          state: "SP",
          city: "São Paulo",
        },
        {
          name: "Empresa 4",
          domain: "empresa4.com.br",
          cnpj: "44555666000114",
          state: "SP",
          city: "São Paulo",
        },
      ]),
    };

    const result = await discoverySearch(
      {
        prisma,
        providers: [provider1, provider2],
      },
      {
        spaceId: "space-1",
        exactCount: 3,
        state: "SP",
      },
    );

    expect(result.ok).toBe(true);
    expect(result.found).toBe(3);
    expect(result.companies).toHaveLength(3);
    expect(result.companies.map((c) => c.name)).toEqual(["Empresa 1", "Empresa 2", "Empresa 3"]);
    expect(result.companies.every((c) => typeof c.profile?.searchScore === "number")).toBe(true);
    expect(result.explanation).toBeUndefined();
  });

  it("asks for 5: exhausts at 2 and explains why", async () => {
    const { prisma } = mockPrisma();

    const provider1: DiscoveryProvider = {
      search: vi.fn(async () => [
        {
          name: "Empresa Alfa",
          domain: "alfa.com.br",
          state: "MG",
          city: "Belo Horizonte",
        },
      ]),
    };

    const provider2: DiscoveryProvider = {
      search: vi.fn(async () => [
        {
          name: "Empresa Beta",
          domain: "beta.com.br",
          state: "MG",
          city: "Belo Horizonte",
        },
      ]),
    };

    const result = await discoverySearch(
      {
        prisma,
        providers: [provider1, provider2],
      },
      {
        spaceId: "space-1",
        exactCount: 5,
        state: "MG",
      },
    );

    expect(result.ok).toBe(true);
    expect(result.found).toBe(2);
    expect(result.target).toBe(5);
    expect(result.companies).toHaveLength(2);
    expect(result.explanation).toContain("Found 2 companies matching the criteria");
    expect(result.explanation).toContain("before primary sources were exhausted");
  });

  it("recovers gracefully when one source has an inactive connection and the other fills in", async () => {
    const { prisma } = mockPrisma();

    const inactiveProvider: DiscoveryProvider = {
      search: vi.fn(async () => {
        throw new Error(
          "The apify connection is no longer active. Ask the user to reconnect apify.",
        );
      }),
    };

    const activeProvider: DiscoveryProvider = {
      search: vi.fn(async () => [
        {
          name: "Empresa Ativa",
          domain: "ativa.com.br",
          state: "PR",
          city: "Curitiba",
        },
      ]),
    };

    const result = await discoverySearch(
      {
        prisma,
        providers: [inactiveProvider, activeProvider],
      },
      {
        spaceId: "space-1",
        exactCount: 1,
        state: "PR",
      },
    );

    expect(result.ok).toBe(true);
    expect(result.found).toBe(1);
    expect(result.companies[0]?.name).toBe("Empresa Ativa");
  });

  it("spends credits and refunds when zero companies are found", async () => {
    const { prisma } = mockPrisma();

    const spend = vi.fn(async () => ({ ok: true, entryId: "entry-123" }));
    const refund = vi.fn(async () => {});

    const emptyProvider: DiscoveryProvider = {
      search: vi.fn(async () => []),
    };

    const result = await discoverySearch(
      {
        prisma,
        provider: emptyProvider,
        credits: {
          organizationOf: vi.fn(async () => "org-1"),
          spend,
          refund,
        },
      },
      {
        spaceId: "space-1",
        exactCount: 5,
      },
    );

    expect(result.ok).toBe(true);
    expect(result.found).toBe(0);
    expect(spend).toHaveBeenCalled();
    expect(refund).toHaveBeenCalledWith("entry-123");
  });

  it("returns clear error when provider is not configured", async () => {
    const { prisma } = mockPrisma();

    const result = await discoverySearch(
      { prisma },
      {
        spaceId: "space-1",
        exactCount: 5,
      },
    );

    expect(result.ok).toBe(false);
    expect(result.error).toBe("Discovery search is not set up.");
    // Never a silent zero: the model is told to say it is not connected and to offer what it can still do.
    expect(result).toMatchObject({ stop: true, reason: "not_configured" });
    expect(result).toHaveProperty("guidance");
  });

  it("refunds credits when candidate persistence throws after spend", async () => {
    const { prisma } = mockPrisma();
    prisma.discoveryCandidate.create = vi.fn(async () => {
      throw new Error("Simulated database failure");
    });

    const spend = vi.fn(async () => ({ ok: true, entryId: "entry-crash-test" }));
    const refund = vi.fn(async () => {});

    const provider: DiscoveryProvider = {
      search: vi.fn(async () => [
        {
          name: "Empresa Crash",
          domain: "crash.example",
          cnpj: "11222333000181",
        },
      ]),
    };

    await expect(
      discoverySearch(
        {
          prisma,
          provider,
          credits: {
            organizationOf: vi.fn(async () => "org-1"),
            spend,
            refund,
          },
        },
        {
          spaceId: "space-1",
          exactCount: 5,
        },
      ),
    ).rejects.toThrow("Simulated database failure");

    expect(spend).toHaveBeenCalled();
    expect(refund).toHaveBeenCalledWith("entry-crash-test");
  });

  it("normalizes uppercase sizes and formatted CNAEs in search criteria", async () => {
    const { prisma, candidates } = mockPrisma();

    const provider: DiscoveryProvider = {
      search: vi.fn(async (_criteria, _limit) => [
        {
          name: "Advocacia Silva",
          domain: "silva.adv.br",
          cnpj: "22333444000192",
          state: "RJ",
          profile: {
            size: "demais" as const,
            cnae: { code: "6911701", description: "Serviços advocatícios" },
          },
        },
      ]),
    };

    const result = await discoverySearch(
      {
        prisma,
        provider,
      },
      {
        spaceId: "space-1",
        exactCount: 5,
        sizes: ["EPP", "DEMAIS"] as any,
        cnaes: ["6911-7/01"],
        state: "RJ",
      },
    );

    expect(result.ok).toBe(true);
    expect(result.found).toBe(1);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.name).toBe("Advocacia Silva");
  });

  it("keeps the freshest posting when two sources bring more companies than asked", async () => {
    const { prisma, candidates } = mockPrisma();
    const now = Date.now();
    const evidence = (publishedAt: string) => ({
      typeId: "abertura-de-vagas",
      phrase: "Estamos contratando",
      source: "vagas",
      publishedAt,
    });
    const older: DiscoveryProvider = {
      search: vi.fn(async () => [
        {
          name: "Vaga Antiga",
          domain: "antiga.com.br",
          evidence: evidence(new Date(now - 20 * 86_400_000).toISOString()),
        },
      ]),
    };
    const fresher: DiscoveryProvider = {
      search: vi.fn(async () => [
        {
          name: "Vaga Recente",
          domain: "recente.com.br",
          evidence: evidence(new Date(now - 2 * 3_600_000).toISOString()),
        },
      ]),
    };

    const result = await discoverySearch(
      { prisma, providers: [older, fresher] },
      { spaceId: "space-1", exactCount: 1, postedWithin: "30d" },
    );

    expect(result.ok).toBe(true);
    expect(result.companies.map((company) => company.name)).toEqual(["Vaga Recente"]);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.name).toBe("Vaga Recente");
  });
});

describe("what a direct search delivers", () => {
  const company = (cnpj: string, name: string) => ({
    name,
    cnpj,
    state: "SP",
    city: "São Paulo",
    profile: { registryStatus: "ATIVA" as const },
  });
  const cascade = (statuses: Record<string, string>) => ({
    cnpj: { find: vi.fn(async () => null) },
    registry: {
      lookup: vi.fn(async (cnpj: string) =>
        statuses[cnpj] ? ({ status: statuses[cnpj] } as never) : null,
      ),
    },
  });

  it("asks the Receita now and leaves out a company closed since the import", async () => {
    const { prisma, candidates } = mockPrisma();
    const provider: DiscoveryProvider = {
      search: vi.fn(async () => [
        company("11222333000181", "Aberta"),
        company("22333444000192", "Baixada"),
      ]),
    };
    const result = await discoverySearch(
      {
        prisma,
        provider,
        cascade: cascade({ "11222333000181": "ATIVA", "22333444000192": "BAIXADA" }),
      },
      { spaceId: "ws", exactCount: 2 },
    );
    expect(result.companies.map((found) => found.name)).toEqual(["Aberta"]);
    expect(candidates).toHaveLength(1);
  });

  it("says why nothing came, by the filter that left the companies out", async () => {
    const { prisma } = mockPrisma();
    const provider: DiscoveryProvider = {
      search: vi.fn(async (_criteria, _limit, _cost, onStats) => {
        onStats?.({ returned: 10, named: 0, inPlace: 0, left: { size: 8, no_site: 2 } });
        return [];
      }),
    };
    const result = await discoverySearch({ prisma, provider }, { spaceId: "ws", exactCount: 5 });
    expect(result.found).toBe(0);
    expect(result.funnel).toMatchObject({
      scraped: 10,
      dateCut: 0,
      placeCut: 0,
      titleOk: 0,
      sectorOk: 0,
      matched: 0,
      shown: 0,
      left: { size: 8, no_site: 2 },
      actors: [{ name: "Source 1", status: "empty", rows: 10 }],
    });
    expect(result.explanation).toContain("10 listed");
    expect(result.explanation).toContain("8 were of another company size than asked");
    expect(result.explanation).toContain("2 had no website on the map");
  });

  it("saves the funnel in the last run stats of the saved search", async () => {
    const { prisma } = mockPrisma();
    const provider: DiscoveryProvider = {
      name: "jobs",
      search: vi.fn(async (_criteria, _limit, _cost, onStats) => {
        onStats?.({
          returned: 4,
          named: 3,
          inPlace: 2,
          matchedHigh: 1,
          left: { opened: 1, place: 1 },
        });
        return [company("11222333000181", "Aberta"), company("22333444000192", "Segunda")];
      }),
    };
    const result = await discoverySearch(
      { prisma, provider },
      { spaceId: "ws", exactCount: 2, savedSearchId: "round-1" },
    );
    expect(result.funnel).toMatchObject({
      scraped: 4,
      dateCut: 1,
      placeCut: 1,
      titleOk: 3,
      sectorOk: 2,
      matched: 1,
      shown: 2,
      actors: [{ name: "jobs", status: "ok", rows: 4 }],
    });
    const call = prisma.discoveryRound.update.mock.calls[0]?.[0] as {
      where: { id: string };
      data: { lastRunFound: number; lastRunStats: { funnel: { shown: number } } };
    };
    expect(call.where.id).toBe("round-1");
    expect(call.data.lastRunFound).toBe(2);
    expect(call.data.lastRunStats.funnel.shown).toBe(2);
  });
});

describe("search criteria", () => {
  it("keeps a supported posting recency and drops an unsupported one", () => {
    expect(
      criteriaFromSearchInput({
        spaceId: "ws",
        exactCount: 10,
        signal: "abertura-de-vagas",
        postedWithin: "48h",
      }),
    ).toMatchObject({ signal: "abertura-de-vagas", postedWithin: "48h" });
    expect(
      criteriaFromSearchInput({
        spaceId: "ws",
        exactCount: 10,
        postedWithin: "12h" as never,
      }),
    ).not.toHaveProperty("postedWithin");
  });

  it("keeps a role plan's terms of the family and drops a plan that does not hold", () => {
    const search = (rolePlan: unknown) =>
      criteriaFromSearchInput({
        spaceId: "ws",
        exactCount: 10,
        signal: "abertura-de-vagas",
        roles: ["SDR"],
        rolePlan,
      });
    expect(
      search({
        family: "sales",
        terms: ["SDR", "pré-vendas", "growth hacker", "Desenvolvedor"],
        negatives: ["estágio"],
        seniority: "junior",
      }).rolePlan,
    ).toEqual({
      family: "sales",
      terms: ["SDR", "pré-vendas"],
      negatives: ["estágio"],
      seniority: "junior",
    });
    expect(search('{"family":"sales","terms":["inside sales"]}').rolePlan).toEqual({
      family: "sales",
      terms: ["inside sales"],
      negatives: [],
    });
    expect(search('{"family":"sales","terms":[').rolePlan).toBeUndefined();
    expect(search({ family: "technology", terms: ["dev"] }).rolePlan).toBeUndefined();
    expect(search({ family: "sales", terms: ["growth hacker"] }).rolePlan).toBeUndefined();
    expect(search({ family: "marketing", terms: ["SDR"] }).rolePlan).toBeUndefined();
  });
});

describe("a search that cannot be answered, or that takes too long", () => {
  it("answers at once for a signal that cannot find companies, holding no credit and searching nothing", async () => {
    const { prisma } = mockPrisma();
    const provider: DiscoveryProvider = { search: vi.fn(async () => []) };
    const credits = { spend: vi.fn(), refund: vi.fn() } as never;
    const result = await discoverySearch(
      { prisma, provider, credits },
      { spaceId: "ws", exactCount: 10, signal: "anuncios" },
    );
    expect(result).toMatchObject({
      ok: false,
      found: 0,
      stop: true,
      reason: "signal_not_available",
    });
    expect(provider.search).not.toHaveBeenCalled();
    expect(
      (credits as unknown as { spend: ReturnType<typeof vi.fn> }).spend,
    ).not.toHaveBeenCalled();
  });

  it("never stays open: a source that does not answer in time counts as one that found nothing", async () => {
    const { prisma } = mockPrisma();
    const provider: DiscoveryProvider = {
      search: vi.fn(() => new Promise<never>(() => undefined)),
    };
    const started = Date.now();
    const result = await discoverySearch(
      { prisma, provider, deadlineMs: 60 },
      { spaceId: "ws", exactCount: 5 },
    );
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(result).toMatchObject({ ok: true, found: 0 });
  });

  it("stops an implausible job and CNAE before holding credit or searching", async () => {
    const { prisma } = mockPrisma();
    const provider: DiscoveryProvider = { search: vi.fn(async () => []) };
    const credits = { spend: vi.fn(), refund: vi.fn() } as never;
    const result = await discoverySearch(
      { prisma, provider, credits },
      {
        spaceId: "ws",
        exactCount: 10,
        signal: "abertura-de-vagas",
        roles: ["Tech Lead"],
        cnaes: ["56.10-1"],
      },
    );
    expect(result).toMatchObject({
      ok: false,
      found: 0,
      stop: true,
      reason: "implausible_sector",
      suggestions: expect.arrayContaining(["Gerente de restaurante"]),
    });
    expect(provider.search).not.toHaveBeenCalled();
    expect(
      (credits as unknown as { spend: ReturnType<typeof vi.fn> }).spend,
    ).not.toHaveBeenCalled();
  });

  it("searches with a warning after the person agreed to an implausible job and CNAE", async () => {
    const { prisma } = mockPrisma();
    const provider: DiscoveryProvider = { search: vi.fn(async () => []) };
    const result = await discoverySearch(
      { prisma, provider },
      {
        spaceId: "ws",
        exactCount: 10,
        signal: "abertura-de-vagas",
        roles: ["Tech Lead"],
        cnaes: ["56.10-1"],
        proceedDespiteImplausible: true,
      },
    );
    expect(result.ok).toBe(true);
    expect(provider.search).toHaveBeenCalled();
    expect(result.warning).toContain("implausible");
  });
});
