import { describe, expect, it, vi } from "vitest";
import type { DiscoveryProvider, FoundCompany } from "./discovery-provider.js";
import { createDiscoveryRunner, runRound } from "./discovery-runner.js";
import { EnrichmentCallError } from "./enrichment.js";

const NOW = new Date("2026-11-06T12:00:00.000Z");

const roundRow = (over: Record<string, unknown> = {}) => ({
  id: "round-1",
  spaceId: "ws",
  name: "Logística PE",
  criteria: { query: "transportadoras", via: "data_service", state: "PE", country: "BR" },
  frequency: "daily",
  maxResults: 10,
  enabled: true,
  createdByBotId: "bot-1",
  createdByUserId: "user-1",
  ...over,
});

/** A database with no companies known yet; it records what the run wrote. */
function database(rounds: unknown[] = [roundRow()]) {
  const created: Record<string, unknown>[] = [];
  const finished: Record<string, unknown>[] = [];
  const prisma = {
    discoveryRound: {
      findMany: vi.fn(async () => rounds),
      updateMany: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        if ("lastRunStatus" in data) finished.push(data);
        return { count: 1 };
      }),
    },
    discoveryExclusion: { findFirst: vi.fn(async () => null) },
    targetAccount: { findFirst: vi.fn(async () => null) },
    discoveryCandidate: {
      findFirst: vi.fn(async (): Promise<unknown> => null),
      findMany: vi.fn(async () =>
        created.map((row, index) => ({
          id: `cand-${index + 1}`,
          status: "new",
          spaceId: "ws",
          ...row,
        })),
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: Record<string, unknown>;
          data: Record<string, unknown>;
        }) => {
          const id = where.id;
          const row = created.find((_item, index) => (id ? `cand-${index + 1}` === id : false));
          if (row && data.profile) row.profile = data.profile;
          return { count: row ? 1 : 0 };
        },
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        created.push(data);
        return { id: `cand-${created.length}`, createdAt: NOW, status: "new", ...data };
      }),
    },
  };
  return {
    prisma: prisma as never,
    candidate: prisma.discoveryCandidate,
    round: prisma.discoveryRound,
    created,
    finished,
  };
}

function credits(ok = true) {
  return {
    organizationOf: vi.fn(async () => "org-1"),
    spend: vi.fn(async (_input: { source: string }) =>
      ok ? { ok: true as const, entryId: "entry-1" } : { ok: false as const, balance: {} as never },
    ),
    refund: vi.fn(async () => {}),
    recordCost: vi.fn(async () => {}),
    recordProviderCost: vi.fn(async () => {}),
  };
}

const provider = (result: FoundCompany[] | Error, cost = 0): DiscoveryProvider => ({
  search: vi.fn(async (_criteria, _limit, onCost, onStats) => {
    if (result instanceof Error) throw result;
    if (cost) onCost?.(cost);
    onStats?.({ returned: result.length + 2, named: result.length + 1, inPlace: result.length });
    return result;
  }),
});

const receitaOk = {
  country: "BR",
  profile: {
    registryStatus: "ATIVA",
    match: { method: "registry" as const, confidence: 90, tier: "high" as const },
  },
};
const acme = {
  name: "Acme Cargas",
  domain: "acme.example",
  industry: "Logística",
  city: "Recife",
  state: "PE",
  cnpj: "11222333000181",
  ...receitaOk,
};
const deps = (db: ReturnType<typeof database>, p: DiscoveryProvider, c = credits()) => ({
  prisma: db.prisma,
  provider: p,
  credits: c,
  now: () => NOW,
});

