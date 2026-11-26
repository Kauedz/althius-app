import {
  DEFAULT_MIN_MAPS_REVIEWS,
  type RequirementResult,
} from "./discovery-qualification.js";

/**
 * Instinct-style execution order: start from the rarest signal so the set is already narrow,
 * apply cheap Receita (cadastral) cuts in bulk, and leave per-lead work (Maps rating, site) last.
 */
export const PIPELINE_STAGES = ["signal", "receita_bulk", "per_lead"] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

/** Higher is rarer. Unknown signals sort first so they are not drowned by common job searches. */
export const SIGNAL_RARITY: Record<string, number> = {
  "anuncios-linkedin": 100,
  "anuncios-google": 90,
  "anuncios-meta": 80,
  "financiamento-bndes-finep": 70,
  "licitacoes": 60,
  "expansao-geografica": 50,
  "nova-filial-ou-sede": 40,
  "nova-empresa-aberta": 30,
  "crescimento-de-equipes": 20,
  "abertura-de-vagas": 10,
};

export const CANDIDATE_CAVEAT_CODES = [
  "revenue_porte_estimado",
  "few_reviews",
  "possible_successor_cnpj",
  "unverified_abertura",
  "unverified_rating",
  "unverified_reviews",
  "unverified_website",
  "unverified_phone",
  "unverified_mei",
  "unverified_cnae",
  "unverified_size",
  "unverified_capital",
  "unverified_simples",
  "unverified_branch",
  "unverified_cnpj",
] as const;
export type CandidateCaveatCode = (typeof CANDIDATE_CAVEAT_CODES)[number];

export type CandidateCaveat = {
  code: CandidateCaveatCode;
  /** User-facing explanation already in pt-BR; stored as data, not a UI chrome string. */
  message: string;
  /** Where the underlying fact came from. */
  source?: string;
};

export function instinctStageOrder(): PipelineStage[] {
  return [...PIPELINE_STAGES];
}

export function signalRarity(signal: string | undefined): number {
  if (!signal) return 0;
  return SIGNAL_RARITY[signal] ?? 95;
}

/** Rarest first, stable for equal rarity. */
export function sortSignalsByRarity(signals: readonly string[]): string[] {
  return [...signals].sort((a, b) => {
    const diff = signalRarity(b) - signalRarity(a);
    return diff !== 0 ? diff : a.localeCompare(b);
  });
}

export function isCadastralRequirement(requirement: RequirementResult): boolean {
  return requirement.group === "cadastrais";
}

export function isPerLeadRequirement(requirement: RequirementResult): boolean {
  return requirement.group === "presenca" || requirement.group === "reputacao";
}

/** Cheap Receita cuts failed: do not spend a per-lead Maps or site fetch on this company. */
export function failedReceitaBulkCuts(requirements: readonly RequirementResult[]): boolean {
  return requirements.some((item) => isCadastralRequirement(item) && item.state === "reprovado");
}

export function needsPerLeadCheck(criteria: {
  minRating?: number | undefined;
  minReviews?: number | undefined;
  hasWebsite?: boolean | undefined;
  hasPhone?: boolean | undefined;
}): boolean {
  return (
    criteria.minRating !== undefined ||
    criteria.minReviews !== undefined ||
    criteria.hasWebsite === true ||
    criteria.hasPhone === true
  );
}

export function needsMapsRating(
  criteria: { minRating?: number | undefined; minReviews?: number | undefined },
  profile?: { rating?: number | undefined; reviews?: number | undefined } | undefined,
): boolean {
  if (criteria.minRating === undefined && criteria.minReviews === undefined) return false;
  if (criteria.minRating !== undefined && profile?.rating === undefined) return true;
  if (criteria.minReviews !== undefined && profile?.reviews === undefined) return true;
  return false;
}

const SUCCESSOR_REVIEW_HINT = 30;
const SUCCESSOR_MAX_AGE_DAYS = 730;

function dayOf(value: string | undefined): string | undefined {
  const day = value?.slice(0, 10);
  return day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined;
}

/**
 * Per-company caveats: revenue is always a porte proxy marked estimado; few Google reviews;
 * a young CNPJ with many reviews may be a successor of an older business.
 */
