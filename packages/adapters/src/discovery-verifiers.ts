import type { DiscoveryCriteria } from "@althius/contracts";
import {
  POSTED_WITHIN_DAYS,
  type FilterGroup,
  type RequirementResult,
  type RequirementState,
  SIGNAL_IDS,
} from "@althius/contracts";
import { SIGNAL_DISCOVERY_RECIPES } from "@althius/core/signal-catalog";
import { isExcludedStaffingCompany } from "./staffing-company.js";

/** The facts a verifier can read: a found company, after the cascade, without the rest of the search machinery. */
export type VerifiableCompany = {
  name: string;
  cnpj?: string | undefined;
  domain?: string | undefined;
  city?: string | undefined;
  state?: string | undefined;
  country?: string | undefined;
  employees?: number | undefined;
  taxRegime?: string | undefined;
  evidence?: { typeId: string; publishedAt?: string | null | undefined } | undefined;
  profile?:
    | {
        phone?: string | undefined;
        rating?: number | undefined;
        reviews?: number | undefined;
        cnae?: { code: string } | undefined;
        size?: string | undefined;
        capital?: number | undefined;
        openedAt?: string | undefined;
        simples?: boolean | undefined;
        mei?: boolean | undefined;
        branch?: string | undefined;
        registryStatus?: string | undefined;
        match?: { tier: string } | undefined;
      }
    | undefined;
};

function result(
  id: string,
  group: FilterGroup,
  state: RequirementState,
  reason?: string,
): RequirementResult {
  return reason ? { id, group, state, reason } : { id, group, state };
}

function cityOf(company: VerifiableCompany): string {
  return (company.city ?? "").trim().toLocaleLowerCase("pt-BR");
}

function stateOf(company: VerifiableCompany): string {
  return (company.state ?? "").trim().toUpperCase();
}

function dayOf(value: string | undefined): string | undefined {
  const day = value?.slice(0, 10);
  return day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined;
}

function cnaeMatches(code: string | undefined, wanted: readonly string[]): boolean {
  if (!code) return false;
  const digits = code.replace(/\D/g, "");
  return wanted.some((item) => {
    const needle = item.replace(/\D/g, "");
    return Boolean(needle) && (digits.startsWith(needle) || needle.startsWith(digits));
  });
}

function placeMatches(company: VerifiableCompany, criteria: DiscoveryCriteria): boolean {
  if (criteria.state && stateOf(company) && stateOf(company) !== criteria.state.toUpperCase()) {
    return false;
  }
  const cities = [
    ...(criteria.city ? [criteria.city] : []),
    ...(criteria.cities ?? []),
  ].map((item) => item.trim().toLocaleLowerCase("pt-BR"));
  if (cities.length === 0) return true;
  const city = cityOf(company);
  if (!city) return false;
  return cities.includes(city);
}

/**
 * Turns the selected filters into per-requirement states.
 * "Não encontrei" is não verificado, not reprovado: only a proven miss is reprovado.
 */
