import { describe, expect, it } from "vitest";
import {
  countCadenceRules,
  DEFAULT_CADENCE_RULES_EN,
  DEFAULT_CADENCE_RULES_PT,
  parseCadenceRules,
  writeCadenceRules,
} from "./cadence-rules.js";
import { findSpaceKnowledgeDef, getSpaceKnowledgeSeed } from "./space-knowledge.js";

describe("cadence rules", () => {
  it("round-trips the rules through the document the bots read", () => {
    for (const [rules, locale] of [
      [DEFAULT_CADENCE_RULES_PT, "pt"],
      [DEFAULT_CADENCE_RULES_EN, "en"],
    ] as const) {
      const document = writeCadenceRules(rules, locale);
      expect(parseCadenceRules(document)).toEqual(rules);
    }
  });

  it("says in the document that its rules beat the writer's default style", () => {
    expect(writeCadenceRules(DEFAULT_CADENCE_RULES_PT, "pt")).toContain(
      "uma regra daqui vence o jeito padrão do escritor",
    );
    expect(writeCadenceRules(DEFAULT_CADENCE_RULES_EN, "en")).toContain(
      "a rule here beats the writer's default style",
    );
  });

  it("reads bullets before any heading as writing and keeps the flow group apart", () => {
    const parsed = parseCadenceRules(
      "- Sem travessão\n\n## Fluxo\n* Nunca no mesmo dia\n\nTexto solto",
    );
    expect(parsed).toEqual({ writing: ["Sem travessão"], flow: ["Nunca no mesmo dia"] });
    expect(countCadenceRules(parsed)).toBe(2);
    expect(parseCadenceRules("")).toEqual({ writing: [], flow: [] });
  });

  it("is a vault knowledge document, seeded with the starter rules", () => {
    const def = findSpaceKnowledgeDef("vault/cadence-rules.md");
    expect(def?.id).toBe("cadence");
    const seed = getSpaceKnowledgeSeed(def!, "pt-BR");
    expect(parseCadenceRules(seed).writing).toContain("Sem travessão");
    expect(parseCadenceRules(seed).flow).toContain("Nunca duas mensagens no mesmo dia");
  });
});
