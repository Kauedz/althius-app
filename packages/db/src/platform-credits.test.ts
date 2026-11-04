import { describe, expect, it } from "vitest";
import {
  getPlatformCredits,
  grantPlatformCredits,
  refundPlatformCredits,
  spendPlatformCredits,
} from "./platform-credits.js";

type Entry = {
  id: string;
  organizationId: string;
  kind: string;
  credits: number;
  topupCredits: number;
  action: string | null;
  source: string | null;
  createdAt: Date;
};

/** The few Prisma calls the credit functions use, over a plain list. */
function fakePrisma(allowance: number | null = null) {
  const entries: Entry[] = [];
  const locked: string[] = [];
  const db = {
    platformCreditAccount: {
      upsert: async ({ create }: { create: { organizationId: string } }) => ({
        organizationId: create.organizationId,
        monthlyAllowance: allowance,
      }),
      findUnique: async () => ({ monthlyAllowance: allowance }),
    },
    platformCreditEntry: {
      groupBy: async ({
        where,
      }: {
        where: { organizationId: string; createdAt?: { gte: Date } };
      }) => {
        const rows = entries.filter(
          (entry) =>
            entry.organizationId === where.organizationId &&
            (!where.createdAt || entry.createdAt >= where.createdAt.gte),
        );
        const kinds = [...new Set(rows.map((row) => row.kind))];
        return kinds.map((kind) => ({
          kind,
          _sum: {
            credits: rows.filter((row) => row.kind === kind).reduce((n, row) => n + row.credits, 0),
            topupCredits: rows
              .filter((row) => row.kind === kind)
              .reduce((n, row) => n + row.topupCredits, 0),
          },
        }));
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
      findUnique: async ({ where }: { where: { id?: string; source?: string } }) =>
        entries.find((entry) =>
          where.id !== undefined ? entry.id === where.id : entry.source === where.source,
        ) ?? null,
    },
    $queryRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => {
      locked.push(String(values[0]));
      return [];
    },
  };
  const prisma = { ...db, $transaction: async (fn: (tx: typeof db) => unknown) => fn(db) };
  return { prisma: prisma as never, entries, locked };
}

const NOW = new Date("2026-11-21T12:00:00.000Z");
const ORG = "org-1";
const spend = (prisma: never, credits: number, now = NOW) =>
  spendPlatformCredits(prisma, { organizationId: ORG, credits, action: "enrich.person" }, now);

describe("platform credits", () => {
  it("starts every workspace with the monthly allowance", async () => {
    const { prisma } = fakePrisma();
    const state = await getPlatformCredits(prisma, ORG, NOW);
    expect(state.balance).toEqual({ monthlyRemaining: 100, topup: 0, total: 100 });
    expect(state.monthlyAllowance).toBe(100);
    expect(state.resetsAt.toISOString()).toBe("2026-12-01T03:00:00.000Z");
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
    expect((await getPlatformCredits(prisma, ORG, NOW)).balance.total).toBe(97);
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
      monthlyRemaining: 100,
      topup: 0,
      total: 100,
    });
    const october = new Date("2026-11-01T02:59:59.500Z");
    expect((await getPlatformCredits(prisma, ORG, october)).balance.total).toBe(100);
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
    expect((await getPlatformCredits(prisma, ORG, NOW)).balance.total).toBe(97);
  });

  it("does not need the balance again to answer a repeated spend", async () => {
    const { prisma } = fakePrisma(3);
    const input = { organizationId: ORG, credits: 3, action: "enrich.person", source: "spend:k" };
    await spendPlatformCredits(prisma, input, NOW);
    // The balance is now zero; asking again with the same source is not a new charge to refuse.
    expect(await spendPlatformCredits(prisma, input, NOW)).toMatchObject({ ok: true });
  });

  it("applies a grant only once for the same source", async () => {
    const { prisma, entries } = fakePrisma();
    const grant = { organizationId: ORG, credits: 10, source: "contract:1" };
    await grantPlatformCredits(prisma, grant, NOW);
    await grantPlatformCredits(prisma, grant, NOW);
    expect(entries.filter((entry) => entry.kind === "grant")).toHaveLength(1);
  });

  it("never spends a negative or zero amount", async () => {
    const { prisma, entries } = fakePrisma();
    expect(await spend(prisma, 0)).toMatchObject({ ok: true, entryId: null });
    await expect(spend(prisma, -1)).rejects.toThrow();
    expect(entries).toHaveLength(0);
  });
});
