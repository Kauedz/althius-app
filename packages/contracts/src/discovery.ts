import * as z from "zod";
import { AccountLocationInput, AccountLocationSchema } from "./account-location.js";
import { mergeCaveats } from "./discovery-pipeline.js";
import { Id } from "./ids.js";

export const CANDIDATE_STATUSES = ["new", "sent", "dismissed", "excluded"] as const;
export const CandidateStatusSchema = z.enum(CANDIDATE_STATUSES);
export type CandidateStatus = z.infer<typeof CandidateStatusSchema>;

export const CANDIDATE_SOURCES = ["bot", "manual", "round", "descoberta"] as const;

/** How a Brazilian company pays its taxes. */
export const TAX_REGIMES = ["simples", "presumido", "real"] as const;
export const TaxRegimeSchema = z.enum(TAX_REGIMES);
export type TaxRegime = z.infer<typeof TaxRegimeSchema>;

/** The first eight digits of a CNPJ: the same company across all its branches. */
export function cnpjRootOf(cnpj: string | null | undefined): string | null {
  const digits = (cnpj ?? "").replace(/\D/g, "");
  return digits.length === 14 || digits.length === 8 ? digits.slice(0, 8) : null;
}

/**
 * Why a company was found: the signal it was giving, in a short phrase, and the page that shows it. Never a person: a
 * job posting or a news item is kept as its title and its link, not its text.
 */
export const EvidenceSchema = z.object({
  /** The catalog signal it is. */
  typeId: z.string().trim().min(1).max(80),
  phrase: z.string().trim().min(1).max(300),
  /** Where it was seen, such as "vagas". */
  source: z.string().trim().max(60),
  url: z.string().trim().url().max(2000).nullable().optional(),
  /** When the source says it happened. */
  publishedAt: z.string().datetime().nullable().optional(),
});
export type Evidence = z.infer<typeof EvidenceSchema>;

/** The canonical G26 discovery cascade order: activity -> signals -> location -> Google rating -> contact -> Receita. */
export const DISCOVERY_CASCADE_STEPS = [
  "activity",
  "signals",
  "location",
  "google_rating",
  "contact",
  "registry",
] as const;
export type DiscoveryCascadeStep = (typeof DISCOVERY_CASCADE_STEPS)[number];

/** A company proposed to the workspace. It holds company data only: never a person's name, e-mail or phone. */
/** The size the Federal Revenue gives a company: MEI, micro, small, or the rest. */
export const COMPANY_SIZES = ["mei", "me", "epp", "demais"] as const;
export const CompanySizeSchema = z.enum(COMPANY_SIZES);
export type CompanySize = z.infer<typeof CompanySizeSchema>;

/** Estimated yearly revenue band inferred from Federal Revenue porte (LC 123/2006 & LC 238/2026). */
export const EstimatedAnnualRevenueSchema = z.object({
  label: z.string().max(100),
  minBrl: z.number().nonnegative().nullable(),
  maxBrl: z.number().nonnegative().nullable(),
});
export type EstimatedAnnualRevenue = z.infer<typeof EstimatedAnnualRevenueSchema>;

/** Computes the estimated annual revenue band in BRL for a Federal Revenue porte. */
export function estimatedAnnualRevenueForSize(
  size: CompanySize,
  year: number = new Date().getFullYear(),
): EstimatedAnnualRevenue {
  const meiCeiling = year >= 2028 ? 140_000 : year === 2027 ? 110_000 : 81_000;
  const meiLabel = year >= 2028 ? "R$ 140 mil" : year === 2027 ? "R$ 110 mil" : "R$ 81 mil";
  switch (size) {
    case "mei":
      return { label: `Até ${meiLabel}/ano (MEI)`, minBrl: 0, maxBrl: meiCeiling };
    case "me":
      return { label: `De ${meiLabel} a R$ 360 mil/ano (ME)`, minBrl: meiCeiling, maxBrl: 360_000 };
    case "epp":
      return {
        label: "De R$ 360 mil a R$ 4,8 milhões/ano (EPP)",
        minBrl: 360_000,
        maxBrl: 4_800_000,
      };
    case "demais":
      return {
        label: "Acima de R$ 4,8 milhões/ano (Acima de EPP)",
        minBrl: 4_800_000,
        maxBrl: null,
      };
  }
}

