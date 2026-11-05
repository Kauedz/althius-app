import { describe, expect, it } from "vitest";
import {
  DATA_SOURCE_CATALOG,
  renderDataSourceCatalogInstructions,
} from "./data-source-catalog.js";

describe("data-source-catalog", () => {
  it("contains all key data types in order: email, phone, company, jobs, reviews, ads, people, news", () => {
    const types = DATA_SOURCE_CATALOG.map((entry) => entry.dataType);
    expect(types).toEqual([
      "email",
      "phone",
      "company",
      "jobs",
      "reviews",
      "ads",
      "people",
      "news",
    ]);
  });

  it("defines the best source with cost and the reserve source for each entry", () => {
    for (const entry of DATA_SOURCE_CATALOG) {
      expect(entry.bestSource.name).toBeTruthy();
      expect(entry.bestSource.tool).toBeTruthy();
      expect(entry.bestSource.cost).toBeTruthy();
      expect(entry.reserveSource.name).toBeTruthy();
      expect(entry.reserveSource.tool).toBeTruthy();
      expect(entry.reserveSource.cost).toBeTruthy();
    }
  });

  it("renders system prompt instructions directing autonomous decisions instead of asking", () => {
    const prompt = renderDataSourceCatalogInstructions();
    expect(prompt).toContain("autonomously select the best source");
    expect(prompt).toContain("instead of asking the user");
    expect(prompt).toContain("fall back to the reserve source automatically");
    expect(prompt).toContain("E-mail corporativo");
    expect(prompt).toContain("Vagas de emprego");
    expect(prompt).toContain("Avaliações, reclamações e reputação");
  });
});
