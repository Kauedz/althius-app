import {
  type CostReport,
  type EnrichedMember,
  type EnrichmentFailureKind,
  type EnrichmentProvider,
  enrichmentFailureKind,
} from "./enrichment.js";

export const FALLBACK_DOMAIN_TO_LINKEDIN = "blitzapi.companies.domain-to-linkedin";
export const FALLBACK_COMPANY_ENRICH = "treg.companies.enrich";
export const FALLBACK_EMPLOYEE_FINDER = "blitzapi.people.employee-finder";

export async function findCommitteeCandidates(input: {
  provider: EnrichmentProvider;
  account: { name: string; domain: string | null; cnpj?: string | null };
  roles: string[];
  wanted: number;
  knownCount: number;
  onCost: CostReport;
}): Promise<{
  members: EnrichedMember[];
  source: "search" | "linkedin" | "none";
  companyLinkedinUrl?: string;
  failure?: EnrichmentFailureKind;
}> {
  // The provider keeps the search's deadline (a scoped ChainedEnrichment cuts every lookup at it), so nothing here
  // races a timer that would throw away the people a lookup still in flight is about to bring.
  const state: { failure?: EnrichmentFailureKind } = {};
  // 1. Tenta provider.people (caminho normal)
  const company = input.account.domain
    ? input.account.name
    : /\b(brasil|brazil|br)\b/i.test(input.account.name)
      ? input.account.name
      : `${input.account.name} Brasil`;
  let peopleError: unknown;
  try {
    const normalPeople = await input.provider.people(
      {
        ...(input.account.domain ? { domain: input.account.domain } : {}),
        ...(input.account.cnpj ? { cnpj: input.account.cnpj } : {}),
        company,
        roles: input.roles,
        limit: input.wanted + input.knownCount,
      },
      input.onCost,
    );
    if (normalPeople.length > 0) {
      return { members: normalPeople, source: "search" };
    }
  } catch (error) {
    peopleError = error;
    // Missing key or an account with no credit: the same key serves the LinkedIn fallback, so it would fail too.
    const kind = enrichmentFailureKind(error);
    if (kind === "not_configured" || kind === "out_of_balance" || kind === "limit_reached") {
      state.failure = kind;
      return { members: [], source: "none", failure: kind };
    }
  }

  // 2. Se people devolveu [] ou lançou erro
  const { companyLinkedin, linkedinEmployees } = input.provider;
  if (typeof companyLinkedin !== "function" || typeof linkedinEmployees !== "function") {
    if (peopleError) {
      state.failure = enrichmentFailureKind(peopleError);
    }
    return {
      members: [],
      source: "none",
      ...(state.failure ? { failure: state.failure } : {}),
    };
  }

  let companyLinkedinUrl: string | null = null;
  let companyLinkedinError: unknown;
  try {
    companyLinkedinUrl = await companyLinkedin.call(
      input.provider,
      {
        ...(input.account.domain ? { domain: input.account.domain } : {}),
        name: input.account.name,
      },
      input.onCost,
    );
  } catch (error) {
    companyLinkedinError = error;
  }

  if (companyLinkedinUrl) {
    let employees: EnrichedMember[] = [];
    let employeesError: unknown;
    try {
      employees = await linkedinEmployees.call(
        input.provider,
        {
          companyLinkedinUrl,
          limit: input.wanted + input.knownCount,
        },
        input.onCost,
      );
    } catch (error) {
      employeesError = error;
    }

    if (employees.length > 0) {
      return {
        members: employees,
        source: "linkedin",
        companyLinkedinUrl,
      };
    }

    // URL encontrada mas sem pessoas
    if (peopleError && employeesError) {
      state.failure = enrichmentFailureKind(peopleError);
    }
    return {
      members: [],
      source: "none",
      companyLinkedinUrl,
      ...(state.failure ? { failure: state.failure } : {}),
    };
  }

  // Sem URL do LinkedIn da empresa
  if (peopleError && companyLinkedinError) {
    state.failure = enrichmentFailureKind(peopleError);
  }
  return {
    members: [],
    source: "none",
    ...(state.failure ? { failure: state.failure } : {}),
  };
}
