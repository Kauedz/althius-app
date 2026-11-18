import type {
  ComputerCostBotBreakdown,
  ComputerCostProviderBreakdown,
  ComputerCostRunItem,
  ComputerCostSummary,
  ComputerCreditBudgetStatus,
} from "@althius/contracts";

export const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

export type HourlyRateSpec = {
  usdPerHour: number;
};

export type ComputeResourceRateSpec = {
  usdPerVcpuSecond: number;
  usdPerGibSecond: number;
  vcpu: number;
  gib: number;
};

export type ComputerRateSpec = HourlyRateSpec | ComputeResourceRateSpec;
export type ComputerRatesMap = Record<string, ComputerRateSpec | Record<string, ComputerRateSpec>>;

export interface ComputerRunRecord {
  id: string;
  computerId: string;
  kind: string;
  startedAt: Date;
  endedAt: Date | null;
  endReason: string | null;
  sizeKey?: string;
  botId?: string | null;
  botName?: string | null;
}

function isRateSpec(value: unknown): value is ComputerRateSpec {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  if (
    typeof obj.usdPerHour === "number" &&
    Number.isFinite(obj.usdPerHour) &&
    obj.usdPerHour >= 0
  ) {
    return true;
  }
  return (
    typeof obj.usdPerVcpuSecond === "number" &&
    Number.isFinite(obj.usdPerVcpuSecond) &&
    obj.usdPerVcpuSecond >= 0 &&
    typeof obj.usdPerGibSecond === "number" &&
    Number.isFinite(obj.usdPerGibSecond) &&
    obj.usdPerGibSecond >= 0 &&
    typeof obj.vcpu === "number" &&
    Number.isFinite(obj.vcpu) &&
    obj.vcpu >= 0 &&
    typeof obj.gib === "number" &&
    Number.isFinite(obj.gib) &&
    obj.gib >= 0
  );
}

