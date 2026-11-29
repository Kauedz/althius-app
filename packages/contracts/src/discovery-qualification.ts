/** Defaults and pure rules for Phase 1 discovery: execution cases, requirement states, and result buckets. */

/** A newly opened company counts as new for this many days after the opening date. */
export const EMPRESA_NOVA_MAX_DAYS = 30;

/** When a Maps rating filter is on and the person does not set a review floor, this many reviews are required. */
export const DEFAULT_MIN_MAPS_REVIEWS = 10;

/** Default monthly credit ceiling for an Editor, which the owner can raise or lower. */
export const DEFAULT_EDITOR_MONTHLY_CREDIT_LIMIT = 100;

/** Ceiling on pages extracted by Firecrawl (and similar investigators) in one search. */
export const MAX_INVESTIGATION_PAGES_PER_SEARCH = 20;

/** When a BNDES/FINEP filter is on without an explicit stage, counting starts at the signed contract. */
export const BNDES_FINEP_DEFAULT_STAGE = "contratacao" as const;

export const REQUIREMENT_STATES = ["confirmado", "reprovado", "nao_verificado"] as const;
export type RequirementState = (typeof REQUIREMENT_STATES)[number];

export const FILTER_GROUPS = [
  "cadastrais",
  "presenca",
  "reputacao",
  "sinais",
  "eventos",
] as const;
export type FilterGroup = (typeof FILTER_GROUPS)[number];

export const RESULT_BUCKETS = ["qualified", "review", "rejected", "skipped"] as const;
export type ResultBucket = (typeof RESULT_BUCKETS)[number];

export const EXECUTION_CASES = ["A", "B", "C", "D"] as const;
export type ExecutionCase = (typeof EXECUTION_CASES)[number];

export const BNDES_FINEP_STAGES = ["aprovacao", "contratacao", "desembolso"] as const;
export type BndesFinepStage = (typeof BNDES_FINEP_STAGES)[number];

/** Signals that are hiring or ads, used to choose the execution case. */
export const HIRING_SIGNAL_IDS = [
  "abertura-de-vagas",
  "crescimento-de-equipes",
  "contratando",
] as const;

export const SIGNAL_IDS = {
  hiring: "abertura-de-vagas",
  hiringScale: "crescimento-de-equipes",
  ads: "anuncios-meta",
  newCompany: "nova-empresa-aberta",
  newBranch: "nova-filial-ou-sede",
  publicContract: "licitacoes",
  bndesFinep: "financiamento-bndes-finep",
} as const;

export type RequirementResult = {
  id: string;
  group: FilterGroup;
  state: RequirementState;
  /** Short reason, especially to tell "não encontrei" apart from proven absence. */
  reason?: string;
};

export type DiscoveryPlanInput = {
  cnaes?: readonly string[] | undefined;
  state?: string | undefined;
  city?: string | undefined;
  cities?: readonly string[] | undefined;
  signal?: string | undefined;
  jobRoles?: readonly string[] | undefined;
  hasWebsite?: boolean | undefined;
  hasPhone?: boolean | undefined;
  minRating?: number | undefined;
  minReviews?: number | undefined;
  sizes?: readonly string[] | undefined;
  capitalMin?: number | undefined;
  capitalMax?: number | undefined;
  openedFrom?: string | undefined;
  openedTo?: string | undefined;
  simples?: boolean | undefined;
  mei?: boolean | undefined;
  branch?: string | undefined;
  employeesMin?: number | undefined;
  employeesMax?: number | undefined;
  taxRegimes?: readonly string[] | undefined;
  /** When true, every selected signal must be confirmed; the default is any one signal. */
  allSignalsRequired?: boolean | undefined;
};

export type DiscoveryPlan = {
  case: ExecutionCase;
  /** How case B starts; ignored for the other cases. */
  strategy?: "registry_first" | "web_first";
  /** A short reason the planner can log or show. */
  reason: string;
};

export function hasLocation(input: DiscoveryPlanInput): boolean {
  return Boolean(input.state || input.city || (input.cities && input.cities.length > 0));
}

export function hasCnae(input: DiscoveryPlanInput): boolean {
  return Boolean(input.cnaes && input.cnaes.length > 0);
}

/** External requirements that cannot be answered from the Receita base alone. */
export function hasExternalRequirement(input: DiscoveryPlanInput): boolean {
  return Boolean(
    input.signal ||
      (input.jobRoles && input.jobRoles.length > 0) ||
      input.hasWebsite ||
      input.hasPhone ||
      input.minRating !== undefined ||
      input.minReviews !== undefined,
  );
}

/**
 * Picks the execution case from the selected filters.
 * A: CNAE (usually with a place) plus an external signal or presence check, starting from the Receita base.
 * B: place plus an external signal, without CNAE; the planner may start from the city's CNPJs or from the web.
 * C: cadastral filters only, answered in the internal base, with no web trip.
 * D: signals only, without CNAE; missing CNAE is not an error and is not a generic sweep.
 */
