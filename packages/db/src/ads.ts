import type {
  AdAccount,
  AdCampaignSummary,
  AdCurrencyTotals,
  AdDailyPoint,
  AdOverviewOutput,
  ListAdOverviewInput,
  MarketingAdPlatform,
  MarketingChannelStatus,
  MarketingConnectionState,
} from "@althius/contracts";
import { MARKETING_AD_PLATFORMS, MARKETING_CHANNEL_STATUSES } from "@althius/contracts";
import type { PrismaClient } from "./client.js";

const DAY_MS = 86_400_000;
const MANUAL_SYNC_COOLDOWN_MS = 60 * 60 * 1000;

export type AdAccountRow = {
  id: string;
  spaceId: string;
  platform: string;
  externalAccountId: string;
  name: string;
  currency: string;
  timezone: string;
  status: string;
  selected: boolean;
  connectionId: string | null;
  lastSyncedAt: Date | null;
  lastError: string | null;
};

export type AdMetricUpsertRow = {
  externalCampaignId: string;
  campaignName: string;
  campaignStatus: string;
  objective?: string | null;
  date: string;
  currency: string;
  spendMicros: bigint;
  impressions: bigint;
  clicks: bigint;
  conversions: number;
  leads: number;
};

function coerceAdPlatform(value: string): MarketingAdPlatform {
  return (MARKETING_AD_PLATFORMS as readonly string[]).includes(value)
    ? (value as MarketingAdPlatform)
    : "meta_ads";
}

function coerceStatus(value: string): MarketingChannelStatus {
  return (MARKETING_CHANNEL_STATUSES as readonly string[]).includes(value)
    ? (value as MarketingChannelStatus)
    : "connected";
}

export function toAdAccountDto(row: AdAccountRow): AdAccount {
  return {
    id: row.id,
    spaceId: row.spaceId,
    platform: coerceAdPlatform(row.platform),
    externalAccountId: row.externalAccountId,
    name: row.name,
    currency: row.currency,
    timezone: row.timezone,
    status: coerceStatus(row.status),
    selected: row.selected,
    connectionId: row.connectionId,
    lastSyncedAt: row.lastSyncedAt ? row.lastSyncedAt.toISOString() : null,
    lastError: row.lastError,
  };
}

export function safeComputeRatios(input: {
  spendMicros: bigint;
  impressions: bigint;
  clicks: bigint;
  leads: number;
}): {
  ctr: number | null;
  cpcMicros: string | null;
  cplMicros: string | null;
} {
  const ctr = input.impressions > 0n ? Number(input.clicks) / Number(input.impressions) : null;
  const cpcMicros = input.clicks > 0n ? (input.spendMicros / input.clicks).toString() : null;
  const cplMicros = input.leads > 0 ? (input.spendMicros / BigInt(input.leads)).toString() : null;
  return { ctr, cpcMicros, cplMicros };
}

export async function listAdAccounts(
  prisma: Pick<PrismaClient, "adAccount">,
  spaceId: string,
): Promise<AdAccountRow[]> {
  return prisma.adAccount.findMany({
    where: { spaceId },
    orderBy: [{ platform: "asc" }, { name: "asc" }],
  });
}

