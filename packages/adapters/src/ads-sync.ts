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

/** Composio toolkit slug each ad network connects through. */
export const AD_PLATFORM_TOOLKITS: Record<MarketingAdPlatform, readonly string[]> = {
  meta_ads: ["metaads"],
  google_ads: ["googleads"],
  linkedin_ads: ["linkedin_ads"],
};

/**
 * Ad networks whose toolkit has no shared sign-in: connecting needs the workspace's own OAuth app,
 * configured on the server as `COMPOSIO_AUTH_CONFIG_<TOOLKIT>`. Meta Ads and Google Ads connect
 * through the configured Composio provider; only LinkedIn Ads uses its own OAuth app.
 */
export const AD_PLATFORM_AUTH_CONFIG_TOOLKITS: Partial<Record<MarketingAdPlatform, string>> = {
  linkedin_ads: "linkedin_ads",
};

/**
 * The ad networks that cannot be connected yet because their own OAuth app is not configured.
 * A network that is already connected never needs setup.
 */
export function adPlatformsNeedingAppSetup(input: {
  authConfigs: Record<string, string>;
  connectedProviders: Iterable<string>;
}): MarketingAdPlatform[] {
  const connected = new Set([...input.connectedProviders].map((slug) => slug.toLowerCase()));
  return MARKETING_AD_PLATFORMS.filter((platform) => {
    const toolkit = AD_PLATFORM_AUTH_CONFIG_TOOLKITS[platform];
    if (!toolkit) return false;
    if (AD_PLATFORM_TOOLKITS[platform].some((slug) => connected.has(slug))) return false;
    return !input.authConfigs[toolkit];
  });
}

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

/** The first array found under any of `keys`, looking one level into `data` / `response_data`. */
function findList(data: Record<string, unknown>, keys: readonly string[]): unknown[] {
  for (const key of keys) {
    const value = data[key];
    if (Array.isArray(value)) return value;
  }
  for (const wrapper of ["data", "response_data", "response"]) {
    const inner = data[wrapper];
    if (isRecord(inner)) {
      const found = findList(inner, keys);
      if (found.length > 0) return found;
    }
  }
  return [];
}

/** Meta pages: the cursor to continue from, only while a next page exists. */
function nextCursor(data: Record<string, unknown>): string {
  const paging = isRecord(data.paging)
    ? data.paging
    : isRecord(data.data) && isRecord(data.data.paging)
      ? data.data.paging
      : undefined;
  if (!paging || !asString(paging.next)) return "";
  const cursors = isRecord(paging.cursors) ? paging.cursors : {};
  return asString(cursors.after);
}

function asRoundedInt(value: unknown): number {
  const num = Number(value ?? 0);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : 0;
}

/** Sum of the `value` of Meta action rows (`[{ action_type, value }]`) whose type is in `types`. */
function sumMetaActions(actions: unknown, types: readonly string[]): number | null {
  if (!Array.isArray(actions)) return null;
  for (const type of types) {
    let total = 0;
    let found = false;
    for (const action of actions) {
      if (isRecord(action) && asString(action.action_type) === type) {
        total += asRoundedInt(action.value);
        found = true;
      }
    }
    if (found) return total;
  }
  return null;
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

const GOOGLE_ADS_MAX_CUSTOMERS = 25;

type AdsToolCall = (
  tool: string,
  args: Record<string, unknown>,
) => ReturnType<typeof runValidatedAdsTool>;

/** Customer ids found in a "list accessible customers" payload (`customers/123` names or plain ids). */
function collectGoogleCustomerIds(value: unknown, into: Set<string>, depth = 0): void {
  if (depth > 5) return;
  if (typeof value === "string") {
    const match = /^(?:customers\/)?(\d{6,})$/.exec(value.trim().replace(/-/g, ""));
    if (match?.[1]) into.add(match[1]);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectGoogleCustomerIds(item, into, depth + 1);
    return;
  }
  if (isRecord(value)) {
    for (const [key, item] of Object.entries(value)) {
      if (/^(resource_?names?|customer_?ids?|customers|results|data|id)$/i.test(key)) {
        collectGoogleCustomerIds(item, into, depth + 1);
      }
    }
  }
}

function pick(row: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) if (row[key] !== undefined) return row[key];
  return undefined;
}

