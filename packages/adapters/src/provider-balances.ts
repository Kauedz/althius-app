import { APIFY_BASE_URL } from "./apify-client.js";
import {
  META_AD_LIBRARY_TOS_SOURCE_FAILURE,
  metaGraphErrorIsTos,
} from "./meta-ad-library.js";
import { parseFirecrawlBaseUrl } from "./firecrawl-client.js";
import { SEARXNG_DEFAULT_URL } from "./searxng-web-search.js";
import { LUSHA_BASE_URL, TOMBA_BASE_URL } from "./workspace-direct-committee-connectors.js";

/** Billing pages the operator can open. Never include tokens or account ids in these URLs. */
export const PROVIDER_BILLING_URLS = {
  apify: "https://console.apify.com/billing",
  meta_ad_library: "https://www.facebook.com/ads/library/api",
  firecrawl: "https://www.firecrawl.dev/account",
  lusha: "https://dashboard.lusha.com/",
  tomba: "https://app.tomba.io/billing",
  hunter: "https://hunter.io/users/billing",
  apollo: "https://app.apollo.io/#/settings/credits/buy",
} as const;

export type ProviderBalanceId =
  | "apify"
  | "meta_ad_library"
  | "firecrawl"
  | "searxng"
  | "lusha"
  | "tomba"
  | "hunter"
  | "apollo";

export type ProviderBalanceStatus =
  | "ok"
  | "low"
  | "exhausted"
  | "not_configured"
  | "sem_acesso"
  | "expirado"
  | "invalid"
  | "healthy"
  | "unhealthy"
  | "unavailable";

export type ProviderBalance = {
  id: ProviderBalanceId;
  name: string;
  configured: boolean;
  status: ProviderBalanceStatus;
  plan?: string;
  used?: number;
  cap?: number;
  unit?: "usd" | "credits" | "requests";
  resetAt?: string;
  expiresAt?: string;
  warning: boolean;
  billingUrl?: string;
  detail?: string;
};

export type ProviderBalanceReport = {
  fetchedAt: string;
  providers: ProviderBalance[];
  /** True when any provider is low or exhausted. */
  warning: boolean;
};

export type ProviderBalanceSecrets = {
  apifyToken?: string;
  metaToken?: string;
  firecrawlBaseUrl?: string;
  searxngBaseUrl?: string;
  lushaToken?: string;
  tombaToken?: string;
  tombaSecret?: string;
  hunterToken?: string;
  apolloToken?: string;
  fetch?: typeof fetch;
  now?: Date;
};

const LOW_RATIO = 0.8;
const TIMEOUT_MS = 8_000;

function numberOf(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function isoOf(value: unknown): string | undefined {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value < 1e12 ? value * 1000 : value;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  if (typeof value === "string" && value.trim()) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  return undefined;
}

function addMonth(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  date.setUTCMonth(date.getUTCMonth() + 1);
  return date.toISOString();
}

/** Walks a JSON object for known Apify limits fields. The raw body is never returned to callers. */
export function parseApifyLimits(payload: unknown): {
  plan?: string;
  used?: number;
  cap?: number;
  resetAt?: string;
  hardLimited: boolean;
} {
  const root = recordOf(payload);
  const data = recordOf(root?.data) ?? root ?? {};
  const current = recordOf(data.current) ?? recordOf(root?.current);
  const limits = recordOf(data.limits);
  const planRecord = recordOf(data.plan) ?? recordOf(root?.plan);
  const used =
    numberOf(current?.monthlyUsageUsd) ??
    numberOf(data.monthlyUsageUsd) ??
    numberOf(current?.monthlyUsageCreditsUsd);
  const cap =
    numberOf(data.maxMonthlyUsageUsd) ??
    numberOf(limits?.maxMonthlyUsageUsd) ??
    numberOf(limits?.monthlyUsageUsd) ??
    numberOf(data.monthlyUsageCreditsUsd);
  const resetAt =
    isoOf(data.monthlyUsageCycleEndAt) ??
    isoOf(data.cycleEndAt) ??
    isoOf(data.nextResetAt) ??
    isoOf(data.limitsResetAt) ??
    addMonth(isoOf(data.monthlyUsageCycleStartDateIso) ?? isoOf(data.monthlyUsageCycleStartAt));
  const plan =
    textOf(planRecord?.name) ?? textOf(planRecord?.id) ?? textOf(data.planName) ?? textOf(data.plan);
  const serialized = JSON.stringify(payload ?? {});
  return {
    ...(plan ? { plan } : {}),
    ...(used !== undefined ? { used } : {}),
    ...(cap !== undefined ? { cap } : {}),
    ...(resetAt ? { resetAt } : {}),
    hardLimited: /MONTHLY_TOTAL_USAGE_HARD_LIMIT_EXCEEDED/i.test(serialized),
  };
}

export function parseApifyProfile(payload: unknown): { plan?: string } {
  const root = recordOf(payload);
  const data = recordOf(root?.data) ?? root ?? {};
  const planRecord = recordOf(data.plan);
  const plan = textOf(planRecord?.name) ?? textOf(planRecord?.id) ?? textOf(data.plan);
  return plan ? { plan } : {};
}

function usageStatus(used: number | undefined, cap: number | undefined, hardLimited: boolean) {
  if (
    hardLimited ||
    (typeof used === "number" && typeof cap === "number" && used >= cap && cap >= 0)
  ) {
    return "exhausted" as const;
  }
  if (typeof used === "number" && typeof cap === "number" && cap > 0 && used / cap >= LOW_RATIO) {
    return "low" as const;
  }
  return "ok" as const;
}

function redact(text: string, secrets: Array<string | undefined>): string {
  let value = text;
  for (const secret of secrets) {
    if (secret && secret.length >= 4) value = value.split(secret).join("[redacted]");
  }
  return value;
}

async function readJson(response: Response, secrets: Array<string | undefined>): Promise<unknown> {
  const text = await response.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(redact(`non-json:${response.status}`, secrets));
  }
}

