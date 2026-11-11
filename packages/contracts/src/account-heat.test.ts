import { describe, expect, it } from "vitest";
import { accountHeat, isRegistrySignal } from "./account-heat.js";

describe("isRegistrySignal", () => {
  it("identifies registry and CNPJ consultation signals", () => {
    expect(isRegistrySignal({ typeId: "registry" })).toBe(true);
    expect(isRegistrySignal({ typeId: "cadastro" })).toBe(true);
    expect(isRegistrySignal({ source: "registry" })).toBe(true);
    expect(isRegistrySignal({ source: "receita" })).toBe(true);
    expect(isRegistrySignal({ phrase: "CNPJ: 11.222.333/0001-81" })).toBe(true);
    expect(isRegistrySignal({ phrase: "cnpj 11222333000181" })).toBe(true);
  });

  it("does not classify real buying signals as registry signals", () => {
    expect(isRegistrySignal({ typeId: "hiring", phrase: "Hiring 5 sales reps" })).toBe(false);
    expect(isRegistrySignal({ source: "news", phrase: "Raised series A" })).toBe(false);
    expect(isRegistrySignal({ phrase: "Nova expansão na região sul" })).toBe(false);
  });
});

describe("accountHeat", () => {
  it("ignores registry and CNPJ signals when calculating heat", () => {
    const firedAt = new Date().toISOString();
    const result = accountHeat({
      fit: "fit",
      signals: [
        { typeId: "registry", phrase: "CNPJ: 11.222.333/0001-81", firedAt },
        { source: "registry", phrase: "Consulta Receita Federal", firedAt },
      ],
    });
    // With 0 hot buying signals and fit = fit, score is 1 (only fit holds)
    expect(result?.score).toBe(1);
    expect(result?.met).toEqual([{ reason: "fit" }]);
    expect(result?.missing).toContainEqual({ reason: "recent_signals" });
  });

  it("counts valid buying signals while excluding registry signals", () => {
    const firedAt = new Date().toISOString();
    const result = accountHeat({
      fit: "fit",
      signals: [
        { typeId: "hiring", phrase: "Hiring engineers", firedAt },
        { typeId: "registry", phrase: "CNPJ: 11.222.333/0001-81", firedAt },
      ],
    });
    // 1 buying signal + fit = score 2
    expect(result?.score).toBe(2);
    expect(result?.met).toContainEqual({ reason: "recent_signals", count: 1 });
    expect(result?.met).toContainEqual({ reason: "fit" });
  });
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