export async function upsertAdAccount(
  prisma: Pick<PrismaClient, "adAccount">,
  spaceId: string,
  input: {
    platform: MarketingAdPlatform;
    externalAccountId: string;
    name: string;
    currency?: string;
    timezone?: string;
    connectionId?: string | null;
    status?: MarketingChannelStatus;
    selected?: boolean;
  },
): Promise<AdAccountRow> {
  return prisma.adAccount.upsert({
    where: {
      spaceId_platform_externalAccountId: {
        spaceId,
        platform: input.platform,
        externalAccountId: input.externalAccountId,
      },
    },
    create: {
      spaceId,
      platform: input.platform,
      externalAccountId: input.externalAccountId,
      name: input.name,
      currency: input.currency ?? "BRL",
      timezone: input.timezone ?? "America/Sao_Paulo",
      status: input.status ?? "connected",
      selected: input.selected ?? true,
      connectionId: input.connectionId ?? null,
    },
    update: {
      name: input.name,
      ...(input.currency ? { currency: input.currency } : {}),
      ...(input.timezone ? { timezone: input.timezone } : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(input.connectionId !== undefined ? { connectionId: input.connectionId } : {}),
    },
  });
}

export async function selectAdAccount(
  prisma: Pick<PrismaClient, "adAccount">,
  spaceId: string,
  id: string,
  selected: boolean,
): Promise<AdAccountRow | null> {
  const existing = await prisma.adAccount.findFirst({ where: { id, spaceId } });
  if (!existing) return null;
  return prisma.adAccount.update({
    where: { id: existing.id },
    data: { selected },
  });
}

export async function checkManualAdSyncRateLimit(
  prisma: Pick<PrismaClient, "adSyncRun">,
  spaceId: string,
  adAccountId: string,
  now = new Date(),
): Promise<{ allowed: true } | { allowed: false; retryAfterSeconds: number }> {
  const recent = await prisma.adSyncRun.findFirst({
    where: {
      spaceId,
      adAccountId,
      trigger: { in: ["manual", "bot"] },
      startedAt: { gte: new Date(now.getTime() - MANUAL_SYNC_COOLDOWN_MS) },
    },
    orderBy: { startedAt: "desc" },
    select: { startedAt: true },
  });
  if (!recent) return { allowed: true };
  const elapsedMs = now.getTime() - recent.startedAt.getTime();
  const remaining = Math.max(1, Math.ceil((MANUAL_SYNC_COOLDOWN_MS - elapsedMs) / 1000));
  return { allowed: false, retryAfterSeconds: remaining };
}

export async function upsertAdMetricsBatch(
  prisma: Pick<PrismaClient, "adCampaign" | "adMetricDaily" | "$transaction">,
  spaceId: string,
  adAccountId: string,
  rows: readonly AdMetricUpsertRow[],
): Promise<number> {
  if (rows.length === 0) return 0;
  return prisma.$transaction(async (tx) => {
    const campaignIdCache = new Map<string, string>();
    let upserted = 0;

    for (const row of rows) {
      let campaignId = campaignIdCache.get(row.externalCampaignId);
      if (!campaignId) {
        const campaign = await tx.adCampaign.upsert({
          where: {
            adAccountId_externalCampaignId: {
              adAccountId,
              externalCampaignId: row.externalCampaignId,
            },
          },
          create: {
            spaceId,
            adAccountId,
            externalCampaignId: row.externalCampaignId,
            name: row.campaignName,
            status: row.campaignStatus,
            objective: row.objective ?? null,
          },
          update: {
            name: row.campaignName,
            status: row.campaignStatus,
            ...(row.objective !== undefined ? { objective: row.objective } : {}),
          },
          select: { id: true },
        });
        campaignId = campaign.id;
        campaignIdCache.set(row.externalCampaignId, campaignId);
      }

      await tx.adMetricDaily.upsert({
        where: {
          campaignId_date: {
            campaignId,
            date: row.date,
          },
        },
        create: {
          spaceId,
          adAccountId,
          campaignId,
          date: row.date,
          currency: row.currency,
          spendMicros: row.spendMicros,
          impressions: row.impressions,
          clicks: row.clicks,
          conversions: row.conversions,
          leads: row.leads,
        },
        update: {
          currency: row.currency,
          spendMicros: row.spendMicros,
          impressions: row.impressions,
          clicks: row.clicks,
          conversions: row.conversions,
          leads: row.leads,
        },
      });
      upserted += 1;
    }

    return upserted;
  });
}

function defaultAdsDateRange(
  now: Date,
  includeToday: boolean,
): {
  from: string;
  to: string;
  todayExcluded: boolean;
} {
  const todayStr = now.toISOString().slice(0, 10);
  const endDate = includeToday ? now : new Date(now.getTime() - DAY_MS);
  const startDate = new Date(endDate.getTime() - 29 * DAY_MS);
  return {
    from: startDate.toISOString().slice(0, 10),
    to: includeToday ? todayStr : endDate.toISOString().slice(0, 10),
    todayExcluded: !includeToday,
  };
}

/**
 * Returns read-only Ads overview metrics grouped strictly by ISO currency (never summing
 * distinct currencies) and excluding partial current-day metrics by default.
 */
export async function getAdsOverview(
  prisma: Pick<PrismaClient, "adAccount" | "adCampaign" | "adMetricDaily">,
  spaceId: string,
  options: ListAdOverviewInput & {
    connectionState?: MarketingConnectionState;
    now?: Date;
  } = {},
): Promise<AdOverviewOutput> {
  const now = options.now ?? new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const includeToday = options.includeToday === true;
  const fallback = defaultAdsDateRange(now, includeToday);
  const from = options.from ?? fallback.from;
  let to = options.to ?? fallback.to;
  const todayExcluded = !includeToday;
  if (!includeToday && to >= todayStr) {
    to = new Date(now.getTime() - DAY_MS).toISOString().slice(0, 10);
  }

  const accounts = await prisma.adAccount.findMany({
    where: {
      spaceId,
      ...(options.platform ? { platform: options.platform } : {}),
      ...(options.adAccountId ? { id: options.adAccountId } : {}),
    },
    orderBy: [{ platform: "asc" }, { name: "asc" }],
  });

  const activeAccountIds = accounts
    .filter((a) => (options.adAccountId ? a.id === options.adAccountId : a.selected))
    .map((a) => a.id);

  if (activeAccountIds.length === 0 || from > to) {
    return {
      period: { from, to, todayExcluded },
      connectionState: options.connectionState ?? (accounts.length > 0 ? "ok" : "disconnected"),
      accounts: accounts.map(toAdAccountDto),
      totalsByCurrency: [],
      campaigns: [],
      daily: [],
    };
  }

  const metricRows = await prisma.adMetricDaily.findMany({
    where: {
      spaceId,
      adAccountId: { in: activeAccountIds },
      date: { gte: from, lte: to },
    },
    include: {
      campaign: {
        select: {
          id: true,
          externalCampaignId: true,
          name: true,
          status: true,
          objective: true,
        },
      },
      adAccount: {
        select: {
          id: true,
          name: true,
          platform: true,
        },
      },
    },
    orderBy: [{ date: "asc" }],
  });

  const currencyMap = new Map<
    string,
    { spendMicros: bigint; impressions: bigint; clicks: bigint; conversions: number; leads: number }
  >();
  const campaignMap = new Map<
    string,
    {
      id: string;
      adAccountId: string;
      adAccountName: string;
      platform: MarketingAdPlatform;
      externalCampaignId: string;
      name: string;
      status: string;
      objective: string | null;
      currency: string;
      spendMicros: bigint;
      impressions: bigint;
      clicks: bigint;
      conversions: number;
      leads: number;
    }
  >();
  const dailyMap = new Map<
    string,
    {
      date: string;
      currency: string;
      spendMicros: bigint;
      impressions: bigint;
      clicks: bigint;
      conversions: number;
      leads: number;
    }
  >();

  for (const row of metricRows) {
    const curBucket = currencyMap.get(row.currency) ?? {
      spendMicros: 0n,
      impressions: 0n,
      clicks: 0n,
      conversions: 0,
      leads: 0,
    };
    curBucket.spendMicros += row.spendMicros;
    curBucket.impressions += row.impressions;
    curBucket.clicks += row.clicks;
    curBucket.conversions += row.conversions;
    curBucket.leads += row.leads;
    currencyMap.set(row.currency, curBucket);

    const cmpKey = `${row.campaignId}::${row.currency}`;
    const cmpBucket = campaignMap.get(cmpKey) ?? {
      id: row.campaign.id,
      adAccountId: row.adAccountId,
      adAccountName: row.adAccount.name,
      platform: coerceAdPlatform(row.adAccount.platform),
      externalCampaignId: row.campaign.externalCampaignId,
      name: row.campaign.name,
      status: row.campaign.status,
      objective: row.campaign.objective,
      currency: row.currency,
      spendMicros: 0n,
      impressions: 0n,
      clicks: 0n,
      conversions: 0,
      leads: 0,
    };
    cmpBucket.spendMicros += row.spendMicros;
    cmpBucket.impressions += row.impressions;
    cmpBucket.clicks += row.clicks;
    cmpBucket.conversions += row.conversions;
    cmpBucket.leads += row.leads;
    campaignMap.set(cmpKey, cmpBucket);

    const dayKey = `${row.date}::${row.currency}`;
    const dayBucket = dailyMap.get(dayKey) ?? {
      date: row.date,
      currency: row.currency,
      spendMicros: 0n,
      impressions: 0n,
      clicks: 0n,
      conversions: 0,
      leads: 0,
    };
    dayBucket.spendMicros += row.spendMicros;
    dayBucket.impressions += row.impressions;
    dayBucket.clicks += row.clicks;
    dayBucket.conversions += row.conversions;
    dayBucket.leads += row.leads;
    dailyMap.set(dayKey, dayBucket);
  }

  const totalsByCurrency: AdCurrencyTotals[] = [...currencyMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, sums]) => ({
      currency,
      spendMicros: sums.spendMicros.toString(),
      impressions: Number(sums.impressions),
      clicks: Number(sums.clicks),
      conversions: sums.conversions,
      leads: sums.leads,
      ...safeComputeRatios(sums),
    }));

  const campaigns: AdCampaignSummary[] = [...campaignMap.values()]
    .sort((a, b) => (b.spendMicros > a.spendMicros ? 1 : b.spendMicros < a.spendMicros ? -1 : 0))
    .map((c) => ({
      id: c.id,
      adAccountId: c.adAccountId,
      adAccountName: c.adAccountName,
      platform: c.platform,
      externalCampaignId: c.externalCampaignId,
      name: c.name,
      status: c.status,
      objective: c.objective,
      currency: c.currency,
      spendMicros: c.spendMicros.toString(),
      impressions: Number(c.impressions),
      clicks: Number(c.clicks),
      conversions: c.conversions,
      leads: c.leads,
      ...safeComputeRatios(c),
    }));

  const daily: AdDailyPoint[] = [...dailyMap.values()]
    .sort((a, b) => a.date.localeCompare(b.date) || a.currency.localeCompare(b.currency))
    .map((d) => ({
      date: d.date,
      currency: d.currency,
      spendMicros: d.spendMicros.toString(),
      impressions: Number(d.impressions),
      clicks: Number(d.clicks),
      conversions: d.conversions,
      leads: d.leads,
    }));

  return {
    period: { from, to, todayExcluded },
    connectionState: options.connectionState ?? "ok",
    accounts: accounts.map(toAdAccountDto),
    totalsByCurrency,
    campaigns,
    daily,
  };
}
