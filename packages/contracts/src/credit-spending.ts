// W3b: reserva de créditos e códigos de crédito.
// Copiado do OpenBot: apps/auth-api/src/server/credit-spending.ts (prazos, estados e resultados da reserva),
// apps/auth-api/src/server/credit-codes.ts (limites de tentativa e resultados do resgate) e
// packages/contracts/src/credits.ts (alfabeto, tamanho, normalização e formato do código)
// -> packages/contracts/src/credit-spending.ts. Os créditos do Althius são inteiros (sem décimos) e por organização.
import { z } from "zod";

/** Copiado do OpenBot: CREDIT_HOLD_START_GRACE_MS. A hold whose work never started is given back after this. */
export const CREDIT_HOLD_START_GRACE_MS = 10 * 60 * 1_000;
/** Copiado do OpenBot: CREDIT_HOLD_LIMIT_MS. No hold outlives this. */
export const CREDIT_HOLD_LIMIT_MS = 24 * 60 * 60 * 1_000;
/** Copiado do OpenBot: SWEEP_BATCH. */
export const CREDIT_HOLD_SWEEP_BATCH = 50;

export type CreditHoldStatus = "held" | "charged" | "released";
export type CreditHoldOutcome =
  | "completed"
  | "failed"
  | "canceled"
  | "refused"
  | "abandoned"
  | "expired";
export type CreditJobRelease = { outcome: "failed" | "canceled" | "refused"; reason?: string };
export type CreditJobResult = { outcome: "completed"; charged?: number } | CreditJobRelease;

export const CREDIT_HOLD_STATUSES: readonly CreditHoldStatus[] = ["held", "charged", "released"];
export const CREDIT_HOLD_OUTCOMES: readonly CreditHoldOutcome[] = [
  "completed",
  "failed",
  "canceled",
  "refused",
  "abandoned",
  "expired",
];

/** Copiado do OpenBot: CREDIT_CODE_ALPHABET (no 0, 1, I or O, so a code read aloud is not mistyped). */
export const CREDIT_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const CREDIT_CODE_LENGTH = 16;
const CREDIT_CODE_GROUP = 4;
export const CREDIT_CODE_INPUT_LENGTH =
  CREDIT_CODE_LENGTH + CREDIT_CODE_LENGTH / CREDIT_CODE_GROUP - 1;

/** Copiado do OpenBot: CREDIT_CODE_LIMIT_WINDOW_MS. */
export const CREDIT_CODE_LIMIT_WINDOW_MS = 60 * 60 * 1_000;
/** Copiado do OpenBot: CREDIT_CODE_LIMITS (the network ones become per-workspace: the API sees no client address). */
export const CREDIT_CODE_LIMITS = {
  account_tries: 30,
  account_wrong: 10,
  organization_tries: 120,
  organization_wrong: 30,
} as const;
export type CreditCodeLimit = keyof typeof CREDIT_CODE_LIMITS;

export const CREDIT_CODE_OUTCOMES = [
  "redeemed",
  "invalid",
  "disabled",
  "expired",
  "used_up",
  "redeemed_before",
  "rate_limited",
] as const;
export type CreditCodeOutcome = (typeof CREDIT_CODE_OUTCOMES)[number];

/** Copiado do OpenBot: normalizeCreditCode. */
export function normalizeCreditCode(value: string): string {
  return value.toUpperCase().replace(/[^0-9A-Z]/gu, "");
}

/** Copiado do OpenBot: isCreditCode. */
export function isCreditCode(value: string): boolean {
  return (
    value.length === CREDIT_CODE_LENGTH &&
    [...value].every((character) => CREDIT_CODE_ALPHABET.includes(character))
  );
}

/** Copiado do OpenBot: formatCreditCode. */
export function formatCreditCode(value: string): string {
  const code = normalizeCreditCode(value).slice(0, CREDIT_CODE_LENGTH);
  const groups: string[] = [];
  for (let start = 0; start < code.length; start += CREDIT_CODE_GROUP)
    groups.push(code.slice(start, start + CREDIT_CODE_GROUP));
  return groups.join("-");
}

export const CREDIT_CODE_MAX_CREDITS = 1_000_000;
export const CREDIT_CODE_MAX_REDEMPTIONS = 1_000;
export const CREDIT_CODE_MAX_DAYS = 365;

export const CreditCodeRedeemInput = z.object({ code: z.string().trim().min(1).max(64) });
export const CreditCodeRedeemResultSchema = z.object({ credits: z.number().int().positive() });
export type CreditCodeRedeemResult = z.infer<typeof CreditCodeRedeemResultSchema>;

export const CreditCodeCreateInput = z.object({
  credits: z.number().int().min(1).max(CREDIT_CODE_MAX_CREDITS),
  /** How many workspaces may redeem it; 1 for a code sold to one customer. */
  maxRedemptions: z.number().int().min(1).max(CREDIT_CODE_MAX_REDEMPTIONS).default(1),
  /** Days the code can still be redeemed; null never expires. */
  validDays: z.number().int().min(1).max(CREDIT_CODE_MAX_DAYS).nullable().default(null),
  /** What the operator wants to remember about it, such as the customer and the boleto. */
  note: z.string().trim().max(200).default(""),
});
export type CreditCodeCreateInput = z.infer<typeof CreditCodeCreateInput>;
/** The code is shown once, when it is made: only its hash is kept. */
export const CreditCodeCreatedSchema = z.object({
  code: z.string(),
  credits: z.number().int(),
  maxRedemptions: z.number().int(),
  expiresAt: z.string().nullable(),
});
export type CreditCodeCreated = z.infer<typeof CreditCodeCreatedSchema>;
