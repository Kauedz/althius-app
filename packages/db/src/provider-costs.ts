import type { DataProvider, ProviderCostSums } from "@althius/contracts";
import {
  brlCentsToMicros,
  costMicrosToBrlMicros,
  currentBrlPerUsd,
  DATA_PROVIDERS,
  DEFAULT_BRL_PER_USD,
  DEFAULT_PROVIDER_COST_CAP_BRL_CENTS,
  fitsUnderCap,
  monthStart,
  nextMonthStart,
  PROVIDER_HOLD_TTL_MS,
  providerCostTotal,
} from "@althius/contracts";
import type { PrismaClient } from "./client.js";

type Costs = Pick<PrismaClient, "platformProviderCost">;
type Settled = Pick<
  PrismaClient,
  "platformProviderCost" | "platformCreditAccount" | "deploymentSettings"
>;
type Tx = Settled & Pick<PrismaClient, "$queryRaw">;

/** The cost rows that count against the ceiling: what was spent, and the holds of calls still running. */
function countedRows(organizationId: string, now: Date) {
  return {
    organizationId,
    createdAt: { gte: monthStart(now), lt: nextMonthStart(now) },
    OR: [{ kind: "spent" }, { kind: "hold", expiresAt: { gt: now } }],
  };
}

/** Writes down what a call really cost us. The same `source` is recorded once, so a replayed call is not counted twice. */
export async function recordProviderCost(
  prisma: Costs,
  input: { organizationId: string; provider: DataProvider; costMicros: number; source: string },
): Promise<void> {
  if (!Number.isFinite(input.costMicros) || input.costMicros <= 0) return;
  const costMicros = Math.round(input.costMicros);
  const rate = currentBrlPerUsd();
  await prisma.platformProviderCost.upsert({
    where: { source: input.source },
    create: {
      organizationId: input.organizationId,
      provider: input.provider,
      costMicros: BigInt(costMicros),
      costBrlMicros: BigInt(costMicrosToBrlMicros(costMicros, rate)),
      rateBrlPerUsd: rate,
      source: input.source,
    },
    update: {},
  });
}

/**
 * What each service cost the workspace in the credit month that `now` falls in, and what its running calls hold, in
 * millionths of a real. A row written before the rate was kept counts at the deployment's rate.
 */
export async function providerCostSums(
  prisma: Costs,
  organizationId: string,
  now: Date,
  fallbackRate: number = currentBrlPerUsd(),
): Promise<ProviderCostSums> {
  const where = countedRows(organizationId, now);
  const [inReais, inDollars] = await Promise.all([
    prisma.platformProviderCost.groupBy({
      by: ["provider"],
      where: { ...where, costBrlMicros: { not: null } },
      _sum: { costBrlMicros: true },
    }),
    prisma.platformProviderCost.groupBy({
      by: ["provider"],
      where: { ...where, costBrlMicros: null },
      _sum: { costMicros: true },
    }),
  ]);
  const sums: ProviderCostSums = {};
  const add = (provider: string, micros: number) => {
    const known = DATA_PROVIDERS.find((name) => name === provider);
    if (known) sums[known] = (sums[known] ?? 0) + micros;
  };
  for (const row of inReais) add(row.provider, Number(row._sum.costBrlMicros ?? 0n));
  for (const row of inDollars) {
    add(row.provider, costMicrosToBrlMicros(Number(row._sum.costMicros ?? 0n), fallbackRate));
  }
  return sums;
}

/** The deployment's rate and default ceiling, as the operator keeps them. */
export async function providerCostSettings(
  prisma: Pick<PrismaClient, "deploymentSettings">,
): Promise<{ brlPerUsd: number; capBrlCents: number }> {
  const row = await prisma.deploymentSettings.findUnique({
    where: { id: "default" },
    select: { brlPerUsd: true, providerCostCapBrlCents: true },
  });
  return {
    brlPerUsd: row?.brlPerUsd ?? DEFAULT_BRL_PER_USD,
    capBrlCents: row?.providerCostCapBrlCents ?? DEFAULT_PROVIDER_COST_CAP_BRL_CENTS,
  };
}

