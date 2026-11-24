import * as z from "zod";
import { AccountLocationInput, AccountLocationSchema } from "./account-location.js";
import { Id } from "./ids.js";

export const CANDIDATE_STATUSES = ["new", "sent", "dismissed", "excluded"] as const;
export const CandidateStatusSchema = z.enum(CANDIDATE_STATUSES);
export type CandidateStatus = z.infer<typeof CandidateStatusSchema>;

export const CANDIDATE_SOURCES = ["bot", "manual", "round"] as const;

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

/** A company proposed to the workspace. It holds company data only: never a person's name, e-mail or phone. */
/** The size the Federal Revenue gives a company: MEI, micro, small, or the rest. */
export const COMPANY_SIZES = ["mei", "me", "epp", "demais"] as const;
export const CompanySizeSchema = z.enum(COMPANY_SIZES);
export type CompanySize = z.infer<typeof CompanySizeSchema>;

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
});
export type CandidateProfile = z.infer<typeof CandidateProfileSchema>;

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
  if (funnel.scraped === 0) return "no_postings";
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
  result: z.enum(["added", "exists", "in_accounts", "excluded"]),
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
