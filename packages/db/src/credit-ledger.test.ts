import { describe, expect, it, vi } from "vitest";
import {
  CreditLedgerCursorError,
  creditLedgerDescription,
  creditLedgerKind,
  listCreditLedger,
} from "./credit-ledger.js";

type LedgerRow = {
  id: string;
  createdAt: Date;
  botId: string | null;
  runId: string | null;
  kind: string;
  action: string | null;
  credits: number;
};

type Named = { id: string; name: string };

function row(id: string, overrides: Partial<LedgerRow> = {}): LedgerRow {
  return {
    id,
    createdAt: new Date("2026-11-19T12:00:00.000Z"),
    botId: null,
    runId: null,
    kind: "grant",
    action: null,
    credits: 10,
    ...overrides,
  };
}

function fakeDb(rows: LedgerRow[], bots: Named[] = [], deletions: Named[] = []) {
  const entries = vi.fn(async (_args: Record<string, unknown>) => rows);
  const liveBots = vi.fn(async (_args: Record<string, unknown>) => bots);
  const deletedBots = vi.fn(async (_args: Record<string, unknown>) => deletions);
  const db = {
    platformCreditEntry: { findMany: entries },
    bot: { findMany: liveBots },
    botDeletion: { findMany: deletedBots },
  } as unknown as Parameters<typeof listCreditLedger>[0];
  return { db, entries, liveBots, deletedBots };
}

describe("listCreditLedger", () => {
  it("reads newest first from the space and its wallet-wide entries", async () => {
    const { db, entries } = fakeDb([]);
    await listCreditLedger(db, { organizationId: "org-1", spaceId: "space-1" });
    expect(entries).toHaveBeenCalledTimes(1);
    expect(entries.mock.calls[0]?.[0]).toMatchObject({
      where: {
        organizationId: "org-1",
        OR: [{ spaceId: "space-1" }, { spaceId: null }],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
  });

  it("clamps the page size to 1..100 and asks for one extra row", async () => {
    const cases: Array<[number, number]> = [
      [-10, 2],
      [0, 2],
      [1, 2],
      [25, 26],
      [100, 101],
      [500, 101],
    ];
    for (const [limit, take] of cases) {
      const { db, entries } = fakeDb([]);
      await listCreditLedger(db, { organizationId: "org", spaceId: "space", limit });
      expect(entries.mock.calls[0]?.[0]).toMatchObject({ take });
    }
    const fallback = fakeDb([]);
    await listCreditLedger(fallback.db, { organizationId: "org", spaceId: "space" });
    expect(fallback.entries.mock.calls[0]?.[0]).toMatchObject({ take: 26 });
  });

  it("offers a next cursor only when another row exists, and it round-trips", async () => {
    const { db, entries } = fakeDb([row("a"), row("b"), row("c")]);
    const first = await listCreditLedger(db, {
      organizationId: "org",
      spaceId: "space",
      limit: 2,
    });
    expect(first.items.map((item) => item.id)).toEqual(["a", "b"]);
    expect(typeof first.nextCursor).toBe("string");

    await listCreditLedger(db, {
      organizationId: "org",
      spaceId: "space",
      limit: 2,
      cursor: first.nextCursor ?? undefined,
    });
    expect(entries.mock.calls[1]?.[0]).toMatchObject({ cursor: { id: "b" }, skip: 1 });
  });

  it("has no next cursor when the page holds every remaining row", async () => {
    const { db } = fakeDb([row("a"), row("b")]);
    const page = await listCreditLedger(db, {
      organizationId: "org",
      spaceId: "space",
      limit: 2,
    });
    expect(page.items.map((item) => item.id)).toEqual(["a", "b"]);
    expect(page.nextCursor).toBeNull();
  });

  it("rejects a cursor it did not issue", async () => {
    const { db, entries } = fakeDb([]);
    for (const cursor of ["nonsense", "v1.not-base64-json!"]) {
      await expect(
        listCreditLedger(db, { organizationId: "org", spaceId: "space", cursor }),
      ).rejects.toBeInstanceOf(CreditLedgerCursorError);
    }
    expect(entries).not.toHaveBeenCalled();
  });

  it("resolves bot names from live bots and from deletions", async () => {
    const { db, liveBots, deletedBots } = fakeDb(
      [row("e1", { botId: "live" }), row("e2", { botId: "gone" }), row("e3", { botId: "unknown" })],
      [{ id: "live", name: "Scout" }],
      [{ id: "gone", name: "Retired Scout" }],
    );
    const page = await listCreditLedger(db, { organizationId: "org", spaceId: "space" });
    expect(page.items.map((item) => item.botName)).toEqual(["Scout", "Retired Scout", undefined]);
    expect(liveBots).toHaveBeenCalledWith({
      where: { id: { in: ["live", "gone", "unknown"] } },
      select: { id: true, name: true },
    });
    expect(deletedBots).toHaveBeenCalledWith({
      where: { id: { in: ["live", "gone", "unknown"] }, spaceId: "space" },
      select: { id: true, name: true },
    });
  });

  it("maps spend actions to familiar kinds and keeps the journal's own kinds", () => {
    expect(creditLedgerKind("spend", "enrich.person")).toBe("enrichment");
    expect(creditLedgerKind("spend", "enrich.company")).toBe("enrichment");
    expect(creditLedgerKind("spend", "signal.probe")).toBe("signal");
    expect(creditLedgerKind("spend", "discovery.search")).toBe("discovery");
    expect(creditLedgerKind("spend", null)).toBe("spend");
    expect(creditLedgerKind("spend", "unrelated")).toBe("spend");
    expect(creditLedgerKind("grant", null)).toBe("grant");
    expect(creditLedgerKind("refund", null)).toBe("refund");
    expect(creditLedgerKind("allowance.set", null)).toBe("allowance.set");
  });

  it("uses the action as the description, except for grants and refunds", () => {
    expect(creditLedgerDescription("spend", "enrich.email")).toBe("enrich.email");
    expect(creditLedgerDescription("spend", null)).toBe("spend");
    expect(creditLedgerDescription("grant", null)).toBe("grant");
    expect(creditLedgerDescription("refund", null)).toBe("refund");
  });

  it("returns mapped kinds, descriptions and signed credits on the page", async () => {
    const { db } = fakeDb([
      row("e1", { kind: "spend", action: "enrich.company", credits: -3 }),
      row("e2", { kind: "grant", action: null, credits: 50 }),
      row("e3", { kind: "spend", action: "signal.source", credits: -1 }),
      row("e4", { kind: "spend", action: "discovery.search", credits: -2 }),
    ]);
    const page = await listCreditLedger(db, { organizationId: "org", spaceId: "space" });
    expect(
      page.items.map(({ kind, description, credits }) => ({ kind, description, credits })),
    ).toEqual([
      { kind: "enrichment", description: "enrich.company", credits: -3 },
      { kind: "grant", description: "grant", credits: 50 },
      { kind: "signal", description: "signal.source", credits: -1 },
      { kind: "discovery", description: "discovery.search", credits: -2 },
    ]);
  });
});
