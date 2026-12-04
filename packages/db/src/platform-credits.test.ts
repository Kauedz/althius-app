import { describe, expect, it } from "vitest";
import {
  getPlatformCredits,
  grantPlatformCredits,
  listPlatformCredits,
  recordPlatformCost,
  refundPlatformCredits,
  setPlatformMonthlyAllowance,
  spendPlatformCredits,
} from "./platform-credits.js";

type Entry = {
  id: string;
  organizationId: string;
  kind: string;
  credits: number;
  topupCredits: number;
  action: string | null;
  userId: string | null;
  costMicros?: bigint | null;
  source: string | null;
  createdAt: Date;
};

/** The few Prisma calls the credit functions use, over a plain list. */
function fakePrisma(allowance: number | null = null) {
  const entries: Entry[] = [];
  const locked: string[] = [];
  const accounts = new Map<string, number | null>();
  const calls = { groupBy: 0 };
  const held = { value: 0 };
  const db = {
    platformCreditAccount: {
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { organizationId: string };
        create: { organizationId: string; monthlyAllowance?: number | null };
        update: { monthlyAllowance?: number | null };
      }) => {
        const known = accounts.has(where.organizationId);
        const next = known ? update : create;
        if ("monthlyAllowance" in next)
          accounts.set(where.organizationId, next.monthlyAllowance ?? null);
        else if (!known) accounts.set(where.organizationId, allowance);
        return {
          organizationId: where.organizationId,
          monthlyAllowance: accounts.get(where.organizationId),
        };
      },
      findUnique: async ({ where }: { where: { organizationId: string } }) => ({
        monthlyAllowance: accounts.has(where.organizationId)
          ? accounts.get(where.organizationId)
          : allowance,
      }),
      findMany: async ({ where }: { where: { organizationId: { in: string[] } } }) =>
        where.organizationId.in
          .filter((id) => accounts.has(id))
          .map((id) => ({ organizationId: id, monthlyAllowance: accounts.get(id) ?? null })),
    },
    platformCreditEntry: {
      groupBy: async ({
        by,
        where,
      }: {
        by: Array<"kind" | "organizationId">;
        where: { organizationId: string | { in: string[] }; createdAt?: { gte: Date } };
      }) => {
        calls.groupBy += 1;
        const wanted = (id: string) =>
          typeof where.organizationId === "string"
            ? id === where.organizationId
            : where.organizationId.in.includes(id);
        const rows = entries.filter(
          (entry) =>
            wanted(entry.organizationId) &&
            (!where.createdAt || entry.createdAt >= where.createdAt.gte),
        );
        const key = (row: Entry) => by.map((column) => row[column]).join("|");
        return [...new Set(rows.map(key))].map((group) => {
          const members = rows.filter((row) => key(row) === group);
          return {
            kind: members[0]!.kind,
            organizationId: members[0]!.organizationId,
            _sum: {
              credits: members.reduce((n, row) => n + row.credits, 0),
              topupCredits: members.reduce((n, row) => n + row.topupCredits, 0),
            },
          };
        });
      },
      create: async ({
        data,
      }: {
        data: Omit<Entry, "id" | "createdAt"> & { createdAt?: Date };
      }) => {
        if (data.source && entries.some((entry) => entry.source === data.source)) {
          throw Object.assign(new Error("unique"), { code: "P2002" });
        }
        const entry = { id: `e${entries.length + 1}`, createdAt: new Date(), ...data } as Entry;
        entries.push(entry);
        return entry;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: { costMicros?: bigint; source?: string };
      }) => {
        const entry = entries.find((item) => item.id === where.id);
        if (entry && data.costMicros !== undefined) entry.costMicros = data.costMicros;
        if (entry && data.source !== undefined) entry.source = data.source;
        return { count: entry ? 1 : 0 };
      },
      findUnique: async ({ where }: { where: { id?: string; source?: string } }) =>
        entries.find((entry) =>
          where.id !== undefined ? entry.id === where.id : entry.source === where.source,
        ) ?? null,
    },
    platformCreditHold: {
      aggregate: async () => ({ _sum: { credits: held.value || null } }),
    },
    $queryRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => {
      locked.push(String(values[0]));
      return [];
    },
  };
  const prisma = { ...db, $transaction: async (fn: (tx: typeof db) => unknown) => fn(db) };
  return { prisma: prisma as never, entries, locked, calls, accounts, held };
}

