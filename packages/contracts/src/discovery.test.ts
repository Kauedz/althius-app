import { describe, expect, it } from "vitest";
import { AddCandidateInput, cnpjRootOf, LGPD_KINDS, LGPD_TERM_VERSION } from "./discovery.js";

describe("cnpjRootOf", () => {
  it("is the first eight digits, so every branch of a company shares it", () => {
    expect(cnpjRootOf("11.222.333/0001-81")).toBe("11222333");
    expect(cnpjRootOf("11222333000262")).toBe("11222333");
  });

  it("accepts the root alone and rejects anything else", () => {
    expect(cnpjRootOf("11222333")).toBe("11222333");
    expect(cnpjRootOf("1122233")).toBeNull();
    expect(cnpjRootOf("")).toBeNull();
    expect(cnpjRootOf(null)).toBeNull();
  });
});

describe("what a candidate can carry", () => {
  it("takes company data and nothing about a person", () => {
    const parsed = AddCandidateInput.parse({
      name: "Acme",
      domain: "acme.example",
      contactName: "Ana",
      email: "ana@acme.example",
      phone: "11999990000",
    } as never);
    expect(parsed).toEqual({ name: "Acme", domain: "acme.example" });
  });

  it("needs a name", () => {
    expect(AddCandidateInput.safeParse({ name: "  " }).success).toBe(false);
  });
});

describe("the data-responsibility term", () => {
  it("is asked for per purpose, and has a version to ask again when it changes", () => {
    expect(LGPD_KINDS).toEqual(["discovery_send", "committee_enrichment", "form_capture"]);
    expect(LGPD_TERM_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
  });
});
