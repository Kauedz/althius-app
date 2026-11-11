import { describe, expect, it } from "vitest";
import { docsFor } from "./docs-content";

describe("the in-app guide", () => {
  it("has the same sections in English and Portuguese, in the same order", () => {
    const ids = (locale: string) => docsFor(locale).map((section) => section.id);
    expect(ids("pt-BR")).toEqual(ids("en"));
    expect(ids("en").length).toBeGreaterThanOrEqual(6);
  });

  it("answers in Portuguese for any Portuguese locale and in English for the rest", () => {
    expect(docsFor("pt-BR")[0]!.title).toBe("Como funciona");
    expect(docsFor("pt")[0]!.title).toBe("Como funciona");
    expect(docsFor("en")[0]!.title).toBe("How it works");
    expect(docsFor("de")[0]!.title).toBe("How it works");
  });

  it("never leaves a section empty or names the vendors behind the lookups", () => {
    for (const locale of ["en", "pt-BR"]) {
      for (const section of docsFor(locale)) {
        expect(section.title.trim()).not.toBe("");
        expect(section.paragraphs.length).toBeGreaterThan(0);
        expect(JSON.stringify(section)).not.toMatch(/treg|unipile|composio|mautrix|matrix/i);
      }
    }
  });

  it("names the primary bot 'Orbe' in Portuguese and 'Orb' in English", () => {
    const ptStart = docsFor("pt-BR").find((s) => s.id === "start");
    expect(ptStart?.paragraphs.join(" ")).toContain("O Orbe, o astronauta");
    expect(ptStart?.paragraphs.join(" ")).not.toMatch(/\bOrb\b/);

    const enStart = docsFor("en").find((s) => s.id === "start");
    expect(enStart?.paragraphs.join(" ")).toContain("Orb, the astronaut");
  });
});
