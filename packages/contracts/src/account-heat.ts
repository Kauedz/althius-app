import { type Fit, isSignalValid } from "./accounts.js";

/** What the heat of an account is made of, so the screen can say why it has the score it has. */
export type HeatReason = "recent_signals" | "many_signals" | "fit";

export interface HeatItem {
  reason: HeatReason;
  /** For recent signals: how many fired in the last 30 days. */
  count?: number;
}

export interface AccountHeat {
  /** 1 to 3; never "cold" or "hot" in words. */
  score: 1 | 2 | 3;
  /** The account is outside the profile, which limits the score to 1 whatever else it has. */
  capped: boolean;
  met: HeatItem[];
  missing: HeatItem[];
}

/** From this many recent signals the account counts as having many. */
export const MANY_SIGNALS = 3;

/**
 * A company registration / CNPJ lookup is cadastral data, not a buying signal: it never counts toward account heat.
 */
export function isRegistrySignal(signal: {
  typeId?: string | null;
  source?: string | null;
  phrase?: string | null;
}): boolean {
  if (signal.typeId === "registry" || signal.typeId === "cadastro") return true;
  if (signal.source === "registry" || signal.source === "receita") return true;
  if (signal.phrase && /^cnpj[:\s]/i.test(signal.phrase.trim())) return true;
  return false;
}

/**
 * How hot an account is, from 1 to 3, from what the account itself shows: signals in the last 30 days (one for any,
 * one more for many) and a confirmed fit. Each reason is worth one point and the score is 1 up to one point, 2 for
 * two and 3 for three. An account outside the profile is 1 whatever its signals. Null while there is nothing to
 * judge, so the screen shows no score instead of a made-up one.
 * Signals of type registry/registration (e.g. CNPJ queries) are excluded from heat calculation.
 */
export function accountHeat(account: {
  fit: Fit | null;
  hotSignals?: number;
  signals?: Array<{
    typeId?: string | null;
    source?: string | null;
    phrase?: string | null;
    firedAt?: string;
  }>;
}): AccountHeat | null {
  const hotSignals =
    account.signals !== undefined
      ? account.signals.filter(
          (s) =>
            !isRegistrySignal(s) && (s.firedAt ? isSignalValid(s.firedAt, new Date()) : true),
        ).length
      : (account.hotSignals ?? 0);

  if (account.fit === null && hotSignals <= 0) return null;
  const items: [HeatItem, boolean][] = [
    [{ reason: "recent_signals", count: hotSignals }, hotSignals >= 1],
    [{ reason: "many_signals" }, hotSignals >= MANY_SIGNALS],
    [{ reason: "fit" }, account.fit === "fit"],
  ];
  const met = items.filter(([, holds]) => holds).map(([item]) => item);
  const missing = items.filter(([, holds]) => !holds).map(([item]) => item);
  // Without signals the count says nothing to a reader, so a missing "recent signals" carries none.
  const cleanMissing = missing.map((item) =>
    item.reason === "recent_signals" ? { reason: item.reason } : item,
  );
  const score = account.fit === "not_fit" ? 1 : met.length >= 3 ? 3 : met.length === 2 ? 2 : 1;
  return {
    score,
    capped: account.fit === "not_fit",
    met: account.fit === "not_fit" ? met.filter((item) => item.reason !== "fit") : met,
    missing: cleanMissing,
  };
}