export type PorteSimplesValidationResult =
  | { valid: true }
  | {
      valid: false;
      reason:
        | "mei_requires_simples"
        | "mei_size_conflict"
        | "demais_excludes_simples"
        | "demais_excludes_mei"
        | "cnae_prohibited_for_mei";
      message: string;
      guidance: string;
    };

function normalizeTriState(value: boolean | "yes" | "no" | "" | undefined): boolean | undefined {
  if (value === true || value === "yes") return true;
  if (value === false || value === "no") return false;
  return undefined;
}

/**
 * Validates the legal porte × Simples Nacional compatibility rules (G26):
 * - MEI (Simei) is ALWAYS opted into Simples Nacional (cannot combine MEI with simples=false).
 * - ME / EPP may be either Simples optante or não optante.
 * - Acima de EPP ("demais") exceeds the Simples Nacional ceiling and cannot be opted into Simples or MEI.
 */
/** Regulated professions legally prohibited from registering as MEI (Resolução CGSN nº 140/2018, Anexo XI). */
const REGULATED_NON_MEI_CNAES: Readonly<Record<string, string>> = {
  "6911701": "Serviços advocatícios (OAB)",
  "6920601": "Atividades de contabilidade (CRC)",
  "7111100": "Serviços de arquitetura (CAU)",
  "7112000": "Serviços de engenharia (CREA)",
  "8630501": "Atividade médica ambulatorial com recursos para procedimentos cirúrgicos (CRM)",
  "8630502": "Atividade médica ambulatorial com recursos para exames complementares (CRM)",
  "8630503": "Atividade médica ambulatorial restrita a consultas (CRM)",
  "8630504": "Atividade odontológica (CRO)",
  "8650003": "Atividades de psicologia e psicanálise (CRP)",
  "7500100": "Atividades veterinárias (CRMV)",
};

export function validatePorteSimplesCombination(input: {
  sizes?: readonly string[] | undefined;
  simples?: boolean | "yes" | "no" | "" | undefined;
  mei?: boolean | "yes" | "no" | "" | undefined;
  cnaes?: readonly string[] | undefined;
}): PorteSimplesValidationResult {
  const simples = normalizeTriState(input.simples);
  const mei = normalizeTriState(input.mei);
  const sizes = Array.from(
    new Set((input.sizes ?? []).map((s) => s.trim().toLowerCase()).filter(Boolean)),
  );
  const onlyMei = sizes.length === 1 && sizes[0] === "mei";
  const onlyDemais = sizes.length === 1 && sizes[0] === "demais";

  if ((mei === true || onlyMei) && simples === false) {
    return {
      valid: false,
      reason: "mei_requires_simples",
      message:
        "Combinação inválida: MEI é sempre optante pelo Simples Nacional e não pode ser filtrado junto com 'não optante pelo Simples'.",
      guidance:
        "Remova o filtro 'não optante pelo Simples' para buscar MEIs, ou troque o porte para ME, EPP ou Acima de EPP.",
    };
  }

  if (onlyMei && mei === false) {
    return {
      valid: false,
      reason: "mei_size_conflict",
      message:
        "Combinação inválida: o porte selecionado é exclusivamente MEI, mas o filtro exclui MEI.",
      guidance: "Remova a exclusão de MEI ou selecione outros portes (ME, EPP ou Acima de EPP).",
    };
  }

  if (onlyDemais && simples === true) {
    return {
      valid: false,
      reason: "demais_excludes_simples",
      message:
        "Combinação inválida: empresas acima de EPP ('demais') excedem o teto do Simples Nacional e não são optantes.",
      guidance:
        "Remova o filtro 'optante pelo Simples' ou inclua portes ME/EPP (que podem optar pelo Simples).",
    };
  }

  if (onlyDemais && mei === true) {
    return {
      valid: false,
      reason: "demais_excludes_mei",
      message:
        "Combinação inválida: empresas acima de EPP ('demais') não podem ser enquadradas como MEI.",
      guidance: "Escolha apenas o porte MEI ou remova o filtro de MEI.",
    };
  }

  const normalizedCnaes = (input.cnaes ?? [])
    .map((code) => code.replace(/\D/g, ""))
    .filter(Boolean);
  if ((onlyMei || mei === true) && normalizedCnaes.length > 0) {
    const blocked = normalizedCnaes.filter((code) => code in REGULATED_NON_MEI_CNAES);
    if (blocked.length === normalizedCnaes.length) {
      const sample = blocked[0]!;
      const label = REGULATED_NON_MEI_CNAES[sample];
      return {
        valid: false,
        reason: "cnae_prohibited_for_mei",
        message: `Combinação incompatível: o CNAE ${sample} (${label}) é atividade regulamentada vedada ao MEI pela Resolução CGSN nº 140/2018.`,
        guidance:
          "Profissionais autônomos e escritórios dessa área atuam como ME, EPP ou Sociedade Unipessoal (Demais). Troque o porte de MEI para ME ou EPP para consultar os milhares de CNPJs ativos na base da Receita Federal.",
      };
    }
  }

  return { valid: true };
}