describe("running a round", () => {
  it("holds the credits for the companies asked for, charges the ones delivered and says how many", async () => {
    const db = database();
    const c = credits();
    const search = provider(
      [
        acme,
        {
          name: "Beta",
          domain: "beta.example",
          city: "Recife",
          state: "PE",
          cnpj: "22333444000192",
          ...receitaOk,
        },
      ],
      1500,
    );
    const [run] = await createDiscoveryRunner(deps(db, search, c))();
    // Ten were asked for and two delivered: eight are given back.
    expect(run).toEqual({
      roundId: "round-1",
      status: "ok",
      found: 2,
      credits: { charged: 2, refunded: 8 },
    });
    expect(c.spend).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        credits: 10,
        action: "discovery.search",
        spaceId: "ws",
        organizationId: "org-1",
      }),
    );
    expect(c.refund).toHaveBeenCalledWith("entry-1");
    expect(c.spend).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ credits: 2, source: expect.stringMatching(/:settled$/) }),
    );
    expect(c.recordCost).toHaveBeenCalledWith("entry-1", 1500n);
    expect(db.created[0]).toMatchObject({
      name: "Acme Cargas",
      domain: "acme.example",
      segment: "Logística",
      reason: "Logística PE",
      roundId: "round-1",
      source: "round",
      location: expect.objectContaining({ city: "Recife", state: "PE" }),
    });
    expect(db.finished[0]).toMatchObject({
      lastRunStatus: "ok",
      lastRunFound: 2,
      leaseUntil: null,
    });
    expect(db.finished[0]?.lastRunStats).toMatchObject({ creditsCharged: 2, creditsRefunded: 8 });
    expect(db.finished[0]?.lastRunStats).toMatchObject({
      funnel: {
        scraped: 4,
        titleOk: 3,
        sectorOk: 2,
        shown: 2,
        actors: [{ name: "Source 1", status: "ok", rows: 4, costMicros: 1500 }],
      },
    });
  });

  it("holds and charges two credits a company when the search asks something only a paid source answers", async () => {
    // A site is not in the Federal Revenue's data: the company data or the map answers it, and each company costs more.
    const db = database([
      roundRow({
        criteria: {
          query: "transportadoras",
          via: "data_service",
          hasWebsite: true,
          state: "PE",
          country: "BR",
        },
      }),
    ]);
    const c = credits();
    const search = provider([acme], 1500);
    const [run] = await createDiscoveryRunner(deps(db, search, c))();
    // Ten at two credits are held; one is delivered: two are charged and eighteen given back.
    expect(c.spend).toHaveBeenNthCalledWith(1, expect.objectContaining({ credits: 20 }));
    expect(c.spend).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ credits: 2, source: expect.stringMatching(/:settled$/) }),
    );
    expect(run).toMatchObject({ credits: { charged: 2, refunded: 18 } });
  });

  it("charges the whole hold, and gives nothing back, when every company asked for is delivered", async () => {
    const db = database([roundRow({ maxResults: 2 })]);
    const c = credits();
    const [run] = await createDiscoveryRunner(
      deps(
        db,
        provider([
          acme,
          {
            name: "Beta",
            domain: "beta.example",
            city: "Recife",
            state: "PE",
            cnpj: "22333444000192",
            ...receitaOk,
          },
        ]),
        c,
      ),
    )();
    expect(run?.credits).toEqual({ charged: 2, refunded: 0 });
    expect(c.refund).not.toHaveBeenCalled();
  });

  it("writes down what the map and job services billed, on the charge and on the month's tally", async () => {
    const db = database();
    const meter = credits();
    const billed: DiscoveryProvider = {
      search: vi.fn(async (_criteria, _limit, _onCost, onStats, scope) => {
        scope?.onProviderCost?.("apify", 200_000);
        onStats?.({ returned: 1, named: 1, inPlace: 1 });
        return [acme];
      }),
    };
    await runRound(deps(db, billed, meter), roundRow() as never, NOW);
    expect(meter.recordCost).toHaveBeenCalledWith("entry-1", 200_000n);
    expect(meter.recordProviderCost).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: "org-1", provider: "apify", costMicros: 200_000 }),
    );
  });

  it("gives the source a ceiling to ask room from, and does not write on the tally what the source wrote itself", async () => {
    const db = database();
    const hold = vi.fn(async () => ({ settle: async () => {} }));
    const meter = { ...credits(), holdProviderCost: hold };
    let given: unknown;
    const billed: DiscoveryProvider = {
      search: vi.fn(async (_criteria, _limit, _onCost, onStats, scope) => {
        given = scope?.ceiling;
        scope?.onProviderCost?.("apify", 200_000);
        onStats?.({ returned: 1, named: 1, inPlace: 1 });
        return [acme];
      }),
    };
    await runRound(deps(db, billed, meter), roundRow() as never, NOW);
    expect(given).toEqual({ organizationId: "org-1", hold });
    expect(meter.recordCost).toHaveBeenCalledWith("entry-1", 200_000n);
    expect(meter.recordProviderCost).not.toHaveBeenCalled();
  });

  it("ends a round that found nothing because the month's ceiling was reached with its own status, and gives the credits back", async () => {
    const db = database();
    const meter = credits();
    const refused = provider(new EnrichmentCallError("limit_reached", "the monthly limit"));
    const [run] = await createDiscoveryRunner(deps(db, refused, meter))();
    expect(run).toMatchObject({ status: "limit", found: 0 });
    expect(meter.refund).toHaveBeenCalled();
  });

  it("costs less to ask for 5 than for 10", async () => {
    const heldFor = async (maxResults: number) => {
      const c = credits();
      await createDiscoveryRunner(deps(database([roundRow({ maxResults })]), provider([]), c))();
      const hold = c.spend.mock.calls[0]?.[0] as unknown as { credits: number } | undefined;
      return hold?.credits ?? 0;
    };
    expect(await heldFor(5)).toBeLessThan(await heldFor(10));
  });

  it("looks with the round's criteria and its own cap on companies", async () => {
    const db = database([roundRow({ maxResults: 4 })]);
    const search = provider([acme]);
    await createDiscoveryRunner(deps(db, search))();
    expect(search.search).toHaveBeenCalledWith(
      expect.objectContaining({ query: "transportadoras", state: "PE" }),
      4,
      expect.any(Function),
      expect.any(Function),
      expect.objectContaining({ spaceId: "ws" }),
    );
  });

  it("gives the credits back and says so when the search found nothing", async () => {
    const db = database();
    const c = credits();
    const [run] = await createDiscoveryRunner(deps(db, provider([]), c))();
    expect(run?.status).toBe("empty");
    expect(c.refund).toHaveBeenCalledWith("entry-1");
    expect(db.created).toHaveLength(0);
    expect(db.finished[0]?.lastRunStats).toMatchObject({ returned: 2, inPlace: 0, added: 0 });
  });

  it("charges nothing when every company was already known and none shows in the run", async () => {
    const db = database();
    db.candidate.findFirst = vi.fn(async () => ({
      id: "known",
      createdAt: NOW,
      status: "new",
    }));
    const c = credits();
    const [run] = await createDiscoveryRunner(deps(db, provider([acme]), c))();
    expect(run).toEqual({
      roundId: "round-1",
      status: "ok",
      found: 0,
      known: 1,
      credits: { charged: 0, refunded: 10 },
    });
    expect(c.refund).toHaveBeenCalledWith("entry-1");
  });

  it("does not move another search's dismissed row into this run", async () => {
    const db = database();
    db.candidate.findFirst = vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
      if (where.status === "dismissed") {
        return {
          id: "known",
          createdAt: NOW,
          status: "dismissed",
          roundId: "round-old",
          decidedAt: NOW,
          updatedAt: NOW,
        };
      }
      return null;
    }) as never;
    db.candidate.updateMany = vi.fn(async () => ({ count: 0 }));
    const [run] = await createDiscoveryRunner(deps(db, provider([acme])))();
    expect(run).toEqual({
      roundId: "round-1",
      status: "ok",
      found: 0,
      credits: { charged: 0, refunded: 10 },
    });
    expect(db.created).toHaveLength(0);
    expect(db.candidate.updateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: { roundId: "round-1" } }),
    );
  });

  it("does not search at all when the workspace is out of credits", async () => {
    const db = database();
    const search = provider([acme]);
    const [run] = await createDiscoveryRunner(deps(db, search, credits(false)))();
    expect(run?.status).toBe("no_credits");
    expect(search.search).not.toHaveBeenCalled();
    expect(db.finished[0]).toMatchObject({ lastRunStatus: "no_credits" });
  });

  it("says the key is missing, and gives the credits back, when the operator has none", async () => {
    const db = database();
    const c = credits();
    const [run] = await createDiscoveryRunner(
      deps(db, provider(new Error("Enrichment is not set up")), c),
    )();
    expect(run?.status).toBe("no_key");
    expect(c.refund).toHaveBeenCalledWith("entry-1");
  });

  it("says search service is not set up when provider throws no longer active, and gives credits back without error", async () => {
    const db = database();
    const c = credits();
    const [run] = await createDiscoveryRunner(
      deps(
        db,
        provider(
          new Error("The apify connection is no longer active. Ask the user to reconnect apify."),
        ),
        c,
      ),
    )();
    expect(run?.status).toBe("no_key");
    expect(c.refund).toHaveBeenCalledWith("entry-1");
    expect(db.finished[0]).toMatchObject({ lastRunStatus: "no_key" });
  });

  it("gives the credits back and says the search failed when the service is down", async () => {
    const db = database();
    const c = credits();
    const [run] = await createDiscoveryRunner(
      deps(db, provider(Object.assign(new Error("down"), { status: 503 })), c),
    )();
    expect(run?.status).toBe("error");
    expect(c.refund).toHaveBeenCalledWith("entry-1");
    expect(db.finished[0]).toMatchObject({ lastRunStatus: "error" });
  });

  it("names the failed signal source in the run funnel", async () => {
    const db = database([
      roundRow({ criteria: { country: "BR", query: "clínicas", signal: "anuncios-meta" } }),
    ]);
    const [run] = await createDiscoveryRunner(
      deps(db, provider(new Error("Meta Ads Library unavailable"))),
    )();

    expect(run?.status).toBe("error");
    expect(db.finished[0]?.lastRunStats).toMatchObject({
      funnel: { actors: [{ name: "ads", status: "error", rows: 0 }] },
    });
  });

  it("does not spend anything on a round whose criteria no longer make sense", async () => {
    const db = database([roundRow({ criteria: { state: "PE" } })]);
    const c = credits();
    const [run] = await createDiscoveryRunner(deps(db, provider([acme]), c))();
    expect(run?.status).toBe("error");
    expect(c.spend).not.toHaveBeenCalled();
  });

  it("lets a round go even when something unexpected breaks while it runs", async () => {
    const db = database();
    const c = credits();
    c.spend.mockRejectedValueOnce(new Error("database gone"));
    const [run] = await createDiscoveryRunner(deps(db, provider([acme]), c))();
    expect(run?.status).toBe("error");
    expect(db.finished[0]).toMatchObject({ lastRunStatus: "error", leaseUntil: null });
  });

  it("runs the due rounds side by side, so one workspace's search never waits for another's", async () => {
    const db = database([roundRow(), roundRow({ id: "round-2", spaceId: "ws2" })]);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started: string[] = [];
    const slow: DiscoveryProvider = {
      search: vi.fn(async () => {
        started.push("search");
        await gate;
        return [];
      }),
    };
    const pending = createDiscoveryRunner(deps(db, slow))();
    await vi.waitFor(() => expect(started).toHaveLength(2));
    release();
    expect(await pending).toHaveLength(2);
  });

  it("is quiet when no round is due", async () => {
    const db = database([]);
    expect(await createDiscoveryRunner(deps(db, provider([])))()).toEqual([]);
  });

  it("uses the same charge for the same run, so asking twice never pays twice", async () => {
    const db = database();
    const c = credits();
    await runRound(deps(db, provider([acme]), c), roundRow() as never, NOW);
    await runRound(deps(db, provider([acme]), c), roundRow() as never, NOW);
    // The hold is one key whoever asks and however often; only the settlement has its own.
    const holds = c.spend.mock.calls
      .map(([input]) => input.source)
      .filter((source) => !source.endsWith(":settled"));
    expect(new Set(holds).size).toBe(1);
  });

  it("keeps the signal that brought a company with it, as company data", async () => {
    const db = database();
    const evidence = { typeId: "abertura-de-vagas", phrase: "Analista", source: "vagas" };
    await createDiscoveryRunner(deps(db, provider([{ ...acme, evidence }])))();
    expect(db.created[0]).toMatchObject({ evidence });
  });

  it("adds each company's CNPJ and registry facts, and drops those whose size is not wanted", async () => {
    const db = database([
      roundRow({
        criteria: {
          query: "transportadoras",
          via: "data_service",
          state: "PE",
          country: "BR",
          sizes: ["me"],
        },
      }),
    ]);
    const registry = (legalName: string, size: string) => ({
      legalName,
      status: "ATIVA",
      city: "RECIFE",
      state: "PE",
      size,
      cnaeCode: "4930202",
      mainActivity: "Transporte rodoviário de carga",
    });
    const cascade = {
      cnpj: {
        find: vi.fn(async (company: { name: string }) =>
          company.name === "Acme Cargas" ? "11222333000181" : "11444777000161",
        ),
      },
      registry: {
        lookup: vi.fn(async (cnpj: string) =>
          cnpj === "11222333000181"
            ? registry("ACME CARGAS LTDA", "MICRO EMPRESA")
            : registry("BETA TRANSPORTES SA", "DEMAIS"),
        ),
      },
    };
    const unconfirmed = {
      name: "Acme Cargas",
      domain: "acme.example",
      industry: "Logística",
      city: "Recife",
      state: "PE",
    };
    const betaUnconfirmed = {
      name: "Beta Transportes",
      domain: "beta.example",
      city: "Recife",
      state: "PE",
    };
    const [run] = await createDiscoveryRunner({
      ...deps(db, provider([unconfirmed, betaUnconfirmed])),
      cascade,
    })();
    expect(run).toMatchObject({ status: "ok", found: 1 });
    expect(db.created).toHaveLength(1);
    expect(db.finished[0]).toMatchObject({
      lastRunStats: expect.objectContaining({ confirmed: 1 }),
    });
    expect(db.created[0]).toMatchObject({
      name: "Acme Cargas",
      cnpjRoot: "11222333",
      profile: expect.objectContaining({
        size: "me",
        cnae: expect.objectContaining({ code: "4930202" }),
      }),
    });
  });

  it("keeps a company whose size is unconfirmed as review and refunds the qualified hold", async () => {
    const db = database([
      roundRow({
        criteria: {
          query: "transportadoras",
          via: "data_service",
          state: "PE",
          country: "BR",
          sizes: ["epp"],
        },
      }),
    ]);
    const cascade = {
      cnpj: { find: vi.fn(async () => null) },
      registry: { lookup: vi.fn(async () => null) },
    };
    const c = credits();
    const [run] = await createDiscoveryRunner({ ...deps(db, provider([acme]), c), cascade })();
    expect(run).toMatchObject({ status: "ok", found: 0 });
    expect(db.created).toHaveLength(1);
    const profile = db.created[0]?.profile as {
      qualification?: { bucket?: string };
      sizeUnconfirmed?: boolean;
      caveats?: Array<{ code?: string; message?: string }>;
    };
    expect(profile.qualification?.bucket).toBe("review");
    expect(profile.sizeUnconfirmed).toBe(true);
    expect(c.refund).toHaveBeenCalledOnce();
  });

  it("drops a vacancy whose UF is outside the round even when the CNPJ sede is in the requested state", async () => {
    const db = database([
      roundRow({
        criteria: { query: "sdr", state: "SP", country: "BR" },
      }),
    ]);
    const vagaRj = {
      name: "Empresa Contratando",
      domain: "contratando.example",
      city: "Rio de Janeiro",
      state: "RJ",
      evidence: { typeId: "abertura-de-vagas", phrase: "SDR", source: "vagas" },
    };
    const cascade = {
      cnpj: { find: vi.fn(async () => "11222333000181") },
      registry: {
        lookup: vi.fn(async () => ({
          legalName: "EMPRESA CONTRATANDO LTDA",
          status: "ATIVA",
          city: "SAO PAULO",
          state: "SP",
          size: "MICRO EMPRESA",
        })),
      },
    };
    const [run] = await createDiscoveryRunner({ ...deps(db, provider([vagaRj])), cascade })();
    expect(run).toMatchObject({ status: "ok", found: 0 });
    expect(db.created).toHaveLength(0);
  });

  it("filters companies after cascade when criteria asks for website and phone without them", async () => {
    const db = database([
      roundRow({
        criteria: {
          signal: "abertura-de-vagas",
          jobRoles: ["SDR"],
          hasWebsite: true,
          hasPhone: true,
          country: "BR",
        },
      }),
    ]);
    const vaga = {
      name: "Empresa Exemplo",
      city: "Campinas",
      state: "SP",
      country: "BR",
      evidence: { typeId: "abertura-de-vagas", phrase: "SDR", source: "vagas" },
    };
    // Mock cascade without phone or website -> filtered out by fitsRegistry after cascade
    const cascadeNoContact = {
      cnpj: { find: vi.fn(async () => "11222333000181") },
      registry: {
        lookup: vi.fn(async () => ({
          legalName: "Empresa Exemplo",
          status: "ATIVA",
          city: "CAMPINAS",
          state: "SP",
        })),
      },
    };
    const [runFiltered] = await createDiscoveryRunner({
      ...deps(db, provider([vaga])),
      cascade: cascadeNoContact,
    })();
    expect(runFiltered).toMatchObject({ found: 0 });
    expect(db.created).toHaveLength(1);
    const profile = db.created[0]?.profile as {
      qualification?: { bucket?: string };
      caveats?: Array<{ code?: string; message?: string }>;
    };
    expect(profile.qualification?.bucket).toBe("review");
    expect(profile.caveats?.some((note) => /Site não encontrado/i.test(note.message ?? ""))).toBe(
      true,
    );
    expect(
      profile.caveats?.some((note) => /Telefone não encontrado/i.test(note.message ?? "")),
    ).toBe(true);
  });

  it("hands each step's companies over as they are confirmed, says what it is doing, and never passes the number asked", async () => {
    const db = database([roundRow({ maxResults: 2 })]);
    const onChange = vi.fn(async () => {});
    const beta = { ...acme, name: "Beta", domain: "beta.example", cnpj: "22333444000192" };
    const gama = { ...acme, name: "Gama", domain: "gama.example", cnpj: "33444555000103" };
    const answers: (number | undefined)[] = [];
    const search: DiscoveryProvider = {
      search: vi.fn(async (_criteria, _limit, _onCost, onStats, scope) => {
        await scope?.onProgress?.({ stage: "map", place: "Recife" });
        onStats?.({ returned: 3, named: 3, inPlace: 3 });
        answers.push(await scope?.onFound?.([acme]));
        // Created while the search still goes: the screen shows it before the run ends.
        expect(db.created).toHaveLength(1);
        answers.push(await scope?.onFound?.([beta, gama]));
        return [acme, beta, gama];
      }),
    };
    const [run] = await createDiscoveryRunner({ ...deps(db, search), onChange })();
    expect(answers).toEqual([1, 2]);
    expect(db.created.map((row) => row.name)).toEqual(["Acme Cargas", "Beta"]);
    expect(run).toMatchObject({ status: "ok", found: 2 });
    expect(db.round.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { lastRunStats: expect.objectContaining({ stage: "map", place: "Recife" }) },
      }),
    );
    expect(onChange).toHaveBeenCalledWith("ws");
  });

  it("keeps what was delivered when a later step of the search breaks", async () => {
    const db = database();
    const c = credits();
    const search: DiscoveryProvider = {
      search: vi.fn(async (_criteria, _limit, _onCost, _onStats, scope) => {
        await scope?.onFound?.([acme]);
        throw new Error("down");
      }),
    };
    const [run] = await createDiscoveryRunner(deps(db, search, c))();
    expect(run).toMatchObject({ status: "ok", found: 1, credits: { charged: 1, refunded: 9 } });
  });
});