/** What the data services may cost this workspace in a month, in millionths of a real: its own ceiling, else the deployment's. */
export async function providerCostCapBrlMicros(
  prisma: Pick<PrismaClient, "platformCreditAccount" | "deploymentSettings">,
  organizationId: string,
): Promise<number> {
  const account = await prisma.platformCreditAccount.findUnique({
    where: { organizationId },
    select: { providerCostCapBrlCents: true },
  });
  const { capBrlCents } = await providerCostSettings(prisma);
  return brlCentsToMicros(account?.providerCostCapBrlCents ?? capBrlCents);
}

export type ProviderHoldResult =
  | { ok: true; holdId: string }
  | { ok: false; capBrlMicros: number; spentBrlMicros: number };

/**
 * Keeps room under the ceiling for a call about to be made, or says there is none. The workspace's account row is
 * locked while the month's cost is read and the hold written, so two calls at once, on any instance, never both take
 * the last of the room. The estimate is in millionths of a US dollar, like what the services report.
 */
export async function reserveProviderCost(
  prisma: Pick<PrismaClient, "$transaction">,
  input: {
    organizationId: string;
    provider: DataProvider;
    estimateMicros: number;
    source: string;
    now?: Date;
  },
): Promise<ProviderHoldResult> {
  const now = input.now ?? new Date();
  const estimateMicros = Math.max(0, Math.round(input.estimateMicros));
  const rate = currentBrlPerUsd();
  const estimateBrl = costMicrosToBrlMicros(estimateMicros, rate);
  return prisma.$transaction(async (raw) => {
    const tx = raw as unknown as Tx;
    await tx.platformCreditAccount.upsert({
      where: { organizationId: input.organizationId },
      create: { organizationId: input.organizationId },
      update: {},
    });
    await tx.$queryRaw`SELECT "organizationId" FROM platform_credit_accounts WHERE "organizationId" = ${input.organizationId} FOR UPDATE`;
    const [sums, capBrlMicros] = await Promise.all([
      providerCostSums(tx, input.organizationId, now, rate),
      providerCostCapBrlMicros(tx, input.organizationId),
    ]);
    const spentBrlMicros = providerCostTotal(sums);
    if (!fitsUnderCap(spentBrlMicros, estimateBrl, capBrlMicros)) {
      return { ok: false as const, capBrlMicros, spentBrlMicros };
    }
    const hold = await tx.platformProviderCost.create({
      data: {
        organizationId: input.organizationId,
        provider: input.provider,
        costMicros: BigInt(estimateMicros),
        costBrlMicros: BigInt(estimateBrl),
        rateBrlPerUsd: rate,
        kind: "hold",
        expiresAt: new Date(now.getTime() + PROVIDER_HOLD_TTL_MS),
        source: input.source,
        createdAt: now,
      },
      select: { id: true },
    });
    return { ok: true as const, holdId: hold.id };
  });
}

/**
 * Ends a hold with what the call really cost: the hold becomes that cost. A call that cost nothing gives its room back.
 * Ending a hold that is already gone does nothing.
 */
export async function settleProviderHold(
  prisma: Costs,
  holdId: string,
  costMicros: number,
): Promise<void> {
  const real = Number.isFinite(costMicros) ? Math.max(0, Math.round(costMicros)) : 0;
  if (real === 0) {
    await prisma.platformProviderCost.deleteMany({ where: { id: holdId, kind: "hold" } });
    return;
  }
  const rate = currentBrlPerUsd();
  await prisma.platformProviderCost.updateMany({
    where: { id: holdId, kind: "hold" },
    data: {
      kind: "spent",
      costMicros: BigInt(real),
      costBrlMicros: BigInt(costMicrosToBrlMicros(real, rate)),
      rateBrlPerUsd: rate,
      expiresAt: null,
    },
  });
}

/** Gives a hold's room back, for a call that was never made or failed without being billed. */
export async function releaseProviderHold(prisma: Costs, holdId: string): Promise<void> {
  await settleProviderHold(prisma, holdId, 0);
}
