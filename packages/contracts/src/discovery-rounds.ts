import * as z from "zod";
import {
  CompanySizeSchema,
  DiscoveryFunnelSchema,
  TaxRegimeSchema,
  validatePorteSimplesCombination,
} from "./discovery.js";
import { PostedWithinSchema } from "./discovery-search-request.js";
import { Id } from "./ids.js";

/** How often a round looks again. A manual round runs only when asked. */
export const ROUND_FREQUENCIES = ["manual", "daily", "twice_daily"] as const;
export const RoundFrequencySchema = z.enum(ROUND_FREQUENCIES);
export type RoundFrequency = z.infer<typeof RoundFrequencySchema>;

const HOUR_MS = 3_600_000;

/** When the round runs next after a run at `from`; null for a manual round. */
export function nextRunAfter(frequency: RoundFrequency, from: Date): Date | null {
  if (frequency === "daily") return new Date(from.getTime() + 24 * HOUR_MS);
  if (frequency === "twice_daily") return new Date(from.getTime() + 12 * HOUR_MS);
  return null;
}

export const ROUND_NAME_MAX_LENGTH = 120;
export const ROUND_MAX_RESULTS = 25;
/** Upper bound for Descoberta's dedicated "Find signals in N companies" scan. */
export const DESCOBERTA_SIGNAL_SCAN_MAX = 200;
export const ROUND_DEFAULT_RESULTS = 10;

/**
 * What a round looks for. At least a description, an industry or a technology: a search with none of them would
 * return anything. The place narrows it (country, state, city); Brazil is the default.
 */
