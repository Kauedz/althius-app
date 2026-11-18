import { randomUUID } from "node:crypto";
import type { AdapterContext, ConnectorProvider } from "@althius/adapter-kit";
import type { MarketingAdPlatform, SyncAdsOutput } from "@althius/contracts";
import { MARKETING_AD_PLATFORMS } from "@althius/contracts";
import type { AdMetricUpsertRow, PrismaClient } from "@althius/db";
import {
  checkManualAdSyncRateLimit,
  listAdAccounts,
  upsertAdAccount,
  upsertAdMetricsBatch,
} from "@althius/db";
import { getLogger } from "@althius/logging";
import { type ComposioSchemaGuard, createComposioSchemaGuard } from "./composio-schema-guard.js";

const DAY_MS = 86_400_000;
const INITIAL_BACKFILL_DAYS = 30;
const INCREMENTAL_ROLLING_DAYS = 14;
const RATE_LIMIT_RE = /\b(429|rate[_\s-]*limit|too many requests|quota exceeded)\b/i;

export const AD_PLATFORM_TOOLKITS: Record<MarketingAdPlatform, readonly string[]> = {
  meta_ads: ["facebook", "meta_ads", "facebook_ads"],
  google_ads: ["googleads"],
  linkedin_ads: ["linkedin_ads"],
};

export interface AdsSyncDeps {
  prisma: Pick<
    PrismaClient,
    "adAccount" | "adCampaign" | "adMetricDaily" | "adSyncRun" | "connection" | "$transaction"
  >;
  composio: () => Promise<Pick<ConnectorProvider, "execute"> | undefined>;
  schemaGuard?: ComposioSchemaGuard;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  baseBackoffMs?: number;
  maxRetries?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === "string"
    ? value.trim()
    : typeof value === "number" && Number.isFinite(value)
      ? String(value)
      : "";
}

function asNonNegativeInt(value: unknown): number {
  const num = Number(value ?? 0);
  return Number.isFinite(num) && num > 0 ? Math.trunc(num) : 0;
}

function asBigInt(value: unknown): bigint {
  if (typeof value === "bigint") return value >= 0n ? value : 0n;
  const s = asString(value).replace(/,/g, "");
  if (/^\d+$/.test(s)) return BigInt(s);
  const num = Number(value ?? 0);
  return Number.isFinite(num) && num > 0 ? BigInt(Math.trunc(num)) : 0n;
}

/** Converts a decimal currency string (e.g. `"125.50"`) into exact 1e-6 micros without float drift. */
export function decimalToMicros(raw: unknown): bigint {
  const cleaned = asString(raw).trim();
  if (!cleaned) return 0n;
  const match = /^(-?\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) {
    const num = Number(cleaned);
    return Number.isFinite(num) && num > 0 ? BigInt(Math.round(num * 1_000_000)) : 0n;
  }
  const whole = match[1]!;
  if (whole.startsWith("-")) return 0n;
  const frac = (match[2] ?? "").padEnd(6, "0").slice(0, 6);
  return BigInt(whole) * 1_000_000n + BigInt(frac);
}

function unwrapPayload(raw: unknown): Record<string, unknown> {
  let current = raw;
  for (let depth = 0; depth < 4; depth += 1) {
    if (typeof current === "string") {
      try {
        current = JSON.parse(current);
      } catch {
        return {};
      }
      continue;
    }
    if (
      isRecord(current) &&
      "data" in current &&
      ("successful" in current || "error" in current || "logId" in current)
    ) {
      current = current.data;
      continue;
    }
    if (isRecord(current) && isRecord(current.response_data)) {
      current = current.response_data;
      continue;
    }
    break;
  }
  return isRecord(current) ? current : {};
}

async function runValidatedAdsTool(input: {
  composio: Pick<ConnectorProvider, "execute">;
  schemaGuard: ComposioSchemaGuard;
  context: AdapterContext;
  tool: string;
  args: Record<string, unknown>;
  sleep: (ms: number) => Promise<void>;
  baseBackoffMs: number;
  maxRetries: number;
}): Promise<
  { ok: true; data: Record<string, unknown> } | { ok: false; rateLimited: boolean; error: string }