export function caveatsForCompany(input: {
  estimatedAnnualRevenue?: { label: string } | undefined;
  reviews?: number | undefined;
  openedAt?: string | undefined;
  now?: Date;
}): CandidateCaveat[] {
  const out: CandidateCaveat[] = [];
  if (input.estimatedAnnualRevenue) {
    out.push({
      code: "revenue_porte_estimado",
      message: `Faturamento estimado a partir do porte na Receita (${input.estimatedAnnualRevenue.label}). Não é o faturamento real.`,
      source: "receita_porte",
    });
  }
  if (input.reviews !== undefined && input.reviews < DEFAULT_MIN_MAPS_REVIEWS) {
    out.push({
      code: "few_reviews",
      message: `Poucas avaliações no Google (${input.reviews}). A nota pode ser pouco representativa.`,
      source: "google_maps",
    });
  }
  const opened = dayOf(input.openedAt);
  if (opened && input.reviews !== undefined && input.reviews >= SUCCESSOR_REVIEW_HINT) {
    const now = input.now ?? new Date();
    const openedAt = new Date(`${opened}T00:00:00Z`);
    const ageDays = (now.getTime() - openedAt.getTime()) / 86_400_000;
    if (Number.isFinite(ageDays) && ageDays >= 0 && ageDays <= SUCCESSOR_MAX_AGE_DAYS) {
      out.push({
        code: "possible_successor_cnpj",
        message:
          "CNPJ relativamente novo com muitas avaliações no Google: pode ser sucessor de empresa anterior. Confira a inscrição.",
        source: "receita+google_maps",
      });
    }
  }
  return out;
}

export function mergeCaveats(
  current: readonly CandidateCaveat[] | undefined,
  incoming: readonly CandidateCaveat[] | undefined,
): CandidateCaveat[] | undefined {
  const byCode = new Map<string, CandidateCaveat>();
  for (const row of [...(current ?? []), ...(incoming ?? [])]) {
    if (!byCode.has(row.code)) byCode.set(row.code, row);
  }
  return byCode.size > 0 ? [...byCode.values()] : undefined;
}


const UNVERIFIED_CAVEATS: Partial<Record<string, CandidateCaveat>> = {
  abertura: {
    code: "unverified_abertura",
    message: "Data de abertura não encontrada; mantida para revisar.",
    source: "receita",
  },
  nota: {
    code: "unverified_rating",
    message: "Nota do Google não encontrada; mantida para revisar.",
    source: "google_maps",
  },
  avaliacoes: {
    code: "unverified_reviews",
    message: "Número de avaliações não encontrado; mantida para revisar.",
    source: "google_maps",
  },
  site: {
    code: "unverified_website",
    message: "Site não encontrado; mantida para revisar.",
    source: "presenca",
  },
  telefone: {
    code: "unverified_phone",
    message: "Telefone não encontrado; mantida para revisar.",
    source: "presenca",
  },
  mei: {
    code: "unverified_mei",
    message: "Situação MEI não confirmada; mantida para revisar.",
    source: "receita",
  },
  cnae: {
    code: "unverified_cnae",
    message: "CNAE não confirmado; mantida para revisar.",
    source: "receita",
  },
  porte: {
    code: "unverified_size",
    message: "Porte não confirmado; mantida para revisar.",
    source: "receita",
  },
  capital: {
    code: "unverified_capital",
    message: "Capital social não confirmado; mantida para revisar.",
    source: "receita",
  },
  simples: {
    code: "unverified_simples",
    message: "Opção pelo Simples não confirmada; mantida para revisar.",
    source: "receita",
  },
  tipo: {
    code: "unverified_branch",
    message: "Matriz ou filial não confirmada; mantida para revisar.",
    source: "receita",
  },
};

/** Review caveats for filters that could not be verified. Missing data is not treated as a miss. */
export function caveatsForUnverifiedRequirements(
  requirements: readonly RequirementResult[],
): CandidateCaveat[] {
  const notes: CandidateCaveat[] = [];
  const seen = new Set<string>();
  for (const item of requirements) {
    if (item.state !== "nao_verificado") continue;
    const note = UNVERIFIED_CAVEATS[item.id];
    if (!note || seen.has(note.code)) continue;
    seen.add(note.code);
    notes.push(note);
  }
  return notes;
}

export const UNVERIFIED_CNPJ_CAVEAT: CandidateCaveat = {
  code: "unverified_cnpj",
  message: "CNPJ não confirmado na Receita; mantida para revisar.",
  source: "receita",
};
