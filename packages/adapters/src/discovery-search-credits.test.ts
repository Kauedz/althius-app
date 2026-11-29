import { describe, expect, it, vi } from "vitest";
import type { DiscoveryProvider } from "./discovery-provider.js";
import { discoverySearch } from "./discovery-search-tool.js";

/** A workspace with no companies yet; every company found is new. */
function database() {
  return {
    targetAccount: { findFirst: vi.fn(async () => null) },
    discoveryExclusion: { findFirst: vi.fn(async () => null) },
    discoveryCandidate: {
      findFirst: vi.fn(async () => null),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: `cand-${Math.random()}`,
        status: "new",
        location: null,
        accountId: null,
        legalIdentifier: null,
        createdByBotId: null,
        createdByUserId: null,
        createdAt: new Date(),
        ...data,
      })),
    },
    targetAccountSignal: { create: vi.fn(async () => ({})) },
    discoveryRound: { findUnique: vi.fn(async () => null) },
  } as never;
}

const companies = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    name: `Empresa ${i + 1}`,
    domain: `empresa${i + 1}.example`,
  }));

const finds = (count: number): DiscoveryProvider => ({
  search: vi.fn(async () => companies(count)),
});

function meter(balance = 100) {
  let left = balance;
  const held = new Map<string, number>();
  return {
    left: () => left,
    credits: {
      organizationOf: vi.fn(async () => "org-1"),
      spend: vi.fn(async (input: { credits: number; source: string }) => {
        if (input.credits > left) return { ok: false };
        left -= input.credits;
        held.set(input.source, input.credits);
        return { ok: true, entryId: input.source };
      }),
      refund: vi.fn(async (entryId: string) => {
        left += held.get(entryId) ?? 0;
        held.delete(entryId);
      }),
    },
  };
}

const spentFor = async (exactCount: number, found: number) => {
  const m = meter();
  const result = await discoverySearch(
    { prisma: database(), provider: finds(found), credits: m.credits },
    { spaceId: "space-1", exactCount },
  );
  return { result, spent: 100 - m.left() };
};

describe("the credits of a search in the chat follow the companies delivered", () => {
  it("costs less for 5 companies than for 10", async () => {
    const five = await spentFor(5, 5);
    const ten = await spentFor(10, 10);
    expect(five.spent).toBe(5);
    expect(ten.spent).toBe(10);
    expect(five.spent).toBeLessThan(ten.spent);
  });

  it("charges the 8 delivered of 10 asked and tells the bot what was given back", async () => {
    const { result, spent } = await spentFor(10, 8);
    expect(result.found).toBe(8);
    expect(spent).toBe(8);
    expect(result.credits).toEqual({ charged: 8, refunded: 2 });
    expect(result.explanation).toContain("Only new companies are charged");
  });

  it("holds a retried search's credits under the same key, so the ledger keeps one hold", async () => {
    const m = meter();
    const ask = () =>
      discoverySearch(
        { prisma: database(), provider: finds(10), credits: m.credits },
        { spaceId: "space-1", exactCount: 10, idempotencyKey: "run-1:call-1" },
      );
    await ask();
    await ask();
    const sources = m.credits.spend.mock.calls.map(([input]) => input.source);
    expect(sources).toEqual([
      "discovery_search:space-1:run-1:call-1",
      "discovery_search:space-1:run-1:call-1",
    ]);
  });

  it("gives everything back when nothing is found", async () => {
    const { result, spent } = await spentFor(10, 0);
    expect(spent).toBe(0);
    expect(result.credits).toEqual({ charged: 0, refunded: 10 });
  });

  it("gives everything back when the search breaks in the middle", async () => {
    const m = meter();
    const broken: DiscoveryProvider = {
      search: vi.fn(async () => {
        throw new Error("the source is down");
      }),
    };
    await expect(
      discoverySearch(
        { prisma: database(), providers: [broken], provider: undefined, credits: m.credits },
        { spaceId: "space-1", exactCount: 10 },
      ),
    ).rejects.toThrow("the source is down");
    expect(m.left()).toBe(100);
  });

  it("does not search when the workspace cannot pay for the companies asked for", async () => {
    const m = meter(4);
    const provider = finds(10);
    const result = await discoverySearch(
      { prisma: database(), provider, credits: m.credits },
      { spaceId: "space-1", exactCount: 10 },
    );
    expect(result).toMatchObject({ ok: false, error: "Not enough credits to run search." });
    expect(provider.search).not.toHaveBeenCalled();
    expect(m.left()).toBe(4);
  });

  it("does not charge a company the workspace already had", async () => {
    const m = meter();
    const db = database() as unknown as {
      discoveryCandidate: { findFirst: (...args: unknown[]) => unknown };
    };
    // Two of the three companies are already candidates of this workspace. A candidate that is only waiting is found
    // by the "already there" lookup; the "dismissed" lookup (asked first) finds nothing.
    let known = 0;
    db.discoveryCandidate.findFirst = vi.fn(async (args: unknown) => {
      if ((args as { where?: { status?: string } }).where?.status === "dismissed") return null;
      return ++known <= 2 ? { id: "known", createdAt: new Date(), status: "new" } : null;
    });
    const result = await discoverySearch(
      { prisma: db as never, provider: finds(3), credits: m.credits },
      { spaceId: "space-1", exactCount: 3 },
    );
    expect(result.found).toBe(3);
    expect(result.credits).toEqual({ charged: 1, refunded: 2 });
    expect(100 - m.left()).toBe(1);
  });
});
