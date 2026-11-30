import type { WebSearchHit, WebSearchProvider } from "@althius/adapter-kit";
import type { DiscoveryCriteria } from "@althius/contracts";
import { getLogger } from "@althius/logging";
import type {
  DiscoveryProvider,
  FoundCompany,
  LeftReason,
  SearchScope,
  SearchStats,
} from "./discovery-provider.js";
import { inPlace } from "./discovery-provider.js";
import type { CostReport } from "./enrichment.js";
import type { PageExtractor } from "./firecrawl-client.js";
import {
  cnpjDigitsOf,
  lookupGoogleAdvertiserById,
  mergeGoogleAdvertiser,
  searchGoogleAdsSuggestions,
} from "./google-ads-transparency.js";
import type { SignalRegistryLookup } from "./searxng-firecrawl-discovery.js";

/** CNAE of bookkeeping and accounting offices (Receita 6920-6/01). */
export const ACCOUNTING_CNAE = "6920601";
/** Accounting family used when the query is "contabilidade": 6920-6/01 and 6920-6/02. */
export const ACCOUNTING_CNAES = ["6920601", "6920602"] as const;

/** Env names checked for the official Ad Library API token. Values are never logged. */
export const META_AD_LIBRARY_TOKEN_ENV = [
  "META_AD_LIBRARY_ACCESS_TOKEN",
  "FACEBOOK_AD_LIBRARY_ACCESS_TOKEN",
  "META_AD_LIBRARY_TOKEN",
  "FACEBOOK_ADS_ARCHIVE_TOKEN",
  "META_ADS_ARCHIVE_TOKEN",
] as const;

const GRAPH_VERSION = "v21.0";
const GRAPH_FIELDS =
  "id,page_id,page_name,ad_snapshot_url,ad_creative_bodies,ad_creative_link_captions,ad_creative_link_titles,ad_delivery_start_time";
const GENERIC_LIBRARY_TITLES = new Set(
  [
    "ad library",
    "ad library - facebook",
    "biblioteca de anuncios",
    "facebook ad library",
    "meta ad library",
  ].map((name) => name.toLowerCase()),
);

/** Shown when the official token exists but Graph returns code 10 / subcode 2332002 (identity/ToS). */
export const META_AD_LIBRARY_TOS_SOURCE_FAILURE =
  "Token do Meta sem acesso à Biblioteca: conclua a verificação em facebook.com/ads/library/api";

export const META_AD_LIBRARY_TOS_CODE = 10;
export const META_AD_LIBRARY_TOS_SUBCODE = 2332002;

export class MetaAdLibraryTosError extends Error {
  readonly code = "meta_ad_library_tos";
  constructor() {
    super(META_AD_LIBRARY_TOS_SOURCE_FAILURE);
    this.name = "MetaAdLibraryTosError";
  }
}

function graphErrorOf(payload: unknown): { code?: unknown; error_subcode?: unknown } | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const record = payload as Record<string, unknown>;
  if (record.error && typeof record.error === "object") {
    return record.error as { code?: unknown; error_subcode?: unknown };
  }
  if ("code" in record) {
    return {
      code: record.code,
      error_subcode: record.error_subcode ?? record.errorSubcode,
    };
  }
  return undefined;
}

/** Whether a Graph error body is the Ad Library identity/ToS refusal (code 10, subcode 2332002). */
export function metaGraphErrorIsTos(payload: unknown): boolean {
  const error = graphErrorOf(payload);
  if (!error) return false;
  return (
    Number(error.code) === META_AD_LIBRARY_TOS_CODE &&
    Number(error.error_subcode) === META_AD_LIBRARY_TOS_SUBCODE
  );
}

export function isMetaAdLibraryTosError(value: unknown): boolean {
  if (value instanceof MetaAdLibraryTosError) return true;
  if (value instanceof Error && value.name === "MetaAdLibraryTosError") return true;
  if (value instanceof Error && value.message === META_AD_LIBRARY_TOS_SOURCE_FAILURE) return true;
  return metaGraphErrorIsTos(value);
}

export type MetaAdAdvertiser = {
  name: string;
  pageId?: string;
  pageUrl?: string;
  website?: string;
  snapshotUrl?: string;
  startedAt?: string;
  legalName?: string;
  cnpj?: string;
  city?: string;
  state?: string;
  source: "ads_archive" | "ad_library" | "search";
};

export type MetaAdLibraryDeps = {
  search?: WebSearchProvider;
  extractor?: PageExtractor;
  registry?: SignalRegistryLookup;
  /** Returns the official API token when one is configured. Must never log the value. */
  token?: () => string | undefined | Promise<string | undefined>;
  fetch?: typeof fetch;
};

