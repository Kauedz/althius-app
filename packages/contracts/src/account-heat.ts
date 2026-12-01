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
          (s) => !isRegistrySignal(s) && (s.firedAt ? isSignalValid(s.firedAt, new Date()) : true),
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

/** A signal counts in full for this many days; after that it counts less and less. */
export const SIGNAL_FRESH_DAYS = 15;
/** A signal stops counting after this many days. */
export const SIGNAL_SCORE_HORIZON_DAYS = 60;
/** What each full signal leaves out of the score: the score is 100 minus what is left of this, to the power of the signals. */
const SIGNAL_SCORE_KEEP = 0.7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** How much one signal counts today: 1 while it is fresh, falling to 0 at the horizon, 0 if it is in the future. */
export function signalWeight(firedAt: string, now: Date): number {
  const fired = new Date(firedAt).getTime();
  if (Number.isNaN(fired) || fired > now.getTime()) return 0;
  const days = (now.getTime() - fired) / DAY_MS;
  if (days <= SIGNAL_FRESH_DAYS) return 1;
  if (days >= SIGNAL_SCORE_HORIZON_DAYS) return 0;
  return 1 - (days - SIGNAL_FRESH_DAYS) / (SIGNAL_SCORE_HORIZON_DAYS - SIGNAL_FRESH_DAYS);
}

export interface SignalScore {
  /** 0 to 100: how much recent evidence of a reason to buy the account has. */
  score: number;
  /** Signals inside the fresh window, counting in full. */
  fresh: number;
  /** Older signals that still count, but less. */
  older: number;
}

export interface ScorableSignal {
  typeId?: string | null;
  source?: string | null;
  phrase?: string | null;
  firedAt: string;
  publishedAt?: string | null;
  confidence?: number | null;
  evidenceUrl?: string | null;
}

const STRONG_SIGNAL_TYPES = new Set([
  "reengajamento",
  "licitacoes",
  "financiamento-bndes-finep",
  "contratacoes",
  "vagas",
  "hiring",
  "expansao",
  "rodadas",
  "fusoes-aquisicoes",
  "troca-lideranca",
  "lead-oculto",
  "account_hot_unworked",
  "next_step_overdue_critical",
]);

const MEDIUM_SIGNAL_TYPES = new Set([
  "noticias",
  "anuncios",
  "tecnologia",
  "publicacoes",
  "reputacao",
  "mencoes",
  "movimentacao",
  "engajou-instagram",
  "account_stale_in_stage",
  "next_step_overdue",
]);

/**
 * Returns the real event date for scoring and freshness badges: prefers `publishedAt`
 * whenever it parses to a valid timestamp so old articles collected today never count as fresh.
 */
export function effectiveSignalDate(
  signal: Pick<ScorableSignal, "firedAt" | "publishedAt">,
): string {
  if (signal.publishedAt) {
    const parsed = new Date(signal.publishedAt).getTime();
    if (!Number.isNaN(parsed)) return signal.publishedAt;
  }
  return signal.firedAt;
}

function signalConfidenceFactor(confidence: number | null | undefined): number {
  if (typeof confidence !== "number" || !Number.isFinite(confidence)) return 0.85;
  const clamped = Math.max(0, Math.min(1, confidence));
  if (clamped < 0.5) return 0;
  if (clamped < 0.7) return 0.35;
  return clamped;
}

function signalTypeStrength(typeId: string | null | undefined): number {
  const normalized = typeId?.trim().toLowerCase();
  if (!normalized) return 0.85;
  if (STRONG_SIGNAL_TYPES.has(normalized)) return 1.0;
  if (MEDIUM_SIGNAL_TYPES.has(normalized)) return 0.65;
  return 0.8;
}

function evidenceHost(url: string | null | undefined): string | null {
  if (!url?.trim()) return null;
  try {
    return new URL(url.trim()).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

function bucketDamping(seenCount: number): number {
  if (seenCount === 0) return 1.0;
  if (seenCount === 1) return 0.3;
  return 0;
}

/**
 * The signal score of an account, from 0 to 100, from verified buying signals:
 * - Uses `publishedAt ?? firedAt` so old articles collected today never count as fresh.
 * - Weights by confidence (low-confidence/unverified hits < 0.5 count 0; 0.5..0.69 count heavily dampened).
 * - Weights by commercial intent strength (tenders/BNDES/hiring/re-engagement > news/mentions).
 * - Caps repetition per signal type AND per evidence domain (1st = 100%, 2nd = 30%, 3rd+ = 0%) so
 *   a burst of articles from one site or one signal type can never inflate an account to 94/100.
 * Cadastral lookups are not signals and never count.
 */
export function signalScore(signals: ReadonlyArray<ScorableSignal>, now: Date): SignalScore {
  const candidates: Array<{
    recency: number;
    baseWeight: number;
    typeBucket: string | null;
    hostBucket: string | null;
  }> = [];

  for (const signal of signals) {
    if (isRegistrySignal(signal)) continue;
    const recency = signalWeight(effectiveSignalDate(signal), now);
    if (recency <= 0) continue;
    const conf = signalConfidenceFactor(signal.confidence);
    if (conf <= 0) continue;
    const strength = signalTypeStrength(signal.typeId);
    const baseWeight = recency * conf * strength;
    if (baseWeight <= 0) continue;

    const rawType =
      signal.typeId?.trim().toLowerCase() || signal.source?.trim().toLowerCase() || null;
    candidates.push({
      recency,
      baseWeight,
      typeBucket: rawType,
      hostBucket: evidenceHost(signal.evidenceUrl),
    });
  }

  // Score strongest signals first so diminishing returns damp weaker duplicates, not the best evidence.
  candidates.sort((a, b) => b.baseWeight - a.baseWeight);

  const typeCounts = new Map<string, number>();
  const hostCounts = new Map<string, number>();
  let total = 0;
  let fresh = 0;
  let older = 0;

  for (const entry of candidates) {
    const typeSeen = entry.typeBucket ? (typeCounts.get(entry.typeBucket) ?? 0) : 0;
    const hostSeen = entry.hostBucket ? (hostCounts.get(entry.hostBucket) ?? 0) : 0;
    const damp = Math.min(
      entry.typeBucket ? bucketDamping(typeSeen) : 1.0,
      entry.hostBucket ? bucketDamping(hostSeen) : 1.0,
    );
    if (entry.typeBucket) typeCounts.set(entry.typeBucket, typeSeen + 1);
    if (entry.hostBucket) hostCounts.set(entry.hostBucket, hostSeen + 1);
    if (damp <= 0) continue;

    total += entry.baseWeight * damp;
    if (entry.recency >= 1) fresh += 1;
    else older += 1;
  }

  return { score: Math.round(100 * (1 - SIGNAL_SCORE_KEEP ** total)), fresh, older };
}
