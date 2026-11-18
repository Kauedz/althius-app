import type { ComputerCostSummary } from "@althius/contracts";
import {
  type ComputerRatesMap,
  type ComputerRunRecord,
  evaluateComputerWorkspaceCap,
  parseComputerRates,
  summarizeMonthlyComputerUsage,
  utcMonthWindow,
} from "@althius/core";
import type { PrismaClient } from "@althius/db";
import { getLogger } from "@althius/logging";

export class ComputerWorkspaceCapError extends Error {
  readonly reason: "hours_cap" | "cost_cap";

  constructor(reason: "hours_cap" | "cost_cap") {
    super(
      reason === "hours_cap"
        ? "Workspace monthly computer hours limit reached"
        : "Workspace monthly computer cost limit reached",
    );
    this.name = "ComputerWorkspaceCapError";
    this.reason = reason;
  }
}

export interface ComputerMeteringSettings {
  enabled: boolean;
  rates: ComputerRatesMap;
  creditBudgetUsd: number | null;
  creditAlertPercent: number;
  hoursCapMonth: number;
  costCapUsdMonth: number;
}

function nonNegativeNumber(raw: string | undefined, fallback: number): number {
  const trimmed = raw?.trim();
  if (!trimmed) return fallback;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function optionalPositiveNumber(raw: string | undefined): number | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function meterSettingsFromEnv(
  env: Record<string, string | undefined> = process.env,
): ComputerMeteringSettings {
  return {
    enabled: env.COMPUTER_COST_METERING_ENABLED === "true",
    rates: parseComputerRates(env.COMPUTER_RATES_JSON),
    creditBudgetUsd: optionalPositiveNumber(env.E2B_CREDIT_BUDGET_USD),
    creditAlertPercent: Math.min(100, nonNegativeNumber(env.COMPUTER_CREDIT_ALERT_PERCENT, 20)),
    hoursCapMonth: nonNegativeNumber(env.COMPUTER_SPACE_HOURS_CAP_MONTH, 0),
    costCapUsdMonth: nonNegativeNumber(env.COMPUTER_SPACE_COST_CAP_USD_MONTH, 0),
  };
}

const lastLowCreditAlertDayBySpace = new Map<string, string>();

export function resetComputerCreditAlertLogForTests(): void {
  lastLowCreditAlertDayBySpace.clear();
}

export function maybeLogLowComputerCredit(
  spaceId: string,
  summary: ComputerCostSummary,
  now = new Date(),
): boolean {
  const budget = summary.creditBudget;
  if (!budget?.lowCredit) return false;
  const dayKey = now.toISOString().slice(0, 10);
  if (lastLowCreditAlertDayBySpace.get(spaceId) === dayKey) return false;
  lastLowCreditAlertDayBySpace.set(spaceId, dayKey);
  getLogger().warn("computer.credit_low", {
    spaceId,
    budgetUsd: budget.budgetUsd,
    estimatedSpentUsd: budget.estimatedSpentUsd,
    remainingPercent: budget.remainingPercent,
    estimateOnly: true,
  });
  return true;
}

async function fetchMonthlyComputerRuns(
  prisma: PrismaClient,
  spaceId: string,
  now: Date,
): Promise<ComputerRunRecord[]> {
  const { start } = utcMonthWindow(now);
  const rows = await prisma.computerRun.findMany({
    where: {
      spaceId,
      OR: [{ endedAt: null }, { endedAt: { gt: start } }],
    },
    orderBy: { startedAt: "desc" },
    select: {
      id: true,
      computerId: true,
      kind: true,
      startedAt: true,
      endedAt: true,
      endReason: true,
    },
  });

  if (rows.length === 0) return [];

  // Approximate per-bot attribution via active/latest leases when present; non-fatal if absent.
  const computerIds = [...new Set(rows.map((r) => r.computerId))];
  const leases = await prisma.computerExecutionLease
    ?.findMany?.({
      where: { computerId: { in: computerIds } },
      select: { computerId: true, botId: true },
    })
    .catch(() => [] as Array<{ computerId: string; botId: string }>);

  const botIds = [...new Set((leases ?? []).map((l) => l.botId))];
  const bots = botIds.length
    ? await prisma.bot
        ?.findMany?.({
          where: { id: { in: botIds }, spaceId },
          select: { id: true, name: true },
        })
        .catch(() => [] as Array<{ id: string; name: string }>)
    : [];

  const botNameById = new Map((bots ?? []).map((b) => [b.id, b.name]));
  const leaseBotByComputerId = new Map<string, { botId: string; botName: string }>();
  for (const lease of leases ?? []) {
    if (!leaseBotByComputerId.has(lease.computerId)) {
      leaseBotByComputerId.set(lease.computerId, {
        botId: lease.botId,
        botName: botNameById.get(lease.botId) ?? lease.botId,
      });
    }
  }

  return rows.map((row) => {
    const bot = leaseBotByComputerId.get(row.computerId);
    return {
      ...row,
      botId: bot?.botId ?? null,
      botName: bot?.botName ?? null,
    };
  });
}

export async function loadWorkspaceComputerSummary(
  prisma: PrismaClient,
  spaceId: string,
  options?: { now?: Date; env?: Record<string, string | undefined> },
): Promise<ComputerCostSummary> {
  const now = options?.now ?? new Date();
  const settings = meterSettingsFromEnv(options?.env);
  const runs = await fetchMonthlyComputerRuns(prisma, spaceId, now);
  const summary = summarizeMonthlyComputerUsage(runs, {
    rates: settings.rates,
    now,
    creditBudgetUsd: settings.creditBudgetUsd,
    creditAlertPercent: settings.creditAlertPercent,
    hoursCapMonth: settings.hoursCapMonth,
    costCapUsdMonth: settings.costCapUsdMonth,
  });
  maybeLogLowComputerCredit(spaceId, summary, now);
  return summary;
}

/**
 * Checks workspace monthly hours/USD caps on start or resume.
 * Never interrupts already running sandboxes, and fails open if reading usage fails.
 */
export async function assertWorkspaceUnderComputerCap(
  prisma: PrismaClient,
  input: {
    spaceId: string;
    now?: Date;
    env?: Record<string, string | undefined>;
  },
): Promise<void> {
  const settings = meterSettingsFromEnv(input.env);
  if (!settings.enabled) return;
  if (settings.hoursCapMonth <= 0 && settings.costCapUsdMonth <= 0) return;

  const now = input.now ?? new Date();
  try {
    const runs = await fetchMonthlyComputerRuns(prisma, input.spaceId, now);
    const summary = summarizeMonthlyComputerUsage(runs, {
      rates: settings.rates,
      now,
      hoursCapMonth: settings.hoursCapMonth,
      costCapUsdMonth: settings.costCapUsdMonth,
    });
    const decision = evaluateComputerWorkspaceCap({
      hoursUsed: summary.totalHours,
      costUsdUsed: summary.totalCostUsd,
      hoursCapMonth: settings.hoursCapMonth,
      costCapUsdMonth: settings.costCapUsdMonth,
    });
    if (!decision.allowed) {
      throw new ComputerWorkspaceCapError(decision.reason);
    }
  } catch (error) {
    if (error instanceof ComputerWorkspaceCapError) throw error;
    getLogger().warn("computer.cap_check_failed", { spaceId: input.spaceId, error });
  }
}