> {
  const schemaCheck = await input.schemaGuard.validate({
    composio: input.composio,
    context: input.context,
    toolSlug: input.tool,
    args: input.args,
  });
  if (!schemaCheck.ok) {
    return { ok: false, rateLimited: false, error: schemaCheck.message };
  }

  for (let attempt = 0; attempt <= input.maxRetries; attempt += 1) {
    try {
      for await (const event of input.composio.execute(
        { tool: input.tool, args: input.args, executionId: randomUUID() },
        input.context,
      )) {
        if (event.type === "error") {
          if (RATE_LIMIT_RE.test(event.message) && attempt < input.maxRetries) {
            await input.sleep(input.baseBackoffMs * 2 ** attempt);
            break;
          }
          return {
            ok: false,
            rateLimited: RATE_LIMIT_RE.test(event.message),
            error: event.message,
          };
        }
        if (event.type === "result") {
          return { ok: true, data: unwrapPayload(event.data) };
        }
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (RATE_LIMIT_RE.test(msg) && attempt < input.maxRetries) {
        await input.sleep(input.baseBackoffMs * 2 ** attempt);
        continue;
      }
      return { ok: false, rateLimited: RATE_LIMIT_RE.test(msg), error: msg };
    }
  }

  return { ok: false, rateLimited: true, error: `Rate limit persisted calling ${input.tool}.` };
}

export function syncWindowForAccount(
  lastSyncedAt: Date | null,
  now: Date,
): { fromDate: string; toDate: string } {
  const daysBack = lastSyncedAt ? INCREMENTAL_ROLLING_DAYS : INITIAL_BACKFILL_DAYS;
  const to = new Date(now.getTime() - DAY_MS);
  const from = new Date(to.getTime() - (daysBack - 1) * DAY_MS);
  return {
    fromDate: from.toISOString().slice(0, 10),
    toDate: to.toISOString().slice(0, 10),
  };
}

function buildContext(
  spaceId: string,
  connection: {
    id: string;
    userId: string;
    provider: string;
    displayName: string;
    providerRef: string | null;
  },
): AdapterContext {
  return {
    operationId: `ads.sync.${spaceId}`,
    traceId: randomUUID(),
    spaceId,
    userId: connection.userId,
    signal: AbortSignal.timeout(45_000),
    connectedConnections: [
      {
        id: connection.id,
        connectorId: "composio",
        externalId: connection.provider,
        displayName: connection.displayName,
        ...(connection.providerRef ? { providerRef: connection.providerRef } : {}),
      },
    ],
    connectedProviders: [connection.provider],
  };
}

async function discoverAccountsForConnection(input: {
  prisma: AdsSyncDeps["prisma"];
  composio: Pick<ConnectorProvider, "execute">;
  schemaGuard: ComposioSchemaGuard;
  spaceId: string;
  platform: MarketingAdPlatform;
  connection: {
    id: string;
    userId: string;
    provider: string;
    displayName: string;
    providerRef: string | null;
  };
  sleep: (ms: number) => Promise<void>;
  baseBackoffMs: number;
  maxRetries: number;
}): Promise<{ discovered: number; error?: string; rateLimited?: boolean }> {
  const ctx = buildContext(input.spaceId, input.connection);

  if (input.platform === "google_ads") {
    const res = await runValidatedAdsTool({
      composio: input.composio,
      schemaGuard: input.schemaGuard,
      context: ctx,
      tool: "GOOGLEADS_LIST_ACCESSIBLE_CUSTOMERS",
      args: {},
      sleep: input.sleep,
      baseBackoffMs: input.baseBackoffMs,
      maxRetries: input.maxRetries,
    });
    if (!res.ok) return { discovered: 0, error: res.error, rateLimited: res.rateLimited };

    const rawAccounts = Array.isArray(res.data.accounts) ? res.data.accounts : [];
    let count = 0;
    for (const raw of rawAccounts) {
      if (!isRecord(raw)) continue;
      // Rule 16: Google Ads manager/MCC accounts do not hold campaign metrics; query only child accounts.
      if (raw.manager === true || raw.isManager === true) continue;
      const customerId = asString(raw.customerId ?? raw.customer_id ?? raw.id);
      if (!customerId) continue;
      await upsertAdAccount(input.prisma, input.spaceId, {
        platform: "google_ads",
        externalAccountId: customerId,
        name: asString(raw.name) || customerId,
        currency: asString(raw.currency ?? raw.currencyCode) || "BRL",
        connectionId: input.connection.id,
        status: "connected",
      });
      count += 1;
    }
    return { discovered: count };
  }

  if (input.platform === "meta_ads") {
    const res = await runValidatedAdsTool({
      composio: input.composio,
      schemaGuard: input.schemaGuard,
      context: ctx,
      tool: "FACEBOOK_GET_AD_ACCOUNTS",
      args: {},
      sleep: input.sleep,
      baseBackoffMs: input.baseBackoffMs,
      maxRetries: input.maxRetries,
    });
    if (!res.ok) return { discovered: 0, error: res.error, rateLimited: res.rateLimited };
    const rawAccounts = Array.isArray(res.data.accounts) ? res.data.accounts : [];
    let count = 0;
    for (const raw of rawAccounts) {
      if (!isRecord(raw)) continue;
      const accountId = asString(raw.id ?? raw.account_id);
      if (!accountId) continue;
      await upsertAdAccount(input.prisma, input.spaceId, {
        platform: "meta_ads",
        externalAccountId: accountId,
        name: asString(raw.name) || accountId,
        currency: asString(raw.currency) || "BRL",
        timezone: asString(raw.timezone ?? raw.timezone_name) || "America/Sao_Paulo",
        connectionId: input.connection.id,
        status: "connected",
      });
      count += 1;
    }
    return { discovered: count };
  }

  const res = await runValidatedAdsTool({
    composio: input.composio,
    schemaGuard: input.schemaGuard,
    context: ctx,
    tool: "LINKEDIN_ADS_LIST_ACCOUNTS",
    args: {},
    sleep: input.sleep,
    baseBackoffMs: input.baseBackoffMs,
    maxRetries: input.maxRetries,
  });
  if (!res.ok) return { discovered: 0, error: res.error, rateLimited: res.rateLimited };
  const rawAccounts = Array.isArray(res.data.accounts) ? res.data.accounts : [];
  let count = 0;
  for (const raw of rawAccounts) {
    if (!isRecord(raw)) continue;
    const accountId = asString(raw.id);
    if (!accountId) continue;
    await upsertAdAccount(input.prisma, input.spaceId, {
      platform: "linkedin_ads",
      externalAccountId: accountId,
      name: asString(raw.name) || accountId,
      currency: asString(raw.currency) || "USD",
      connectionId: input.connection.id,
      status: "connected",
    });
    count += 1;
  }
  return { discovered: count };
}

function parseGoogleAdsRows(
  data: Record<string, unknown>,
  fallbackCurrency: string,
): AdMetricUpsertRow[] {
  const rows = Array.isArray(data.rows)
    ? data.rows
    : Array.isArray(data.results)
      ? data.results
      : [];
  const parsed: AdMetricUpsertRow[] = [];
  for (const item of rows) {
    if (!isRecord(item)) continue;
    const campaign = isRecord(item.campaign) ? item.campaign : {};
    const segments = isRecord(item.segments) ? item.segments : {};
    const customer = isRecord(item.customer) ? item.customer : {};
    const metrics = isRecord(item.metrics) ? item.metrics : {};
    const campaignId = asString(campaign.id);
    const date = asString(segments.date);
    if (!campaignId || !date) continue;
    parsed.push({
      externalCampaignId: campaignId,
      campaignName: asString(campaign.name) || campaignId,
      campaignStatus: asString(campaign.status).toLowerCase() || "unknown",
      date,
      currency: asString(customer.currencyCode ?? customer.currency_code) || fallbackCurrency,
      spendMicros: asBigInt(metrics.costMicros ?? metrics.cost_micros),
      impressions: asBigInt(metrics.impressions),
      clicks: asBigInt(metrics.clicks),
      conversions: asNonNegativeInt(metrics.conversions),
      leads: asNonNegativeInt(metrics.conversions),
    });
  }
  return parsed;
}

function parseMetaAdsRows(
  data: Record<string, unknown>,
  fallbackCurrency: string,
): AdMetricUpsertRow[] {
  const items = Array.isArray(data.insights)
    ? data.insights
    : Array.isArray(data.data)
      ? data.data
      : [];
  const parsed: AdMetricUpsertRow[] = [];
  for (const raw of items) {
    if (!isRecord(raw)) continue;
    const campaignId = asString(raw.campaign_id);
    const date = asString(raw.date_start);
    if (!campaignId || !date) continue;
    parsed.push({
      externalCampaignId: campaignId,
      campaignName: asString(raw.campaign_name) || campaignId,
      campaignStatus: asString(raw.status).toLowerCase() || "active",
      objective: asString(raw.objective) || null,
      date,
      currency: asString(raw.account_currency) || fallbackCurrency,
      spendMicros: decimalToMicros(raw.spend),
      impressions: asBigInt(raw.impressions),
      clicks: asBigInt(raw.clicks),
      conversions: asNonNegativeInt(raw.conversions),
      leads: asNonNegativeInt(raw.leads ?? raw.conversions),
    });
  }
  return parsed;
}

function parseLinkedinAdsRows(
  data: Record<string, unknown>,
  fallbackCurrency: string,
): AdMetricUpsertRow[] {
  const items = Array.isArray(data.elements)
    ? data.elements
    : Array.isArray(data.rows)
      ? data.rows
      : [];
  const parsed: AdMetricUpsertRow[] = [];
  for (const raw of items) {
    if (!isRecord(raw)) continue;
    const campaignId = asString(raw.campaignId ?? raw.campaign_id);
    const date = asString(raw.date);
    if (!campaignId || !date) continue;
    parsed.push({
      externalCampaignId: campaignId,
      campaignName: asString(raw.campaignName ?? raw.campaign_name) || campaignId,
      campaignStatus: asString(raw.status).toLowerCase() || "active",
      date,
      currency: asString(raw.currency) || fallbackCurrency,
      spendMicros: decimalToMicros(raw.costInLocalCurrency ?? raw.spend),
      impressions: asBigInt(raw.impressions),
      clicks: asBigInt(raw.clicks),
      conversions: asNonNegativeInt(raw.externalWebsiteConversions ?? raw.conversions),
      leads: asNonNegativeInt(raw.oneClickLeads ?? raw.leads ?? raw.externalWebsiteConversions),
    });
  }
  return parsed;
}

async function fetchMetricsForAccount(input: {
  composio: Pick<ConnectorProvider, "execute">;
  schemaGuard: ComposioSchemaGuard;
  context: AdapterContext;
  platform: MarketingAdPlatform;
  externalAccountId: string;
  currency: string;
  fromDate: string;
  toDate: string;
  sleep: (ms: number) => Promise<void>;
  baseBackoffMs: number;
  maxRetries: number;
}): Promise<
  { ok: true; rows: AdMetricUpsertRow[] } | { ok: false; rateLimited: boolean; error: string }
> {
  if (input.platform === "google_ads") {
    const query = `SELECT campaign.id, campaign.name, campaign.status, segments.date, customer.currency_code, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions FROM campaign WHERE segments.date BETWEEN '${input.fromDate}' AND '${input.toDate}'`;
    const res = await runValidatedAdsTool({
      composio: input.composio,
      schemaGuard: input.schemaGuard,
      context: input.context,
      tool: "GOOGLEADS_SEARCH_STREAM",
      args: { customer_id: input.externalAccountId, query },
      sleep: input.sleep,
      baseBackoffMs: input.baseBackoffMs,
      maxRetries: input.maxRetries,
    });
    if (!res.ok) return res;
    return { ok: true, rows: parseGoogleAdsRows(res.data, input.currency) };
  }

  if (input.platform === "meta_ads") {
    const res = await runValidatedAdsTool({
      composio: input.composio,
      schemaGuard: input.schemaGuard,
      context: input.context,
      tool: "FACEBOOK_GET_AD_INSIGHTS",
      args: {
        ad_account_id: input.externalAccountId,
        since: input.fromDate,
        until: input.toDate,
        level: "campaign",
        time_increment: 1,
      },
      sleep: input.sleep,
      baseBackoffMs: input.baseBackoffMs,
      maxRetries: input.maxRetries,
    });
    if (!res.ok) return res;
    return { ok: true, rows: parseMetaAdsRows(res.data, input.currency) };
  }

  const res = await runValidatedAdsTool({
    composio: input.composio,
    schemaGuard: input.schemaGuard,
    context: input.context,
    tool: "LINKEDIN_ADS_GET_ANALYTICS",
    args: {
      account_id: input.externalAccountId,
      from_date: input.fromDate,
      to_date: input.toDate,
    },
    sleep: input.sleep,
    baseBackoffMs: input.baseBackoffMs,
    maxRetries: input.maxRetries,
  });
  if (!res.ok) return res;
  return { ok: true, rows: parseLinkedinAdsRows(res.data, input.currency) };
}

/**
 * Discovers connected ad accounts and syncs daily read-only campaign metrics for a workspace
 * through Composio with Rule-14 schema validation and 429 exponential backoff.
 */
export async function syncSpaceAds(
  deps: AdsSyncDeps,
  spaceId: string,
  options: {
    trigger: "worker" | "manual" | "bot";
    adAccountId?: string;
    platform?: MarketingAdPlatform;
  },
): Promise<SyncAdsOutput> {
  const now = (deps.now ?? (() => new Date()))();
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const baseBackoffMs = deps.baseBackoffMs ?? 1_000;
  const maxRetries = deps.maxRetries ?? 2;
  const schemaGuard = deps.schemaGuard ?? createComposioSchemaGuard();

  const composio = await deps.composio().catch(() => undefined);
  if (!composio) {
    return {
      syncedAccounts: 0,
      rowsUpserted: 0,
      rateLimited: false,
      errors: ["Composio connector unavailable."],
    };
  }

  const platformsToCheck = options.platform ? [options.platform] : MARKETING_AD_PLATFORMS;
  const allSlugs = platformsToCheck.flatMap((p) => AD_PLATFORM_TOOLKITS[p]);
  const connections = await deps.prisma.connection.findMany({
    where: {
      spaceId,
      connectorId: "composio",
      provider: { in: allSlugs },
      status: "connected",
    },
    orderBy: { updatedAt: "desc" },
    select: { id: true, userId: true, provider: true, displayName: true, providerRef: true },
  });

  const connByPlatform = new Map<MarketingAdPlatform, (typeof connections)[number]>();
  for (const platform of platformsToCheck) {
    const slugs = AD_PLATFORM_TOOLKITS[platform];
    const match = connections.find((c) => slugs.includes(c.provider.toLowerCase()));
    if (match) connByPlatform.set(platform, match);
  }

  const errors: string[] = [];
  let rateLimited = false;

  // Discover newly attached accounts on first sync or manual refresh when not scoped to a single accountId.
  if (!options.adAccountId) {
    for (const [platform, conn] of connByPlatform) {
      const discovered = await discoverAccountsForConnection({
        prisma: deps.prisma,
        composio,
        schemaGuard,
        spaceId,
        platform,
        connection: conn,
        sleep,
        baseBackoffMs,
        maxRetries,
      });
      if (discovered.error) errors.push(`${platform}: ${discovered.error}`);
      if (discovered.rateLimited) rateLimited = true;
    }
  }

  const allAccounts = await listAdAccounts(deps.prisma, spaceId);
  const targets = allAccounts.filter(
    (acc) =>
      (!options.adAccountId || acc.id === options.adAccountId) &&
      (!options.platform || acc.platform === options.platform) &&
      (options.adAccountId ? true : acc.selected),
  );

  let syncedAccounts = 0;
  let rowsUpserted = 0;

  for (const account of targets) {
    const platform = account.platform as MarketingAdPlatform;
    const conn = connByPlatform.get(platform);
    if (!conn) {
      await deps.prisma.adAccount.update({
        where: { id: account.id },
        data: { status: "needs_reconnect", lastError: `No active ${platform} connection.` },
      });
      errors.push(`${account.name}: missing active connection.`);
      continue;
    }

    if (options.trigger === "manual" || options.trigger === "bot") {
      const limitCheck = await checkManualAdSyncRateLimit(deps.prisma, spaceId, account.id, now);
      if (!limitCheck.allowed) {
        rateLimited = true;
        errors.push(
          `${account.name}: manual sync limited to once per hour (retry in ${limitCheck.retryAfterSeconds}s).`,
        );
        continue;
      }
    }

    const { fromDate, toDate } = syncWindowForAccount(account.lastSyncedAt, now);
    const run = await deps.prisma.adSyncRun.create({
      data: {
        spaceId,
        adAccountId: account.id,
        platform,
        status: "running",
        trigger: options.trigger,
        fromDate,
        toDate,
      },
      select: { id: true },
    });

    const fetched = await fetchMetricsForAccount({
      composio,
      schemaGuard,
      context: buildContext(spaceId, conn),
      platform,
      externalAccountId: account.externalAccountId,
      currency: account.currency,
      fromDate,
      toDate,
      sleep,
      baseBackoffMs,
      maxRetries,
    });

    if (!fetched.ok) {
      if (fetched.rateLimited) rateLimited = true;
      errors.push(`${account.name}: ${fetched.error}`);
      await deps.prisma.adSyncRun.update({
        where: { id: run.id },
        data: {
          status: fetched.rateLimited ? "rate_limited" : "error",
          lastError: fetched.error,
          finishedAt: now,
        },
      });
      await deps.prisma.adAccount.update({
        where: { id: account.id },
        data: { lastError: fetched.error },
      });
      continue;
    }

    const count = await upsertAdMetricsBatch(deps.prisma, spaceId, account.id, fetched.rows);
    rowsUpserted += count;
    syncedAccounts += 1;

    await deps.prisma.adSyncRun.update({
      where: { id: run.id },
      data: { status: "ok", rowsUpserted: count, finishedAt: now },
    });
    await deps.prisma.adAccount.update({
      where: { id: account.id },
      data: { status: "connected", lastSyncedAt: now, lastError: null },
    });
  }

  return { syncedAccounts, rowsUpserted, rateLimited, errors };
}

/** Runs across spaces with active ads connections/accounts on a 6-hour cadence in the worker. */
export async function reconcileAdsAcrossSpaces(deps: AdsSyncDeps): Promise<{
  spaces: number;
  syncedAccounts: number;
  rowsUpserted: number;
}> {
  const spaceRows = await deps.prisma.adAccount.findMany({
    where: { selected: true },
    distinct: ["spaceId"],
    select: { spaceId: true },
  });
  let syncedAccounts = 0;
  let rowsUpserted = 0;
  for (const { spaceId } of spaceRows) {
    try {
      const res = await syncSpaceAds(deps, spaceId, { trigger: "worker" });
      syncedAccounts += res.syncedAccounts;
      rowsUpserted += res.rowsUpserted;
    } catch (error) {
      getLogger().error("reconcile ads failed for space", error, { spaceId });
    }
  }
  return { spaces: spaceRows.length, syncedAccounts, rowsUpserted };
}
