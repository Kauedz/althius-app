import { describe, expect, it } from "vitest";
import { accountHeat } from "./account-heat.js";

describe("accountHeat", () => {
  it("is 3 with several recent signals and a confirmed fit, and says why", () => {
    expect(accountHeat({ fit: "fit", hotSignals: 3 })).toEqual({
      score: 3,
      capped: false,
      met: [{ reason: "recent_signals", count: 3 }, { reason: "many_signals" }, { reason: "fit" }],
      missing: [],
    });
  });

  it("is 2 when two of the three hold, and names the one that does not", () => {
    expect(accountHeat({ fit: "fit", hotSignals: 1 })).toEqual({
      score: 2,
      capped: false,
      met: [{ reason: "recent_signals", count: 1 }, { reason: "fit" }],
      missing: [{ reason: "many_signals" }],
    });
    expect(accountHeat({ fit: null, hotSignals: 4 })?.score).toBe(2);
  });

  it("is 1 with one reason or none", () => {
    expect(accountHeat({ fit: "fit", hotSignals: 0 })?.score).toBe(1);
    expect(accountHeat({ fit: null, hotSignals: 1 })?.score).toBe(1);
  });

  it("is 1 for an account outside the profile, whatever its signals", () => {
    const heat = accountHeat({ fit: "not_fit", hotSignals: 5 });
    expect(heat?.score).toBe(1);
    expect(heat?.capped).toBe(true);
    expect(heat?.missing).toContainEqual({ reason: "fit" });
    expect(heat?.met.find((item) => item.reason === "fit")).toBeUndefined();
  });

  it("says the score is capped only for an account outside the profile", () => {
    expect(accountHeat({ fit: "not_fit", hotSignals: 0 })?.capped).toBe(true);
    expect(accountHeat({ fit: "fit", hotSignals: 5 })?.capped).toBe(false);
    expect(accountHeat({ fit: null, hotSignals: 2 })?.capped).toBe(false);
  });

  it("has no heat to show for an account with no signals and no verdict yet", () => {
    expect(accountHeat({ fit: null, hotSignals: 0 })).toBeNull();
  });
});