export const DiscoveryCriteriaSchema = z
  .object({
    /** A signal from the catalog: companies that are giving it now. Only signals marked for discovery. */
    signal: z.string().trim().max(80).optional(),
    /** Several signals at once; `signal` is also set to the first, for older readers. */
    signals: z.array(z.string().trim().min(1).max(80)).max(6).optional(),
    /** The roles to look for when the signal is job postings. */
    jobRoles: z.array(z.string().trim().min(1).max(80)).max(6).optional(),
    postedWithin: PostedWithinSchema.optional(),
    /** The model's checked plan for the job search: the terms it searches, titles it leaves out and the level. */
    rolePlan: z
      .object({
        family: z.string().trim().min(1).max(40),
        terms: z.array(z.string().trim().min(1).max(80)).min(1).max(6),
        negatives: z.array(z.string().trim().min(1).max(80)).max(6),
        seniority: z.string().trim().max(20).optional(),
      })
      .optional(),
    /** What the person picked from the list of segments; it also fills the industry and the words below. */
    segment: z.string().trim().max(40).optional(),
    /** A free-text description of the companies, such as "transportadoras de carga refrigerada". */
    query: z.string().trim().max(300).optional(),
    industry: z.string().trim().max(120).optional(),
    technology: z.string().trim().max(120).optional(),
    /** Two-letter state code. */
    state: z.string().trim().length(2).toUpperCase().optional(),
    city: z.string().trim().max(100).optional(),
    /** Several cities of the state at once; with `city` too, both count. */
    cities: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
    /** Head count range; a company that does not say its size is kept. */
    employeesMin: z.number().int().nonnegative().optional(),
    employeesMax: z.number().int().nonnegative().optional(),
    /** Tax regimes wanted; a company that does not say its regime is kept. */
    taxRegimes: z.array(TaxRegimeSchema).max(3).optional(),
    /** Sizes wanted (MEI, micro, small, the rest); a company whose size is unknown is kept. */
    sizes: z.array(CompanySizeSchema).max(4).optional(),
    /** Minimum and maximum share capital (capital social) in reais. */
    capitalMin: z.number().nonnegative().optional(),
    capitalMax: z.number().nonnegative().optional(),
    /** CNAE codes or their first digits, such as "4120" or the formatted "6920-6/01". */
    cnaes: z
      .array(
        z
          .string()
          .trim()
          .transform((value) => value.replace(/\D/g, ""))
          .pipe(z.string().regex(/^\d{2,7}$/)),
      )
      .max(25)
      .optional(),
    /** Whether the CNAE must be the company's main activity, or may be one of its secondary ones. */
    cnaeScope: z.enum(["primary", "any"]).optional(),
    /** Only head offices, or only branches. */
    branch: z.enum(["matriz", "filial"]).optional(),
    /** Opened on or after, and on or before, these days (yyyy-mm-dd). */
    openedFrom: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    openedTo: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    /** Only companies that opted for Simples Nacional (true), or only those that did not (false). */
    simples: z.boolean().optional(),
    /** Only MEIs (true), or no MEI (false). */
    mei: z.boolean().optional(),
    /** Neighborhoods to look in, of the cities named. */
    districts: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
    /** Cities and neighborhoods whose companies are never kept. */
    excludeCities: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
    excludeDistricts: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
    /** The least map rating, and the least number of reviews, a company must have. */
    minRating: z.number().min(0).max(5).optional(),
    minReviews: z.number().int().nonnegative().optional(),
    hasWebsite: z.boolean().optional(),
    hasPhone: z.boolean().optional(),
    /** Natureza jurídica group. */
    legalNatureKind: z.enum(["privada", "publica", "sem_fins_lucrativos"]).optional(),
    /** Cadastro situations, 02 = ativa. */
    situations: z.array(z.string().trim().min(1).max(2)).max(6).optional(),
    /** 8- or 14-digit CNPJs to keep (punctuation is stripped). */
    cnpjs: z
      .array(
        z
          .string()
          .trim()
          .transform((value) => value.replace(/\D/g, ""))
          .pipe(z.string().regex(/^\d{8}$|^\d{14}$/)),
      )
      .max(200)
      .optional(),
    /** Company names to keep (legal or trade name). */
    names: z.array(z.string().trim().min(2).max(120)).max(50).optional(),
    partnerName: z.string().trim().min(2).max(120).optional(),
    partnerQualification: z.string().trim().min(1).max(4).optional(),
    partnerCountMin: z.number().int().nonnegative().optional(),
    partnerCountMax: z.number().int().nonnegative().optional(),
    foreignPartner: z.boolean().optional(),
    branchCountMin: z.number().int().nonnegative().optional(),
    branchCountMax: z.number().int().nonnegative().optional(),
    radiusFromCnpj: z
      .string()
      .trim()
      .transform((value) => value.replace(/\D/g, ""))
      .pipe(z.string().regex(/^\d{14}$/))
      .optional(),
    radiusKm: z.number().positive().max(1000).optional(),
    simplesAnnex: z.array(z.number().int().min(1).max(5)).max(5).optional(),
    hasDebt: z.boolean().optional(),
    debtKind: z.enum(["fgts", "previdenciaria", "naoPrevidenciaria"]).optional(),
    debtMin: z.number().nonnegative().optional(),
    importer: z.boolean().optional(),
    exporter: z.boolean().optional(),
    tradeYear: z.number().int().min(1997).max(2100).optional(),
    /** When true, every selected signal must be confirmed. The default is any one signal. */
    allSignalsRequired: z.boolean().optional(),
    /** Only the cities named: a short run never widens to the neighbor cities of the same metropolitan region. */
    strictPlace: z.boolean().optional(),
    /** Where to look: the operator data service, or the workspace Apify connected in Composio. */
    via: z.enum(["data_service", "apify", "registry"]).optional(),
    /** ISO 3166-1 alpha-2. */
    country: z.string().trim().length(2).toUpperCase().default("BR"),
  })
  .refine(
    (criteria) =>
      Boolean(
        criteria.query ||
          criteria.industry ||
          criteria.technology ||
          criteria.segment ||
          criteria.signal ||
          criteria.cnaes?.length,
      ),
    {
      message: "Describe the companies, or give an industry or a technology.",
      path: ["query"],
    },
  )
  .superRefine((criteria, ctx) => {
    const check = validatePorteSimplesCombination({
      sizes: criteria.sizes,
      simples: criteria.simples,
      mei: criteria.mei,
      cnaes: criteria.cnaes,
    });
    if (!check.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: check.message,
        path: ["simples"],
      });
    }
  });
export type DiscoveryCriteria = z.infer<typeof DiscoveryCriteriaSchema>;

export const ROUND_RUN_STATUSES = [
  "ok",
  "empty",
  "no_credits",
  "no_key",
  "limit",
  "error",
] as const;
export const RoundRunStatusSchema = z.enum(ROUND_RUN_STATUSES);
export type RoundRunStatus = z.infer<typeof RoundRunStatusSchema>;

