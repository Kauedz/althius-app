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

/** A company proposed to the workspace. It holds company data only: never a person's name, e-mail or phone. */
export const CandidateSchema = z.object({
  id: Id,
  name: z.string(),
  domain: z.string().nullable(),
  /** The CNPJ, digits only, when known. */
  legalIdentifier: z.string().nullable(),
  segment: z.string().nullable(),
  location: AccountLocationSchema.nullable(),
  reason: z.string().nullable(),
  /** What the company does, in a sentence, when the search said. */
  description: z.string().nullable().optional(),
  /** Head count, when the search said. */
  employees: z.number().int().nonnegative().nullable().optional(),
  taxRegime: TaxRegimeSchema.nullable().optional(),
  source: z.enum(CANDIDATE_SOURCES),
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
  description: z.string().trim().max(1000).optional(),
  employees: z.number().int().nonnegative().optional(),
  taxRegime: TaxRegimeSchema.optional(),
  location: AccountLocationInput.optional(),
});
export type AddCandidateInput = z.infer<typeof AddCandidateInput>;

/** Why a proposal did not become a new candidate. */
export const AddCandidateResultSchema = z.object({
  result: z.enum(["added", "exists", "in_accounts", "excluded"]),
  candidate: CandidateSchema.nullable(),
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
export const LGPD_KINDS = ["discovery_send", "committee_enrichment"] as const;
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