/** Reads a Meta Ad Library API token from the environment, if one is set. Does not log it. */
export function metaAdLibraryTokenFromEnv(
  env: NodeJS.Dict<string> = process.env,
): string | undefined {
  for (const name of META_AD_LIBRARY_TOKEN_ENV) {
    const value = env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

/** Whether the search is for accounting firms, so the CNAE 6920-6/01 and 6920-6/02 hint applies. */
export function looksLikeAccountingQuery(criteria: DiscoveryCriteria): boolean {
  const text = [criteria.query, ...(criteria.jobRoles ?? []), ...(criteria.cnaes ?? [])]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if ((criteria.cnaes ?? []).some((cnae) => cnae.replace(/\D/g, "").startsWith("6920"))) {
    return true;
  }
  return /contabil|contador/.test(fold(text));
}

/**
 * Keywords sent to the Ad Library: the person's wording, plus the usual terms when they
 * asked for an accounting firm, without job-board language.
 */
export function adsKeywordsOf(criteria: DiscoveryCriteria): string[] {
  const raw = (criteria.query ?? "").trim();
  const roles = (criteria.jobRoles ?? []).map((role) => role.trim()).filter(Boolean);
  const core = raw.replace(/^\s*empresas?\s+de\s+/i, "").trim();
  const words: string[] = [];
  const add = (value: string | undefined) => {
    const text = value?.trim();
    if (text && !words.some((seen) => fold(seen) === fold(text))) words.push(text);
  };
  add(core);
  add(raw);
  for (const role of roles) add(role);
  if (looksLikeAccountingQuery(criteria)) {
    add("contabilidade");
    add("contador");
    add("escritório contábil");
  }
  return words.slice(0, 4);
}

/** Builds the official ads_archive URL. The token is not placed in the returned URL. */
export function adsArchiveUrl(options: {
  terms: string;
  country?: string;
  limit?: number;
}): string {
  const params = new URLSearchParams();
  params.set("search_terms", options.terms.slice(0, 100));
  params.set("ad_reached_countries", JSON.stringify([options.country ?? "BR"]));
  params.set("ad_active_status", "ACTIVE");
  params.set("ad_type", "ALL");
  params.set("search_type", "KEYWORD_UNORDERED");
  params.set("fields", GRAPH_FIELDS);
  params.set("limit", String(options.limit ?? 25));
  return `https://graph.facebook.com/${GRAPH_VERSION}/ads_archive?${params.toString()}`;
}

/** Public Ad Library search URL for a keyword in Brazil (or the given country). */
export function publicAdLibrarySearchUrl(keyword: string, country = "BR"): string {
  const params = new URLSearchParams({
    active_status: "active",
    ad_type: "all",
    country,
    media_type: "all",
    q: keyword,
    search_type: "keyword_unordered",
  });
  return `https://www.facebook.com/ads/library/?${params.toString()}`;
}

/** Advertiser rows from an ads_archive JSON body. */
export function advertisersFromAdsArchive(payload: unknown): MetaAdAdvertiser[] {
  const data = asRecord(payload)?.data;
  if (!Array.isArray(data)) return [];
  const byPage = new Map<string, MetaAdAdvertiser>();
  for (const row of data) {
    const ad = asRecord(row);
    if (!ad) continue;
    const name = str(ad.page_name);
    if (!name) continue;
    const pageId = str(ad.page_id);
    const key = pageId || fold(name);
    const website = firstWebsite(ad);
    const startedAt = str(ad.ad_delivery_start_time);
    const snapshotUrl = str(ad.ad_snapshot_url);
    const existing = byPage.get(key);
    if (existing) {
      if (!existing.website && website) existing.website = website;
      if (!existing.snapshotUrl && snapshotUrl) existing.snapshotUrl = snapshotUrl;
      continue;
    }
    byPage.set(key, {
      name,
      source: "ads_archive",
      ...(pageId ? { pageId, pageUrl: `https://www.facebook.com/${pageId}` } : {}),
      ...(website ? { website } : {}),
      ...(snapshotUrl ? { snapshotUrl } : {}),
      ...(startedAt ? { startedAt } : {}),
    });
  }
  return [...byPage.values()];
}

/**
 * Advertisers from public Ad Library search hits (indexed library pages) and
 * Firecrawl markdown of a library search page.
 */
export function advertisersFromPublicLibrary(input: {
  hits?: readonly WebSearchHit[];
  markdown?: string;
  pageUrl?: string;
}): MetaAdAdvertiser[] {
  const byKey = new Map<string, MetaAdAdvertiser>();
  const add = (row: MetaAdAdvertiser) => {
    const key = row.pageId || fold(row.name);
    if (!key || GENERIC_LIBRARY_TITLES.has(fold(row.name))) return;
    if (/^\d+\s+ads?\b/i.test(row.name) || /^ads?\s+use\s+this/i.test(row.name)) return;
    const existing = byKey.get(key);
    if (existing) {
      if (!existing.website && row.website) existing.website = row.website;
      if (!existing.pageId && row.pageId) {
        existing.pageId = row.pageId;
        existing.pageUrl = row.pageUrl ?? existing.pageUrl;
      }
      return;
    }
    byKey.set(key, row);
  };
  for (const hit of input.hits ?? []) {
    const parsed = advertiserFromLibraryHit(hit);
    if (parsed) add(parsed);
  }
  for (const row of advertisersFromLibraryMarkdown(input.markdown ?? "", input.pageUrl)) {
    add(row);
  }
  return [...byKey.values()];
}

/** One indexed library page: the advertiser is the title, and the page id is in the URL. */
export function advertiserFromLibraryHit(hit: WebSearchHit): MetaAdAdvertiser | undefined {
  const url = hit.url?.trim();
  if (!url || !isAdLibraryUrl(url)) return undefined;
  const pageId = pageIdFromLibraryUrl(url);
  const title = (hit.title ?? "").replace(/\s+/g, " ").trim();
  const fromTitle = title.replace(/\s+[-–—]\s+(Ad Library|Biblioteca de anúncios)\s*$/i, "").trim();
  const name =
    fromTitle && fold(fromTitle) !== fold(title) && !GENERIC_LIBRARY_TITLES.has(fold(fromTitle))
      ? fromTitle
      : undefined;
  if (!name) return undefined;
  return {
    name,
    source: "search",
    ...(pageId ? { pageId, pageUrl: `https://www.facebook.com/${pageId}` } : { pageUrl: url }),
    snapshotUrl: url,
  };
}

export function isAdLibraryUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      (parsed.hostname === "www.facebook.com" ||
        parsed.hostname === "facebook.com" ||
        parsed.hostname === "web.facebook.com") &&
      parsed.pathname.includes("/ads/library")
    );
  } catch {
    return false;
  }
}