/** What a search gave back at each step: what the service returned, what had a name, what was in the place, what was new. */
export const RoundStatsSchema = z.object({
  returned: z.number().int().nonnegative(),
  named: z.number().int().nonnegative(),
  inPlace: z.number().int().nonnegative(),
  /** How many of those the registry confirmed against the round's filters, when the cascade ran. */
  confirmed: z.number().int().nonnegative().optional(),
  added: z.number().int().nonnegative(),
  /** Companies the workspace already had that this run found again: they show in the run, with their own status. */
  known: z.number().int().nonnegative().optional(),
  /** What the run cost, by the companies it delivered, and what was given back for the ones it did not. */
  creditsCharged: z.number().int().nonnegative().optional(),
  creditsRefunded: z.number().int().nonnegative().optional(),
  /** Why companies a source listed were left out, by reason, so an empty run can say what was missing. */
  left: z.record(z.string().max(40), z.number().int().nonnegative()).optional(),
  /** While a run goes: the step it is in and the place it looks in. */
  stage: z.enum(["map", "registry", "scrape", "match", "validate"]).optional(),
  place: z.string().max(120).optional(),
  /** The cities the run looked in, when it widened past the ones named, such as the metropolitan region. */
  widenedTo: z.string().max(120).optional(),
  /** The full funnel of the last run, for the screen to show where companies were lost. */
  funnel: DiscoveryFunnelSchema.optional(),
  /** Breakdown of registry match confidence tiers and cache hits for observability. */
  matchedHigh: z.number().int().nonnegative().optional(),
  matchedMedium: z.number().int().nonnegative().optional(),
  matchedLow: z.number().int().nonnegative().optional(),
  fromCache: z.number().int().nonnegative().optional(),
  /** Companies the engine looked at in this run (qualified, review, rejected or skipped). */
  analyzed: z.number().int().nonnegative().optional(),
  /** Companies left in "Para revisar" (não verificado leftovers, or an unconfirmed match). */
  review: z.number().int().nonnegative().optional(),
  rejected: z.number().int().nonnegative().optional(),
  skipped: z.number().int().nonnegative().optional(),
  /** Planner execution case: A, B, C or D. Not a result bucket. */
  executionCase: z.enum(["A", "B", "C", "D"]).optional(),
  /** The hold covered fewer companies than asked, because credits ran short. */
  creditsLimited: z.boolean().optional(),
  /** How many qualified companies were asked for, before any credit cap. */
  requested: z.number().int().nonnegative().optional(),
  /** How many qualified companies the hold can still pay for. */
  reserved: z.number().int().nonnegative().optional(),
  /** Why a source returned nothing, so an empty run can explain itself. */
  sourceFailure: z.string().max(80).optional(),
});
export type RoundStats = z.infer<typeof RoundStatsSchema>;

export const RoundSchema = z.object({
  id: Id,
  name: z.string(),
  criteria: DiscoveryCriteriaSchema,
  frequency: RoundFrequencySchema,
  /** The most companies one run keeps: generic rounds cap at 25, dedicated Descoberta signal scans at 200. */
  maxResults: z.number().int().min(1).max(DESCOBERTA_SIGNAL_SCAN_MAX),
  enabled: z.boolean(),
  costCapBrlCents: z.number().int().positive().nullable().optional(),
  nextRunAt: z.string().nullable(),
  lastRunAt: z.string().nullable(),
  lastRunStatus: RoundRunStatusSchema.nullable(),
  /** How many new companies the last run added. */
  lastRunFound: z.number().int().nonnegative(),
  lastRunStats: RoundStatsSchema.nullable(),
  /** A run was asked for and has not finished: it is waiting for the worker, or `running` already. */
  runRequested: z.boolean(),
  /** The worker holds the run right now, so the search is under way and not waiting. Absent on older servers. */
  running: z.boolean().optional(),
  createdByBotId: Id.nullable(),
  createdAt: z.string(),
});
export type Round = z.infer<typeof RoundSchema>;

export const CreateRoundInput = z.object({
  name: z.string().trim().min(1).max(ROUND_NAME_MAX_LENGTH),
  criteria: DiscoveryCriteriaSchema,
  frequency: RoundFrequencySchema.default("manual"),
  maxResults: z.number().int().min(1).max(ROUND_MAX_RESULTS).default(ROUND_DEFAULT_RESULTS),
  /** A round a bot drafts starts off, so nothing is spent until a person turns it on. */
  enabled: z.boolean().default(false),
  costCapBrlCents: z.number().int().positive().max(100_000).nullable().optional(),
});
export type CreateRoundInput = z.input<typeof CreateRoundInput>;
/** What is stored once the defaults are filled in. */
export type CreateRound = z.output<typeof CreateRoundInput>;

export const UpdateRoundInput = z.object({
  id: Id,
  name: z.string().trim().min(1).max(ROUND_NAME_MAX_LENGTH).optional(),
  criteria: DiscoveryCriteriaSchema.optional(),
  frequency: RoundFrequencySchema.optional(),
  maxResults: z.number().int().min(1).max(ROUND_MAX_RESULTS).optional(),
  enabled: z.boolean().optional(),
  costCapBrlCents: z.number().int().positive().max(100_000).nullable().optional(),
});
export type UpdateRoundInput = z.infer<typeof UpdateRoundInput>;

export const RoundIdInput = z.object({ id: Id });
export type RoundIdInput = z.infer<typeof RoundIdInput>;