async function fetchJson(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  secrets: Array<string | undefined>,
): Promise<{ ok: boolean; status: number; body: unknown }> {
  const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const body = await readJson(response, secrets).catch(() => undefined);
  return { ok: response.ok, status: response.status, body };
}

export function parseCreditUsage(payload: unknown): { used?: number; cap?: number; plan?: string } {
  const root = recordOf(payload);
  const data = recordOf(root?.data) ?? root ?? {};
  const requests = recordOf(data.requests) ?? recordOf(root?.requests);
  const searches = recordOf(requests?.searches) ?? recordOf(data.searches);
  const remaining =
    numberOf(data.remaining) ??
    numberOf(data.credits_remaining) ??
    numberOf(data.creditsRemaining) ??
    numberOf(requests?.available) ??
    numberOf(searches?.available);
  const used =
    numberOf(data.used) ??
    numberOf(data.credits_used) ??
    numberOf(data.creditsUsed) ??
    numberOf(requests?.used) ??
    numberOf(searches?.used);
  const fromSearches =
    numberOf(searches?.available) !== undefined && numberOf(searches?.used) !== undefined
      ? (numberOf(searches?.available) ?? 0) + (numberOf(searches?.used) ?? 0)
      : undefined;
  const cap =
    numberOf(data.total) ??
    numberOf(data.limit) ??
    numberOf(data.credits) ??
    numberOf(data.credits_limit) ??
    fromSearches ??
    (remaining !== undefined && used !== undefined ? remaining + used : undefined);
  const plan = textOf(data.plan_name) ?? textOf(data.plan) ?? textOf(recordOf(data.plan)?.name);
  return {
    ...(used !== undefined ? { used } : {}),
    ...(cap !== undefined ? { cap } : {}),
    ...(plan ? { plan } : {}),
  };
}