describe("Receita match persistence", () => {
  it("stores registryStatus and a high-tier match and charges only when that confirmation is persisted", async () => {
    const db = database();
    const company = {
      name: "Escritorio Contabil Aurora",
      cnpj: "12345678000190",
      city: "São Paulo",
      state: "SP",
      country: "BR",
      evidence: { typeId: "abertura-de-vagas", source: "gupy", phrase: "Analista" },
      profile: {
        registryStatus: "ATIVA",
        match: { method: "registry", confidence: 90, tier: "high" as const },
      },
    };
    const run = await runRound(
      { prisma: db.prisma, provider: provider([company]), credits: credits() },
      roundRow({
        criteria: { query: "contador", signal: "abertura-de-vagas", state: "SP", country: "BR" },
      }) as never,
      NOW,
    );
    expect(db.created[0]?.profile).toMatchObject({
      registryStatus: "ATIVA",
      match: { tier: "high" },
      qualification: { bucket: "qualified" },
    });
    expect(run).toMatchObject({ status: "ok", credits: { charged: 1 } });
  });

  it("does not charge when a CNPJ is present but the Receita confirmation cannot be stored", async () => {
    const db = database();
    const company = {
      name: "Empresa Sem Confirmacao",
      cnpj: "12345678000190",
      city: "São Paulo",
      state: "SP",
      country: "BR",
      evidence: { typeId: "abertura-de-vagas", source: "gupy", phrase: "Vendedor" },
    };
    const run = await runRound(
      { prisma: db.prisma, provider: provider([company]), credits: credits() },
      roundRow({
        criteria: { query: "vendedor", signal: "abertura-de-vagas", state: "SP", country: "BR" },
      }) as never,
      NOW,
    );
    expect(
      (db.created[0]?.profile as { qualification?: { bucket?: string } } | undefined)?.qualification
        ?.bucket,
    ).toBe("review");
    expect(run?.credits).toEqual({ charged: 0, refunded: 10 });
  });

  it("does not let requalify drop a stored Receita match or move the company to review", async () => {
    const { requalifyOpenCandidates } = await import("./discovery-runner.js");
    const row = {
      id: "cand-1",
      name: "Escritorio Contabil Aurora",
      legalIdentifier: "12345678000190",
      location: { city: "São Paulo", state: "SP", country: "BR" },
      profile: {
        registryStatus: "ATIVA",
        match: { method: "registry", confidence: 90, tier: "high" },
        cnae: { code: "6920601", description: "x".repeat(400) },
        qualification: {
          bucket: "qualified",
          requirements: [{ id: "cnpj", group: "cadastrais", state: "confirmado" }],
        },
      },
    };
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const prisma = {
      discoveryCandidate: {
        findMany: vi.fn(async () => [row]),
        updateMany,
      },
    };
    await requalifyOpenCandidates(prisma as never, "ws");
    expect(updateMany).not.toHaveBeenCalled();
  });
});

