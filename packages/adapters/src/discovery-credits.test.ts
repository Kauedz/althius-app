import { discoveryCredits } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  type DiscoveryCredits,
  reserveDiscoveryCredits,
  settleDiscoveryCredits,
} from "./discovery-credits.js";

/** A small ledger: holds and refunds by entry, so the balance after a search can be read off it. */
function ledger(balance: number) {
  const entries = new Map<string, number>();
  const bySource = new Map<string, string>();
  let next = 0;
  const credits: DiscoveryCredits = {
    organizationOf: vi.fn(async () => "org-1"),
    spend: vi.fn(async (input) => {
      const known = bySource.get(input.source);
      if (known) return { ok: true, entryId: known };
      if (input.credits > balance) return { ok: false };
      if (input.credits === 0) return { ok: true, entryId: null };
      balance -= input.credits;
      next += 1;
      entries.set(`e${next}`, input.credits);
      bySource.set(input.source, `e${next}`);
      return { ok: true, entryId: `e${next}` };
    }),
    refund: vi.fn(async (entryId: string) => {
      const held = entries.get(entryId);
      if (held === undefined) return;
      entries.delete(entryId);
      balance += held;
    }),
  };
  return { credits, balance: () => balance };
}

const ids = { spaceId: "space-1", userId: "user-1", runId: "run-1", source: "discovery:run-1" };

async function search(requested: number, delivered: number, start = 100) {
  const meter = ledger(start);
  const held = await reserveDiscoveryCredits(meter.credits, { ...ids, requested });
  if (!held.ok) throw new Error("the hold was refused");
  const settled = await settleDiscoveryCredits(meter.credits, held.reservation, delivered);
  return { settled, spent: start - meter.balance() };
}

describe("discovery credits are held for what was asked and settled by what was delivered", () => {
  it.each([5, 10, 20])("%s companies delivered cost %s credits, never a flat fee", async (n) => {
    const { settled, spent } = await search(n, n);
    expect(spent).toBe(discoveryCredits({ requested: n }).estimate);
    expect(settled).toEqual({ charged: spent, refunded: 0 });
  });

  it("charges 5 less than 10", async () => {
    const five = await search(5, 5);
    const ten = await search(10, 10);
    expect(five.spent).toBeLessThan(ten.spent);
  });

  it("charges only what was delivered when the search comes up short", async () => {
    const { settled, spent } = await search(10, 8);
    expect(spent).toBe(8);
    expect(settled).toEqual({ charged: 8, refunded: 2 });
  });

  it("gives everything back when nothing was delivered or the search failed", async () => {
    const { settled, spent } = await search(10, 0);
    expect(spent).toBe(0);
    expect(settled).toEqual({ charged: 0, refunded: 10 });
  });

  it("refuses the search up front when the workspace cannot pay for what it asked", async () => {
    const meter = ledger(4);
    const held = await reserveDiscoveryCredits(meter.credits, { ...ids, requested: 10 });
    expect(held).toEqual({ ok: false });
    expect(meter.balance()).toBe(4);
  });

  it("holds the same credits once when the same search is asked for twice", async () => {
    const meter = ledger(100);
    await reserveDiscoveryCredits(meter.credits, { ...ids, requested: 10 });
    await reserveDiscoveryCredits(meter.credits, { ...ids, requested: 10 });
    expect(meter.balance()).toBe(90);
  });

  it("keeps the delivered companies uncharged if the credits were spent in the meantime", async () => {
    const meter = ledger(10);
    const held = await reserveDiscoveryCredits(meter.credits, { ...ids, requested: 10 });
    if (!held.ok) throw new Error("the hold was refused");
    // Everything but 3 credits goes elsewhere between the hold and the settlement.
    await meter.credits.refund("e1");
    await meter.credits.spend({
      organizationId: "org-1",
      credits: 10,
      action: "other",
      spaceId: "space-1",
      source: "other:1",
    });
    const settled = await settleDiscoveryCredits(meter.credits, held.reservation, 8);
    expect(settled).toEqual({ charged: 0, refunded: 10 });
    expect(meter.balance()).toBeGreaterThanOrEqual(0);
  });

  it("holds nothing for a free search", async () => {
    const meter = ledger(100);
    const held = await reserveDiscoveryCredits(meter.credits, { ...ids, requested: 0 });
    if (!held.ok) throw new Error("the hold was refused");
    expect(held.reservation.entryId).toBeNull();
    expect(await settleDiscoveryCredits(meter.credits, held.reservation, 0)).toEqual({
      charged: 0,
      refunded: 0,
    });
  });
});
