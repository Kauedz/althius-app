import { describe, expect, it } from "vitest";
import { formatCnae } from "./accounts.js";
import { cnaeByCode } from "./cnae-catalog.js";
import {
  activityByCode,
  CNAE_ACTIVITIES,
  getPopularCnaeActivities,
  groupActivitiesBySector,
  searchCnaeActivities,
} from "./cnae-synonyms.js";

describe("the CNAE pt-BR synonym index and activity search", () => {
  it("covers at least 60 common B2B business segments with titles and sectors", () => {
    expect(CNAE_ACTIVITIES.length).toBeGreaterThanOrEqual(60);
    const sectors = new Set(CNAE_ACTIVITIES.map((item) => item.sector));
    expect(sectors.size).toBeGreaterThanOrEqual(8);

    for (const item of CNAE_ACTIVITIES) {
      expect(item.code).toMatch(/^\d{7}$/);
      expect(item.title.length).toBeGreaterThan(2);
      expect(item.sector.length).toBeGreaterThan(2);
      expect(item.formattedCode).toMatch(/^\d{4}-\d\/\d{2}$/);
      expect(item.description.length).toBeGreaterThan(2);
    }
  });

  it("finds legal CNAEs for 'jurídico', 'juridico' and 'advog'", () => {
    for (const query of ["jurídico", "juridico", "advog"]) {
      const results = searchCnaeActivities(query);
      const codes = results.map((r) => r.code);

      // Advocacia (6911-7/01)
      expect(codes).toContain("6911701");
      // Serviços jurídicos (6911-7/02)
      expect(codes).toContain("6911702");
      // Cartórios (6912-5/00)
      expect(codes).toContain("6912500");

      const advocacia = results.find((r) => r.code === "6911701");
      expect(advocacia?.title).toBe("Advocacia");
      expect(advocacia?.formattedCode).toBe("6911-7/01");
      expect(advocacia?.sector).toBe("Jurídico");
    }
  });

  it("finds bakery CNAEs for 'padaria'", () => {
    const results = searchCnaeActivities("padaria");
    const codes = results.map((r) => r.code);
    expect(codes.some((code) => ["1091101", "1091102", "4721102"].includes(code))).toBe(true);

    const padaria = results.find((r) => r.code === "1091101" || r.code === "1091102");
    expect(padaria?.title).toContain("Padarias e confeitarias");
  });

  it("finds technology and software CNAEs for 'software' and 'ti'", () => {
    for (const query of ["software", "ti"]) {
      const results = searchCnaeActivities(query);
      const codes = results.map((r) => r.code);

      expect(codes).toContain("6201501"); // Dev sob encomenda
      expect(codes).toContain("6202300"); // Customizável
      expect(codes).toContain("6203100"); // Não customizável / SaaS
      expect(codes).toContain("6204000"); // Consultoria em TI
    }
  });

  it("shows popular suggestions grouped by sector when query is empty", () => {
    const popularGroups = getPopularCnaeActivities();
    expect(popularGroups.length).toBeGreaterThan(0);

    const allPopularItems = popularGroups.flatMap((g) => g.items);
    expect(allPopularItems.length).toBeGreaterThanOrEqual(10);
    expect(allPopularItems.every((item) => item.popular)).toBe(true);

    const sectors = popularGroups.map((g) => g.sector);
    expect(sectors).toContain("Jurídico");
    expect(sectors).toContain("Tecnologia e Software");
  });

  it("finds by numeric CNAE code or formatted code", () => {
    const byDigits = searchCnaeActivities("6911");
    expect(byDigits.map((r) => r.code)).toContain("6911701");

    const byFullCode = searchCnaeActivities("6911-7/01");
    expect(byFullCode.map((r) => r.code)).toContain("6911701");
  });

  it("looks up an activity by code, falling back to official catalog if uncurated", () => {
    const known = activityByCode("6911701");
    expect(known?.title).toBe("Advocacia");
    expect(known?.formattedCode).toBe("6911-7/01");

    // Code only in official IBGE catalog
    const official = activityByCode("0111301");
    expect(official).toBeDefined();
    expect(official?.description).toBe("Cultivo de arroz");
    expect(official?.formattedCode).toBe("0111-3/01");
  });

  it("groups activities by sector properly", () => {
    const results = searchCnaeActivities("juridico");
    const grouped = groupActivitiesBySector(results);
    expect(grouped.length).toBeGreaterThan(0);
    expect(grouped.find((g) => g.sector === "Jurídico")?.items.length).toBeGreaterThanOrEqual(3);
  });

  it("only maps to codes that exist in the official CNAE list", () => {
    const missing = CNAE_ACTIVITIES.filter((item) => !cnaeByCode(item.code)).map(
      (item) => item.code,
    );
    expect(missing).toEqual([]);
    for (const item of CNAE_ACTIVITIES) expect(item.formattedCode).toBe(formatCnae(item.code));
    expect(new Set(CNAE_ACTIVITIES.map((item) => item.code)).size).toBe(CNAE_ACTIVITIES.length);
  });

  it("does not turn a two-letter search into noise", () => {
    const found = searchCnaeActivities("ti", 50);
    expect(found[0]?.title).toBe("Consultoria em TI");
    // Every hit is about IT, not an activity that merely contains the letters.
    for (const item of found) {
      const haystack = [item.title, item.description, ...item.synonyms]
        .join(" ")
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .toLowerCase();
      expect(haystack, item.title).toMatch(/(^|[^a-z0-9])ti([^a-z0-9]|$)/);
    }
    expect(found.length).toBeLessThan(15);
  });

  it("still finds a longer word by its beginning or middle", () => {
    expect(searchCnaeActivities("contab", 10)[0]?.title).toBe("Contabilidade");
    expect(searchCnaeActivities("cobranc", 10).map((item) => item.code)).toContain("8291100");
  });
});
