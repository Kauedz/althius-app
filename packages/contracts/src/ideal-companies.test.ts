import { describe, expect, it } from "vitest";
import { parseCompanyProfile } from "./company-profile.js";
import {
  IDEAL_COMPANIES_MAX_LISTED,
  idealCompanyItems,
  type WonCompany,
  withIdealCompanies,
} from "./ideal-companies.js";

const plastic = (name: string, state = "SP"): WonCompany => ({
  name,
  sector: "Plásticos",
  size: "Médio",
  city: "Campinas",
  state,
});

describe("idealCompanyItems", () => {
  it("lists a single won company with the traits the record has and no pattern", () => {
    expect(idealCompanyItems([plastic("Acme")])).toEqual([
      { label: "Acme", text: "Plásticos · Médio · Campinas/SP" },
    ]);
  });

  it("leaves out the traits the record does not have, and the label when none is left", () => {
    expect(idealCompanyItems([{ name: "Beta", sector: "Embalagens" }])).toEqual([
      { label: "Beta", text: "Embalagens" },
    ]);
    expect(idealCompanyItems([{ name: "Gama", sector: " ", city: null }])).toEqual([
      { text: "Gama" },
    ]);
  });

  it("counts only what at least two companies share, and never invents a trait", () => {
    const items = idealCompanyItems([
      plastic("A", "SP"),
      plastic("B", "SP"),
      { name: "C", sector: "Alimentos", size: "Grande", state: "MG" },
    ]);
    expect(items[0]).toEqual({
      label: "Padrão",
      text: "Setor Plásticos (2 de 3); Porte Médio (2 de 3); Estado SP (2 de 3)",
    });
    expect(items).toHaveLength(4);
  });

  it("writes no pattern while no trait repeats", () => {
    const items = idealCompanyItems([
      { name: "A", sector: "Plásticos", state: "SP" },
      { name: "B", sector: "Alimentos", state: "MG" },
    ]);
    expect(items.map((item) => item.label)).toEqual(["A", "B"]);
  });

  it("compares traits ignoring case and spacing", () => {
    const [pattern] = idealCompanyItems([
      { name: "A", sector: "Plásticos " },
      { name: "B", sector: "plásticos" },
    ]);
    expect(pattern?.text).toBe("Setor Plásticos (2 de 2)");
  });

  it("keeps a long name and a name with a colon readable as one label", () => {
    const [item] = idealCompanyItems([
      { name: "Indústria: de Plásticos Técnicos do Interior Paulista", sector: "Plásticos" },
    ]);
    expect(item?.label?.length).toBeLessThanOrEqual(30);
    expect(item?.label).not.toContain(": ");
  });

  it("lists a bounded number of companies but counts all of them", () => {
    const many = Array.from({ length: IDEAL_COMPANIES_MAX_LISTED + 5 }, (_, i) =>
      plastic(`Empresa ${i}`),
    );
    const items = idealCompanyItems(many);
    expect(items).toHaveLength(IDEAL_COMPANIES_MAX_LISTED + 1);
    expect(items[0]?.text).toContain(`${many.length} de ${many.length}`);
  });
});

describe("withIdealCompanies", () => {
  const BASE = "# Acme\n\nSetor: Software\n\n## ICP\n- Região: Sul\n";

  it("adds the group, keeps the rest, and reading it back gives the same items", () => {
    const written = withIdealCompanies(BASE, [plastic("Beta")]);
    expect(written).toContain("## Empresas ideais");
    expect(written).toContain("## ICP\n- Região: Sul");
    expect(parseCompanyProfile(written).nodes.ideal_companies).toEqual([
      { label: "Beta", text: "Plásticos · Médio · Campinas/SP" },
    ]);
  });

  it("takes a win back: rebuilding without the company removes it, and the rest stays", () => {
    const won = withIdealCompanies(BASE, [plastic("Beta"), plastic("Gama")]);
    const back = withIdealCompanies(won, [plastic("Gama")]);
    const items = parseCompanyProfile(back).nodes.ideal_companies;
    expect(items.map((item) => item.label)).toEqual(["Gama"]);
    expect(parseCompanyProfile(back).nodes.icp).toEqual([{ label: "Região", text: "Sul" }]);
  });

  it("is idempotent: the same wins write the same document", () => {
    const once = withIdealCompanies(BASE, [plastic("Beta")]);
    expect(withIdealCompanies(once, [plastic("Beta")])).toBe(once);
  });

  it("writes nothing for a document with no group when nothing was won", () => {
    expect(withIdealCompanies(BASE, [])).toBe(BASE);
  });
});