/**
 * What the search and its cascade learned about a company: from the map listing (phone, rating, reviews, category) and
 * from the public company registry (CNAE, size, Simples, capital, age, how many partners). Company data only: the
 * partners are counted, never named.
 */
export const CandidateProfileSchema = z.object({
  /** The company's own phone, as its map listing shows it. */
  phone: z.string().max(40).optional(),
  rating: z.number().min(0).max(5).optional(),
  reviews: z.number().int().nonnegative().optional(),
  /** The category of its map listing, such as "Construtora". */
  category: z.string().max(120).optional(),
  mapsUrl: z.string().url().max(2000).optional(),
  instagram: z.string().max(200).optional(),
  cnae: z.object({ code: z.string().max(10), description: z.string().max(300) }).optional(),
  size: CompanySizeSchema.optional(),
  /** Estimated annual revenue band inferred from the company's Federal Revenue porte. */
  estimatedAnnualRevenue: EstimatedAnnualRevenueSchema.optional(),
  /** The search asked for company size and the public registry did not confirm it. */
  sizeUnconfirmed: z.boolean().optional(),
  simples: z.boolean().optional(),
  mei: z.boolean().optional(),
  /** Share capital, in reais. */
  capital: z.number().nonnegative().optional(),
  /** When the company opened (ISO date). */
  openedAt: z.string().max(40).optional(),
  partners: z.number().int().nonnegative().optional(),
  /** The head office, or a branch of it. */
  branch: z.enum(["matriz", "filial"]).optional(),
  /** The other activities the company declared, besides its main one. */
  secondaryCnaes: z
    .array(z.object({ code: z.string().max(10), description: z.string().max(300) }))
    .max(100)
    .optional(),
  /** ATIVA, BAIXADA, INAPTA… */
  registryStatus: z.string().max(60).optional(),
  /** Layered registry-match assessment: confidence (0-100), tier, winning method, and optional note (e.g. marca/produto). */
  match: z
    .object({
      method: z.string().max(40),
      confidence: z.number().int().min(0).max(100),
      tier: z.enum(["high", "medium", "low", "none"]),
      note: z.string().max(40).optional(),
    })
    .optional(),
  searchScore: z.number().min(0).max(1).optional(),
  /** How the engine classified this company, with the per-filter states. Absent on older rows. */
  qualification: z
    .object({
      bucket: z.enum(["qualified", "review", "rejected", "skipped"]).optional(),
      requirements: z
        .array(
          z.object({
            id: z.string().max(80),
            group: z.enum(["cadastrais", "presenca", "reputacao", "sinais", "eventos"]),
            state: z.enum(["confirmado", "reprovado", "nao_verificado"]),
            reason: z.string().max(80).optional(),
          }),
        )
        .max(40)
        .optional(),
    })
    .optional(),
  /** Per-company caveats (estimated revenue, few reviews, possible successor CNPJ). */
  caveats: z
    .array(
      z.object({
        code: z.enum([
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
        ]),
        message: z.string().max(300),
        source: z.string().max(60).optional(),
      }),
    )
    .max(20)
    .optional(),
});
export type CandidateProfile = z.infer<typeof CandidateProfileSchema>;

