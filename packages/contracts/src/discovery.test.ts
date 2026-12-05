import { describe, expect, it } from "vitest";
import {
  AddCandidateInput,
  cnpjRootOf,
  highReceitaMatch,
  LGPD_KINDS,
  LGPD_TERM_VERSION,
  mergeCandidateProfiles,
  receitaMatchPersisted,
  sanitizeCandidateProfile,
} from "./discovery.js";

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

describe("candidate profile Receita persistence", () => {
  it("keeps a Receita confirmation even when a CNAE description is too long", () => {
    const profile = sanitizeCandidateProfile({
      registryStatus: "ATIVA",
      match: { method: "registry", confidence: 90, tier: "high" },
      cnae: { code: "6920601", description: "x".repeat(500) },
    });
    expect(profile?.registryStatus).toBe("ATIVA");
    expect(profile?.match?.tier).toBe("high");
    expect(profile?.cnae?.description).toHaveLength(300);
    expect(receitaMatchPersisted(profile, "12345678000190")).toBe(true);
  });

  it("does not drop a stored Receita match when a later profile omits it", () => {
    const merged = mergeCandidateProfiles(
      {
        registryStatus: "ATIVA",
        match: highReceitaMatch(),
        qualification: { bucket: "qualified" },
      },
      {
        qualification: {
          bucket: "review",
          requirements: [{ id: "cnpj", group: "cadastrais", state: "nao_verificado" }],
        },
      },
    );
    expect(merged?.registryStatus).toBe("ATIVA");
    expect(merged?.match?.tier).toBe("high");
    expect(receitaMatchPersisted(merged, "12345678000190")).toBe(true);
  });
});
