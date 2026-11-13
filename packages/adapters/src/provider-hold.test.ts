import { describe, expect, it, vi } from "vitest";
import { CEILING_MESSAGE, EnrichmentCallError } from "./enrichment.js";
import { type HoldProviderCost, holdFor, underCeiling } from "./provider-hold.js";

function ledger(room: number) {
  const settled: number[] = [];
  let left = room;
  const hold: HoldProviderCost = vi.fn(async ({ estimateMicros }) => {
    if (estimateMicros > left) return null;
    left -= estimateMicros;
    return { settle: async (micros: number) => void settled.push(micros) };
  });
  return { hold, settled };
}

describe("underCeiling", () => {
  it("makes the call and ends the hold with what the call really cost", async () => {
    const { hold, settled } = ledger(1_000);
    const onCost = vi.fn();
    const answer = await underCeiling(
      hold,
      "org",
      "treg",
      500,
      async (cost) => {
        cost(120);
        cost(30);
        return "found";
      },
      onCost,
    );
    expect(answer).toBe("found");
    expect(settled).toEqual([150]);
    expect(onCost).toHaveBeenCalledTimes(2);
  });

  it("does not make the call when the ceiling has no room, and says the limit without naming a service", async () => {
    const { hold } = ledger(100);
    const call = vi.fn(async () => "never");
    const failure = await underCeiling(hold, "org", "apify", 500, call).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(EnrichmentCallError);
    expect((failure as EnrichmentCallError).kind).toBe("limit_reached");
    expect((failure as EnrichmentCallError).message).toBe(CEILING_MESSAGE);
    expect(CEILING_MESSAGE).not.toMatch(/kipflow|apify|treg/i);
    expect(call).not.toHaveBeenCalled();
  });

  it("still writes down what a call that failed had already cost", async () => {
    const { hold, settled } = ledger(1_000);
    await expect(
      underCeiling(hold, "org", "kipflow", 500, async (cost) => {
        cost(70);
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(settled).toEqual([70]);
  });

  it("gives the room back for a call that cost nothing", async () => {
    const { hold, settled } = ledger(1_000);
    await underCeiling(hold, "org", "treg", 500, async () => null);
    expect(settled).toEqual([0]);
  });

  it("keeps the call's own answer when the cost cannot be written", async () => {
    const hold: HoldProviderCost = async () => ({
      settle: async () => {
        throw new Error("database down");
      },
    });
    expect(await underCeiling(hold, "org", "treg", 500, async () => "ok")).toBe("ok");
  });

  it("runs the call with no limit when no ceiling is kept or no workspace is known", async () => {
    const { hold } = ledger(0);
    expect(await underCeiling(undefined, "org", "treg", 500, async () => 1)).toBe(1);
    expect(await underCeiling(hold, undefined, "treg", 500, async () => 2)).toBe(2);
    expect(hold).not.toHaveBeenCalled();
  });

  it("lets only the calls that fit through when several ask at once", async () => {
    const { hold, settled } = ledger(1_000);
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        underCeiling(hold, "org", "treg", 400, async (cost) => {
          cost(400);
          return true;
        }),
      ),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(2);
    expect(settled).toEqual([400, 400]);
  });
});

describe("holdFor", () => {
  it("is nothing without a ceiling, null when refused, and a hold when there is room", async () => {
    expect(await holdFor(undefined, "org", "treg")).toBeUndefined();
    expect(await holdFor(ledger(0).hold, "org", "treg")).toBeNull();
    expect(await holdFor(ledger(10_000_000).hold, "org", "treg")).not.toBeNull();
  });
});
