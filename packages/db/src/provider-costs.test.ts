import { describe, expect, it, vi } from "vitest";
import { providerCostSums, recordProviderCost } from "./provider-costs.js";

describe("recordProviderCost", () => {
  it("records a cost once per source", async () => {
    const upsert = vi.fn(async () => ({}));
    await recordProviderCost({ platformProviderCost: { upsert } } as never, {
      organizationId: "org_1",
      provider: "apify",
      costMicros: 1234.4,
      source: "cost:run-1",
    });
    expect(upsert).toHaveBeenCalledWith({
      where: { source: "cost:run-1" },
      create: {
        organizationId: "org_1",
        provider: "apify",
        costMicros: 1234n,
        source: "cost:run-1",
      },
      update: {},
    });
  });

  it("writes nothing for a call that cost nothing", async () => {
    const upsert = vi.fn();
    await recordProviderCost({ platformProviderCost: { upsert } } as never, {
      organizationId: "org_1",
      provider: "treg",
      costMicros: 0,
      source: "cost:free",
    });
    expect(upsert).not.toHaveBeenCalled();
  });
});

describe("providerCostSums", () => {
  it("sums each known service over the credit month of the date given", async () => {
    const groupBy = vi.fn(async () => [
      { provider: "treg", _sum: { costMicros: 2_000_000n } },
      { provider: "apify", _sum: { costMicros: 500n } },
      { provider: "someone-else", _sum: { costMicros: 9n } },
    ]);
    const sums = await providerCostSums(
      { platformProviderCost: { groupBy } } as never,
      "org_1",
      new Date("2026-11-10T15:00:00Z"),
    );
    expect(sums).toEqual({ treg: 2_000_000, apify: 500 });
    const where = (groupBy.mock.calls[0] as unknown as [{ where: Record<string, unknown> }])[0]
      .where;
    expect(where.organizationId).toBe("org_1");
    const range = where.createdAt as { gte: Date; lt: Date };
    expect(range.gte.toISOString()).toBe("2026-11-01T03:00:00.000Z");
    expect(range.lt.toISOString()).toBe("2026-12-01T03:00:00.000Z");
  });

  it("is empty for a month with no cost", async () => {
    const groupBy = vi.fn(async () => []);
    expect(
      await providerCostSums({ platformProviderCost: { groupBy } } as never, "org_1", new Date()),
    ).toEqual({});
  });
});