export function pageIdFromLibraryUrl(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    const id = parsed.searchParams.get("view_all_page_id");
    return id && /^\d{5,}$/.test(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

function advertisersFromLibraryMarkdown(markdown: string, pageUrl?: string): MetaAdAdvertiser[] {
  if (!markdown.trim()) return [];
  const rows: MetaAdAdvertiser[] = [];
  const seen = new Set<string>();
  const patterns = [
    /\*\*([^*]{3,80})\*\*\s*(?:\n|$).{0,80}?(?:Sponsored|Patrocinado|Active|Ativo)/gi,
    /\[([^\]]{3,80})\]\((https?:\/\/(?:www\.)?facebook\.com\/[^)]+)\)/gi,
    /^#{1,3}\s+(.{3,80})$/gm,
  ];
  for (const pattern of patterns) {
    for (const match of markdown.matchAll(pattern)) {
      const name = (match[1] ?? "").replace(/\s+/g, " ").trim();
      const link = match[2];
      if (!name || GENERIC_LIBRARY_TITLES.has(fold(name))) continue;
      if (/sponsored|patrocinado|library|biblioteca|see all|ver todos/i.test(name)) continue;
      const key = fold(name);
      if (seen.has(key)) continue;
      seen.add(key);
      const pageId = link ? pageIdFromLibraryUrl(link) : undefined;
      rows.push({
        name,
        source: "ad_library",
        ...(pageId ? { pageId, pageUrl: `https://www.facebook.com/${pageId}` } : {}),
        ...(pageUrl ? { snapshotUrl: pageUrl } : {}),
      });
    }
  }
  return rows;
}

type ArchiveResponse = {
  data?: unknown[];
  error?: { message?: unknown; code?: unknown; error_subcode?: unknown };
};

