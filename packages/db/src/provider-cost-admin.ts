import type { DataProvider } from "@althius/contracts";
import {
  brlCentsToMicros,
  costMicrosToBrlMicros,
  DATA_PROVIDERS,
  monthStart,
  nextMonthStart,
} from "@althius/contracts";
import type { PrismaClient } from "./client.js";
import { providerCostSettings } from "./provider-costs.js";

/** The rate and the default ceiling the operator keeps for the whole deployment. */
export async function saveProviderCostSettings(
  prisma: Pick<PrismaClient, "deploymentSettings">,
  input: { brlPerUsd?: number; capBrlCents?: number },
): Promise<void> {
  const data = {
    ...(input.brlPerUsd !== undefined ? { brlPerUsd: input.brlPerUsd } : {}),
    ...(input.capBrlCents !== undefined ? { providerCostCapBrlCents: input.capBrlCents } : {}),
  };
  await prisma.deploymentSettings.upsert({
    where: { id: "default" },
    create: { id: "default", ...data },
    update: data,
  });
}

/** A workspace's own ceiling in centavos, or null to follow the deployment's again. */
export async function saveOrganizationCostCap(
  prisma: Pick<PrismaClient, "platformCreditAccount">,
  organizationId: string,
  capBrlCents: number | null,
): Promise<void> {
  await prisma.platformCreditAccount.upsert({
    where: { organizationId },
    create: { organizationId, providerCostCapBrlCents: capBrlCents },
    update: { providerCostCapBrlCents: capBrlCents },
  });
}

export type OrganizationProviderCost = {
  /** What each service cost this credit month, in millionths of a real. */
  byProvider: Record<DataProvider, number>;
  total: number;
  /** The ceiling in millionths of a real. */
  cap: number;
  /** True when the workspace has its own ceiling instead of the deployment's. */
  ownCap: boolean;
};

/** What the services cost each of these workspaces this credit month, with their ceilings, for the operator. */
export async function providerCostByOrganization(
  prisma: Pick<
    PrismaClient,
    "platformProviderCost" | "platformCreditAccount" | "deploymentSettings"
  >,
  organizationIds: string[],
  now: Date,
): Promise<Map<string, OrganizationProviderCost>> {
  const result = new Map<string, OrganizationProviderCost>();
  if (organizationIds.length === 0) return result;
  const settings = await providerCostSettings(prisma);
  const where = {
    organizationId: { in: organizationIds },
    createdAt: { gte: monthStart(now), lt: nextMonthStart(now) },
    // A running call holds room until it ends or expires, so the operator sees what is committed.
    OR: [{ kind: "spent" }, { kind: "hold", expiresAt: { gt: now } }],
  };
  const [inReais, inDollars, accounts] = await Promise.all([
    prisma.platformProviderCost.groupBy({
      by: ["organizationId", "provider"],
      where: { ...where, costBrlMicros: { not: null } },
      _sum: { costBrlMicros: true },
    }),
    prisma.platformProviderCost.groupBy({
      by: ["organizationId", "provider"],
      where: { ...where, costBrlMicros: null },
      _sum: { costMicros: true },
    }),
    prisma.platformCreditAccount.findMany({
      where: { organizationId: { in: organizationIds } },
      select: { organizationId: true, providerCostCapBrlCents: true },
    }),
  ]);
  const own = new Map(accounts.map((row) => [row.organizationId, row.providerCostCapBrlCents]));
  for (const organizationId of organizationIds) {
    const cents = own.get(organizationId) ?? null;
    result.set(organizationId, {
      byProvider: { kipflow: 0, treg: 0, apify: 0 },
      total: 0,
      cap: brlCentsToMicros(cents ?? settings.capBrlCents),
      ownCap: cents !== null,
    });
  }
  const add = (organizationId: string, provider: string, micros: number) => {
    const row = result.get(organizationId);
    const known = DATA_PROVIDERS.find((name) => name === provider);
    if (!row || !known) return;
    row.byProvider[known] += micros;
    row.total += micros;
  };
  for (const row of inReais) {
    add(row.organizationId, row.provider, Number(row._sum.costBrlMicros ?? 0n));
  }
  for (const row of inDollars) {
    add(
      row.organizationId,
      row.provider,
      costMicrosToBrlMicros(Number(row._sum.costMicros ?? 0n), settings.brlPerUsd),
    );
  }
  return result;
}