it("does not let a later search's requalify change another search's buckets", async () => {
  const { requalifyOpenCandidates } = await import("./discovery-runner.js");
  const updateMany = vi.fn(async () => ({ count: 1 }));
  const earlier = {
    id: "cand-pr",
    roundId: "round-pr",
    name: "Virtue Contadores",
    legalIdentifier: "30201935000369",
    location: { state: "PR", country: "BR" },
    profile: {
      registryStatus: "ATIVA",
      match: { method: "registry", confidence: 90, tier: "high" },
      qualification: {
        bucket: "qualified",
        requirements: [{ id: "cnpj", group: "cadastrais", state: "confirmado" }],
      },
    },
  };
  const findMany = vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
    if (where.roundId && where.roundId !== "round-br") return [];
    return [];
  });
  const prisma = {
    discoveryCandidate: { findMany, updateMany },
    discoveryRound: { findMany: vi.fn(async () => []) },
  };
  const changed = await requalifyOpenCandidates(prisma as never, "ws", { roundId: "round-br" });
  expect(changed).toBe(0);
  expect(updateMany).not.toHaveBeenCalled();
  expect(findMany.mock.calls[0]?.[0]?.where).toMatchObject({
    spaceId: "ws",
    status: "new",
    roundId: "round-br",
  });
  void earlier;
});

