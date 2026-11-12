import type { Actor } from "@althius/contracts";
import { LGPD_TERM_VERSION } from "@althius/contracts";
import { createRouterClient } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const actor: Actor = {
  spaceId: "space-1",
  userId: "user-1",
  email: "user@example.test",
  isDeploymentOwner: false,
};

const now = new Date("2026-11-06T12:00:00.000Z");
const candidateRow = (overrides: Record<string, unknown> = {}) => ({
  id: "cand-1",
  spaceId: "space-1",
  name: "Acme Cargas",
  domain: "acme.example",
  legalIdentifier: null,
  cnpjRoot: null,
  segment: "Logística",
  location: null,
  reason: null,
  source: "bot",
  status: "new",
  accountId: null,
  createdByBotId: "bot-1",
  createdByUserId: null,
  decidedByUserId: null,
  decidedAt: null,
  createdAt: now,
  updatedAt: now,
  ...overrides,
});

function setup(prisma: Record<string, unknown>) {
  const notify = vi.fn(async () => {});
  const client = createRouterClient(
    createRouter({
      prisma,
      env: {},
      accountEvents: { notify, follow: vi.fn() },
    } as unknown as RouterDeps),
    { context: { actor } },
  );
  return { client, notify };
}

describe("the data-responsibility term", () => {
  it("says it is not remembered yet, and records each agreement with the choice not to be asked again", async () => {
    const findFirst = vi.fn<() => Promise<unknown>>().mockResolvedValueOnce(null);
    const upsert = vi.fn(async () => ({}));
    const { client } = setup({ lgpdAcceptance: { findFirst, upsert } });
    expect(await client.lgpd.status({ kind: "discovery_send" })).toEqual({
      kind: "discovery_send",
      version: LGPD_TERM_VERSION,
      accepted: false,
    });
    expect(await client.lgpd.accept({ kind: "discovery_send" })).toMatchObject({ accepted: false });
    expect(await client.lgpd.accept({ kind: "discovery_send", remember: true })).toMatchObject({
      accepted: true,
    });
    expect(upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          spaceId: "space-1",
          userId: "user-1",
          kind: "discovery_send",
          termVersion: LGPD_TERM_VERSION,
          remember: true,
        }),
      }),
    );
  });
});

describe("sending a candidate to Accounts", () => {
  it("is refused without the acceptance, and nothing is touched", async () => {
    const candidate = { findFirst: vi.fn(), updateMany: vi.fn() };
    const account = { findFirst: vi.fn(), create: vi.fn(), updateMany: vi.fn() };
    const { client, notify } = setup({
      lgpdAcceptance: { findFirst: vi.fn(async () => null) },
      discoveryCandidate: candidate,
      targetAccount: account,
    });
    await expect(client.discovery.send({ id: "cand-1" })).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "LGPD_ACCEPTANCE_REQUIRED",
    });
    expect(candidate.updateMany).not.toHaveBeenCalled();
    expect(account.create).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("creates the account once the term is accepted, and tells the followers", async () => {
    const row = candidateRow();
    const createdAccount = { id: "acc-9", legalIdentifier: null, location: null };
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const { client, notify } = setup({
      lgpdAcceptance: { findFirst: vi.fn(async () => ({ remember: true, acceptedAt: now })) },
      discoveryCandidate: { findFirst: vi.fn(async () => row), updateMany },
      targetAccount: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(async () => createdAccount),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
    });
    expect(await client.discovery.send({ id: "cand-1" })).toEqual({ accountId: "acc-9" });
    expect(notify).toHaveBeenCalledWith("space-1");
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ accountId: "acc-9" }) }),
    );
  });

  it("answers that a candidate already decided cannot be decided again", async () => {
    const { client } = setup({
      lgpdAcceptance: { findFirst: vi.fn(async () => ({ remember: true, acceptedAt: now })) },
      discoveryCandidate: {
        findFirst: vi.fn(async () => candidateRow({ status: "sent" })),
        updateMany: vi.fn(async () => ({ count: 0 })),
      },
      targetAccount: { create: vi.fn() },
    });
    await expect(client.discovery.send({ id: "cand-1" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "This candidate was already decided.",
    });
  });
});

