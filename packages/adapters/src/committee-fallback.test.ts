import { describe, expect, it, vi } from "vitest";
import { COMMITTEE_BUDGET_MS, findCommitteeCandidates } from "./committee-fallback.js";
import { type EnrichedMember, EnrichmentCallError, type EnrichmentProvider } from "./enrichment.js";

const rita: EnrichedMember = {
  fullName: "Rita Souza",
  title: "Diretora de Compras",
  linkedinUrl: "https://linkedin.com/in/rita",
  email: "rita@acme.com.br",
  phone: "+5511999990000",
};

const caio: EnrichedMember = {
  fullName: "Caio Lima",
  title: "Gerente de Suprimentos",
  linkedinUrl: "https://linkedin.com/in/caio",
};

function createProvider(over: Partial<EnrichmentProvider> = {}): EnrichmentProvider {
  return {
    person: vi.fn(),
    company: vi.fn(),
    workEmail: vi.fn(),
    phone: vi.fn(),
    people: vi.fn(async () => []),
    companyLinkedin: vi.fn(async () => null),
    linkedinEmployees: vi.fn(async () => []),
    ...over,
  };
}

describe("findCommitteeCandidates", () => {
  it("returns candidates from normal search and does not call plan B", async () => {
    const provider = createProvider({
      people: vi.fn(async () => [rita, caio]),
    });
    const onCost = vi.fn();
    const result = await findCommitteeCandidates({
      provider,
      account: { name: "Acme", domain: "acme.com.br" },
      roles: ["Compras"],
      wanted: 2,
      knownCount: 0,
      onCost,
    });

    expect(result).toEqual({
      members: [rita, caio],
      source: "search",
    });
    expect(provider.people).toHaveBeenCalledWith(
      { domain: "acme.com.br", company: "Acme", roles: ["Compras"], limit: 2 },
      onCost,
    );
    expect(provider.companyLinkedin).not.toHaveBeenCalled();
    expect(provider.linkedinEmployees).not.toHaveBeenCalled();
  });

  it("calls plan B when normal search returns empty and returns 2 candidates", async () => {
    const provider = createProvider({
      people: vi.fn(async () => []),
      companyLinkedin: vi.fn(async () => "https://linkedin.com/company/acme"),
      linkedinEmployees: vi.fn(async () => [rita, caio]),
    });
    const onCost = vi.fn();
    const result = await findCommitteeCandidates({
      provider,
      account: { name: "Acme", domain: "acme.com.br" },
      roles: ["Compras"],
      wanted: 2,
      knownCount: 1,
      onCost,
    });

    expect(result).toEqual({
      members: [rita, caio],
      source: "linkedin",
      companyLinkedinUrl: "https://linkedin.com/company/acme",
    });
    expect(provider.companyLinkedin).toHaveBeenCalledWith(
      { domain: "acme.com.br", name: "Acme" },
      onCost,
    );
    expect(provider.linkedinEmployees).toHaveBeenCalledWith(
      { companyLinkedinUrl: "https://linkedin.com/company/acme", limit: 3 },
      onCost,
    );
  });

  it("calls plan B when normal search throws an error and returns candidates", async () => {
    const provider = createProvider({
      people: vi.fn(async () => {
        throw new EnrichmentCallError("unavailable", "Search error");
      }),
      companyLinkedin: vi.fn(async () => "https://linkedin.com/company/acme"),
      linkedinEmployees: vi.fn(async () => [caio]),
    });
    const result = await findCommitteeCandidates({
      provider,
      account: { name: "Acme", domain: "acme.com.br" },
      roles: ["Compras"],
      wanted: 1,
      knownCount: 0,
      onCost: vi.fn(),
    });

    expect(result).toEqual({
      members: [caio],
      source: "linkedin",
      companyLinkedinUrl: "https://linkedin.com/company/acme",
    });
    expect(result.failure).toBeUndefined();
  });

  it("populates failure when normal search throws and plan B also throws", async () => {
    const provider = createProvider({
      people: vi.fn(async () => {
        throw new EnrichmentCallError("unavailable", "Network down");
      }),
      companyLinkedin: vi.fn(async () => {
        throw new Error("LinkedIn company lookup failed");
      }),
    });
    const result = await findCommitteeCandidates({
      provider,
      account: { name: "Acme", domain: "acme.com.br" },
      roles: [],
      wanted: 2,
      knownCount: 0,
      onCost: vi.fn(),
    });

    expect(result).toEqual({
      members: [],
      source: "none",
      failure: "unavailable",
    });
  });

  it("does not try the LinkedIn fallback when the account has no credit, since it would be refused too", async () => {
    const provider = createProvider({
      people: vi.fn(async () => {
        throw new EnrichmentCallError("out_of_balance", "refused for payment", 402);
      }),
    });
    const result = await findCommitteeCandidates({
      provider,
      account: { name: "Acme", domain: "acme.com.br" },
      roles: [],
      wanted: 2,
      knownCount: 0,
      onCost: vi.fn(),
    });

    expect(result).toEqual({ members: [], source: "none", failure: "out_of_balance" });
    expect(provider.companyLinkedin).not.toHaveBeenCalled();
  });

  it("handles account with no domain and searches by company name", async () => {
    const provider = createProvider({
      people: vi.fn(async () => []),
      companyLinkedin: vi.fn(async () => "https://linkedin.com/company/acme-sem-dominio"),
      linkedinEmployees: vi.fn(async () => [rita]),
    });
    const result = await findCommitteeCandidates({
      provider,
      account: { name: "Acme Sem Dominio", domain: null },
      roles: [],
      wanted: 1,
      knownCount: 0,
      onCost: vi.fn(),
    });

    expect(provider.people).toHaveBeenCalledWith(
      { company: "Acme Sem Dominio Brasil", roles: [], limit: 1 },
      expect.any(Function),
    );
    expect(provider.companyLinkedin).toHaveBeenCalledWith(
      { name: "Acme Sem Dominio" },
      expect.any(Function),
    );
    expect(result).toEqual({
      members: [rita],
      source: "linkedin",
      companyLinkedinUrl: "https://linkedin.com/company/acme-sem-dominio",
    });
  });

  it("returns companyLinkedinUrl without members when URL is found but no employees are found", async () => {
    const provider = createProvider({
      people: vi.fn(async () => []),
      companyLinkedin: vi.fn(async () => "https://linkedin.com/company/acme"),
      linkedinEmployees: vi.fn(async () => []),
    });
    const result = await findCommitteeCandidates({
      provider,
      account: { name: "Acme", domain: "acme.com.br" },
      roles: ["Compras"],
      wanted: 2,
      knownCount: 0,
      onCost: vi.fn(),
    });

    expect(result).toEqual({
      members: [],
      source: "none",
      companyLinkedinUrl: "https://linkedin.com/company/acme",
    });
    expect(result.failure).toBeUndefined();
  });

  it("returns whatever it has when the budget time limit expires", async () => {
    vi.useFakeTimers();
    try {
      const provider = createProvider({
        people: vi.fn(() => new Promise<EnrichedMember[]>(() => {})),
      });
      const promise = findCommitteeCandidates({
        provider,
        account: { name: "Acme", domain: "acme.com.br" },
        roles: [],
        wanted: 2,
        knownCount: 0,
        onCost: vi.fn(),
      });

      await vi.advanceTimersByTimeAsync(COMMITTEE_BUDGET_MS + 1000);
      const result = await promise;
      expect(result).toEqual({
        members: [],
        source: "none",
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
