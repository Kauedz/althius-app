import { describe, expect, it } from "vitest";
import { canonicalizeEnrichmentUrl, enrichmentQueriesOf, fieldsFromHits } from "./company-enrichment.js";

describe("canonicalizeEnrichmentUrl", () => {
  it("keeps a company site and drops directories of CNPJ lookup sites", () => {
    expect(canonicalizeEnrichmentUrl("https://www.valorix.com.br/contato?utm=1", "website")).toBe(
      "https://www.valorix.com.br/contato",
    );
    expect(canonicalizeEnrichmentUrl("https://cnpj.biz/123", "website")).toBeUndefined();
    expect(canonicalizeEnrichmentUrl("https://www.instagram.com/valorix.cont/", "instagram")).toBe(
      "https://www.instagram.com/valorix.cont",
    );
    expect(canonicalizeEnrichmentUrl("https://www.instagram.com/p/abc/", "instagram")).toBeUndefined();
    expect(canonicalizeEnrichmentUrl("https://www.linkedin.com/company/valorix/", "linkedin")).toBe(
      "https://www.linkedin.com/company/valorix",
    );
    expect(canonicalizeEnrichmentUrl("https://www.facebook.com/valorixcontabilidade", "facebook")).toBe(
      "https://www.facebook.com/valorixcontabilidade",
    );
  });
});

describe("fieldsFromHits", () => {
  it("prefers a site that mentions the company and captures social pages", () => {
    const fields = fieldsFromHits(
      [
        { url: "https://casadosdados.com.br/valorix", title: "Valorix", snippet: "" },
        { url: "https://www.valorix.com.br/", title: "Valorix Contabilidade", snippet: "escritório em Curitiba" },
        { url: "https://www.instagram.com/valorix.cont/", title: "Instagram" },
        { url: "https://www.linkedin.com/company/valorix", title: "Valorix | LinkedIn" },
      ],
      { legalName: "VALORIX CONTABILIDADE LTDA", tradeName: "Valorix" },
    );
    expect(fields.website?.value).toBe("https://www.valorix.com.br");
    expect(fields.website?.confidence).toBeGreaterThan(0.7);
    expect(fields.instagram?.value).toBe("https://www.instagram.com/valorix.cont");
    expect(fields.linkedin?.value).toBe("https://www.linkedin.com/company/valorix");
  });
});

describe("enrichmentQueriesOf", () => {
  it("builds a few short queries from the name and the place", () => {
    const queries = enrichmentQueriesOf({
      legalName: "VALORIX CONTABILIDADE LTDA",
      tradeName: "Valorix",
      cityName: "Curitiba",
      state: "PR",
    });
    expect(queries[0]).toContain("Valorix");
    expect(queries.some((query) => query.includes("linkedin"))).toBe(true);
  });
});
