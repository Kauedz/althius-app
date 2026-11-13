import { setBrlPerUsd } from "@althius/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  providerCostCapBrlMicros,
  providerCostSums,
  recordProviderCost,
  releaseProviderHold,
  reserveProviderCost,
  settleProviderHold,
} from "./provider-costs.js";

afterEach(() => setBrlPerUsd(5.5));

type Row = {
  id: string;
  organizationId: string;
  provider: string;
  costMicros: bigint;
  costBrlMicros: bigint | null;
  rateBrlPerUsd: number | null;
  kind: string;
  expiresAt: Date | null;
  source: string;
  createdAt: Date;
};

/**
 * A database that keeps the cost rows in memory and runs transactions one after another, like the row lock the real
 * one takes, so what two calls at once do at the ceiling can be tested without a database.
 */
function fakeDb(options: { ownCapCents?: number | null; deploymentCapCents?: number } = {}) {
  const rows: Row[] = [];
  let queue: Promise<unknown> = Promise.resolve();
  let nextId = 1;
  const counted = (row: Row, where: Record<string, unknown>, now = new Date()) => {
    const range = where.createdAt as { gte: Date; lt: Date };
    if (row.organizationId !== where.organizationId) return false;
    if (row.createdAt < range.gte || row.createdAt >= range.lt) return false;
    if (row.kind === "hold" && !(row.expiresAt && row.expiresAt > now)) return false;
    const reais = where.costBrlMicros as { not: null } | null;
    return (
      reais === undefined ||
      (reais === null ? row.costBrlMicros === null : row.costBrlMicros !== null)
    );
  };
  const cost = {
    groupBy: vi.fn(
      async ({
        where,
        _sum,
      }: {
        where: Record<string, unknown>;
        _sum: Record<string, boolean>;
      }) => {
        const byProvider = new Map<string, Row[]>();
        for (const row of rows.filter((candidate) => counted(candidate, where))) {
          byProvider.set(row.provider, [...(byProvider.get(row.provider) ?? []), row]);
        }
        return [...byProvider].map(([provider, group]) => ({
          provider,
          _sum: {
            costBrlMicros: _sum.costBrlMicros
              ? group.reduce((sum, row) => sum + (row.costBrlMicros ?? 0n), 0n)
              : undefined,
            costMicros: _sum.costMicros
              ? group.reduce((sum, row) => sum + row.costMicros, 0n)
              : undefined,
          },
        }));
      },
    ),
    create: vi.fn(async ({ data }: { data: Omit<Row, "id"> }) => {
      const row = { ...data, id: `row_${nextId++}` } as Row;
      rows.push(row);
      return { id: row.id };
    }),
    upsert: vi.fn(
      async ({ where, create }: { where: { source: string }; create: Partial<Row> }) => {
        if (!rows.some((row) => row.source === where.source)) {
          rows.push({
            kind: "spent",
            expiresAt: null,
            createdAt: new Date(),
            ...create,
            id: `row_${nextId++}`,
          } as Row);
        }
      },
    ),
    updateMany: vi.fn(
      async ({ where, data }: { where: { id: string; kind: string }; data: Partial<Row> }) => {
        for (const row of rows)
          if (row.id === where.id && row.kind === where.kind) Object.assign(row, data);
      },
    ),
    deleteMany: vi.fn(async ({ where }: { where: { id: string; kind: string } }) => {
      const at = rows.findIndex((row) => row.id === where.id && row.kind === where.kind);
      if (at >= 0) rows.splice(at, 1);
    }),
  };
  const tx = {
    platformProviderCost: cost,
    platformCreditAccount: {
      upsert: vi.fn(async () => ({})),
      findUnique: vi.fn(async () =>
        options.ownCapCents === undefined ? null : { providerCostCapBrlCents: options.ownCapCents },
      ),
    },
    deploymentSettings: {
      findUnique: vi.fn(async () =>
        options.deploymentCapCents === undefined
          ? null
          : { brlPerUsd: 5.5, providerCostCapBrlCents: options.deploymentCapCents },
      ),
    },
    $queryRaw: vi.fn(async () => []),
  };
  const prisma = {
    ...tx,
    $transaction: (work: (client: typeof tx) => Promise<unknown>) => {
      const run = queue.then(() => work(tx));
      queue = run.catch(() => undefined);
      return run;
    },
  };
  return { prisma: prisma as never, rows, cost };
}

const reais = (amount: number) => Math.round((amount / 5.5) * 1_000_000);

describe("recordProviderCost", () => {
  it("records a cost once per source, in reais at the rate in force", async () => {
    setBrlPerUsd(6);
    const { prisma, rows } = fakeDb();
    const input = {
      organizationId: "org_1",
      provider: "apify" as const,
      costMicros: 1_000_000,
      source: "cost:run-1",
    };
    await recordProviderCost(prisma, input);
    await recordProviderCost(prisma, input);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      costMicros: 1_000_000n,
      costBrlMicros: 6_000_000n,
      rateBrlPerUsd: 6,
      kind: "spent",
    });
  });

  it("writes nothing for a call that cost nothing", async () => {
    const { prisma, rows } = fakeDb();
    await recordProviderCost(prisma, {
      organizationId: "org_1",
      provider: "treg",
      costMicros: 0,
      source: "cost:free",
    });
    expect(rows).toHaveLength(0);
  });
});