/** Whether a stored profile still carries a Receita confirmation for this CNPJ. */
export function receitaMatchPersisted(
  profile: CandidateProfile | null | undefined,
  cnpj?: string | null,
): boolean {
  const digits = (cnpj ?? "").replace(/\D/g, "");
  if (digits.length !== 14 || !profile) return false;
  return Boolean(profile.registryStatus || profile.match?.tier === "high");
}

/** The match object written when the local Federal Revenue base confirms a CNPJ. */
export function highReceitaMatch(): NonNullable<CandidateProfile["match"]> {
  return { method: "registry", confidence: 90, tier: "high" };
}

function clip(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

/**
 * Makes a candidate profile safe to store: trims fields to the schema, keeps a Receita confirmation
 * when one is present, and never throws. Invalid leftover keys are dropped instead of failing the write.
 */
export function sanitizeCandidateProfile(value: unknown): CandidateProfile | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const cnaeRaw =
    raw.cnae && typeof raw.cnae === "object" ? (raw.cnae as Record<string, unknown>) : undefined;
  const matchRaw =
    raw.match && typeof raw.match === "object" ? (raw.match as Record<string, unknown>) : undefined;
  const secondary = Array.isArray(raw.secondaryCnaes)
    ? raw.secondaryCnaes.slice(0, 100).flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const row = item as Record<string, unknown>;
        const code = clip(row.code, 10);
        const description = clip(row.description, 300) ?? "";
        return code ? [{ code, description }] : [];
      })
    : undefined;
  const confidence = Number(matchRaw?.confidence);
  const tier = matchRaw?.tier;
  const cleaned: Record<string, unknown> = {
    ...raw,
    ...(clip(raw.phone, 40) ? { phone: clip(raw.phone, 40) } : { phone: undefined }),
    ...(clip(raw.category, 120) ? { category: clip(raw.category, 120) } : {}),
    ...(clip(raw.instagram, 200) ? { instagram: clip(raw.instagram, 200) } : {}),
    ...(clip(raw.openedAt, 40) ? { openedAt: clip(raw.openedAt, 40) } : {}),
    ...(clip(raw.registryStatus, 60) ? { registryStatus: clip(raw.registryStatus, 60) } : {}),
    ...(cnaeRaw && clip(cnaeRaw.code, 10)
      ? {
          cnae: { code: clip(cnaeRaw.code, 10), description: clip(cnaeRaw.description, 300) ?? "" },
        }
      : {}),
    ...(secondary && secondary.length > 0 ? { secondaryCnaes: secondary } : {}),
    ...(matchRaw && (tier === "high" || tier === "medium" || tier === "low" || tier === "none")
      ? {
          match: {
            method: clip(matchRaw.method, 40) ?? "registry",
            confidence: Number.isFinite(confidence)
              ? Math.max(0, Math.min(100, Math.round(confidence)))
              : 0,
            tier,
            ...(clip(matchRaw.note, 40) ? { note: clip(matchRaw.note, 40) } : {}),
          },
        }
      : {}),
  };
  if (typeof raw.capital === "string" && raw.capital.trim()) {
    const capital = Number(raw.capital);
    if (Number.isFinite(capital) && capital >= 0) cleaned.capital = capital;
    else delete cleaned.capital;
  }
  const parsed = CandidateProfileSchema.safeParse(cleaned);
  if (parsed.success) return parsed.data;
  const fallback: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(cleaned)) {
    const one = CandidateProfileSchema.partial().safeParse({ [key]: field });
    if (one.success && one.data[key as keyof CandidateProfile] !== undefined) {
      fallback[key] = one.data[key as keyof CandidateProfile];
    }
  }
  const again = CandidateProfileSchema.safeParse(fallback);
  return again.success ? again.data : undefined;
}

/**
 * Combines two profiles without dropping a Receita confirmation the current row already had.
 */
export function mergeCandidateProfiles(
  current: unknown,
  incoming: unknown,
): CandidateProfile | undefined {
  const a = sanitizeCandidateProfile(current) ?? {};
  const b = sanitizeCandidateProfile(incoming) ?? {};
  const keepHigh = a.match?.tier === "high" && b.match?.tier !== "high";
  return sanitizeCandidateProfile({
    ...a,
    ...b,
    ...(a.registryStatus && !b.registryStatus ? { registryStatus: a.registryStatus } : {}),
    match: keepHigh ? a.match : (b.match ?? a.match),
    caveats: mergeCaveats(a.caveats, b.caveats),
  });
}