export class MetaAdLibraryDiscovery implements DiscoveryProvider {
  readonly name = "Meta Ad Library";
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly deps: MetaAdLibraryDeps = {}) {
    this.fetchImpl = deps.fetch ?? fetch;
  }

  async search(
    criteria: DiscoveryCriteria,
    limit: number,
    _onCost?: CostReport,
    onStats?: (stats: SearchStats) => void,
    scope?: SearchScope,
  ): Promise<FoundCompany[]> {
    if (criteria.signal === "anuncios-google") {
      return this.searchGoogleAds(criteria, limit, onStats, scope);
    }
    if (criteria.signal === "anuncios-linkedin") {
      return this.searchLinkedInAds(criteria, limit, onStats, scope);
    }
    return this.searchMetaAds(criteria, limit, onStats, scope);
  }

  private async searchMetaAds(
    criteria: DiscoveryCriteria,
    limit: number,
    onStats?: (stats: SearchStats) => void,
    scope?: SearchScope,
  ): Promise<FoundCompany[]> {
    const keywords = adsKeywordsOf(criteria);
    const country = (criteria.country ?? "BR").toUpperCase();
    const advertisers: MetaAdAdvertiser[] = [];
    const seen = new Set<string>();
    const addAll = (rows: MetaAdAdvertiser[]) => {
      for (const row of rows) {
        const key = row.pageId || fold(row.name);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        advertisers.push(row);
      }
    };

    let usedArchive = false;
    let archiveError: "no_token" | "blocked" | "empty" | "tos_unverified" | undefined;
    const token = await this.resolveToken();
    if (token) {
      try {
        const fromApi = await this.searchAdsArchive(keywords, country, token, limit);
        addAll(fromApi);
        usedArchive = true;
        if (fromApi.length === 0) archiveError = "empty";
      } catch (error) {
        archiveError = isMetaAdLibraryTosError(error) ? "tos_unverified" : "blocked";
      }
    } else {
      archiveError = "no_token";
    }

    if (advertisers.length < limit) {
      addAll(await this.searchPublicLibrary(keywords, country, scope?.signal));
    }

    const left: Partial<Record<LeftReason, number>> = {};
    const companies: FoundCompany[] = [];
    for (const advertiser of advertisers) {
      if (companies.length >= limit) break;
      const company = await this.companyOf(advertiser, criteria);
      if (!company) {
        left.no_name = (left.no_name ?? 0) + 1;
        continue;
      }
      if (!inPlace(company, criteria)) {
        left.not_in_place = (left.not_in_place ?? 0) + 1;
        continue;
      }
      companies.push(company);
    }

    const sourceFailure = sourceFailureOf({
      found: companies.length,
      listed: advertisers.length,
      usedArchive,
      archiveError,
    });
    onStats?.(
      statsOf(companies, {
        returned: advertisers.length,
        ...(Object.keys(left).length > 0 ? { left } : {}),
        ...(sourceFailure ? { sourceFailure } : {}),
      }),
    );
    return companies;
  }

  private async searchGoogleAds(
    criteria: DiscoveryCriteria,
    limit: number,
    onStats?: (stats: SearchStats) => void,
    scope?: SearchScope,
  ): Promise<FoundCompany[]> {
    const keywords = adsKeywordsOf(criteria);
    const country = (criteria.country ?? "BR").toUpperCase();
    const suggested: MetaAdAdvertiser[] = [];
    const seenSuggested = new Set<string>();
    let rpcFailed = false;
    try {
      for (const keyword of keywords) {
        const found = await searchGoogleAdsSuggestions({
          keyword,
          country,
          fetchImpl: this.fetchImpl,
        });
        for (const row of found) {
          const key = fold(row.name);
          if (!key || seenSuggested.has(key)) continue;
          seenSuggested.add(key);
          suggested.push({
            name: row.name,
            source: "search",
            ...(row.advertiserId ? { pageId: row.advertiserId } : {}),
            ...(row.legalName ? { legalName: row.legalName } : {}),
            ...(row.website ? { website: row.website } : {}),
            ...(row.cnpj ? { cnpj: row.cnpj } : {}),
            ...(row.city ? { city: row.city } : {}),
            ...(row.state ? { state: row.state } : {}),
          });
        }
        if (suggested.length >= limit) break;
      }
      const toEnrich = suggested.filter((row) => row.pageId).slice(0, limit);
      for (const row of toEnrich) {
        const details = await lookupGoogleAdvertiserById({
          advertiserId: row.pageId!,
          fetchImpl: this.fetchImpl,
        }).catch(() => undefined);
        if (!details) continue;
        const merged = mergeGoogleAdvertiser(
          {
            name: row.name,
            ...(row.pageId ? { advertiserId: row.pageId } : {}),
            ...(row.legalName ? { legalName: row.legalName } : {}),
            ...(row.website ? { website: row.website } : {}),
            ...(row.cnpj ? { cnpj: row.cnpj } : {}),
          },
          details,
        );
        row.name = merged.name;
        if (merged.legalName) row.legalName = merged.legalName;
        if (merged.website) row.website = merged.website;
        if (merged.cnpj) row.cnpj = merged.cnpj;
        if (merged.city) row.city = merged.city;
        if (merged.state) row.state = merged.state;
      }
    } catch (error) {
      rpcFailed = error instanceof Error && /google_ads_transparency_(429|503)/.test(error.message);
      // Indexed pages are the fallback when the public RPC is blocked.
    }
    const hits: WebSearchHit[] = [];
    if (this.deps.search && suggested.length < limit) {
      for (const keyword of keywords) {
        const query = `${keyword} site:adstransparency.google.com`;
        try {
          const found = await this.searchWeb(query, scope?.signal);
          hits.push(...found);
        } catch {
          // Recorded as a source failure when nothing usable comes back.
        }
        if (hits.length >= limit * 3) break;
      }
    }
    const advertisers = [
      ...suggested,
      ...advertisersFromGoogleHits(hits).filter((row) => !seenSuggested.has(fold(row.name))),
    ];
    const companies: FoundCompany[] = [];
    const left: Partial<Record<LeftReason, number>> = {};
    for (const advertiser of advertisers) {
      if (companies.length >= limit) break;
      const company = await this.companyOf(advertiser, criteria, "anuncios-google", "google-ads");
      if (!company) {
        left.no_name = (left.no_name ?? 0) + 1;
        continue;
      }
      const hasKnownPlace = Boolean(
        company.city || company.state || company.location?.city || company.location?.state,
      );
      if (hasKnownPlace && !inPlace(company, criteria)) {
        left.not_in_place = (left.not_in_place ?? 0) + 1;
        continue;
      }
      companies.push(company);
    }
    const listed = suggested.length + hits.length;
    const sourceFailure =
      companies.length > 0 || (listed > 0 && !rpcFailed)
        ? undefined
        : "google_ads_transparency_unavailable";
    onStats?.(
      statsOf(companies, {
        returned: advertisers.length,
        ...(Object.keys(left).length > 0 ? { left } : {}),
        ...(sourceFailure ? { sourceFailure } : {}),
      }),
    );
    return companies;
  }

  private async searchLinkedInAds(
    criteria: DiscoveryCriteria,
    limit: number,
    onStats?: (stats: SearchStats) => void,
    scope?: SearchScope,
  ): Promise<FoundCompany[]> {
    const keywords = adsKeywordsOf(criteria);
    const country = (criteria.country ?? "BR").toUpperCase();
    const hits: WebSearchHit[] = [];
    if (this.deps.search) {
      const queries: string[] = [];
      for (const keyword of keywords) {
        queries.push(`${keyword} site:linkedin.com/ad-library`);
        queries.push(`"${keyword}" "Ad Library" LinkedIn ${country === "BR" ? "Brasil" : country}`);
      }
      for (const query of queries.slice(0, 6)) {
        try {
          const found = await this.searchWeb(query, scope?.signal);
          hits.push(...found);
        } catch {
          // Recorded as a source failure when nothing usable comes back.
        }
        if (hits.length >= limit * 3) break;
      }
    }
    const advertisers = advertisersFromLinkedInLibrary({ hits });
    if (this.deps.extractor && advertisers.length < limit) {
      for (const keyword of keywords.slice(0, 2)) {
        const libraryUrl = linkedInAdLibrarySearchUrl(keyword, country);
        try {
          const page = await this.deps.extractor.extract(libraryUrl, {
            signal: scope?.signal,
            mode: "firecrawl-first",
            waitFor: 5_000,
          });
          if (page?.markdown) {
            advertisers.push(
              ...advertisersFromLinkedInLibrary({ markdown: page.markdown, pageUrl: libraryUrl }),
            );
          }
        } catch (error) {
          getLogger().warn("linkedin ad library page extract failed", {
            name: error instanceof Error ? error.name : "unknown",
          });
        }
      }
    }
    const seen = new Set<string>();
    const unique = advertisers.filter((row) => {
      const key = fold(row.name);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const companies: FoundCompany[] = [];
    const left: Partial<Record<LeftReason, number>> = {};
    for (const advertiser of unique) {
      if (companies.length >= limit) break;
      const company = await this.companyOf(
        advertiser,
        criteria,
        "anuncios-linkedin",
        "linkedin-ads",
      );
      if (!company) {
        left.no_name = (left.no_name ?? 0) + 1;
        continue;
      }
      if (!inPlace(company, criteria)) {
        left.not_in_place = (left.not_in_place ?? 0) + 1;
        continue;
      }
      companies.push(company);
    }
    const sourceFailure = companies.length > 0 ? undefined : "linkedin_ads_unavailable";
    onStats?.(
      statsOf(companies, {
        returned: unique.length,
        ...(Object.keys(left).length > 0 ? { left } : {}),
        ...(sourceFailure ? { sourceFailure } : {}),
      }),
    );
    return companies;
  }

  private async resolveToken(): Promise<string | undefined> {
    if (this.deps.token) {
      const value = await this.deps.token();
      if (value?.trim()) return value.trim();
    }
    return metaAdLibraryTokenFromEnv();
  }

  private async searchWeb(query: string, signal?: AbortSignal): Promise<WebSearchHit[]> {
    if (!this.deps.search) return [];
    return this.deps.search.search(
      { query, maxResults: 10, ...(signal ? { signal } : {}) },
      {
        operationId: "discovery-ads",
        traceId: "",
        spaceId: "",
        userId: "",
        signal: signal ?? new AbortController().signal,
      },
    );
  }

  private async searchAdsArchive(
    keywords: string[],
    country: string,
    token: string,
    limit: number,
  ): Promise<MetaAdAdvertiser[]> {
    const collected: MetaAdAdvertiser[] = [];
    const seen = new Set<string>();
    for (const terms of keywords) {
      const url = adsArchiveUrl({ terms, country, limit: Math.min(25, Math.max(limit, 10)) });
      const response = await this.fetchImpl(url, {
        headers: { authorization: `Bearer ${token}`, accept: "application/json" },
        signal: AbortSignal.timeout(12_000),
      });
      const payload = (await response.json().catch(() => undefined)) as ArchiveResponse | undefined;
      if (!response.ok || payload?.error) {
        if (metaGraphErrorIsTos(payload)) {
          getLogger().warn("meta ad library api error", {
            status: response.status,
            code: META_AD_LIBRARY_TOS_CODE,
            error_subcode: META_AD_LIBRARY_TOS_SUBCODE,
          });
          throw new MetaAdLibraryTosError();
        }
        getLogger().warn("meta ad library api failed", {
          status: response.status,
          code: payload?.error?.code,
        });
        throw new Error("meta_ad_library_api");
      }
      if (!payload) {
        getLogger().warn("meta ad library api failed", { status: response.status });
        throw new Error("meta_ad_library_api");
      }
      for (const row of advertisersFromAdsArchive(payload)) {
        const key = row.pageId || fold(row.name);
        if (seen.has(key)) continue;
        seen.add(key);
        collected.push(row);
      }
      if (collected.length >= limit) break;
    }
    return collected;
  }

  private async searchPublicLibrary(
    keywords: string[],
    country: string,
    signal?: AbortSignal,
  ): Promise<MetaAdAdvertiser[]> {
    const collected: MetaAdAdvertiser[] = [];
    const hits: WebSearchHit[] = [];
    if (this.deps.search) {
      const queries = publicSearchQueries(keywords, country);
      for (const query of queries) {
        try {
          const found = await this.searchWeb(query, signal);
          hits.push(...found);
        } catch (error) {
          getLogger().warn("meta ad library search failed", {
            name: error instanceof Error ? error.name : "unknown",
          });
        }
        if (hits.length >= 30) break;
      }
    }
    collected.push(...advertisersFromPublicLibrary({ hits }));

    if (this.deps.extractor && collected.length < 8) {
      for (const keyword of keywords.slice(0, 2)) {
        const libraryUrl = publicAdLibrarySearchUrl(keyword, country);
        try {
          const page = await this.deps.extractor.extract(libraryUrl, { signal });
          if (page?.markdown) {
            collected.push(
              ...advertisersFromPublicLibrary({ markdown: page.markdown, pageUrl: libraryUrl }),
            );
          }
        } catch (error) {
          getLogger().warn("meta ad library page extract failed", {
            name: error instanceof Error ? error.name : "unknown",
          });
        }
      }
    }
    const seen = new Set<string>();
    return collected.filter((row) => {
      const key = row.pageId || fold(row.name);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  private async companyOf(
    advertiser: MetaAdAdvertiser,
    criteria: DiscoveryCriteria,
    typeId = "anuncios-meta",
    source = "meta-ads",
  ): Promise<FoundCompany | undefined> {
    const name = advertiser.name.trim();
    if (name.length < 3) return undefined;
    const domain = domainOf(advertiser.website);
    const extractedCnpj =
      advertiser.cnpj ?? cnpjDigitsOf(advertiser.legalName) ?? cnpjDigitsOf(name);
    let cnpj: string | undefined;
    let legalName: string | undefined = advertiser.legalName;
    let city: string | undefined = advertiser.city;
    let state: string | undefined = advertiser.state;
    const registry = this.deps.registry;
    const namesToMatch = [
      ...new Set(
        [advertiser.legalName, name].filter((value): value is string =>
          Boolean(value && value.trim().length >= 3),
        ),
      ),
    ];
    if (registry) {
      if (domain) {
        const rows = await registry.byDomain(domain).catch(() => []);
        const unique = uniqueRegistry(rows);
        if (unique) {
          cnpj = unique.cnpj;
          legalName = unique.legalName ?? legalName;
          city = unique.city ?? city;
          state = unique.state ?? state;
        }
      }
      if (!cnpj) {
        for (const candidate of namesToMatch) {
          const found = await registry
            .byNamePlace({
              name: candidate,
              ...(city ? { city } : {}),
              ...(state ? { state } : {}),
              ...(domain ? { domain } : {}),
            })
            .catch(() => null);
          if (found?.cnpj) {
            cnpj = found.cnpj;
            legalName = found.legalName ?? legalName;
            city = found.city ?? city;
            state = found.state ?? state;
            break;
          }
        }
      }
    }
    if (!cnpj && !registry && extractedCnpj) cnpj = extractedCnpj;
    const country = (criteria.country ?? "BR").toUpperCase();
    const libraryUrl =
      advertiser.snapshotUrl ??
      (typeId === "anuncios-google"
        ? advertiser.pageId
          ? `https://adstransparency.google.com/advertiser/${advertiser.pageId}?region=${country}`
          : `https://adstransparency.google.com/?region=${country}&q=${encodeURIComponent(name)}`
        : typeId === "anuncios-linkedin"
          ? linkedInAdLibrarySearchUrl(name, country)
          : advertiser.pageId
            ? `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${country}&view_all_page_id=${advertiser.pageId}&search_type=page`
            : publicAdLibrarySearchUrl(name, country));
    const startedAt = advertiser.startedAt;
    return {
      name: legalName || name,
      ...(domain ? { domain } : {}),
      ...(cnpj ? { cnpj } : {}),
      country: criteria.country ?? "BR",
      ...(city ? { city } : {}),
      ...(state ? { state } : {}),
      ...(city || state
        ? {
            location: {
              ...(city ? { city } : {}),
              ...(state ? { state } : {}),
              country: criteria.country ?? "BR",
            },
          }
        : {}),
      evidence: {
        typeId,
        source,
        url: libraryUrl,
        phrase:
          source === "google-ads"
            ? "Anúncio na Central de Transparência de Anúncios do Google"
            : source === "linkedin-ads"
              ? "Anúncio na Biblioteca de Anúncios do LinkedIn"
              : "Anúncio ativo na Biblioteca de Anúncios da Meta",
        ...(startedAt ? { publishedAt: startedAt } : {}),
      },
      ...(cnpj
        ? {
            profile: {
              match: { method: "registry", confidence: 90, tier: "high" as const },
            },
          }
        : {}),
    };
  }
}

function publicSearchQueries(keywords: string[], country: string): string[] {
  const queries: string[] = [];
  const add = (query: string) => {
    if (!queries.includes(query)) queries.push(query);
  };
  for (const keyword of keywords) {
    add(`${keyword} site:facebook.com/ads/library`);
    add(`"${keyword}" "Ad Library" ${country === "BR" ? "Brasil" : country}`);
    add(`site:facebook.com/ads/library view_all_page_id ${keyword}`);
  }
  return queries.slice(0, 6);
}

/** Public LinkedIn Ad Library search URL for a keyword and country. */
export function linkedInAdLibrarySearchUrl(keyword: string, country = "BR"): string {
  const params = new URLSearchParams({
    keyword,
    countries: country.toUpperCase(),
    dateOption: "last-30-days",
  });
  return `https://www.linkedin.com/ad-library/search?${params.toString()}`;
}

const GENERIC_LINKEDIN_AD_NAMES = new Set(
  [
    "ad library",
    "linkedin",
    "linkedin ad library",
    "linkedin's ad library",
    "search ad library",
    "biblioteca de anuncios",
    "biblioteca de anúncios",
    "biblioteca de anúncios do linkedin",
  ].map((name) => name.toLowerCase()),
);

function cleanLinkedInAdvertiserName(value: string): string | undefined {
  const name = value
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s+[-–—|:]\s+.*(?:ad library|biblioteca de an[uú]ncios).*$/i, "")
    .replace(/^(?:ads?(?:\s+(?:by|from))?|an[uú]ncios?(?:\s+de)?)\s+/i, "")
    .trim();
  if (!name || name.length < 3) return undefined;
  if (GENERIC_LINKEDIN_AD_NAMES.has(name.toLowerCase())) return undefined;
  if (/^linkedin(?:\s+ads?)?$/i.test(name)) return undefined;
  return name;
}

/**
 * Advertisers from indexed LinkedIn Ad Library hits and Firecrawl markdown of a library page.
 */
export function advertisersFromLinkedInLibrary(input: {
  hits?: readonly WebSearchHit[];
  markdown?: string;
  pageUrl?: string;
}): MetaAdAdvertiser[] {
  const byKey = new Map<string, MetaAdAdvertiser>();
  const add = (name: string | undefined, url?: string) => {
    const cleaned = name ? cleanLinkedInAdvertiserName(name) : undefined;
    if (!cleaned) return;
    const key = fold(cleaned);
    if (byKey.has(key)) {
      const existing = byKey.get(key)!;
      if (!existing.snapshotUrl && url) existing.snapshotUrl = url;
      return;
    }
    byKey.set(key, {
      name: cleaned,
      source: "search",
      ...(url ? { pageUrl: url, snapshotUrl: url } : {}),
    });
  };
  for (const hit of input.hits ?? []) {
    const url = hit.url ?? "";
    if (!/linkedin\.com\/ad-library/i.test(url)) continue;
    let fromQuery: string | undefined;
    try {
      fromQuery = new URL(url).searchParams.get("accountOwner") ?? undefined;
    } catch {
      fromQuery = undefined;
    }
    add(fromQuery || hit.title || "", url);
  }
  const markdown = input.markdown ?? "";
  for (const match of markdown.matchAll(
    /\[([^\]\n]{3,120})\]\((https?:\/\/[^)\s]*linkedin\.com\/ad-library[^)\s]*)\)/gi,
  )) {
    add(match[1], match[2]);
  }
  for (const match of markdown.matchAll(
    /(?:advertiser|anunciante|payer|pago por|paid for by)\s*[:-]\s*([^\n|]{3,120})/gi,
  )) {
    add(match[1], input.pageUrl);
  }
  for (const match of markdown.matchAll(
    /linkedin\.com\/ad-library\/search\?[^\s)"']*accountOwner=([^&\s)"']+)/gi,
  )) {
    try {
      add(decodeURIComponent((match[1] ?? "").replace(/\+/g, " ")), input.pageUrl);
    } catch {
      add(match[1] ?? "", input.pageUrl);
    }
  }
  return [...byKey.values()];
}

