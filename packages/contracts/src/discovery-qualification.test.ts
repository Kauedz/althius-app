import { describe, expect, it } from "vitest";
import {
  applyDiscoveryDefaults,
  DEFAULT_MIN_MAPS_REVIEWS,
  EMPRESA_NOVA_MAX_DAYS,
  evaluateDiscoveryCondition,
  isoDateDaysAgo,
  planDiscoverySearch,
  type RequirementResult,
  SIGNAL_IDS,
} from "./discovery-qualification.js";

const cad: RequirementResult = { id: "cnae", group: "cadastrais", state: "confirmado" };
const place: RequirementResult = { id: "cidade", group: "cadastrais", state: "confirmado" };
const hiring: RequirementResult = { id: "vaga", group: "sinais", state: "confirmado" };

describe("planDiscoverySearch", () => {
  it("is case A when CNAE, place and a hiring signal are set", () => {
    const plan = planDiscoverySearch({
      cnaes: ["8630503"],
      state: "SP",
      city: "Campinas",
      signal: SIGNAL_IDS.hiring,
    });
    expect(plan.case).toBe("A");
  });

  it("is case B without CNAE, with place and a signal, and prefers the registry for hiring", () => {
    const plan = planDiscoverySearch({
      state: "SP",
      cities: ["Campinas"],
      signal: SIGNAL_IDS.hiring,
    });
    expect(plan.case).toBe("B");
    expect(plan.strategy).toBe("registry_first");
  });

  it("is case B with web_first for a signal that starts more naturally on the web", () => {
    const plan = planDiscoverySearch({
      state: "SP",
      city: "Campinas",
      signal: SIGNAL_IDS.publicContract,
    });
    expect(plan.case).toBe("B");
    expect(plan.strategy).toBe("web_first");
  });

  it("is case C for cadastral filters alone", () => {
    const plan = planDiscoverySearch({
      state: "SP",
      city: "Campinas",
      openedFrom: "2026-11-23",
      capitalMin: 100000,
    });
    expect(plan.case).toBe("C");
  });

  it("is case D for signals alone, and missing CNAE is not an error", () => {
    const plan = planDiscoverySearch({ signal: SIGNAL_IDS.hiring });
    expect(plan.case).toBe("D");
    expect(plan.reason.toLowerCase()).toContain("cnae");
  });
});

describe("evaluateDiscoveryCondition", () => {
  it("qualifies when every selected requirement is confirmado", () => {
    expect(evaluateDiscoveryCondition({ requirements: [cad, place, hiring] })).toBe("qualified");
  });

  it("rejects when any requirement is reprovado", () => {
    expect(
      evaluateDiscoveryCondition({
        requirements: [cad, { ...place, state: "reprovado" }, hiring],
      }),
    ).toBe("rejected");
  });

  it("sends leftovers that are only não verificado to review", () => {
    expect(
      evaluateDiscoveryCondition({
        requirements: [cad, place, { ...hiring, state: "nao_verificado" }],
      }),
    ).toBe("review");
  });

  it("qualifies on any one confirmed signal by default, even if another signal was not found", () => {
    expect(
      evaluateDiscoveryCondition({
        requirements: [
          cad,
          hiring,
          { id: "ads", group: "sinais", state: "nao_verificado", reason: "nao_encontrei" },
        ],
      }),
    ).toBe("qualified");
  });

  it("keeps the company in review when allSignalsRequired and one signal was not found", () => {
    expect(
      evaluateDiscoveryCondition({
        allSignalsRequired: true,
        requirements: [cad, hiring, { id: "ads", group: "sinais", state: "nao_verificado" }],
      }),
    ).toBe("review");
  });

  it("lets exclusions win", () => {
    expect(evaluateDiscoveryCondition({ requirements: [cad, hiring], excluded: true })).toBe(
      "skipped",
    );
  });
});

describe("applyDiscoveryDefaults", () => {
  it("fills 10 Maps reviews when a rating is set and no floor was given", () => {
    const next = applyDiscoveryDefaults({ minRating: 4 });
    expect(next.minReviews).toBe(DEFAULT_MIN_MAPS_REVIEWS);
  });

  it("does not invent a review floor without a rating filter", () => {
    expect(applyDiscoveryDefaults({ state: "SP" }).minReviews).toBeUndefined();
  });

  it("sets empresa nova to the last 30 days when that signal is on and no dates were given", () => {
    const today = new Date("2026-11-25T15:00:00Z");
    const next = applyDiscoveryDefaults({ signal: SIGNAL_IDS.newCompany }, today);
    expect(EMPRESA_NOVA_MAX_DAYS).toBe(30);
    expect(next.openedFrom).toBe(isoDateDaysAgo(today, EMPRESA_NOVA_MAX_DAYS));
    expect(next.openedFrom).toBe("2026-10-26");
  });
});