export const DiscoveryFunnelActorSchema = z.object({
  name: z.string().max(80),
  status: z.enum(["ok", "empty", "error", "skipped"]),
  rows: z.number().int().nonnegative(),
  costMicros: z.number().int().nonnegative().optional(),
  seconds: z.number().nonnegative().optional(),
});
export type DiscoveryFunnelActor = z.infer<typeof DiscoveryFunnelActorSchema>;

/** What the search saw and where companies left, so the screen and the bot can tell the same story. */
export const DiscoveryFunnelSchema = z.object({
  scraped: z.number().int().nonnegative(),
  dateCut: z.number().int().nonnegative(),
  placeCut: z.number().int().nonnegative(),
  titleOk: z.number().int().nonnegative(),
  matched: z.number().int().nonnegative(),
  sectorOk: z.number().int().nonnegative(),
  shown: z.number().int().nonnegative(),
  left: z.record(z.string().max(40), z.number().int().nonnegative()),
  actors: z.array(DiscoveryFunnelActorSchema).max(20),
});
export type DiscoveryFunnel = z.infer<typeof DiscoveryFunnelSchema>;

/** The step or source filter that lost the most companies in a search that showed none. */
export type DiscoveryFunnelLoss =
  | "source_error"
  | "no_postings"
  | "date"
  | "place"
  | "title"
  | "sector"
  | "registry"
  | "shown"
  | "no_site"
  | "rating"
  | "reviews"
  | "not_in_registry"
  | "size"
  | "simples"
  | "mei"
  | "branch"
  | "activity"
  | "closed"
  | "known"
  | "filter";

const LEFT_LOSS_REASONS = new Set<string>([
  "no_site",
  "rating",
  "reviews",
  "not_in_registry",
  "size",
  "simples",
  "mei",
  "branch",
  "activity",
  "closed",
  "known",
]);

/** Names the biggest loss so an empty search can say what stopped the companies, not just that none came. */
export function biggestFunnelLoss(funnel: DiscoveryFunnel): DiscoveryFunnelLoss {
  if (funnel.scraped === 0) {
    if (funnel.actors.length > 0 && funnel.actors.every((actor) => actor.status === "error")) {
      return "source_error";
    }
    return "no_postings";
  }
  const [biggestLeft] = (Object.entries(funnel.left) as [string, number][])
    .filter(([, count]) => count > 0)
    .sort(([a, countA], [b, countB]) => countB - countA || a.localeCompare(b));
  if (biggestLeft) {
    const reason = biggestLeft[0]!;
    if (reason === "opened" || reason === "posted") return "date";
    if (reason === "place") return "place";
    return LEFT_LOSS_REASONS.has(reason) ? (reason as DiscoveryFunnelLoss) : "filter";
  }
  const drops: [DiscoveryFunnelLoss, number][] = [
    ["date", funnel.dateCut],
    ["place", funnel.placeCut],
    ["title", funnel.scraped - funnel.titleOk],
    ["sector", funnel.titleOk - funnel.sectorOk],
    ["registry", funnel.sectorOk - funnel.matched],
    ["shown", funnel.matched - funnel.shown],
  ];
  const biggest = drops.reduce((best, drop) => (drop[1] > best[1] ? drop : best));
  return biggest[1] > 0 ? biggest[0]! : "filter";
}

export const CandidateSchema = z.object({
  id: Id,
  name: z.string(),
  domain: z.string().nullable(),
  /** The CNPJ, digits only, when known. */
  legalIdentifier: z.string().nullable(),
  segment: z.string().nullable(),
  location: AccountLocationSchema.nullable(),
  /** The signal that brought it, when a search by signal found it. */
  evidence: EvidenceSchema.nullable().optional(),
  reason: z.string().nullable(),
  /** What the company does, in a sentence, when the search said. */
  description: z.string().nullable().optional(),
  /** Head count, when the search said. */
  employees: z.number().int().nonnegative().nullable().optional(),
  taxRegime: TaxRegimeSchema.nullable().optional(),
  profile: CandidateProfileSchema.nullable().optional(),
  source: z.enum(CANDIDATE_SOURCES),
  roundId: Id.nullable().optional(),
  status: CandidateStatusSchema,
  /** The account it became, once sent. */
  accountId: Id.nullable(),
  createdByBotId: Id.nullable(),
  createdByUserId: Id.nullable(),
  createdAt: z.string(),
});
export type Candidate = z.infer<typeof CandidateSchema>;