function advertisersFromGoogleHits(hits: readonly WebSearchHit[]): MetaAdAdvertiser[] {
  const rows: MetaAdAdvertiser[] = [];
  const seen = new Set<string>();
  for (const hit of hits) {
    const url = hit.url ?? "";
    if (!/adstransparency\.google\.com/i.test(url)) continue;
    const title = (hit.title ?? "").replace(/\s+/g, " ").trim();
    const name = title
      .replace(/\s+[-–—]\s+.*(?:Ads Transparency|Transparência).*$/i, "")
      .replace(/\s+[-–—]\s+Google\s*$/i, "")
      .trim();
    if (!name || name.length < 3 || seen.has(fold(name))) continue;
    seen.add(fold(name));
    rows.push({ name, source: "search", pageUrl: url, snapshotUrl: url });
  }
  return rows;
}

function sourceFailureOf(input: {
  found: number;
  listed: number;
  usedArchive: boolean;
  archiveError?: "no_token" | "blocked" | "empty" | "tos_unverified";
}): string | undefined {
  if (input.found > 0) return undefined;
  if (input.listed > 0) return undefined;
  if (input.archiveError === "tos_unverified") return META_AD_LIBRARY_TOS_SOURCE_FAILURE;
  if (input.usedArchive && input.archiveError === "empty") return "meta_ad_library_empty";
  return "meta_ad_library_blocked";
}

