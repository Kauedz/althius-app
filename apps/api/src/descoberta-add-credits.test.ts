import type { Actor, DescobertaCompany } from "@althius/contracts";
import { DESCOBERTA_ADD_ACTION } from "@althius/contracts";
import * as dbModule from "@althius/db";
import { createRouterClient } from "@orpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

vi.mock("@althius/db", async (original) => ({
  ...(await original<typeof dbModule>()),
  isLgpdCovered: vi.fn(async () => true),
  searchDescoberta: vi.fn(),
  accountCnpjRoots: vi.fn(async () => []),
  addCandidate: vi.fn(),
  sendCandidateToAccounts: vi.fn(),
  addReceitaDetailsToAccount: vi.fn(async () => undefined),
  spendPlatformCredits: vi.fn(),
  refundPlatformCredits: vi.fn(async () => undefined),
  getPlatformCredits: vi.fn(),
  onDemandEnrichmentBacklog: vi.fn(async () => 0),
  enqueueEnrichmentCnpjs: vi.fn(async (_db: unknown, cnpjs: readonly string[]) => cnpjs.length),
}));

const actor: Actor = {
  spaceId: "space-1",
  userId: "user-1",
  email: "owner@example.test",
  isDeploymentOwner: false,
};

function company(idx: number): DescobertaCompany {
  const root = String(10_000_000 + idx);
  return {
    cnpj: `${root}000195`,
    root,
    legalName: `EMPRESA ${idx} LTDA`,
    tradeName: `EMPRESA ${idx}`,
    headOffice: true,
    cnae: "6920601",
    state: "SP",
    city: "SAO PAULO",
    cityCode: "3550308",
    district: null,
    postalCode: "01310100",
    street: null,
    number: null,
    openedAt: "2023-01-10",
    capital: 100_000,
    size: "01",
    simples: true,
    mei: false,
    emailDomain: null,
    website: null,
    latitude: null,
    longitude: null,
    geoPrecision: "municipality",
  };
}

function setupWithPrisma() {
  const prisma = {
    space: { findUniqueOrThrow: vi.fn(async () => ({ organizationId: "org-1" })) },
    // The per-company advisory lock opens a transaction and takes the lock with one raw query.
    $queryRaw: vi.fn(async () => []),
    $transaction: async (run: (tx: unknown) => unknown) => run(prisma),
  };
  const client = createRouterClient(
    createRouter({
      prisma,
      env: { webOrigin: "https://app.test", adminEmails: ["owner@example.test"] },
      accountEvents: { notify: vi.fn(async () => {}), follow: vi.fn() },
    } as unknown as RouterDeps),
    { context: { actor } },
  );
  return { client, prisma };
}

function setup() {
  return setupWithPrisma().client;
}

const companies = [company(1), company(2), company(3)];
const credits = (total: number) => ({
  balance: { monthlyRemaining: total, topup: 0, total },
  monthlyAllowance: 100,
  resetsAt: new Date("2026-12-01T03:00:00.000Z"),
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(dbModule.searchDescoberta).mockResolvedValue({ items: companies, nextCursor: null });
  vi.mocked(dbModule.addCandidate).mockImplementation(
    async (_db, _space, candidate) =>
      ({
        result: "added",
        candidate: {
          id: `cand-${(candidate as { legalIdentifier?: string }).legalIdentifier ?? "x"}`,
        },
      }) as never,
  );
  vi.mocked(dbModule.sendCandidateToAccounts).mockResolvedValue({
    ok: true,
    value: { accountId: "acc-1" },
  } as never);
});