describe("providerCostSums", () => {
  it("sums each service in reais, counting a row without a rate at the rate given", async () => {
    const { prisma, rows } = fakeDb();
    const now = new Date("2026-11-10T15:00:00Z");
    const base = {
      organizationId: "org_1",
      kind: "spent",
      expiresAt: null,
      createdAt: now,
      rateBrlPerUsd: null,
    };
    rows.push(
      {
        ...base,
        id: "a",
        provider: "treg",
        costMicros: 1n,
        costBrlMicros: 2_000_000n,
        source: "a",
      },
      {
        ...base,
        id: "b",
        provider: "apify",
        costMicros: 1_000_000n,
        costBrlMicros: null,
        source: "b",
      },
      {
        ...base,
        id: "c",
        provider: "kipflow",
        costMicros: 5n,
        costBrlMicros: 700_000n,
        source: "c",
      },
      {
        ...base,
        id: "d",
        provider: "kipflow",
        costMicros: 5n,
        costBrlMicros: 300_000n,
        source: "d",
      },
      {
        ...base,
        id: "e",
        provider: "someone-else",
        costMicros: 9n,
        costBrlMicros: 9n,
        source: "e",
      },
      {
        ...base,
        id: "f",
        organizationId: "org_2",
        provider: "treg",
        costMicros: 9n,
        costBrlMicros: 9n,
        source: "f",
      },
    );
    expect(await providerCostSums(prisma, "org_1", now, 5.5)).toEqual({
      treg: 2_000_000,
      apify: 5_500_000,
      kipflow: 1_000_000,
    });
  });
});

describe("providerCostCapBrlMicros", () => {
  it("is R$ 100 until the operator says otherwise", async () => {
    expect(await providerCostCapBrlMicros(fakeDb().prisma, "org_1")).toBe(100_000_000);
  });

  it("follows the deployment's ceiling, and a workspace's own over it", async () => {
    expect(
      await providerCostCapBrlMicros(fakeDb({ deploymentCapCents: 25_000 }).prisma, "org_1"),
    ).toBe(250_000_000);
    expect(
      await providerCostCapBrlMicros(
        fakeDb({ deploymentCapCents: 25_000, ownCapCents: 5_000 }).prisma,
        "org_1",
      ),
    ).toBe(50_000_000);
  });
});

describe("reserveProviderCost", () => {
  const ask = (prisma: never, estimateReais: number, source: string, now?: Date) =>
    reserveProviderCost(prisma, {
      organizationId: "org_1",
      provider: "apify",
      estimateMicros: reais(estimateReais),
      source,
      ...(now ? { now } : {}),
    });

  it("keeps room while there is some and refuses at the ceiling, whatever the service", async () => {
    const { prisma } = fakeDb({ ownCapCents: 1_000 });
    expect((await ask(prisma, 6, "h1")).ok).toBe(true);
    const refused = await reserveProviderCost(prisma, {
      organizationId: "org_1",
      provider: "kipflow",
      estimateMicros: reais(5),
      source: "h2",
    });
    expect(refused).toMatchObject({ ok: false, capBrlMicros: 10_000_000 });
    expect((await ask(prisma, 3.9, "h3")).ok).toBe(true);
  });

  it("lets only one of two calls at once take the last of the room", async () => {
    const { prisma, rows } = fakeDb({ ownCapCents: 1_000 });
    const results = await Promise.all([
      ask(prisma, 6, "h1"),
      ask(prisma, 6, "h2"),
      ask(prisma, 6, "h3"),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(rows).toHaveLength(1);
  });

  it("never lets the month's cost pass the ceiling over many calls at once", async () => {
    const { prisma, rows } = fakeDb({ ownCapCents: 10_000 });
    const results = await Promise.all(
      Array.from({ length: 40 }, (_, at) => ask(prisma, 3, `h${at}`)),
    );
    expect(results.filter((result) => result.ok)).toHaveLength(33);
    const held = rows.reduce((sum, row) => sum + Number(row.costBrlMicros), 0);
    expect(held).toBeLessThanOrEqual(100_000_000);
  });

  it("counts a settled call at its real cost, which can free what the estimate held", async () => {
    const { prisma, rows } = fakeDb({ ownCapCents: 1_000 });
    const first = await ask(prisma, 9, "h1");
    expect(first.ok).toBe(true);
    expect((await ask(prisma, 5, "h2")).ok).toBe(false);
    if (first.ok) await settleProviderHold(prisma, first.holdId, reais(1));
    expect(rows[0]).toMatchObject({ kind: "spent" });
    expect((await ask(prisma, 5, "h3")).ok).toBe(true);
  });

  it("gives the room back when a call is released, and is safe to release twice", async () => {
    const { prisma, rows } = fakeDb({ ownCapCents: 1_000 });
    const first = await ask(prisma, 9, "h1");
    if (first.ok) {
      await releaseProviderHold(prisma, first.holdId);
      await releaseProviderHold(prisma, first.holdId);
    }
    expect(rows).toHaveLength(0);
    expect((await ask(prisma, 9, "h2")).ok).toBe(true);
  });

  it("lets a hold of a call that never ended stop counting once it has expired", async () => {
    const { prisma } = fakeDb({ ownCapCents: 1_000 });
    const long = new Date(Date.now() - 15 * 60 * 1000);
    expect((await ask(prisma, 9, "h1", long)).ok).toBe(true);
    expect((await ask(prisma, 9, "h2")).ok).toBe(true);
  });

  it("settles on a row that is not a hold without touching it", async () => {
    const { prisma, rows } = fakeDb();
    await recordProviderCost(prisma, {
      organizationId: "org_1",
      provider: "treg",
      costMicros: 100,
      source: "s",
    });
    await settleProviderHold(prisma, rows[0]!.id, 5);
    expect(rows[0]!.costMicros).toBe(100n);
  });
});