describe("the candidate list", () => {
  it("lists the workspace's candidates only, newest first, and can filter by status", async () => {
    const findMany = vi.fn(async () => [candidateRow()]);
    const { client } = setup({ discoveryCandidate: { findMany } });
    const rows = await client.discovery.list({ status: "new" });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "Acme Cargas", status: "new", source: "bot" });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { spaceId: "space-1", status: "new" } }),
    );
  });

  it("never carries a person's data: only company fields reach the screen", async () => {
    const { client } = setup({
      discoveryCandidate: { findMany: vi.fn(async () => [candidateRow()]) },
    });
    const [row] = await client.discovery.list({});
    expect(Object.keys(row ?? {}).sort()).toEqual([
      "accountId",
      "createdAt",
      "createdByBotId",
      "createdByUserId",
      "description",
      "domain",
      "employees",
      "evidence",
      "id",
      "legalIdentifier",
      "location",
      "name",
      // Company facts only: its listing, its activity, its size; partners are counted, never named.
      "profile",
      "reason",
      // The search that found the company, so the table can show a run's companies; it names no person.
      "roundId",
      "segment",
      "source",
      "status",
      "taxRegime",
    ]);
  });

  it("adds one by hand as a manual candidate", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) =>
      candidateRow({ ...data, id: "cand-2", source: "manual", createdByBotId: null }),
    );
    const { client } = setup({
      discoveryExclusion: { findFirst: vi.fn(async () => null) },
      targetAccount: { findFirst: vi.fn(async () => null) },
      discoveryCandidate: { findFirst: vi.fn(async () => null), create },
    });
    const result = await client.discovery.add({ name: "Beta", domain: "beta.example" });
    expect(result).toMatchObject({
      result: "added",
      candidate: { name: "Beta", source: "manual" },
    });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ source: "manual", createdByUserId: "user-1" }),
    });
  });

  it("refuses a site that is not one", async () => {
    const { client } = setup({});
    await expect(client.discovery.add({ name: "Beta", domain: "beta" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });
});

describe("discovery rounds", () => {
  const roundRow = (over: Record<string, unknown> = {}) => ({
    id: "round-1",
    spaceId: "space-1",
    name: "Logística PE",
    criteria: { query: "transportadoras", via: "data_service", country: "BR" },
    frequency: "daily",
    maxResults: 10,
    enabled: true,
    nextRunAt: now,
    runRequestedAt: null,
    leaseUntil: null,
    lastRunAt: null,
    lastRunStatus: null,
    lastRunFound: 0,
    createdByBotId: null,
    createdByUserId: "user-1",
    createdAt: now,
    updatedAt: now,
    ...over,
  });

  it("lists the workspace's rounds only", async () => {
    const findMany = vi.fn(async () => [roundRow()]);
    const { client } = setup({ discoveryRound: { findMany } });
    const rounds = await client.discovery.rounds();
    expect(rounds[0]).toMatchObject({ name: "Logística PE", frequency: "daily", enabled: true });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { spaceId: "space-1" } }),
    );
  });

  it("creates a round for the person, with the defaults filled in", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => roundRow(data));
    const { client } = setup({ discoveryRound: { create } });
    const round = await client.discovery.createRound({
      name: "Logística PE",
      criteria: { query: "transportadoras" },
      frequency: "daily",
      enabled: true,
    });
    expect(round).toMatchObject({ frequency: "daily", maxResults: 10, enabled: true });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        spaceId: "space-1",
        createdByUserId: "user-1",
        nextRunAt: expect.any(Date),
      }),
    });
  });

  it("refuses a search that describes nothing before touching the database", async () => {
    const create = vi.fn();
    const { client } = setup({ discoveryRound: { create } });
    await expect(
      client.discovery.createRound({ name: "Vazia", criteria: { state: "PE" } as never }),
    ).rejects.toBeDefined();
    expect(create).not.toHaveBeenCalled();
  });

  it("runs a search now only at the cost the person confirmed", async () => {
    const row = roundRow();
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const { client } = setup({
      discoveryRound: {
        updateMany,
        findMany: vi.fn(async () => [row]),
        findFirst: vi.fn(async () => ({ ...row, runRequestedAt: now })),
      },
    });
    await expect(client.discovery.runRound({ id: "round-1", credits: 1 })).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "A run costs 10 credits.",
    });
    expect(updateMany).not.toHaveBeenCalled();
    expect(await client.discovery.runRound({ id: "round-1", credits: 10 })).toMatchObject({
      runRequested: true,
    });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "round-1", spaceId: "space-1" } }),
    );
  });

  it("triggers on-demand discovery execution and notifies account events when runRound is requested", async () => {
    const row = roundRow();
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const runDiscovery = vi.fn(async () => {});
    const notify = vi.fn(async () => {});
    const client = createRouterClient(
      createRouter({
        prisma: {
          discoveryRound: {
            updateMany,
            findMany: vi.fn(async () => [row]),
            findFirst: vi.fn(async () => ({ ...row, runRequestedAt: null, lastRunStatus: "ok" })),
          },
        },
        env: {},
        accountEvents: { notify, follow: vi.fn() },
        runDiscovery,
      } as unknown as RouterDeps),
      { context: { actor } },
    );
    const result = await client.discovery.runRound({ id: "round-1", credits: 10 });
    expect(runDiscovery).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledWith("space-1");
    expect(result).toMatchObject({ runRequested: false, lastRunStatus: "ok" });
  });

  it("turns a round off and deletes it", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const findFirst = vi.fn(async () => roundRow({ enabled: false, nextRunAt: null }));
    const deleteMany = vi.fn(async () => ({ count: 1 }));
    const { client } = setup({ discoveryRound: { updateMany, findFirst, deleteMany } });
    expect(await client.discovery.updateRound({ id: "round-1", enabled: false })).toMatchObject({
      enabled: false,
    });
    expect(await client.discovery.deleteRound({ id: "round-1" })).toEqual({ ok: true });
  });
});