it("moves a Qualificada that still has unverified required filters back to review", async () => {
  const { requalifyOpenCandidates } = await import("./discovery-runner.js");
  const updateMany = vi.fn(async () => ({ count: 1 }));
  const prisma = {
    discoveryCandidate: {
      findMany: vi.fn(async () => [
        {
          id: "cand-2",
          roundId: "round-2",
          name: "Jet Crazy",
          legalIdentifier: "70138711000102",
          location: { city: "São Paulo", state: "SP", country: "BR" },
          profile: {
            registryStatus: "ATIVA",
            match: { method: "registry", confidence: 90, tier: "high" },
            caveats: [
              {
                code: "unverified_website",
                message: "Site não encontrado; mantida para revisar.",
                source: "presenca",
              },
            ],
            qualification: {
              bucket: "qualified",
              requirements: [
                { id: "site", group: "presenca", state: "nao_verificado", reason: "nao_encontrei" },
              ],
            },
          },
        },
      ]),
      updateMany,
    },
    discoveryRound: {
      findMany: vi.fn(async () => [
        { id: "round-2", criteria: { query: "comercio", hasWebsite: true, country: "BR" } },
      ]),
    },
  };
  const changed = await requalifyOpenCandidates(prisma as never, "ws");
  expect(changed).toBe(1);
  const call = updateMany.mock.calls[0] as unknown as
    | [{ data?: { profile?: { qualification?: { bucket?: string } } } }]
    | undefined;
  expect(call?.[0]?.data?.profile?.qualification?.bucket).toBe("review");
});
