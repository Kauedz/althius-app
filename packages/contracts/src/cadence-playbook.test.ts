import { describe, expect, it } from "vitest";
import { CADENCE_PLAYBOOKS, cadenceFamilyOf, cadenceFor } from "./cadence-playbook.js";

describe("cadenceFamilyOf", () => {
  it("recognizes industria from segment or name", () => {
    expect(cadenceFamilyOf({ segment: "Indústria de embalagens plásticas" })).toBe("industria");
    expect(cadenceFamilyOf({ name: "Metalúrgica Exemplo", segment: null })).toBe("industria");
  });

  it("recognizes logistica_comex from segment or name", () => {
    expect(cadenceFamilyOf({ segment: "Transportadora e logística" })).toBe("logistica_comex");
    expect(cadenceFamilyOf({ segment: "Comércio exterior e importação" })).toBe("logistica_comex");
  });

  it("recognizes tecnologia with whole word ti and keywords", () => {
    expect(cadenceFamilyOf({ segment: "Software house" })).toBe("tecnologia");
    expect(cadenceFamilyOf({ segment: "Soluções em TI" })).toBe("tecnologia");
    // "tinta" should NOT match "ti"
    expect(cadenceFamilyOf({ segment: "Fábrica de tintas" })).toBe("generico");
  });

  it("recognizes varejo_servicos", () => {
    expect(cadenceFamilyOf({ segment: "Clínica odontológica" })).toBe("varejo_servicos");
    expect(cadenceFamilyOf({ segment: "Comércio varejista de roupas" })).toBe("varejo_servicos");
  });

  it("falls back to generico for unrecognized segments and null/empty input", () => {
    expect(cadenceFamilyOf({ segment: "Escritório de contabilidade" })).toBe("generico");
    expect(cadenceFamilyOf({ segment: null, name: null })).toBe("generico");
    expect(cadenceFamilyOf({})).toBe("generico");
  });
});

describe("cadenceFor", () => {
  it("returns base playbook when all channels are usable", () => {
    const plan = cadenceFor({
      segment: "Indústria de embalagens plásticas",
      usable: { email: true, whatsapp: true, linkedin: true },
    });
    expect(plan.family).toBe("industria");
    expect(plan.minSteps).toBe(6);
    expect(plan.steps).toHaveLength(CADENCE_PLAYBOOKS.industria.steps.length);
    expect(plan.steps[0]).toMatchObject({
      channel: "linkedin",
      linkedinKind: "connection_note",
      delayDays: 0,
    });
    expect(plan.steps[1]).toMatchObject({ channel: "email", delayDays: 2 });
  });

  it("substitutes unavailable channels with whatsapp -> email -> linkedin, alternating", () => {
    const plan = cadenceFor({
      segment: "Escritório de contabilidade", // generico: linkedin_invite, email, whatsapp, linkedin_message, email, whatsapp
      usable: { email: true, whatsapp: true, linkedin: false },
    });
    expect(plan.family).toBe("generico");
    // Step 0: was linkedin -> replaces with whatsapp
    expect(plan.steps[0]!.channel).toBe("whatsapp");
    expect(plan.steps[0]!.delayDays).toBe(0);
    // Step 1: email -> kept
    expect(plan.steps[1]!.channel).toBe("email");
    // Step 2: whatsapp -> kept
    expect(plan.steps[2]!.channel).toBe("whatsapp");
    // Step 3: was linkedin_message -> prev is whatsapp, so replaces with email
    expect(plan.steps[3]!.channel).toBe("email");
    // Step 4: email -> kept
    expect(plan.steps[4]!.channel).toBe("email");
    // Step 5: whatsapp -> kept
    expect(plan.steps[5]!.channel).toBe("whatsapp");
  });

  it("widens delay by 1 business day per step (except first) when only single channel is usable", () => {
    const plan = cadenceFor({
      segment: "Software house", // tecnologia: email 0, linkedin 1, linkedin 3, email 4, whatsapp 4, email 5
      usable: { email: true, whatsapp: false, linkedin: false },
    });
    expect(plan.family).toBe("tecnologia");
    expect(plan.steps.length).toBeGreaterThanOrEqual(plan.minSteps);
    // All channels must be email
    for (const step of plan.steps) {
      expect(step.channel).toBe("email");
    }
    // Delays: original [0, 1, 3, 4, 4, 5] -> widened [0, 2, 4, 5, 5, 6]
    expect(plan.steps.map((s) => s.delayDays)).toEqual([0, 2, 4, 5, 5, 6]);
  });

  it("returns default playbook if no channels are usable", () => {
    const plan = cadenceFor({
      segment: "Software house",
      usable: { email: false, whatsapp: false, linkedin: false },
    });
    expect(plan.family).toBe("tecnologia");
    expect(plan.steps).toEqual(CADENCE_PLAYBOOKS.tecnologia.steps);
  });

  it("automatically generates replied yes/no branches when multiple channels are usable without a linkedin invite", () => {
    const plan = cadenceFor({
      segment: "Escritório de contabilidade", // linkedin replaced when linkedin=false
      usable: { email: true, whatsapp: true, linkedin: false },
    });
    expect(plan.steps[0]?.condition).toBeUndefined();
    expect(plan.steps[1]?.condition).toBeUndefined();
    expect(plan.steps[2]).toMatchObject({ condition: "replied", branch: "yes" });
    expect(plan.steps[3]).toMatchObject({ condition: "replied", branch: "no" });
  });
});