describe("descoberta.addToList spends credits", () => {
  it("charges one credit per company it adds, named by the company, and reports what is left", async () => {
    let left = 10;
    vi.mocked(dbModule.spendPlatformCredits).mockImplementation(async () => {
      left -= 1;
      return { ok: true, entryId: `entry-${left}` };
    });
    vi.mocked(dbModule.getPlatformCredits).mockImplementation(async () => credits(left));

    const result = await setup().descoberta.addToList({
      source: { kind: "cnpjs", cnpjs: companies.map((c) => c.cnpj) },
      max: 3,
    });

    expect(result).toMatchObject({ requested: 3, added: 3, overQuota: 0, remainingQuota: 7 });
    expect(dbModule.spendPlatformCredits).toHaveBeenCalledTimes(3);
    expect(dbModule.spendPlatformCredits).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        organizationId: "org-1",
        credits: 1,
        action: DESCOBERTA_ADD_ACTION,
        source: `descoberta-add:space-1:${companies[0]!.root}`,
      }),
      expect.any(Date),
    );
    expect(dbModule.refundPlatformCredits).not.toHaveBeenCalled();
  });

  it("stops at the credits it has: the rest are left out and nothing is added without a credit", async () => {
    let spends = 0;
    vi.mocked(dbModule.spendPlatformCredits).mockImplementation(async () => {
      spends += 1;
      return spends <= 2
        ? { ok: true, entryId: `entry-${spends}` }
        : { ok: false, balance: { monthlyRemaining: 0, topup: 0, total: 0 } };
    });
    vi.mocked(dbModule.getPlatformCredits).mockResolvedValue(credits(0));

    const result = await setup().descoberta.addToList({
      source: { kind: "cnpjs", cnpjs: companies.map((c) => c.cnpj) },
      max: 3,
    });

    expect(result).toMatchObject({ added: 2, overQuota: 1, remainingQuota: 0 });
    expect(dbModule.sendCandidateToAccounts).toHaveBeenCalledTimes(2);
    // Once a credit is refused it is not asked for again.
    expect(dbModule.spendPlatformCredits).toHaveBeenCalledTimes(3);
  });

  it("gives the credit back when the account could not be made", async () => {
    vi.mocked(dbModule.spendPlatformCredits).mockResolvedValue({ ok: true, entryId: "entry-1" });
    vi.mocked(dbModule.getPlatformCredits).mockResolvedValue(credits(9));
    vi.mocked(dbModule.sendCandidateToAccounts).mockResolvedValue({
      ok: false,
      error: "nope",
    } as never);

    const result = await setup().descoberta.addToList({
      source: { kind: "cnpjs", cnpjs: [companies[0]!.cnpj] },
      max: 1,
    });

    expect(result).toMatchObject({ added: 0, skipped: 1 });
    expect(dbModule.refundPlatformCredits).toHaveBeenCalledWith(expect.anything(), "entry-1");
  });

  it("never gives back a charge that another request made", async () => {
    vi.mocked(dbModule.spendPlatformCredits).mockResolvedValue({
      ok: true,
      entryId: "entry-other",
      reused: true,
    });
    vi.mocked(dbModule.getPlatformCredits).mockResolvedValue(credits(9));
    vi.mocked(dbModule.addCandidate).mockResolvedValue({ result: "in_accounts" } as never);

    const result = await setup().descoberta.addToList({
      source: { kind: "cnpjs", cnpjs: [companies[0]!.cnpj] },
      max: 1,
    });

    expect(result).toMatchObject({ added: 0, alreadyInAccounts: 1 });
    expect(dbModule.refundPlatformCredits).not.toHaveBeenCalled();
  });

  it("takes a database lock for each company it adds, so other instances wait their turn", async () => {
    vi.mocked(dbModule.spendPlatformCredits).mockResolvedValue({ ok: true, entryId: "e" });
    vi.mocked(dbModule.getPlatformCredits).mockResolvedValue(credits(9));
    const { client, prisma } = setupWithPrisma();

    await client.descoberta.addToList({
      source: { kind: "cnpjs", cnpjs: companies.map((c) => c.cnpj) },
      max: 3,
    });

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(3);
  });

  it("queues company lookups, and makes new ones wait while the shared queue is full", async () => {
    const cnpjs = companies.map((c) => c.cnpj);
    expect(await setup().descoberta.enqueueEnrichment({ cnpjs })).toEqual({
      queued: 3,
      skipped: 0,
    });

    vi.mocked(dbModule.onDemandEnrichmentBacklog).mockResolvedValue(
      dbModule.ENRICHMENT_ON_DEMAND_BACKLOG_MAX - 2,
    );
    await expect(setup().descoberta.enqueueEnrichment({ cnpjs })).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
    expect(dbModule.enqueueEnrichmentCnpjs).toHaveBeenCalledTimes(1);
  });

  it("reads the quota endpoint as credits: the monthly allowance and what can still be spent", async () => {
    vi.mocked(dbModule.getPlatformCredits).mockResolvedValue({
      balance: { monthlyRemaining: 40, topup: 10, total: 50 },
      monthlyAllowance: 100,
      resetsAt: new Date("2026-12-01T03:00:00.000Z"),
    });
    expect(await setup().descoberta.listQuota()).toEqual({
      monthlyQuota: 100,
      used: 60,
      remaining: 50,
      resetsAt: "2026-12-01T03:00:00.000Z",
    });
  });
});
