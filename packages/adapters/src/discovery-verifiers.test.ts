import { DiscoveryCriteriaSchema } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { verifyDiscoveryRequirements } from "./discovery-verifiers.js";

const base = DiscoveryCriteriaSchema.parse({
  cnaes: ["8630503"],
  state: "SP",
  city: "Campinas",
  signal: "abertura-de-vagas",
});

const company = {
  name: "Clínica Exemplo",
  cnpj: "12345678000190",
  city: "Campinas",
  state: "SP",
  domain: "exemplo.com.br",
  evidence: { typeId: "abertura-de-vagas" },
  profile: {
    cnae: { code: "8630503" },
    rating: 4.6,
    reviews: 32,
    phone: "1933334444",
    registryStatus: "ATIVA",
  },
};

describe("verifyDiscoveryRequirements", () => {
  it("confirms cadastral, signal and presence facts that match", () => {
    const states = verifyDiscoveryRequirements(company, {
      ...base,
      hasWebsite: true,
      minRating: 4,
      minReviews: 10,
    });
    expect(states.every((item) => item.state === "confirmado")).toBe(true);
  });

  it("reproves a company in the wrong city", () => {
    const states = verifyDiscoveryRequirements({ ...company, city: "Santos" }, base);
    expect(states.find((item) => item.id === "lugar")?.state).toBe("reprovado");
  });

  it("marks a missing Maps rating as não verificado, not as reprovado", () => {
    const states = verifyDiscoveryRequirements(
      { ...company, profile: { ...company.profile, rating: undefined, reviews: undefined } },
      { ...base, minRating: 4, minReviews: 10 },
    );
    expect(states.find((item) => item.id === "nota")).toEqual(
      expect.objectContaining({ state: "nao_verificado", reason: "nao_encontrei" }),
    );
  });

  it("reproves a rating that is present and below the floor", () => {
    const states = verifyDiscoveryRequirements(
      { ...company, profile: { ...company.profile, rating: 3.1, reviews: 40 } },
      { ...base, minRating: 4 },
    );
    expect(states.find((item) => item.id === "nota")?.state).toBe("reprovado");
  });

  it("does not treat a missing official event as proof that it does not exist", () => {
    const criteria = DiscoveryCriteriaSchema.parse({
      signal: "financiamento-bndes-finep",
      state: "SP",
    });
    const states = verifyDiscoveryRequirements(
      { name: "Indústria", state: "SP", city: "Campinas" },
      criteria,
    );
    expect(states.find((item) => item.id === "financiamento-bndes-finep")).toEqual(
      expect.objectContaining({
        group: "eventos",
        state: "nao_verificado",
        reason: "nao_encontrei",
      }),
    );
  });
});

it("marks a hiring posting without a date as não verificado when postedWithin is set", () => {
  const states = verifyDiscoveryRequirements(company, { ...base, postedWithin: "7d" });
  expect(states.find((item) => item.id === "abertura-de-vagas")).toEqual(
    expect.objectContaining({ state: "nao_verificado", reason: "data_nao_encontrada" }),
  );
});

it("reproves a hiring posting older than postedWithin", () => {
  const states = verifyDiscoveryRequirements(
    {
      ...company,
      evidence: { typeId: "abertura-de-vagas", publishedAt: "2025-01-01T00:00:00.000Z" },
    },
    { ...base, postedWithin: "7d" },
  );
  expect(states.find((item) => item.id === "abertura-de-vagas")).toEqual(
    expect.objectContaining({ state: "reprovado", reason: "publicado_fora_da_janela" }),
  );
});

it("confirms a hiring posting inside the postedWithin window", () => {
  const states = verifyDiscoveryRequirements(
    {
      ...company,
      evidence: { typeId: "abertura-de-vagas", publishedAt: new Date().toISOString() },
    },
    { ...base, postedWithin: "7d" },
  );
  expect(states.find((item) => item.id === "abertura-de-vagas")?.state).toBe("confirmado");
});

describe("qualification needs a confident Receita CNPJ match", () => {
  it("leaves a company without a Receita match as não verificado, not confirmado", () => {
    const states = verifyDiscoveryRequirements(
      { ...company, profile: { ...company.profile, registryStatus: undefined, match: undefined } },
      base,
    );
    expect(states.find((item) => item.id === "cnpj")).toEqual(
      expect.objectContaining({ state: "nao_verificado", reason: "receita_nao_confirmou" }),
    );
  });

  it("confirms a 14-digit CNPJ with a high-tier Receita match", () => {
    const states = verifyDiscoveryRequirements(
      {
        ...company,
        profile: { ...company.profile, registryStatus: undefined, match: { tier: "high" } },
      },
      base,
    );
    expect(states.find((item) => item.id === "cnpj")?.state).toBe("confirmado");
  });

  it("reproves a staffing agency unless the filters target recruitment", () => {
    const agency = {
      ...company,
      name: "TOP PEOPLE",
      profile: { ...company.profile, cnae: { code: "7810500" } },
    };
    const states = verifyDiscoveryRequirements(agency, {
      ...base,
      cnaes: undefined,
      jobRoles: ["vendas"],
    });
    expect(states.find((item) => item.id === "agencia")).toEqual(
      expect.objectContaining({ state: "reprovado", reason: "agencia_recrutamento" }),
    );
    const wanted = verifyDiscoveryRequirements(agency, { ...base, cnaes: ["7810500"] });
    expect(wanted.find((item) => item.id === "agencia")).toBeUndefined();
  });
});

describe("national scope", () => {
  it("does not require a city when the search is country-wide", () => {
    const requirements = verifyDiscoveryRequirements(
      {
        name: "Contabilíssimo",
        cnpj: "12345678000190",
        city: "São Paulo",
        state: "SP",
        profile: {
          registryStatus: "ATIVA",
          match: { method: "registry", confidence: 90, tier: "high" } as never,
          mei: false,
          openedAt: "2021-03-01",
          rating: 4.8,
          reviews: 40,
        },
      },
      DiscoveryCriteriaSchema.parse({
        signal: "anuncios-meta",
        query: "contabilidade",
        mei: false,
        openedFrom: "2020-01-01",
        minRating: 4.5,
      }),
    );
    expect(requirements.find((item) => item.id === "lugar")).toBeUndefined();
    expect(requirements.find((item) => item.id === "mei")?.state).toBe("confirmado");
    expect(requirements.find((item) => item.id === "nota")?.state).toBe("confirmado");
    expect(requirements.find((item) => item.id === "abertura")?.state).toBe("confirmado");
  });
});
