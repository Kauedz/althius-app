import { CNAE_ACTIVITIES } from "@althius/contracts/cnae-synonyms";
import { describe, expect, it } from "vitest";
import { NO_FILTERS } from "./filters";
import { applyProfileSuggestions, interpretProfilePrompt } from "./profile-prompt";

describe("interpretProfilePrompt", () => {
  it("maps a free-text B2B profile to activity, state, size and contact chips", () => {
    const out = interpretProfilePrompt(
      "Escritórios de advocacia de pequeno porte em SP, matriz, com site",
      CNAE_ACTIVITIES,
    );
    const kinds = out.map((item) => item.kind);
    expect(kinds).toContain("cnae");
    expect(out).toContainEqual({ kind: "state", code: "SP", label: "São Paulo" });
    expect(out).toContainEqual({ kind: "size", code: "epp", label: "EPP" });
    expect(out).toContainEqual({ kind: "branch", code: "matriz", label: "Matriz" });
    expect(kinds).toContain("hasWebsite");
  });

  it("ignores lowercase two-letter words that look like state codes", () => {
    const out = interpretProfilePrompt("empresas que es to com crescimento", CNAE_ACTIVITIES);
    expect(out.some((item) => item.kind === "state")).toBe(false);
  });

  it("applies the chosen chips over the current filters", () => {
    const next = applyProfileSuggestions(NO_FILTERS, [
      { kind: "cnae", code: "6911701", label: "Advocacia" },
      { kind: "state", code: "MG", label: "Minas Gerais" },
      { kind: "hasPhone", label: "Com telefone" },
    ]);
    expect(next.cnaes).toEqual(["6911701"]);
    expect(next.state).toBe("MG");
    expect(next.hasPhone).toBe(true);
  });
});
