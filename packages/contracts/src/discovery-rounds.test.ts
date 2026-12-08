import { describe, expect, it } from "vitest";
import {
  CreateRoundInput,
  DiscoveryCriteriaSchema,
  nextRunAfter,
  ROUND_MAX_RESULTS,
} from "./discovery-rounds.js";

describe("nextRunAfter", () => {
  const at = new Date("2026-11-06T12:00:00.000Z");

  it("is a day later for a daily round and twelve hours later for a twice-daily one", () => {
    expect(nextRunAfter("daily", at)?.toISOString()).toBe("2026-11-07T12:00:00.000Z");
    expect(nextRunAfter("twice_daily", at)?.toISOString()).toBe("2026-11-07T00:00:00.000Z");
  });

  it("is nothing for a manual round, which runs only when asked", () => {
    expect(nextRunAfter("manual", at)).toBeNull();
  });
});

describe("what a round looks for", () => {
  it("needs a description, an industry or a technology", () => {
    expect(DiscoveryCriteriaSchema.safeParse({ state: "SP" }).success).toBe(false);
    expect(DiscoveryCriteriaSchema.safeParse({ query: "transportadoras" }).success).toBe(true);
    expect(DiscoveryCriteriaSchema.safeParse({ industry: "Logística" }).success).toBe(true);
    expect(DiscoveryCriteriaSchema.safeParse({ technology: "SAP" }).success).toBe(true);
  });

  it("is in Brazil unless said otherwise, with the state as upper-case letters", () => {
    expect(DiscoveryCriteriaSchema.parse({ query: "x", state: "pe" })).toMatchObject({
      country: "BR",
      state: "PE",
    });
    expect(DiscoveryCriteriaSchema.parse({ query: "x", country: "pt" }).country).toBe("PT");
  });
});

describe("creating a round", () => {
  it("starts off and manual, so nothing is spent until a person turns it on", () => {
    const round = CreateRoundInput.parse({ name: "Logística PE", criteria: { query: "x" } });
    expect(round).toMatchObject({ enabled: false, frequency: "manual", maxResults: 10 });
  });

  it("keeps the number of companies within the cap", () => {
    expect(
      CreateRoundInput.safeParse({
        name: "x",
        criteria: { query: "x" },
        maxResults: ROUND_MAX_RESULTS + 1,
      }).success,
    ).toBe(false);
  });
});

describe("CNAE codes", () => {
  it("normalizes a formatted CNAE such as 6920-6/01 to digits", () => {
    expect(
      DiscoveryCriteriaSchema.parse({ query: "contabilidade", cnaes: ["6920-6/01"] }).cnaes,
    ).toEqual(["6920601"]);
    expect(
      DiscoveryCriteriaSchema.parse({ query: "contabilidade", cnaes: [" 4120 ", "47.1-3/01"] })
        .cnaes,
    ).toEqual(["4120", "471301"]);
    expect(DiscoveryCriteriaSchema.safeParse({ query: "x", cnaes: ["abc"] }).success).toBe(false);
  });
});