export const ExclusionSchema = z.object({
  id: Id,
  name: z.string(),
  domain: z.string().nullable(),
  /** The CNPJ root, which covers every branch. */
  cnpjRoot: z.string().nullable(),
  createdAt: z.string(),
});
export type Exclusion = z.infer<typeof ExclusionSchema>;

export const CANDIDATE_NAME_MAX_LENGTH = 200;
export const CANDIDATE_REASON_MAX_LENGTH = 500;

/** What a bot or a person proposes. Company data only. */
export const AddCandidateInput = z.object({
  name: z.string().trim().min(1).max(CANDIDATE_NAME_MAX_LENGTH),
  domain: z.string().trim().max(260).optional(),
  cnpj: z.string().trim().max(40).optional(),
  segment: z.string().trim().max(120).optional(),
  reason: z.string().trim().max(CANDIDATE_REASON_MAX_LENGTH).optional(),
  roundId: Id.optional(),
  description: z.string().trim().max(1000).optional(),
  employees: z.number().int().nonnegative().optional(),
  taxRegime: TaxRegimeSchema.optional(),
  /** The address, and the exact point when the source gives one (a map listing does). */
  location: AccountLocationInput.extend({
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
  }).optional(),
  evidence: EvidenceSchema.optional(),
  profile: CandidateProfileSchema.optional(),
});
export type AddCandidateInput = z.infer<typeof AddCandidateInput>;

/** Why a proposal did not become a new candidate. */
export const AddCandidateResultSchema = z.object({
  result: z.enum(["added", "exists", "in_accounts", "excluded", "dismissed_recent"]),
  /** The company is already an account and the signal was added to it. */
  signalAdded: z.boolean().optional(),
  candidate: CandidateSchema.nullable(),
  assignedUserId: Id.nullable().optional(),
  /** A search found a company the workspace already had: its row now belongs to this search's run, status unchanged. */
  inRound: z.boolean().optional(),
});
export type AddCandidateResult = z.infer<typeof AddCandidateResultSchema>;

export const ListCandidatesInput = z.object({ status: CandidateStatusSchema.optional() });
export type ListCandidatesInput = z.infer<typeof ListCandidatesInput>;

export const CandidateIdInput = z.object({ id: Id });

/** Adds the address of a company that came without one, from its CEP. */
export const LocateCandidateInput = z.object({ id: Id, postalCode: z.string().trim().max(20) });
export type LocateCandidateInput = z.infer<typeof LocateCandidateInput>;
export type CandidateIdInput = z.infer<typeof CandidateIdInput>;

/** What the acceptances are for. Each is asked for and kept apart: accepting one does not cover the other. */
export const LGPD_KINDS = ["discovery_send", "committee_enrichment", "form_capture"] as const;
export const LgpdKindSchema = z.enum(LGPD_KINDS);
export type LgpdKind = z.infer<typeof LgpdKindSchema>;

/**
 * The version of the term a person agrees to. A new version means the term changed, so everyone is asked again.
 * The wording itself is the lawyers'; change this only together with it.
 */
export const LGPD_TERM_VERSION = "2026-11-06.1";

/** Accepted and asked not to be shown again: only then is the term skipped on the next action. */
export const LgpdStatusSchema = z.object({
  kind: LgpdKindSchema,
  version: z.string(),
  accepted: z.boolean(),
});
export type LgpdStatus = z.infer<typeof LgpdStatusSchema>;

export const LgpdKindInput = z.object({ kind: LgpdKindSchema });
export type LgpdKindInput = z.infer<typeof LgpdKindInput>;

/** Agreeing is recorded each time; `remember` also skips the term next time, until its version changes. */
export const AcceptLgpdInput = z.object({
  kind: LgpdKindSchema,
  remember: z.boolean().default(false),
});
export type AcceptLgpdInput = z.input<typeof AcceptLgpdInput>;

/** How long an agreement made without `remember` covers the action it was given for. */
export const LGPD_ACCEPTANCE_FRESH_MS = 10 * 60 * 1000;