async function probeHealth(
  fetchImpl: typeof fetch,
  baseUrl: string,
  paths: readonly string[],
): Promise<boolean> {
  for (const path of paths) {
    const url = `${baseUrl.replace(/\/+$/, "")}${path}`;
    try {
      const response = await fetchImpl(url, {
        headers: { accept: "application/json, text/plain, */*" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) return true;
    } catch {
      // Try the next well-known path.
    }
  }
  return false;
}

async function apifyBalance(
  token: string | undefined,
  fetchImpl: typeof fetch,
): Promise<ProviderBalance> {
  const base: ProviderBalance = {
    id: "apify",
    name: "Apify",
    configured: Boolean(token),
    status: token ? "unavailable" : "not_configured",
    warning: false,
    billingUrl: PROVIDER_BILLING_URLS.apify,
    unit: "usd",
  };
  if (!token) {
    return { ...base, detail: "Nenhuma chave da Apify está configurada." };
  }
  try {
    const [limits, profile] = await Promise.all([
      fetchJson(
        fetchImpl,
        `${APIFY_BASE_URL}/users/me/limits`,
        { headers: { accept: "application/json", authorization: `Bearer ${token}` } },
        [token],
      ),
      fetchJson(
        fetchImpl,
        `${APIFY_BASE_URL}/users/me`,
        { headers: { accept: "application/json", authorization: `Bearer ${token}` } },
        [token],
      ).catch(() => ({ ok: false, status: 0, body: undefined })),
    ]);
    if (limits.status === 401) {
      return { ...base, status: "invalid", detail: "A chave da Apify foi recusada." };
    }
    const parsed = parseApifyLimits(limits.body);
    const plan = parseApifyProfile(profile.body).plan ?? parsed.plan;
    const status =
      limits.status === 402 ? "exhausted" : usageStatus(parsed.used, parsed.cap, parsed.hardLimited);
    const warning = status === "low" || status === "exhausted";
    return {
      ...base,
      status,
      warning,
      ...(plan ? { plan } : {}),
      ...(parsed.used !== undefined ? { used: parsed.used } : {}),
      ...(parsed.cap !== undefined ? { cap: parsed.cap } : {}),
      ...(parsed.resetAt ? { resetAt: parsed.resetAt } : {}),
      detail:
        status === "exhausted"
          ? "Saldo da Apify esgotado: recarregue o plano para rodar coletores ao vivo."
          : status === "low"
            ? "Saldo da Apify está baixo."
            : undefined,
    };
  } catch {
    return { ...base, detail: "Não foi possível ler o saldo da Apify." };
  }
}

async function metaBalance(
  token: string | undefined,
  fetchImpl: typeof fetch,
): Promise<ProviderBalance> {
  const base: ProviderBalance = {
    id: "meta_ad_library",
    name: "Meta Ad Library",
    configured: Boolean(token),
    status: token ? "unavailable" : "not_configured",
    warning: false,
    billingUrl: PROVIDER_BILLING_URLS.meta_ad_library,
  };
  if (!token) {
    return { ...base, detail: "Nenhum token da Biblioteca de Anúncios está configurado." };
  }
  try {
    const url =
      "https://graph.facebook.com/v21.0/ads_archive?search_terms=contabilidade&ad_reached_countries=%5B%27BR%27%5D&ad_active_status=ACTIVE&limit=1&fields=page_id,page_name";
    const result = await fetchJson(
      fetchImpl,
      url,
      { headers: { accept: "application/json", authorization: `Bearer ${token}` } },
      [token],
    );
    const error = recordOf(recordOf(result.body)?.error);
    const code = numberOf(error?.code);
    if (
      metaGraphErrorIsTos(result.body) ||
      (code === 10 && numberOf(error?.error_subcode) === 2332002)
    ) {
      return {
        ...base,
        status: "sem_acesso",
        warning: true,
        detail: META_AD_LIBRARY_TOS_SOURCE_FAILURE,
      };
    }
    if (code === 190 || code === 102) {
      return { ...base, status: "expirado", warning: true, detail: "Token da Meta expirado." };
    }
    if (result.ok && !error) {
      return { ...base, status: "ok", warning: false, detail: "valid" };
    }
    if (result.status === 401 || code === 190) {
      return { ...base, status: "invalid", warning: true, detail: "Token da Meta recusado." };
    }
    return { ...base, detail: "Não foi possível verificar o token da Meta." };
  } catch {
    return { ...base, detail: "Não foi possível verificar o token da Meta." };
  }
}

async function selfHostedHealth(
  id: "firecrawl" | "searxng",
  name: string,
  baseUrl: string | undefined,
  paths: readonly string[],
  fetchImpl: typeof fetch,
  billingUrl?: string,
): Promise<ProviderBalance> {
  const configured = Boolean(baseUrl);
  if (!baseUrl) {
    return {
      id,
      name,
      configured: false,
      status: "not_configured",
      warning: false,
      ...(billingUrl ? { billingUrl } : {}),
    };
  }
  const healthy = await probeHealth(fetchImpl, baseUrl, paths);
  return {
    id,
    name,
    configured,
    status: healthy ? "healthy" : "unhealthy",
    warning: !healthy,
    ...(billingUrl ? { billingUrl } : {}),
    detail: healthy ? "Serviço no ar." : "Serviço sem resposta.",
  };
}

async function enrichmentUsage(input: {
  id: "lusha" | "tomba" | "hunter" | "apollo";
  name: string;
  token?: string;
  billingUrl: string;
  request: (token: string) => Promise<{ ok: boolean; status: number; body: unknown }>;
}): Promise<ProviderBalance> {
  const base: ProviderBalance = {
    id: input.id,
    name: input.name,
    configured: Boolean(input.token),
    status: input.token ? "unavailable" : "not_configured",
    warning: false,
    billingUrl: input.billingUrl,
    unit: "credits",
  };
  if (!input.token) return base;
  try {
    const result = await input.request(input.token);
    if (result.status === 401 || result.status === 403) {
      return { ...base, status: "invalid", warning: true, detail: "Chave recusada." };
    }
    const usage = parseCreditUsage(result.body);
    if (usage.used === undefined && usage.cap === undefined) {
      return {
        ...base,
        status: result.ok ? "ok" : "unavailable",
        warning: !result.ok,
        ...(usage.plan ? { plan: usage.plan } : {}),
        detail: result.ok
          ? "Chave aceita; o provedor não informou créditos."
          : "Não foi possível ler os créditos.",
      };
    }
    const status = usageStatus(usage.used, usage.cap, false);
    return {
      ...base,
      status,
      warning: status === "low" || status === "exhausted",
      ...(usage.plan ? { plan: usage.plan } : {}),
      ...(usage.used !== undefined ? { used: usage.used } : {}),
      ...(usage.cap !== undefined ? { cap: usage.cap } : {}),
    };
  } catch {
    return { ...base, detail: "Não foi possível ler os créditos." };
  }
}

/**
 * Live balance and health for the operator console. Tokens are accepted only as input
 * and are never copied onto the returned report, log lines, or billing URLs.
 */
export async function collectProviderBalances(
  secrets: ProviderBalanceSecrets = {},
): Promise<ProviderBalanceReport> {
  const fetchImpl = secrets.fetch ?? fetch;
  const firecrawlBase =
    parseFirecrawlBaseUrl(secrets.firecrawlBaseUrl) ??
    parseFirecrawlBaseUrl("http://firecrawl:3002") ??
    "http://firecrawl:3002";
  const searxngBase = secrets.searxngBaseUrl?.trim() || SEARXNG_DEFAULT_URL;
  const providers = await Promise.all([
    apifyBalance(secrets.apifyToken?.trim() || undefined, fetchImpl),
    metaBalance(secrets.metaToken?.trim() || undefined, fetchImpl),
    selfHostedHealth(
      "firecrawl",
      "Firecrawl",
      firecrawlBase,
      ["/", "/health", "/v1/health"],
      fetchImpl,
      PROVIDER_BILLING_URLS.firecrawl,
    ),
    selfHostedHealth("searxng", "SearXNG", searxngBase, ["/", "/healthz", "/health"], fetchImpl),
    enrichmentUsage({
      id: "lusha",
      name: "Lusha",
      token: secrets.lushaToken?.trim() || undefined,
      billingUrl: PROVIDER_BILLING_URLS.lusha,
      request: (token) =>
        fetchJson(
          fetchImpl,
          `${LUSHA_BASE_URL}/account/usage`,
          { headers: { accept: "application/json", api_key: token } },
          [token],
        ),
    }),
    enrichmentUsage({
      id: "tomba",
      name: "Tomba",
      token: secrets.tombaToken?.trim() || undefined,
      billingUrl: PROVIDER_BILLING_URLS.tomba,
      request: (token) =>
        fetchJson(
          fetchImpl,
          `${TOMBA_BASE_URL}/v1/me`,
          {
            headers: {
              accept: "application/json",
              "X-Tomba-Key": token,
              ...(secrets.tombaSecret?.trim()
                ? { "X-Tomba-Secret": secrets.tombaSecret.trim() }
                : {}),
            },
          },
          [token, secrets.tombaSecret],
        ),
    }),
    enrichmentUsage({
      id: "hunter",
      name: "Hunter",
      token: secrets.hunterToken?.trim() || undefined,
      billingUrl: PROVIDER_BILLING_URLS.hunter,
      request: (token) =>
        fetchJson(
          fetchImpl,
          "https://api.hunter.io/v2/account",
          { headers: { accept: "application/json", "X-API-KEY": token } },
          [token],
        ),
    }),
    enrichmentUsage({
      id: "apollo",
      name: "Apollo",
      token: secrets.apolloToken?.trim() || undefined,
      billingUrl: PROVIDER_BILLING_URLS.apollo,
      request: (token) =>
        fetchJson(
          fetchImpl,
          "https://api.apollo.io/api/v1/usage_stats",
          {
            headers: {
              accept: "application/json",
              "X-Api-Key": token,
              "Content-Type": "application/json",
            },
          },
          [token],
        ),
    }),
  ]);
  return {
    fetchedAt: (secrets.now ?? new Date()).toISOString(),
    providers,
    warning: providers.some((row) => row.warning),
  };
}