export function planDiscoverySearch(input: DiscoveryPlanInput): DiscoveryPlan {
  const cnae = hasCnae(input);
  const place = hasLocation(input);
  const external = hasExternalRequirement(input);
  const signal = Boolean(input.signal || (input.jobRoles && input.jobRoles.length > 0));

  if (!external) {
    return {
      case: "C",
      reason: "Só filtros cadastrais: resolver na base interna, sem ir à web.",
    };
  }
  if (cnae) {
    return {
      case: "A",
      reason:
        "CNAE e requisito externo: filtrar a base e, em lotes, comprovar o sinal, o site ou a reputação.",
    };
  }
  if (place) {
    const webFirst = signal && !hiringOrRegistrySignal(input.signal);
    return {
      case: "B",
      strategy: webFirst ? "web_first" : "registry_first",
      reason: webFirst
        ? "Sinal e local, sem CNAE: começar pelas evidências na web e cruzar com a base."
        : "Sinal e local, sem CNAE: começar pelos CNPJs do lugar e investigar o sinal.",
    };
  }
  return {
    case: "D",
    reason:
      "Só sinais, sem CNAE: descobrir pelas fontes do sinal, identificar o CNPJ e validar. A ausência de CNAE não é erro.",
  };
}

function hiringOrRegistrySignal(signal: string | undefined): boolean {
  if (!signal) return false;
  return (
    signal === SIGNAL_IDS.hiring ||
    signal === SIGNAL_IDS.hiringScale ||
    signal === SIGNAL_IDS.newCompany ||
    signal === SIGNAL_IDS.newBranch ||
    signal === SIGNAL_IDS.ads
  );
}

export type EvaluateInput = {
  requirements: readonly RequirementResult[];
  /** When true, every signal requirement must be confirmado. Default: any one signal is enough. */
  allSignalsRequired?: boolean;
  /** Exclusions always win. */
  excluded?: boolean;
};

/**
 * Turns per-filter states into a result bucket.
 * Exclusions win. Any reprovado rejects. All required groups confirmed qualifies.
 * Leftover não verificado, with no reprovado, goes to review. "Não encontrei" is not "não existe".
 */
export function evaluateDiscoveryCondition(input: EvaluateInput): ResultBucket {
  if (input.excluded) return "skipped";
  const requirements = input.requirements;
  if (requirements.some((item) => item.state === "reprovado")) return "rejected";

  const groups = new Set(requirements.map((item) => item.group));
  for (const group of groups) {
    const ofGroup = requirements.filter((item) => item.group === group);
    if (group === "sinais" && !input.allSignalsRequired) {
      if (ofGroup.some((item) => item.state === "confirmado")) continue;
      if (ofGroup.every((item) => item.state === "nao_verificado")) {
        /* group still pending */
      } else if (!ofGroup.some((item) => item.state === "confirmado")) {
        return "review";
      }
    } else if (!ofGroup.every((item) => item.state === "confirmado")) {
      if (ofGroup.some((item) => item.state === "nao_verificado")) return "review";
    }
  }

  if (requirements.length === 0) return "review";
  if (requirements.every((item) => item.state === "confirmado")) return "qualified";

  const pending = requirements.some((item) => item.state === "nao_verificado");
  if (pending) {
    if (groups.has("sinais") && !input.allSignalsRequired) {
      const signals = requirements.filter((item) => item.group === "sinais");
      const others = requirements.filter((item) => item.group !== "sinais");
      const signalsOk = signals.some((item) => item.state === "confirmado");
      const othersOk = others.every((item) => item.state === "confirmado");
      if (signalsOk && othersOk) return "qualified";
    }
    return "review";
  }
  return "qualified";
}

/** Applies approved defaults onto a criteria object without inventing filters the person did not select. */
export function applyDiscoveryDefaults<T extends DiscoveryPlanInput>(
  input: T,
  today: Date = new Date(),
): T & DiscoveryPlanInput {
  const next: T & DiscoveryPlanInput = { ...input };
  if (next.minRating !== undefined && next.minReviews === undefined) {
    next.minReviews = DEFAULT_MIN_MAPS_REVIEWS;
  }
  if (next.signal === SIGNAL_IDS.newCompany && !next.openedFrom && !next.openedTo) {
    next.openedFrom = isoDateDaysAgo(today, EMPRESA_NOVA_MAX_DAYS);
  }
  return next;
}

export function isoDateDaysAgo(from: Date, days: number): string {
  const at = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  at.setUTCDate(at.getUTCDate() - days);
  return at.toISOString().slice(0, 10);
}

/**
 * Monthly credit ceiling for an Editor (the space member role). Owners and admins have no member cap.
 * A stored override, when members can set one, wins over the default of 100.
 * Enforcement of the cap is hooked when SpaceMember can store creditLimit; the default lives here.
 */
export function editorMonthlyCreditLimit(
  role: string,
  override?: number | null,
): number | undefined {
  if (role === "owner" || role === "admin") return undefined;
  return override ?? DEFAULT_EDITOR_MONTHLY_CREDIT_LIMIT;
}

/** A stored company is in "Para revisar" when the engine said so, or when an older row is an unconfirmed match. */
export function isReviewCandidate(profile: unknown): boolean {
  if (!profile || typeof profile !== "object") return false;
  const data = profile as {
    qualification?: { bucket?: string | undefined } | undefined;
    sizeUnconfirmed?: boolean | undefined;
    match?: { tier?: string | undefined } | undefined;
  };
  if (data.qualification?.bucket === "review") return true;
  if (data.qualification?.bucket === "qualified") return false;
  return data.sizeUnconfirmed === true || (data.match?.tier !== undefined && data.match.tier !== "high");
}
