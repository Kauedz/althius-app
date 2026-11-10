import type { DataProvider, ProviderCostSums } from "@althius/contracts";
import { DATA_PROVIDERS, monthStart, nextMonthStart } from "@althius/contracts";
import type { PrismaClient } from "./client.js";

/** Writes down what a call really cost us. The same `source` is recorded once, so a replayed call is not counted twice. */
export async function recordProviderCost(
  prisma: Pick<PrismaClient, "platformProviderCost">,
  input: { organizationId: string; provider: DataProvider; costMicros: number; source: string },
): Promise<void> {
  if (!Number.isFinite(input.costMicros) || input.costMicros <= 0) return;
  await prisma.platformProviderCost.upsert({
    where: { source: input.source },
    create: {
      organizationId: input.organizationId,
      provider: input.provider,
      costMicros: BigInt(Math.round(input.costMicros)),
      source: input.source,
    },
    update: {},
  });
}

/** What each service cost the workspace in the credit month that `now` falls in, in millionths of a dollar. */
export async function providerCostSums(
  prisma: Pick<PrismaClient, "platformProviderCost">,
  organizationId: string,
  now: Date,
): Promise<ProviderCostSums> {
  const rows = await prisma.platformProviderCost.groupBy({
    by: ["provider"],
    where: { organizationId, createdAt: { gte: monthStart(now), lt: nextMonthStart(now) } },
    _sum: { costMicros: true },
  });
  const sums: ProviderCostSums = {};
  for (const row of rows) {
    const provider = DATA_PROVIDERS.find((name) => name === row.provider);
    if (provider) sums[provider] = Number(row._sum.costMicros ?? 0n);
  }
  return sums;
}