describe("the Federal Revenue's imported data", () => {
  it("says which states it covers, all of Brazil as *, from finished imports only", async () => {
    const queryRaw = vi.fn(async () => [{ states: ["RS", "SC"] }, { states: [] }]);
    const { client } = setup({ $queryRaw: queryRaw });
    expect((await client.discovery.registryBase()).states.sort()).toEqual(["*", "RS", "SC"]);
    expect(String((queryRaw.mock.calls[0] as unknown as [string[]])[0])).toContain(
      '"finishedAt" IS NOT NULL',
    );
  });
});

describe("adding a company by its CNPJ", () => {
  const registryRecord = {
    legalName: "ACME CARGAS LTDA",
    tradeName: "ACME CARGAS",
    status: "ATIVA",
    mainActivity: "Transporte rodoviário de carga",
    cnaeCode: "4930202",
    city: "RECIFE",
    state: "PE",
    district: "BOA VIAGEM",
    postalCode: "51020000",
    branch: "matriz" as const,
  };

  function withSources(prisma: Record<string, unknown>, record: unknown = registryRecord) {
    const lookup = vi.fn(async () => record);
    const postal = vi.fn(async () => ({
      city: "Recife",
      state: "PE",
      latitude: -8.12,
      longitude: -34.9,
      country: "BR",
      source: "postal_code",
    }));
    const client = createRouterClient(
      createRouter({
        prisma,
        env: {},
        accountEvents: { notify: vi.fn(), follow: vi.fn() },
        companyRegistry: { lookup },
        postalCodes: { lookup: postal },
      } as unknown as RouterDeps),
      { context: { actor } },
    );
    return { client, lookup, postal };
  }

  it("reads the registry, places it by its CEP and adds it with every registry fact", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) =>
      candidateRow({ ...data, id: "cand-3", source: "manual", createdByBotId: null }),
    );
    const { client, lookup, postal } = withSources({
      discoveryExclusion: { findFirst: vi.fn(async () => null) },
      targetAccount: { findFirst: vi.fn(async () => null) },
      discoveryCandidate: { findFirst: vi.fn(async () => null), create },
    });
    const result = await client.discovery.addByCnpj({ cnpj: "11.222.333/0001-81" });
    expect(lookup).toHaveBeenCalledWith("11222333000181");
    expect(postal).toHaveBeenCalledWith("51020000");
    expect(result).toMatchObject({ result: "added", candidate: { name: "Acme Cargas" } });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        name: "Acme Cargas",
        legalIdentifier: "11222333000181",
        segment: "Transporte rodoviário de carga",
        source: "manual",
        createdByUserId: "user-1",
        location: expect.objectContaining({
          district: "Boa Viagem",
          latitude: -8.12,
          longitude: -34.9,
        }),
        profile: expect.objectContaining({
          cnae: { code: "4930202", description: "Transporte rodoviário de carga" },
          branch: "matriz",
        }),
      }),
    });
  });

  it("refuses a CNPJ that is not one, and says when the registry knows no such company", async () => {
    const { client } = withSources({});
    await expect(client.discovery.addByCnpj({ cnpj: "11.222.333/0001-82" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Enter a valid CNPJ.",
    });
    const unknown = withSources({}, null);
    await expect(
      unknown.client.discovery.addByCnpj({ cnpj: "11222333000181" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST", message: "No company found for this CNPJ." });
  });
});

describe("adding an address to a candidate by CEP", () => {
  it("looks the CEP up, fills the address and returns the candidate", async () => {
    const lookup = vi.fn(async () => ({
      street: "Rua A",
      city: "Recife",
      state: "PE",
      postalCode: "50000000",
      country: "BR",
      source: "postal_code",
    }));
    const row = candidateRow({ location: null });
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const findFirst = vi
      .fn()
      .mockResolvedValueOnce(row)
      .mockResolvedValue({
        ...row,
        location: { city: "Recife", state: "PE", country: "BR", source: "postal_code" },
      });
    const notify = vi.fn(async () => {});
    const client = createRouterClient(
      createRouter({
        prisma: { discoveryCandidate: { findFirst, updateMany } },
        env: {},
        accountEvents: { notify, follow: vi.fn() },
        postalCodes: { lookup },
      } as unknown as RouterDeps),
      { context: { actor } },
    );
    const result = await client.discovery.locate({ id: "cand-1", postalCode: "50.000-000" });
    expect(lookup).toHaveBeenCalledWith("50000000");
    expect(result.location).toMatchObject({ city: "Recife", state: "PE" });
    expect(updateMany).toHaveBeenCalledTimes(1);
  });

  it("refuses a CEP that is not eight digits, and says when a CEP is unknown", async () => {
    const { client } = setup({});
    await expect(client.discovery.locate({ id: "cand-1", postalCode: "12" })).rejects.toMatchObject(
      { code: "BAD_REQUEST" },
    );
    const unknown = createRouterClient(
      createRouter({
        prisma: {},
        env: {},
        accountEvents: { notify: vi.fn(), follow: vi.fn() },
        postalCodes: { lookup: vi.fn(async () => null) },
      } as unknown as RouterDeps),
      { context: { actor } },
    );
    await expect(
      unknown.discovery.locate({ id: "cand-1", postalCode: "00000000" }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "No address found for this CEP.",
    });
  });
});
