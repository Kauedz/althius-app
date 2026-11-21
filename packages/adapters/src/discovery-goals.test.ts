// The discovery goals of the D1–D9 plan, measured offline on local fixtures: how fresh the postings kept are, how
// often a posting from another state leaks in, how the role × CNAE gate answers, how the ranking orders, and how
// often an empty search can say what stopped it. Live criteria (latency, source coverage, conversion) need real runs.
import type { DiscoveryCriteria, DiscoveryFunnel, PostedWithin } from "@althius/contracts";
import { biggestFunnelLoss } from "@althius/contracts";
import { checkRoleCnaePlausibility } from "@althius/core/signal-catalog";
import { describe, expect, it, vi } from "vitest";
import type { FoundCompany, SearchStats } from "./discovery-provider.js";
import { inPlace } from "./discovery-provider.js";
import { rankFoundCompanies } from "./discovery-ranking.js";
import { PlatformJobsDiscovery } from "./platform-jobs-discovery.js";

const DAY_MS = 86_400_000;

async function freshness(postedWithin: PostedWithin) {
  const now = Date.now();
  // Twenty postings, one every three days back to 57 days, plus two without a date.
  const rows = [
    ...Array.from({ length: 20 }, (_, index) => ({
      companyName: `Empresa ${index}`,
      title: "Consultor de vendas",
      city: "Campinas",
      state: "SP",
      jobUrl: `https://example.test/vaga/${index}`,
      publishedAt: new Date(now - (index * 3 + 0.5) * DAY_MS).toISOString(),
    })),
    { companyName: "Sem data A", title: "Consultor de vendas", city: "Campinas", state: "SP" },
    { companyName: "Sem data B", title: "Consultor de vendas", city: "Campinas", state: "SP" },
  ];
  const fetcher = vi.fn(async (url: string) =>
    url.includes("/runs?")
      ? Response.json({ data: { id: "run", status: "SUCCEEDED", defaultDatasetId: "ds" } })
      : Response.json(rows),
  );
  const prisma = {
    $queryRaw: async () => [],
    $executeRaw: async () => 0,
    discoveryCandidate: { findMany: async () => [] },
    discoveryExclusion: { findMany: async () => [] },
    targetAccount: { findMany: async () => [] },
  };
  const stats: SearchStats[] = [];
  await new PlatformJobsDiscovery({
    prisma: prisma as never,
    token: async () => "fake-token",
    fetcher: fetcher as never,
    actorId: "curious_coder~linkedin-jobs-scraper",
  }).search(
    { country: "BR", signal: "abertura-de-vagas", jobRoles: ["vendas em geral"], postedWithin },
    25,
    undefined,
    (s) => stats.push(s),
  );
  const windowDays = { "24h": 1, "48h": 2, "3d": 3, "7d": 7, "30d": 30 }[postedWithin];
  const older = rows.filter(
    (row) => "publishedAt" in row && Date.parse(row.publishedAt) < now - windowDays * DAY_MS,
  ).length;
  const cut = stats[0]?.left?.posted ?? 0;
  return { older, cut, kept: stats[0]?.named ?? 0, staleLeak: (older - cut) / older };
}

const UF_CASES: [state: string, city: string, inState: boolean][] = [
  ["SP", "Greater São Paulo", true],
  ["SP", "Grande São Paulo", true],
  ["SP", "Região de Campinas", true],
  ["SP", "Greater Natal", false],
  ["SP", "Grande Recife", false],
  ["SP", "Greater Rio de Janeiro", false],
  ["RN", "Greater Natal", true],
  ["RN", "Greater João Pessoa", false],
  ["RN", "Greater Fortaleza", false],
  ["PE", "Grande Recife", true],
  ["PE", "Região Metropolitana do Recife", true],
  ["PE", "Greater Recife", true],
  ["PE", "Greater Salvador", false],
  ["PE", "Greater Natal", false],
  ["RS", "Grande Porto Alegre", true],
  ["RS", "Greater Florianópolis", false],
  ["MG", "Grande BH", true],
  ["MG", "Greater Belo Horizonte", true],
  ["MG", "Greater Vitória", false],
  ["PB", "Greater Natal", false],
];

function ufMetrics() {
  let leaks = 0;
  let outside = 0;
  let dropped = 0;
  let inside = 0;
  for (const [state, city, inState] of UF_CASES) {
    const kept = inPlace({ name: "Empresa", city }, { country: "BR", state } as DiscoveryCriteria);
    if (inState) {
      inside += 1;
      if (!kept) dropped += 1;
    } else {
      outside += 1;
      if (kept) leaks += 1;
    }
  }
  return { leakRate: leaks / outside, wrongDropRate: dropped / inside };
}

