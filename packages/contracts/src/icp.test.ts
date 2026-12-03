import { describe, expect, it } from "vitest";
import { DEFAULT_CADENCE_RULES_PT, parseCadenceRules, writeCadenceRules } from "./cadence-rules.js";
import {
  CadencePolicyInputSchema,
  cadenceRulesToPolicy,
  grifoToIcpDraft,
  IcpFirmographicsSchema,
  IcpPersonaInputSchema,
  mapGrifoPersonaRole,
  SIGNAL_DEFINITION_KINDS,
  safeToDiscoveryCriteria,
  toDiscoveryCriteria,
  UpsertIcpInputSchema,
  UpsertSignalDefinitionInputSchema,
} from "./icp.js";
import { emptyIcpGrifo, parseIcpGrifo, writeIcpGrifo } from "./icp-grifo.js";

describe("ICP contracts and Zod validation", () => {
  it("allows incomplete draft firmographics while rejecting malformed fields", () => {
    expect(IcpFirmographicsSchema.parse({})).toEqual({ country: "BR" });
    expect(IcpFirmographicsSchema.parse({ state: "sp" })).toEqual({
      state: "SP",
      country: "BR",
    });

    expect(() => IcpFirmographicsSchema.parse({ state: "SAO" })).toThrow();
    expect(() => IcpFirmographicsSchema.parse({ employeesMin: -1 })).toThrow();
    expect(() => IcpFirmographicsSchema.parse({ employeesMin: 200, employeesMax: 50 })).toThrow();
    expect(() =>
      IcpFirmographicsSchema.parse({ capitalMin: 500_000, capitalMax: 100_000 }),
    ).toThrow();
    expect(() => IcpFirmographicsSchema.parse({ cnaes: ["abc"] })).toThrow();
  });

  it("converts complete firmographics to DiscoveryCriteria and rejects incomplete/incompatible ones", () => {
    const valid = IcpFirmographicsSchema.parse({
      industry: "Logística",
      state: "SP",
      employeesMin: 50,
      employeesMax: 500,
      cnaes: ["4930-2/02"],
    });
    const criteria = toDiscoveryCriteria(valid);
    expect(criteria.industry).toBe("Logística");
    expect(criteria.state).toBe("SP");
    expect(criteria.cnaes).toEqual(["4930202"]);
    expect(criteria.country).toBe("BR");

    // Incomplete draft cannot convert for activation.
    expect(safeToDiscoveryCriteria({ state: "SP", country: "BR" }).success).toBe(false);
    expect(() => toDiscoveryCriteria({ state: "SP", country: "BR" })).toThrow();

    // Contradictory Porte/Simples combination fails DiscoveryCriteria conversion.
    expect(
      safeToDiscoveryCriteria({
        industry: "Varejo",
        sizes: ["demais"],
        simples: true,
        country: "BR",
      }).success,
    ).toBe(false);
  });

  it("validates personas (roles, limits, and required fields)", () => {
    const parsed = IcpPersonaInputSchema.parse({
      name: "Head de Operações",
      role: "campeao",
      titles: ["Head de Operações", "Gerente de Logística"],
      forbiddenWords: ["estagiário"],
      seniority: ["head", "gerente"],
      departments: ["operações"],
      maxPerAccount: 2,
    });
    expect(parsed.role).toBe("campeao");
    expect(parsed.maxPerAccount).toBe(2);

    expect(() => IcpPersonaInputSchema.parse({ name: "X", role: "champion" as never })).toThrow();
    expect(() => IcpPersonaInputSchema.parse({ name: "", role: "decisor" })).toThrow();
    expect(() =>
      IcpPersonaInputSchema.parse({ name: "CFO", role: "decisor", maxPerAccount: 0 }),
    ).toThrow();
  });

  it("validates all SignalDefinition kinds and bounds (weight 1-100)", () => {
    for (const kind of SIGNAL_DEFINITION_KINDS) {
      const parsed = UpsertSignalDefinitionInputSchema.parse({
        kind,
        weight: 75,
        windowDays: 30,
        topN: 200,
      });
      expect(parsed.kind).toBe(kind);
      expect(parsed.enabled).toBe(true);
    }

    expect(() =>
      UpsertSignalDefinitionInputSchema.parse({ kind: "unknown_signal" as never }),
    ).toThrow();
    expect(() => UpsertSignalDefinitionInputSchema.parse({ kind: "hiring", weight: 0 })).toThrow();
    expect(() =>
      UpsertSignalDefinitionInputSchema.parse({ kind: "hiring", weight: 101 }),
    ).toThrow();
    expect(() =>
      UpsertSignalDefinitionInputSchema.parse({ kind: "hiring", windowDays: 0 }),
    ).toThrow();
    expect(() => UpsertSignalDefinitionInputSchema.parse({ kind: "hiring", topN: 0 })).toThrow();
  });

  it("validates CadencePolicy slots and constraints", () => {
    const parsed = CadencePolicyInputSchema.parse({
      maxSteps: 7,
      minDaysBetween: 3,
      businessDaysOnly: true,
      slots: ["morning", "afternoon"],
      stopOnReply: true,
      maxCharsByChannel: { linkedin: 200, whatsapp: 300 },
      noEmDash: true,
      noLinkFirstTouch: true,
      maxPeoplePerAccount: 3,
      customRules: { writing: ["Sem travessão"] },
    });
    expect(parsed.slots).toEqual(["morning", "afternoon"]);
    expect(parsed.maxCharsByChannel.linkedin).toBe(200);

    expect(() => CadencePolicyInputSchema.parse({ slots: ["night" as never] })).toThrow();
    expect(() => CadencePolicyInputSchema.parse({ maxSteps: 0 })).toThrow();
    expect(() => CadencePolicyInputSchema.parse({ minDaysBetween: -1 })).toThrow();
  });

  it("accepts draft UpsertIcpInput with incomplete firmographics", () => {
    const draft = UpsertIcpInputSchema.parse({
      name: "Rascunho inicial",
      firmographics: { state: "MG" },
    });
    expect(draft.name).toBe("Rascunho inicial");
    expect(draft.firmographics.state).toBe("MG");
  });

  it("maps Grifo markdown and cadence rules into draft ICP personas and policy", () => {
    expect(mapGrifoPersonaRole("champion")).toBe("campeao");
    expect(mapGrifoPersonaRole("decision_maker")).toBe("decisor");
    expect(mapGrifoPersonaRole("influencer")).toBe("influenciador");

    const grifo = emptyIcpGrifo();
    grifo.organizacaoAlvo.segmentoIndustria = "Transportadoras B2B";
    grifo.organizacaoAlvo.regiaoAtuacao = "São Paulo e interior";
    grifo.organizacaoAlvo.numeroColaboradores = "50 a 250";
    grifo.organizacaoAlvo.ferramentasUsadas = "TOTVS Protheus";
    grifo.personas.champion.cargoFuncao = "Gerente de Operações, Coordenador Logístico";
    grifo.personas.decision_maker.cargoFuncao = "Diretor Comercial";
    grifo.personas.influencer.cargoFuncao = "Analista de TI";

    const roundTripped = parseIcpGrifo(writeIcpGrifo(grifo));
    const draft = grifoToIcpDraft(roundTripped);
    expect(draft.firmographics.industry).toBe("Transportadoras B2B");
    expect(draft.firmographics.state).toBe("SP");
    expect(draft.firmographics.employeesMin).toBe(50);
    expect(draft.firmographics.employeesMax).toBe(250);
    expect(draft.firmographics.technology).toBe("TOTVS Protheus");
    expect(draft.personas.map((p) => p.role)).toEqual(["campeao", "decisor", "influenciador"]);
    expect(draft.personas[0]?.titles).toEqual(["Gerente de Operações", "Coordenador Logístico"]);

    const cadenceMd = writeCadenceRules(DEFAULT_CADENCE_RULES_PT, "pt");
    const policy = cadenceRulesToPolicy(parseCadenceRules(cadenceMd));
    expect(policy.maxSteps).toBe(7);
    expect(policy.minDaysBetween).toBe(2);
    expect(policy.businessDaysOnly).toBe(true);
    expect(policy.stopOnReply).toBe(true);
    expect(policy.noEmDash).toBe(true);
    expect(policy.noLinkFirstTouch).toBe(true);
    expect(policy.maxCharsByChannel.linkedin).toBe(200);
    expect(policy.customRules).toEqual({
      writing: DEFAULT_CADENCE_RULES_PT.writing,
      flow: DEFAULT_CADENCE_RULES_PT.flow,
    });
  });
});