/** Parses COMPUTER_RATES_JSON safely; invalid or absent env yields an empty map (hours only). */
export function parseComputerRates(raw?: string): ComputerRatesMap {
  if (!raw?.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: ComputerRatesMap = {};
    for (const [kind, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (isRateSpec(entry)) {
        out[kind] = entry;
      } else if (entry && typeof entry === "object" && !Array.isArray(entry)) {
        const sub: Record<string, ComputerRateSpec> = {};
        for (const [subKey, subVal] of Object.entries(entry as Record<string, unknown>)) {
          if (isRateSpec(subVal)) sub[subKey] = subVal;
        }
        if (Object.keys(sub).length > 0) out[kind] = sub;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function resolveRateSpec(
  rates: ComputerRatesMap,
  kind: string,
  sizeKey?: string,
): ComputerRateSpec | null {
  const entry = rates[kind];
  if (!entry) return null;
  if (isRateSpec(entry)) return entry;
  if (sizeKey && isRateSpec(entry[sizeKey])) return entry[sizeKey];
  if (isRateSpec(entry.default)) return entry.default;
  const first = Object.values(entry).find((candidate) => isRateSpec(candidate));
  return first ?? null;
}

export function utcMonthWindow(now = new Date()): {
  start: Date;
  end: Date;
  monthKey: string;
} {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const start = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(year, month + 1, 1, 0, 0, 0, 0));
  const monthKey = `${year}-${String(month + 1).padStart(2, "0")}`;
  return { start, end, monthKey };
}

/** Computes milliseconds of a run overlapping a UTC [windowStart, windowEnd) interval. */
export function clipRunToWindowMs(
  startedAt: Date,
  endedAt: Date | null,
  windowStart: Date,
  windowEnd: Date,
  now = new Date(),
): number {
  const effectiveEnd = endedAt ? endedAt.getTime() : now.getTime();
  const from = Math.max(startedAt.getTime(), windowStart.getTime());
  const to = Math.min(effectiveEnd, windowEnd.getTime());
  return Math.max(0, to - from);
}

/** Pure cost estimator: supports hourly rates or per-(vCPU*s + GiB*s) resource rates; null when unpriced. */
export function estimateComputerCostUsd(
  durationMs: number,
  rate: ComputerRateSpec | null,
): number | null {
  if (!rate) return null;
  const safeMs = Math.max(0, durationMs);
  if ("usdPerHour" in rate) {
    return (safeMs / 3_600_000) * rate.usdPerHour;
  }
  const seconds = safeMs / 1_000;
  return seconds * (rate.vcpu * rate.usdPerVcpuSecond + rate.gib * rate.usdPerGibSecond);
}

export function roundHours(ms: number): number {
  return Math.round((ms / 3_600_000) * 1000) / 1000;
}

export function roundUsd(amount: number): number {
  return Math.round(amount * 10_000) / 10_000;
}

export function evaluateComputerWorkspaceCap(input: {
  hoursUsed: number;
  costUsdUsed: number | null;
  hoursCapMonth: number;
  costCapUsdMonth: number;
}): { allowed: true } | { allowed: false; reason: "hours_cap" | "cost_cap" } {
  if (input.hoursCapMonth > 0 && input.hoursUsed >= input.hoursCapMonth) {
    return { allowed: false, reason: "hours_cap" };
  }
  if (
    input.costCapUsdMonth > 0 &&
    input.costUsdUsed !== null &&
    input.costUsdUsed >= input.costCapUsdMonth
  ) {
    return { allowed: false, reason: "cost_cap" };
  }
  return { allowed: true };
}

export function summarizeMonthlyComputerUsage(
  runs: readonly ComputerRunRecord[],
  options?: {
    rates?: ComputerRatesMap;
    now?: Date;
    creditBudgetUsd?: number | null;
    creditAlertPercent?: number;
    hoursCapMonth?: number;
    costCapUsdMonth?: number;
  },
): ComputerCostSummary {
  const now = options?.now ?? new Date();
  const rates = options?.rates ?? {};
  const { start, end, monthKey } = utcMonthWindow(now);

  let totalMs = 0;
  let totalCostUsd = 0;
  let anyPriced = false;

  const providerBuckets = new Map<
    string,
    { runs: number; ms: number; costUsd: number; hasRate: boolean }
  >();
  const botBuckets = new Map<
    string,
    { botName: string; ms: number; costUsd: number; hasRate: boolean }
  >();

  const runItems: ComputerCostRunItem[] = [];

  for (const run of runs) {
    const durationMs = clipRunToWindowMs(run.startedAt, run.endedAt, start, end, now);
    if (durationMs <= 0 && (run.endedAt !== null || run.startedAt.getTime() >= end.getTime())) {
      continue;
    }

    const rate = resolveRateSpec(rates, run.kind, run.sizeKey);
    const runCost = estimateComputerCostUsd(durationMs, rate);

    totalMs += durationMs;
    if (runCost !== null) {
      totalCostUsd += runCost;
      anyPriced = true;
    }

    const pBucket = providerBuckets.get(run.kind) ?? {
      runs: 0,
      ms: 0,
      costUsd: 0,
      hasRate: false,
    };
    pBucket.runs += 1;
    pBucket.ms += durationMs;
    if (runCost !== null) {
      pBucket.costUsd += runCost;
      pBucket.hasRate = true;
    }
    providerBuckets.set(run.kind, pBucket);

    if (run.botId) {
      const bBucket = botBuckets.get(run.botId) ?? {
        botName: run.botName ?? run.botId,
        ms: 0,
        costUsd: 0,
        hasRate: false,
      };
      bBucket.ms += durationMs;
      if (runCost !== null) {
        bBucket.costUsd += runCost;
        bBucket.hasRate = true;
      }
      botBuckets.set(run.botId, bBucket);
    }

    const openDurationMs =
      run.endedAt === null ? Math.max(0, now.getTime() - run.startedAt.getTime()) : 0;
    runItems.push({
      id: run.id,
      computerId: run.computerId,
      kind: run.kind,
      startedAt: run.startedAt.toISOString(),
      endedAt: run.endedAt?.toISOString() ?? null,
      endReason: run.endReason,
      hours: roundHours(durationMs),
      costUsd: runCost === null ? null : roundUsd(runCost),
      openOver6h: run.endedAt === null && openDurationMs >= SIX_HOURS_MS,
    });
  }

  runItems.sort((a, b) => b.startedAt.localeCompare(a.startedAt));

  const byProvider: ComputerCostProviderBreakdown[] = [...providerBuckets.entries()]
    .map(([kind, bucket]) => ({
      kind,
      runs: bucket.runs,
      hours: roundHours(bucket.ms),
      costUsd: bucket.hasRate ? roundUsd(bucket.costUsd) : null,
      hasRate: bucket.hasRate,
    }))
    .sort((a, b) => b.hours - a.hours);

  const byBot: ComputerCostBotBreakdown[] = [...botBuckets.entries()]
    .map(([botId, bucket]) => ({
      botId,
      botName: bucket.botName,
      hours: roundHours(bucket.ms),
      costUsd: bucket.hasRate ? roundUsd(bucket.costUsd) : null,
      approximate: true,
    }))
    .sort((a, b) => b.hours - a.hours);

  const openRunsOver6h = runItems.filter((item) => item.openOver6h);
  const roundedTotalCost = anyPriced ? roundUsd(totalCostUsd) : null;

  let creditBudget: ComputerCreditBudgetStatus | null = null;
  if (options?.creditBudgetUsd && options.creditBudgetUsd > 0) {
    const budgetUsd = options.creditBudgetUsd;
    const alertPercent = Math.min(100, Math.max(0, options.creditAlertPercent ?? 20));
    const spent = Math.max(0, totalCostUsd);
    const remainingUsd = roundUsd(Math.max(0, budgetUsd - spent));
    const remainingPercent =
      Math.round(Math.max(0, Math.min(100, (remainingUsd / budgetUsd) * 100)) * 10) / 10;
    creditBudget = {
      budgetUsd: roundUsd(budgetUsd),
      estimatedSpentUsd: roundUsd(spent),
      remainingUsd,
      remainingPercent,
      alertPercent,
      lowCredit: remainingPercent <= alertPercent,
      estimateOnly: true,
    };
  }

  return {
    monthKey,
    estimateOnly: true,
    totalHours: roundHours(totalMs),
    totalCostUsd: roundedTotalCost,
    hoursCapMonth: options?.hoursCapMonth ?? 0,
    costCapUsdMonth: options?.costCapUsdMonth ?? 0,
    byProvider,
    byBot,
    openRunsOver6h,
    recentRuns: runItems.slice(0, 50),
    creditBudget,
  };
}