export function verifyDiscoveryRequirements(
  company: VerifiableCompany,
  criteria: DiscoveryCriteria,
): RequirementResult[] {
  const out: RequirementResult[] = [];
  const profile = company.profile ?? {};

  const cnpjDigits = (company.cnpj ?? "").replace(/\D/g, "");
  const receitaConfirmed = Boolean(profile.registryStatus || profile.match?.tier === "high");
  if (cnpjDigits.length === 14 && receitaConfirmed) {
    out.push(result("cnpj", "cadastrais", "confirmado"));
  } else {
    out.push(
      result(
        "cnpj",
        "cadastrais",
        "nao_verificado",
        cnpjDigits.length === 14 ? "receita_nao_confirmou" : "nao_encontrei",
      ),
    );
  }
  if (isExcludedStaffingCompany(company, criteria)) {
    out.push(result("agencia", "cadastrais", "reprovado", "agencia_recrutamento"));
  }


  if (criteria.cnaes && criteria.cnaes.length > 0) {
    if (cnaeMatches(profile.cnae?.code, criteria.cnaes)) {
      out.push(result("cnae", "cadastrais", "confirmado"));
    } else if (!profile.cnae?.code) {
      out.push(result("cnae", "cadastrais", "nao_verificado", "nao_encontrei"));
    } else {
      out.push(result("cnae", "cadastrais", "reprovado", "cnae_nao_combina"));
    }
  }
  if (criteria.state || criteria.city || (criteria.cities && criteria.cities.length > 0)) {
    if (!stateOf(company) && !cityOf(company)) {
      out.push(result("lugar", "cadastrais", "nao_verificado", "nao_encontrei"));
    } else if (placeMatches(company, criteria)) {
      out.push(result("lugar", "cadastrais", "confirmado"));
    } else {
      out.push(result("lugar", "cadastrais", "reprovado", "fora_do_lugar"));
    }
  }
  if (criteria.excludeCities && criteria.excludeCities.length > 0) {
    const city = cityOf(company);
    const excluded = criteria.excludeCities.map((item) => item.trim().toLocaleLowerCase("pt-BR"));
    if (!city) {
      out.push(result("excluir_cidades", "cadastrais", "nao_verificado", "nao_encontrei"));
    } else if (excluded.includes(city)) {
      out.push(result("excluir_cidades", "cadastrais", "reprovado", "cidade_excluida"));
    } else {
      out.push(result("excluir_cidades", "cadastrais", "confirmado", "ausencia_comprovada"));
    }
  }
  if (criteria.sizes && criteria.sizes.length > 0) {
    if (!profile.size) out.push(result("porte", "cadastrais", "nao_verificado", "nao_encontrei"));
    else if (criteria.sizes.includes(profile.size as (typeof criteria.sizes)[number])) {
      out.push(result("porte", "cadastrais", "confirmado"));
    } else out.push(result("porte", "cadastrais", "reprovado", "porte_nao_combina"));
  }
  if (criteria.capitalMin !== undefined || criteria.capitalMax !== undefined) {
    if (profile.capital === undefined) {
      out.push(result("capital", "cadastrais", "nao_verificado", "nao_encontrei"));
    } else if (
      (criteria.capitalMin !== undefined && profile.capital < criteria.capitalMin) ||
      (criteria.capitalMax !== undefined && profile.capital > criteria.capitalMax)
    ) {
      out.push(result("capital", "cadastrais", "reprovado", "capital_fora_da_faixa"));
    } else out.push(result("capital", "cadastrais", "confirmado"));
  }
  if (criteria.openedFrom || criteria.openedTo) {
    const opened = dayOf(profile.openedAt);
    if (!opened) out.push(result("abertura", "cadastrais", "nao_verificado", "nao_encontrei"));
    else if (
      (criteria.openedFrom && opened < criteria.openedFrom) ||
      (criteria.openedTo && opened > criteria.openedTo)
    ) {
      out.push(result("abertura", "cadastrais", "reprovado", "fora_do_periodo"));
    } else out.push(result("abertura", "cadastrais", "confirmado"));
  }
  if (criteria.simples !== undefined) {
    if (profile.simples === undefined) {
      out.push(result("simples", "cadastrais", "nao_verificado", "nao_encontrei"));
    } else if (profile.simples === criteria.simples) {
      out.push(result("simples", "cadastrais", "confirmado"));
    } else out.push(result("simples", "cadastrais", "reprovado"));
  }
  if (criteria.mei !== undefined) {
    if (profile.mei === undefined) {
      out.push(result("mei", "cadastrais", "nao_verificado", "nao_encontrei"));
    } else if (profile.mei === criteria.mei) out.push(result("mei", "cadastrais", "confirmado"));
    else out.push(result("mei", "cadastrais", "reprovado"));
  }
  if (criteria.branch) {
    if (!profile.branch) out.push(result("tipo", "cadastrais", "nao_verificado", "nao_encontrei"));
    else if (profile.branch === criteria.branch) {
      out.push(result("tipo", "cadastrais", "confirmado"));
    } else out.push(result("tipo", "cadastrais", "reprovado"));
  }
  if (criteria.employeesMin !== undefined || criteria.employeesMax !== undefined) {
    if (company.employees === undefined) {
      out.push(result("quadro", "cadastrais", "nao_verificado", "nao_encontrei"));
    } else if (
      (criteria.employeesMin !== undefined && company.employees < criteria.employeesMin) ||
      (criteria.employeesMax !== undefined && company.employees > criteria.employeesMax)
    ) {
      out.push(result("quadro", "cadastrais", "reprovado", "quadro_fora_da_faixa"));
    } else out.push(result("quadro", "cadastrais", "confirmado"));
  }

  if (criteria.hasWebsite) {
    if (company.domain) out.push(result("site", "presenca", "confirmado"));
    else out.push(result("site", "presenca", "nao_verificado", "nao_encontrei"));
  }
  if (criteria.hasPhone) {
    if (profile.phone) out.push(result("telefone", "presenca", "confirmado"));
    else out.push(result("telefone", "presenca", "nao_verificado", "nao_encontrei"));
  }

  if (criteria.minRating !== undefined) {
    if (profile.rating === undefined) {
      out.push(result("nota", "reputacao", "nao_verificado", "nao_encontrei"));
    } else if (profile.rating < criteria.minRating) {
      out.push(result("nota", "reputacao", "reprovado", "nota_abaixo"));
    } else out.push(result("nota", "reputacao", "confirmado"));
  }
  if (criteria.minReviews !== undefined) {
    if (profile.reviews === undefined) {
      out.push(result("avaliacoes", "reputacao", "nao_verificado", "nao_encontrei"));
    } else if (profile.reviews < criteria.minReviews) {
      out.push(result("avaliacoes", "reputacao", "reprovado", "avaliacoes_abaixo"));
    } else out.push(result("avaliacoes", "reputacao", "confirmado"));
  }

  if (criteria.signal) {
    const official =
      criteria.signal === SIGNAL_IDS.publicContract || criteria.signal === SIGNAL_IDS.bndesFinep;
    const group: FilterGroup = official ? "eventos" : "sinais";
    if (company.evidence?.typeId !== criteria.signal) {
      out.push(result(criteria.signal, group, "nao_verificado", "nao_encontrei"));
    } else if (
      SIGNAL_DISCOVERY_RECIPES[criteria.signal]?.source === "jobs" &&
      criteria.postedWithin
    ) {
      const raw = company.evidence?.publishedAt ?? undefined;
      const published = raw ? new Date(raw) : undefined;
      if (!published || Number.isNaN(published.getTime())) {
        out.push(result(criteria.signal, group, "nao_verificado", "data_nao_encontrada"));
      } else {
        const windowMs = POSTED_WITHIN_DAYS[criteria.postedWithin] * 86_400_000;
        if (Date.now() - published.getTime() > windowMs) {
          out.push(result(criteria.signal, group, "reprovado", "publicado_fora_da_janela"));
        } else {
          out.push(result(criteria.signal, group, "confirmado"));
        }
      }
    } else {
      out.push(result(criteria.signal, group, "confirmado"));
    }
  }

  return out;
}
