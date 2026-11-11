import { describe, expect, it } from "vitest";
import { BUILTIN_AGENT_SKILLS } from "./builtin-skills.js";

describe("BUILTIN_AGENT_SKILLS", () => {
  it("marks developer skills with audience developer", () => {
    const interrogate = BUILTIN_AGENT_SKILLS.find((s) => s.name === "Interrogate");
    expect(interrogate).toBeDefined();
    expect(interrogate?.audience).toBe("developer");
  });

  it("leaves standard sales and workspace skills without developer audience", () => {
    const salesSkills = [
      "Go-to-market",
      "Account research",
      "Call prep",
      "Objection handling",
      "Memory upkeep",
      "Follow-up",
      "Proposta comercial",
      "Ata de reunião",
      "Previsão de pipeline",
    ];
    for (const name of salesSkills) {
      const skill = BUILTIN_AGENT_SKILLS.find((s) => s.name === name);
      expect(skill).toBeDefined();
      expect(skill?.audience).toBeUndefined();
    }
  });
});