function gaqlRows(data: Record<string, unknown>): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const visit = (items: unknown[]) => {
    for (const item of items) {
      if (!isRecord(item)) continue;
      // A streamed response is a list of batches that each carry their own `results`.
      if (Array.isArray(item.results) && !item.campaign && !item.customer) {
        visit(item.results);
      } else out.push(item);
    }
  };
  visit(findList(data, ["results", "rows", "data"]));
  return out;
}

/**
 * Google Ads: the accessible customers are listed first, then each one is read with a query for its
 * name, currency and whether it is a manager. Manager accounts hold no metrics, so their client
 * accounts are listed instead.
 */
async function discoverGoogleAdsAccounts(input: {
  call: AdsToolCall;
  prisma: AdsSyncDeps["prisma"];
  spaceId: string;
  connectionId: string;
}): Promise<{ discovered: number; error?: string; rateLimited?: boolean }> {
  const listed = await input.call("GOOGLEADS_LIST_ACCESSIBLE_CUSTOMERS", {});
  if (!listed.ok) return { discovered: 0, error: listed.error, rateLimited: listed.rateLimited };
  const ids = new Set<string>();
  collectGoogleCustomerIds(listed.data, ids);

  const found = new Map<string, { name: string; currency: string; timezone: string | null }>();
  let lastError: string | undefined;
  let rateLimited = false;

  for (const id of [...ids].slice(0, GOOGLE_ADS_MAX_CUSTOMERS)) {
    const self = await input.call("GOOGLEADS_SEARCH_GAQL", {
      customer_id: id,
      query:
        "SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone, customer.manager FROM customer LIMIT 1",
    });
    if (!self.ok) {
      lastError = self.error;
      rateLimited ||= self.rateLimited;
      continue;
    }
    const customer = gaqlRows(self.data)[0]?.customer;
    const row = isRecord(customer) ? customer : {};
    const isManager = pick(row, "manager", "isManager") === true;
    if (!isManager) {
      found.set(id, {
        name: asString(pick(row, "descriptiveName", "descriptive_name")) || id,
        currency: asString(pick(row, "currencyCode", "currency_code")) || "BRL",
        timezone: asString(pick(row, "timeZone", "time_zone")) || null,
      });
      continue;
    }
    // Rule 16: manager (MCC) accounts hold no campaign metrics; read their client accounts instead.
    const clients = await input.call("GOOGLEADS_SEARCH_GAQL", {
      customer_id: id,
      query:
        "SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code, customer_client.time_zone, customer_client.manager, customer_client.status FROM customer_client WHERE customer_client.level = 1 AND customer_client.manager = FALSE AND customer_client.status = 'ENABLED'",
    });
    if (!clients.ok) {
      lastError = clients.error;
      rateLimited ||= clients.rateLimited;
      continue;
    }
    for (const item of gaqlRows(clients.data)) {
      const client = pick(item, "customerClient", "customer_client");
      if (!isRecord(client)) continue;
      const clientId = asString(client.id).replace(/\D/g, "");
      if (!clientId || pick(client, "manager", "isManager") === true) continue;
      found.set(clientId, {
        name: asString(pick(client, "descriptiveName", "descriptive_name")) || clientId,
        currency: asString(pick(client, "currencyCode", "currency_code")) || "BRL",
        timezone: asString(pick(client, "timeZone", "time_zone")) || null,
      });
    }
  }

  for (const [customerId, account] of found) {
    await upsertAdAccount(input.prisma, input.spaceId, {
      platform: "google_ads",
      externalAccountId: customerId,
      name: account.name,
      currency: account.currency,
      ...(account.timezone ? { timezone: account.timezone } : {}),
      connectionId: input.connectionId,
      status: "connected",
    });
  }
  if (found.size === 0 && lastError) {
    return { discovered: 0, error: lastError, rateLimited };
  }
  return { discovered: found.size, ...(rateLimited ? { rateLimited } : {}) };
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
  // Every call gets its own deadline: discovery can make many calls.
  const call = (tool: string, args: Record<string, unknown>) =>
    runValidatedAdsTool({
      composio: input.composio,
      schemaGuard: input.schemaGuard,
      context: buildContext(input.spaceId, input.connection),
      tool,
      args,
      sleep: input.sleep,
      baseBackoffMs: input.baseBackoffMs,
      maxRetries: input.maxRetries,
    });

  if (input.platform === "google_ads") {
    return discoverGoogleAdsAccounts({
      call,
      prisma: input.prisma,
      spaceId: input.spaceId,
      connectionId: input.connection.id,
    });
  }

  if (input.platform === "meta_ads") {
    const res = await call("METAADS_GET_AD_ACCOUNTS", {
      limit: 100,
      fields: "id,name,account_id,currency,timezone_name,account_status",
    });
    if (!res.ok) return { discovered: 0, error: res.error, rateLimited: res.rateLimited };
    let count = 0;
    for (const raw of findList(res.data, ["data", "accounts", "ad_accounts"])) {
      if (!isRecord(raw)) continue;
      const rawId = asString(raw.id) || asString(raw.account_id);
      if (!rawId) continue;
      // Insights need the `act_` form of the account id.
      const accountId = rawId.startsWith("act_") ? rawId : `act_${rawId}`;
      await upsertAdAccount(input.prisma, input.spaceId, {
        platform: "meta_ads",
        externalAccountId: accountId,
        name: asString(raw.name) || accountId,
        currency: asString(raw.currency) || "BRL",
        timezone: asString(raw.timezone_name ?? raw.timezone) || "America/Sao_Paulo",
        connectionId: input.connection.id,
        status: "connected",
      });
      count += 1;
    }
    return { discovered: count };
  }

  const res = await call("LINKEDIN_ADS_SEARCH_AD_ACCOUNTS", {
    status: ["ACTIVE"],
    page_size: 100,
  });
  if (!res.ok) return { discovered: 0, error: res.error, rateLimited: res.rateLimited };
  let count = 0;
  for (const raw of findList(res.data, ["elements", "accounts"])) {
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
  const parsed: AdMetricUpsertRow[] = [];
  for (const item of gaqlRows(data)) {
    const campaign = isRecord(item.campaign) ? item.campaign : {};
    const segments = isRecord(item.segments) ? item.segments : {};
    const customer = isRecord(item.customer) ? item.customer : {};
    const metrics = isRecord(item.metrics) ? item.metrics : {};
    const campaignId = asString(campaign.id);
    const date = asString(segments.date);
    if (!campaignId || !date) continue;
    const conversions = asRoundedInt(metrics.conversions);
    parsed.push({
      externalCampaignId: campaignId,
      campaignName: asString(campaign.name) || campaignId,
      campaignStatus: asString(campaign.status).toLowerCase() || "unknown",
      date,
      currency: asString(customer.currencyCode ?? customer.currency_code) || fallbackCurrency,
      spendMicros: asBigInt(metrics.costMicros ?? metrics.cost_micros),
      impressions: asBigInt(metrics.impressions),
      clicks: asBigInt(metrics.clicks),
      conversions,
      leads: conversions,
    });
  }
  return parsed;
}

const META_LEAD_ACTIONS = [
  "lead",
  "onsite_conversion.lead_grouped",
  "offsite_conversion.fb_pixel_lead",
] as const;

/** Daily campaign insights from Meta, joined with each campaign's current status and objective. */
function parseMetaAdsRows(
  data: Record<string, unknown>,
  fallbackCurrency: string,
  campaigns: ReadonlyMap<string, { status: string; objective: string | null }> = new Map(),
): AdMetricUpsertRow[] {
  const parsed: AdMetricUpsertRow[] = [];
  for (const raw of findList(data, ["data", "insights"])) {
    if (!isRecord(raw)) continue;
    const campaignId = asString(raw.campaign_id);
    const date = asString(raw.date_start);
    if (!campaignId || !date) continue;
    const leads = sumMetaActions(raw.actions, META_LEAD_ACTIONS) ?? 0;
    const conversions = sumMetaActions(raw.conversions, ["lead", ...META_LEAD_ACTIONS]);
    const known = campaigns.get(campaignId);
    parsed.push({
      externalCampaignId: campaignId,
      campaignName: asString(raw.campaign_name) || campaignId,
      campaignStatus: known?.status || asString(raw.status).toLowerCase() || "unknown",
      objective: known?.objective ?? (asString(raw.objective) || null),
      date,
      currency: asString(raw.account_currency) || fallbackCurrency,
      spendMicros: decimalToMicros(raw.spend),
      impressions: asBigInt(raw.impressions),
      clicks: asBigInt(raw.clicks),
      conversions: Array.isArray(raw.conversions)
        ? (conversions ?? 0)
        : asRoundedInt(raw.conversions) || leads,
      leads,
    });
  }
  return parsed;
}

/** `{ year, month, day }` (LinkedIn date object) to `YYYY-MM-DD`. */
function linkedinDate(value: unknown): string {
  if (!isRecord(value)) return "";
  const year = Number(value.year);
  const month = Number(value.month);
  const day = Number(value.day);
  if (![year, month, day].every(Number.isFinite)) return "";
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function linkedinIdFromUrn(value: unknown): string {
  const raw = asString(value);
  return raw.includes(":") ? (raw.split(":").pop() ?? "") : raw;
}

/** Daily campaign analytics (`pivot=CAMPAIGN`, `timeGranularity=DAILY`) joined with campaign names and statuses. */
function parseLinkedinAdsRows(
  data: Record<string, unknown>,
  fallbackCurrency: string,
  campaigns: ReadonlyMap<string, { name: string; status: string }> = new Map(),
): AdMetricUpsertRow[] {
  const parsed: AdMetricUpsertRow[] = [];
  for (const raw of findList(data, ["elements", "rows"])) {
    if (!isRecord(raw)) continue;
    const pivotValues = Array.isArray(raw.pivotValues) ? raw.pivotValues : [];
    const campaignId = linkedinIdFromUrn(pivotValues[0] ?? raw.campaignId ?? raw.campaign_id);
    const dateRange = isRecord(raw.dateRange) ? raw.dateRange : {};
    const date = linkedinDate(dateRange.start) || asString(raw.date);
    if (!campaignId || !date) continue;
    const known = campaigns.get(campaignId);
    parsed.push({
      externalCampaignId: campaignId,
      campaignName: known?.name || asString(raw.campaignName ?? raw.campaign_name) || campaignId,
      campaignStatus: known?.status || asString(raw.status).toLowerCase() || "unknown",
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

/** Campaign id -> name and status for one LinkedIn ad account. Best effort: failures give an empty map. */
async function readLinkedinCampaigns(
  call: AdsToolCall,
  adAccountId: string,
): Promise<Map<string, { name: string; status: string }>> {
  const campaigns = new Map<string, { name: string; status: string }>();
  const accountId = Number(adAccountId);
  if (!Number.isSafeInteger(accountId)) return campaigns;
  const res = await call("LINKEDIN_ADS_SEARCH_CAMPAIGNS", {
    adAccountId: accountId,
    pageSize: 1000,
  });
  if (!res.ok) return campaigns;
  for (const raw of findList(res.data, ["elements", "campaigns"])) {
    if (!isRecord(raw)) continue;
    const id = asString(raw.id);
    if (!id) continue;
    campaigns.set(id, {
      name: asString(raw.name) || id,
      status: asString(raw.status).toLowerCase() || "unknown",
    });
  }
  return campaigns;
}

const META_MAX_PAGES = 20;

/** Campaign id -> current status and objective for one Meta ad account. Best effort: failures give an empty map. */
async function readMetaCampaigns(
  call: AdsToolCall,
  adAccountId: string,
): Promise<Map<string, { status: string; objective: string | null }>> {
  const campaigns = new Map<string, { status: string; objective: string | null }>();
  let after = "";
  for (let page = 0; page < META_MAX_PAGES; page += 1) {
    const res = await call("METAADS_LIST_CAMPAIGNS", {
      ad_account_id: adAccountId,
      fields: "id,name,status,effective_status,objective",
      limit: 200,
      ...(after ? { after } : {}),
    });
    if (!res.ok) break;
    for (const raw of findList(res.data, ["data", "campaigns"])) {
      if (!isRecord(raw)) continue;
      const id = asString(raw.id);
      if (!id) continue;
      campaigns.set(id, {
        status: (asString(raw.effective_status) || asString(raw.status)).toLowerCase() || "unknown",
        objective: asString(raw.objective) || null,
      });
    }
    after = nextCursor(res.data);
    if (!after) break;
  }
  return campaigns;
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
  const call = (tool: string, args: Record<string, unknown>) =>
    runValidatedAdsTool({
      composio: input.composio,
      schemaGuard: input.schemaGuard,
      context: input.context,
      tool,
      args,
      sleep: input.sleep,
      baseBackoffMs: input.baseBackoffMs,
      maxRetries: input.maxRetries,
    });

  if (input.platform === "google_ads") {
    const query = `SELECT campaign.id, campaign.name, campaign.status, segments.date, customer.currency_code, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions FROM campaign WHERE segments.date BETWEEN '${input.fromDate}' AND '${input.toDate}'`;
    const res = await call("GOOGLEADS_SEARCH_STREAM_GAQL", {
      customer_id: input.externalAccountId,
      query,
    });
    if (!res.ok) return res;
    return { ok: true, rows: parseGoogleAdsRows(res.data, input.currency) };
  }

  if (input.platform === "meta_ads") {
    const rows: AdMetricUpsertRow[] = [];
    const insightRows: Record<string, unknown>[] = [];
    let after = "";
    for (let page = 0; page < META_MAX_PAGES; page += 1) {
      const res = await call("METAADS_GET_INSIGHTS", {
        object_id: input.externalAccountId,
        level: "campaign",
        time_increment: 1,
        time_range: { since: input.fromDate, until: input.toDate },
        fields:
          "campaign_id,campaign_name,objective,account_currency,spend,impressions,clicks,cpc,ctr,actions,conversions,date_start,date_stop",
        limit: 500,
        ...(after ? { after } : {}),
      });
      if (!res.ok) return res;
      insightRows.push(...findList(res.data, ["data", "insights"]).filter(isRecord));
      after = nextCursor(res.data);
      if (!after) break;
    }
    // Status and objective come from the campaign list; the metrics are still useful without them.
    const campaigns = await readMetaCampaigns(call, input.externalAccountId);
    rows.push(...parseMetaAdsRows({ data: insightRows }, input.currency, campaigns));
    return { ok: true, rows };
  }

  const res = await call("LINKEDIN_ADS_GET_AD_ANALYTICS", {
    q: "analytics",
    pivot: "CAMPAIGN",
    timeGranularity: "DAILY",
    accounts: [`urn:li:sponsoredAccount:${input.externalAccountId}`],
    dateRange: {
      start: linkedinDateParts(input.fromDate),
      end: linkedinDateParts(input.toDate),
    },
    fields:
      "dateRange,pivotValues,impressions,clicks,costInLocalCurrency,externalWebsiteConversions,oneClickLeads",
  });
  if (!res.ok) return res;
  const campaigns = await readLinkedinCampaigns(call, input.externalAccountId);
  return { ok: true, rows: parseLinkedinAdsRows(res.data, input.currency, campaigns) };
}

function linkedinDateParts(isoDate: string): { year: number; month: number; day: number } {
  const [year = 1970, month = 1, day = 1] = isoDate.split("-").map(Number);
  return { year, month, day };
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