const CNAE_CASES: [role: string, cnae: string, status: "implausible" | "low" | "ok"][] = [
  ["Tech Lead", "5611201", "implausible"],
  ["Desenvolvedor", "6911701", "implausible"],
  ["Advogado", "5611201", "implausible"],
  ["Tech Lead", "6911701", "implausible"],
  ["Tech Lead", "6201501", "ok"],
  ["SDR", "6201501", "ok"],
  ["Vendedor", "4711301", "ok"],
  ["Advogado", "6911701", "ok"],
  ["Advogado", "7020400", "ok"],
  ["Analista de dados", "6311900", "ok"],
  ["Desenvolvedor", "7020400", "ok"],
  ["SDR", "7810800", "ok"],
  ["SDR", "0111301", "ok"],
  ["Advogado", "7490104", "ok"],
  ["SDR", "4120400", "ok"],
  ["Gerente comercial", "5611201", "low"],
  ["Desenvolvedor", "4711301", "low"],
  ["Advogado", "4711301", "low"],
  ["Advogado", "6201501", "low"],
  ["Desenvolvedor", "0111301", "low"],
];

function cnaeAgreement() {
  const right = CNAE_CASES.filter(
    ([role, cnae, status]) =>
      checkRoleCnaePlausibility({ signal: "abertura-de-vagas", roles: [role], cnaes: [cnae] })
        ?.status === status,
  ).length;
  return right / CNAE_CASES.length;
}

function company(
  name: string,
  daysAgo: number | null,
  tier?: "high" | "medium" | "low",
): FoundCompany {
  return {
    name,
    evidence: {
      typeId: "abertura-de-vagas",
      phrase: "Consultor de vendas",
      source: "vagas",
      publishedAt: daysAgo === null ? null : new Date(Date.now() - daysAgo * DAY_MS).toISOString(),
    },
    ...(tier ? { profile: { match: { tier } } } : {}),
  } as FoundCompany;
}

/** Pairs the person would order one way: the first should rank above the second. */
const RANK_PAIRS: [FoundCompany, FoundCompany][] = [
  [company("Nova", 1, "high"), company("Velha", 25, "high")],
  [company("Confirmada", 5, "high"), company("Incerta", 5, "low")],
  [company("Datada", 10, "medium"), company("Sem data", null, "medium")],
  [company("Mais nova", 2), company("Mais velha", 3)],
  [company("Alta recente", 3, "high"), company("Baixa de hoje", 0, "low")],
];

function rankAgreement() {
  const right = RANK_PAIRS.filter(([first, second]) => {
    const ranked = rankFoundCompanies([second, first], { postedWithin: "30d" });
    return ranked[0]?.name === first.name;
  }).length;
  return right / RANK_PAIRS.length;
}

function empty(patch: Partial<DiscoveryFunnel>): DiscoveryFunnel {
  return {
    scraped: 20,
    dateCut: 0,
    placeCut: 0,
    titleOk: 20,
    matched: 20,
    sectorOk: 20,
    shown: 0,
    left: {},
    actors: [],
    ...patch,
  };
}

/** Searches that showed nothing, and the loss a person would name for each. */
const EMPTY_SEARCHES: [DiscoveryFunnel, ReturnType<typeof biggestFunnelLoss>][] = [
  [empty({ scraped: 0, titleOk: 0, sectorOk: 0, matched: 0 }), "no_postings"],
  [empty({ left: { posted: 14 }, dateCut: 14 }), "date"],
  [empty({ left: { place: 9, size: 2 } }), "place"],
  [empty({ titleOk: 3, sectorOk: 3, matched: 3 }), "title"],
  [empty({ sectorOk: 4, matched: 4 }), "sector"],
  [empty({ matched: 1 }), "registry"],
  [empty({ left: { size: 11, simples: 3 } }), "size"],
  [empty({ left: { no_site: 7 } }), "no_site"],
  [empty({ left: { known: 6 } }), "known"],
  [empty({ left: { opened: 5 } }), "date"],
];

function funnelExplained() {
  const right = EMPTY_SEARCHES.filter(([funnel, loss]) => biggestFunnelLoss(funnel) === loss);
  return right.length / EMPTY_SEARCHES.length;
}

describe("discovery goals on local fixtures", () => {
  it("keeps no posting older than the window and keeps the undated ones", async () => {
    for (const window of ["7d", "30d"] as const) {
      const measured = await freshness(window);
      expect(measured.staleLeak).toBe(0);
      expect(measured.kept).toBe(22 - measured.older);
    }
  });

  it("lets no posting from another state in and drops none from the state asked", () => {
    expect(ufMetrics()).toEqual({ leakRate: 0, wrongDropRate: 0 });
  });

  it("answers the role × CNAE pairs as labeled", () => {
    expect(cnaeAgreement()).toBe(1);
  });

  it("orders the labeled pairs as a person would", () => {
    expect(rankAgreement()).toBe(1);
  });

  it("names the loss a person would name for every empty search", () => {
    expect(funnelExplained()).toBe(1);
  });
});