const NOW = new Date("2026-11-21T12:00:00.000Z");
const ORG = "org-1";
const spend = (prisma: never, credits: number, now = NOW) =>
  spendPlatformCredits(prisma, { organizationId: ORG, credits, action: "enrich.person" }, now);

describe("platform credits", () => {
  it("starts every workspace with the monthly allowance", async () => {
    const { prisma } = fakePrisma();
    const state = await getPlatformCredits(prisma, ORG, NOW);
    expect(state.balance).toEqual({ monthlyRemaining: 1000, topup: 0, total: 1000 });
    expect(state.monthlyAllowance).toBe(1000);
    expect(state.resetsAt.toISOString()).toBe("2026-12-01T03:00:00.000Z");
  });

  it("lets a free action through without journaling or touching the balance", async () => {
    const { prisma, entries } = fakePrisma();
    const result = await spend(prisma, 0);
    expect(result).toEqual({ ok: true, entryId: null });
    expect(entries).toHaveLength(0);
    expect((await getPlatformCredits(prisma, ORG, NOW)).balance.total).toBe(1000);
  });

  it("uses an organization's own allowance when it has one", async () => {
    const { prisma } = fakePrisma(40);
    expect((await getPlatformCredits(prisma, ORG, NOW)).balance.monthlyRemaining).toBe(40);
  });

  it("locks the organization while it decides a spend, then records it", async () => {
    const { prisma, entries, locked } = fakePrisma();
    const result = await spend(prisma, 3);
    expect(result).toMatchObject({ ok: true });
    expect(locked).toEqual([ORG]);
    expect(entries[0]).toMatchObject({
      kind: "spend",
      credits: -3,
      topupCredits: 0,
      action: "enrich.person",
    });
    expect((await getPlatformCredits(prisma, ORG, NOW)).balance.total).toBe(997);
  });

  it("refuses a spend the balance cannot cover and records nothing", async () => {
    const { prisma, entries } = fakePrisma(2);
    const result = await spend(prisma, 3);
    expect(result).toEqual({ ok: false, balance: { monthlyRemaining: 2, topup: 0, total: 2 } });
    expect(entries).toHaveLength(0);
  });

  it("draws on top-ups once the month is used up", async () => {
    const { prisma, entries } = fakePrisma(2);
    await grantPlatformCredits(
      prisma,
      { organizationId: ORG, credits: 10, source: "contract:1" },
      NOW,
    );
    const result = await spend(prisma, 5);
    expect(result).toMatchObject({ ok: true });
    expect(entries.at(-1)).toMatchObject({ kind: "spend", credits: -5, topupCredits: 3 });
    expect((await getPlatformCredits(prisma, ORG, NOW)).balance).toEqual({
      monthlyRemaining: 0,
      topup: 7,
      total: 7,
    });
  });

  it("gives the month back when a new month starts, but keeps top-ups", async () => {
    const { prisma } = fakePrisma(2);
    await grantPlatformCredits(
      prisma,
      { organizationId: ORG, credits: 10, source: "contract:1" },
      NOW,
    );
    await spend(prisma, 5);
    const nextMonth = new Date("2026-12-02T12:00:00.000Z");
    const state = await getPlatformCredits(prisma, ORG, nextMonth);
    expect(state.balance).toEqual({ monthlyRemaining: 2, topup: 7, total: 9 });
  });

  it("refunds a spend to where it came from, once", async () => {
    const { prisma, entries } = fakePrisma(2);
    await grantPlatformCredits(
      prisma,
      { organizationId: ORG, credits: 10, source: "contract:1" },
      NOW,
    );
    const result = await spend(prisma, 5);
    if (!result.ok || !result.entryId) throw new Error("spend failed");
    await refundPlatformCredits(prisma, result.entryId);
    await refundPlatformCredits(prisma, result.entryId);
    expect(entries.filter((entry) => entry.kind === "refund")).toHaveLength(1);
    expect((await getPlatformCredits(prisma, ORG, NOW)).balance).toEqual({
      monthlyRemaining: 2,
      topup: 10,
      total: 12,
    });
  });

  it("says when a source was already charged, and charges nothing again", async () => {
    const { prisma, entries } = fakePrisma();
    const input = { organizationId: ORG, credits: 1, action: "descoberta.add", source: "add:acme" };
    const first = await spendPlatformCredits(prisma, input, NOW);
    const again = await spendPlatformCredits(prisma, input, NOW);
    expect(first).not.toHaveProperty("reused");
    expect(again).toMatchObject({ ok: true, reused: true });
    expect(entries.filter((entry) => entry.kind === "spend")).toHaveLength(1);
  });

  it("charges again when a refunded source is asked for later", async () => {
    const { prisma, entries } = fakePrisma();
    const input = { organizationId: ORG, credits: 1, action: "descoberta.add", source: "add:acme" };
    const first = await spendPlatformCredits(prisma, input, NOW);
    if (!first.ok || !first.entryId) throw new Error("spend failed");
    await refundPlatformCredits(prisma, first.entryId);
    const again = await spendPlatformCredits(prisma, input, NOW);
    expect(again.ok && again.entryId).not.toBe(first.entryId);
    expect(entries.filter((entry) => entry.kind === "spend")).toHaveLength(2);
    expect((await getPlatformCredits(prisma, ORG, NOW)).balance.total).toBe(999);
  });

  it("refunds a spend into the month it was made, even when the refund comes after midnight", async () => {
    const { prisma, entries } = fakePrisma();
    // 23:59:59 on October 31 in Brasília is 02:59:59 UTC on November 1.
    const lastSecondOfOctober = new Date("2026-11-01T02:59:59.000Z");
    const result = await spend(prisma, 3, lastSecondOfOctober);
    if (!result.ok || !result.entryId) throw new Error("spend failed");
    await refundPlatformCredits(prisma, result.entryId);

    expect(entries.find((entry) => entry.kind === "refund")?.createdAt).toEqual(
      lastSecondOfOctober,
    );
    const november = new Date("2026-11-01T03:10:00.000Z");
    expect((await getPlatformCredits(prisma, ORG, november)).balance).toEqual({
      monthlyRemaining: 1000,
      topup: 0,
      total: 1000,
    });
    const october = new Date("2026-11-01T02:59:59.500Z");
    expect((await getPlatformCredits(prisma, ORG, october)).balance.total).toBe(1000);
  });

  it("charges a spend with the same source once, and hands back the first entry the second time", async () => {
    const { prisma, entries } = fakePrisma();
    const input = {
      organizationId: ORG,
      credits: 3,
      action: "enrich.person",
      source: "spend:run-1:abc",
    };
    const first = await spendPlatformCredits(prisma, input, NOW);
    const second = await spendPlatformCredits(prisma, input, NOW);
    if (!first.ok || !second.ok) throw new Error("spend failed");
    expect(second.entryId).toBe(first.entryId);
    expect(entries.filter((entry) => entry.kind === "spend")).toHaveLength(1);
    expect((await getPlatformCredits(prisma, ORG, NOW)).balance.total).toBe(997);
  });

  it("does not need the balance again to answer a repeated spend", async () => {
    const { prisma } = fakePrisma(3);
    const input = { organizationId: ORG, credits: 3, action: "enrich.person", source: "spend:k" };
    await spendPlatformCredits(prisma, input, NOW);
    // The balance is now zero; asking again with the same source is not a new charge to refuse.
    expect(await spendPlatformCredits(prisma, input, NOW)).toMatchObject({ ok: true });
  });

  it("reads many organizations' balances with two queries, not three per organization", async () => {
    const { prisma, calls } = fakePrisma();
    await spendPlatformCredits(prisma, { organizationId: "a", credits: 10, action: "x" }, NOW);
    await grantPlatformCredits(prisma, { organizationId: "b", credits: 7, source: "g1" }, NOW);
    calls.groupBy = 0;

    const all = await listPlatformCredits(prisma, ["a", "b", "c"], NOW);

    expect(calls.groupBy).toBe(2);
    expect(all.get("a")?.balance).toEqual({ monthlyRemaining: 990, topup: 0, total: 990 });
    expect(all.get("b")?.balance).toEqual({ monthlyRemaining: 1000, topup: 7, total: 1007 });
    expect(all.get("c")?.balance.total).toBe(1000);
  });

  it("uses an organization's own allowance in the list, and the default otherwise", async () => {
    const { prisma, accounts } = fakePrisma();
    accounts.set("a", 30);
    const all = await listPlatformCredits(prisma, ["a", "b"], NOW);
    expect(all.get("a")?.monthlyAllowance).toBe(30);
    expect(all.get("b")?.monthlyAllowance).toBe(1000);
  });

  it("records who topped up", async () => {
    const { prisma, entries } = fakePrisma();
    await grantPlatformCredits(
      prisma,
      { organizationId: ORG, credits: 5, source: "admin:1", userId: "admin-1" },
      NOW,
    );
    expect(entries[0]).toMatchObject({ kind: "grant", userId: "admin-1" });
  });

  it("journals every change of an organization's allowance, with who made it", async () => {
    const { prisma, entries } = fakePrisma();
    await setPlatformMonthlyAllowance(
      prisma,
      { organizationId: ORG, monthlyAllowance: 300, userId: "admin-1" },
      NOW,
    );
    await setPlatformMonthlyAllowance(
      prisma,
      { organizationId: ORG, monthlyAllowance: null, userId: "admin-2" },
      NOW,
    );
    expect(entries).toMatchObject([
      { kind: "allowance", credits: 300, action: "allowance.set", userId: "admin-1" },
      { kind: "allowance", credits: 0, action: "allowance.default", userId: "admin-2" },
    ]);
    // The journal line is a record, not money: the balance is the allowance alone.
    expect((await getPlatformCredits(prisma, ORG, NOW)).balance.total).toBe(1000);
  });

  it("records what a spend really cost on its own entry", async () => {
    const { prisma, entries } = fakePrisma();
    const result = await spend(prisma, 3);
    if (!result.ok || !result.entryId) throw new Error("spend failed");
    await recordPlatformCost(prisma, result.entryId, 4950n);
    expect(entries[0]!.costMicros).toBe(4950n);
  });

  it("applies a grant only once for the same source", async () => {
    const { prisma, entries } = fakePrisma();
    const grant = { organizationId: ORG, credits: 10, source: "contract:1" };
    await grantPlatformCredits(prisma, grant, NOW);
    await grantPlatformCredits(prisma, grant, NOW);
    expect(entries.filter((entry) => entry.kind === "grant")).toHaveLength(1);
  });

  it("does not spend credits set aside for unfinished work", async () => {
    const { prisma, held } = fakePrisma(10);
    held.value = 8;
    await expect(spend(prisma, 3)).resolves.toMatchObject({ ok: false });
    await expect(spend(prisma, 2)).resolves.toMatchObject({ ok: true });
  });

  it("never spends a negative or zero amount", async () => {
    const { prisma, entries } = fakePrisma();
    expect(await spend(prisma, 0)).toMatchObject({ ok: true, entryId: null });
    await expect(spend(prisma, -1)).rejects.toThrow();
    expect(entries).toHaveLength(0);
  });
});