function statsOf(companies: FoundCompany[], extra: Partial<SearchStats> = {}): SearchStats {
  return {
    returned: extra.returned ?? companies.length,
    named: companies.length,
    inPlace: companies.length,
    ...extra,
  };
}

function uniqueRegistry(
  rows: Array<{
    cnpj: string;
    legalName?: string | null;
    city?: string | null;
    state?: string | null;
  }>,
): (typeof rows)[number] | undefined {
  const roots = new Set(rows.map((row) => row.cnpj.replace(/\D/g, "").slice(0, 8)));
  if (roots.size !== 1) return undefined;
  return rows[0];
}

function firstWebsite(ad: Record<string, unknown>): string | undefined {
  const bags = [ad.ad_creative_link_captions, ad.ad_creative_link_titles, ad.ad_creative_bodies];
  for (const bag of bags) {
    const values = Array.isArray(bag) ? bag : typeof bag === "string" ? [bag] : [];
    for (const value of values) {
      if (typeof value !== "string") continue;
      const match =
        value.match(/https?:\/\/[^\s)]+/i) ??
        value.match(/\b(?:www\.)?[a-z0-9-]+(?:\.[a-z]{2,}){1,3}(?:\/[^\s]*)?/i);
      if (match) return match[0].startsWith("http") ? match[0] : `https://${match[0]}`;
    }
  }
  return undefined;
}

function domainOf(website?: string): string | undefined {
  if (!website) return undefined;
  try {
    const host = new URL(website.startsWith("http") ? website : `https://${website}`).hostname
      .replace(/^www\./, "")
      .toLowerCase();
    if (
      !host ||
      host.endsWith("facebook.com") ||
      host.endsWith("instagram.com") ||
      host.endsWith("fb.com")
    ) {
      return undefined;
    }
    return host;
  } catch {
    return undefined;
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
