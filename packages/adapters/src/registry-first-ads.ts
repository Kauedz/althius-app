import { createHash } from "node:crypto";
import type { DiscoveryCriteria } from "@althius/contracts";
import { normalizeDomain, segmentCnaes } from "@althius/contracts";
import { findCachedScrapeRun, loadMetaAdSegmentIndex, loadReceitaPoolCache, receitaPoolCacheKey, saveReceitaPoolCache, saveScrapeRunCache, type PrismaClient } from "@althius/db";
import { getLogger } from "@althius/logging";
import {
  APIFY_BASE_URL,
  APIFY_DEFAULT_TIMEOUT_SECONDS,
  runApifyActor,
  runApifyActorCollect,
} from "./apify-client.js";
import { parseApifyLimits } from "./provider-balances.js";
import { lookupReceitaByDistinctiveToken, type RegistryBaseDiscovery } from "./cnpj-base.js";
import type {
  DiscoveryProvider,
  FoundCompany,
  SearchScope,
  SearchStats,
} from "./discovery-provider.js";
import { EnrichmentCallError } from "./enrichment.js";
import { ACCOUNTING_CNAES, looksLikeAccountingQuery, publicAdLibrarySearchUrl } from "./meta-ad-library.js";
import {
  ADS_ACTOR,
  companyOfMetaAd,
  curiousCoderAdsInput,
  curiousCoderSegmentAdsInput,
  NOT_OWN_SITE,
} from "./platform-ads-discovery.js";

/** Soft cap for the Apify part of a registry-first Meta search (macro pull + small by-name check). */
export const REGISTRY_FIRST_ADS_MAX_USD = 0.95;
/** Ads requested per segment keyword. */
export const SEGMENT_ADS_PER_TERM = 250;
const STATE_POOL_CAP = 2500;
const NATIONAL_POOL_CAP = 1500;
const APIFY_NAME_BATCH = 6;
const APIFY_ADS_PER_NAME = 4;
const APIFY_MAX_BATCHES = 2;
const NAME_CHECK_CAP = 8;
const UNMATCHED_REVIEW_CAP = 40;
const MACRO_MAX_USD = 0.8;
/** Live search-time top-up when the nightly index is already warm. */
const SEARCH_LIVE_TOPUP_USD = 0.1;
const APIFY_REMAINING_FLOOR_USD = 2.5;
const REVERSE_LOOKUP_CAP = 8;

async function liveTopupBudget(
  requested: number,
  token: string | undefined,
  fetchImpl: typeof fetch,
): Promise<number> {
  if (!token) return requested;
  try {
    const res = await fetchImpl(`${APIFY_BASE_URL}/users/me/limits`, {
      headers: { accept: "application/json", authorization: `Bearer ${token}` },
    });
    if (!res.ok) return 0;
    const parsed = parseApifyLimits(await res.json().catch(() => null));
    if (typeof parsed.used !== "number" || typeof parsed.cap !== "number") return 0;
    const remaining = Math.max(0, parsed.cap - parsed.used);
    return Math.max(0, Math.min(requested, remaining - APIFY_REMAINING_FLOOR_USD));
  } catch {
    return 0;
  }
}
const SEGMENT_CACHE_TTL_HOURS = 24;
const SEGMENT_CACHE_SIGNAL = "anuncios-meta-segment";
const MEMORY_TTL_MS = SEGMENT_CACHE_TTL_HOURS * 60 * 60 * 1000;
const GENERIC_NAME_PARTS =
  /contabilidade|contabil|contador|consultoria|assessoria|auditoria|servicos|serviços|escritorio|escritório|online|digital|grupo|empresa|associados|associado|ltda|eireli|s\/s|ssa|me\b|epp\b|&|e\b/gi;

/** CNAE-derived Ad Library keywords for accounting searches. */
export const ACCOUNTING_SEGMENT_KEYWORDS = [
  "contabilidade online",
  "contabilidade",
  "escritório contábil",
  "contador",
  "abrir empresa",
  "abrir CNPJ",
] as const;

const memorySegmentCache = new Map<string, { items: SegmentAdvertiser[]; expiresAt: number }>();

export function foldName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^a-z0-9]+/g, "");
}

/** CNAEs used to start an ads search from the Receita base, including the accounting family. */
export function cadastralCnaesForAds(criteria: DiscoveryCriteria): string[] {
  if (criteria.cnaes && criteria.cnaes.length > 0) {
    return criteria.cnaes.map((code) => code.replace(/\D/g, "")).filter(Boolean);
  }
  const fromSegment = [...segmentCnaes(criteria.segment)];
  if (fromSegment.length > 0) return fromSegment;
  if (looksLikeAccountingQuery(criteria)) return [...ACCOUNTING_CNAES];
  return [];
}

export function hasCadastralAdsCut(criteria: DiscoveryCriteria): boolean {
  if (criteria.signal && criteria.signal !== "anuncios-meta") return false;
  return Boolean(
    cadastralCnaesForAds(criteria).length > 0 &&
      (criteria.cnaes?.length ||
        criteria.segment ||
        criteria.openedFrom ||
        criteria.openedTo ||
        criteria.mei !== undefined ||
        criteria.simples !== undefined ||
        (criteria.sizes && criteria.sizes.length > 0) ||
        criteria.branch ||
        criteria.capitalMin !== undefined ||
        criteria.capitalMax !== undefined ||
        looksLikeAccountingQuery(criteria)),
  );
}

/** Segment keywords pulled from the Meta Ad Library for this search. */
export function segmentKeywordsForAds(criteria: DiscoveryCriteria): string[] {
  if (looksLikeAccountingQuery(criteria)) return [...ACCOUNTING_SEGMENT_KEYWORDS];
  const words: string[] = [];
  const add = (value: string | undefined) => {
    const text = value?.trim();
    if (text && !words.some((seen) => foldName(seen) === foldName(text))) words.push(text);
  };
  add((criteria.query ?? "").replace(/^\s*empresas?\s+de\s+/i, "").trim());
  add(criteria.query);
  for (const role of criteria.jobRoles ?? []) add(role);
  return words.slice(0, 6);
}

/** Brand tokens of a page or company name, after stripping generic accounting words and accents. */
export function brandTokens(value: string): string[] {
  const stripped = value
    .replace(GENERIC_NAME_PARTS, " ")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim();
  const tokens = stripped
    .split(/\s+/)
    .map((token) => foldName(token))
    .filter((token) => token.length >= 4);
  return [...new Set(tokens)];
}

/** The registrable label of a domain (contabilissimo.com.br and contabilissimo.com share "contabilissimo"). */
export function registrableLabel(domain: string): string | undefined {
  const host = normalizeJoinDomain(domain) ?? domain.toLowerCase().replace(/^www\./, "");
  if (!host) return undefined;
  const label = host.replace(/\.(com\.br|net\.br|org\.br|adv\.br|com|net|org|br)$/i, "");
  if (!label || label.includes(".") || label.length < 5) return undefined;
  return foldName(label);
}

/** Exact host, or the same registrable label (so a Receita e-mail domain .com joins an ad link .com.br). */
export function domainsRelated(left: string, right: string): boolean {
  const a = normalizeJoinDomain(left);
  const b = normalizeJoinDomain(right);
  if (!a || !b) return false;
  if (a === b) return true;
  const la = registrableLabel(a);
  const lb = registrableLabel(b);
  return Boolean(la && lb && la === lb);
}

export function advertiserMatchesCompany(advertiserName: string, companyNames: readonly string[]): boolean {
  const ad = foldName(advertiserName);
  if (ad.length < 4) return false;
  const adTokens = brandTokens(advertiserName);
  for (const raw of companyNames) {
    const name = foldName(raw);
    if (!name || name.length < 4) continue;
    if (ad === name) return true;
    // Brand tokens must match as whole tokens. Substring of the folded full name is too loose
    // (Alldax would join Dax Contabilidade because "daxcontabilidade" sits inside "alldaxcontabilidade").
    const nameTokens = brandTokens(raw);
    if (adTokens.some((token) => nameTokens.includes(token))) return true;
  }
  return false;
}

export function namesOf(company: FoundCompany): string[] {
  return [
    ...new Set(
      [company.tradeName, company.legalName, company.name].filter((value): value is string => Boolean(value)),
    ),
  ];
}

/** Distinctive brand token left after stripping generic accounting wording, used to prioritize Ad Library checks. */
export function distinctiveAdsToken(company: FoundCompany): string | undefined {
  for (const raw of namesOf(company)) {
    const stripped = raw
      .replace(GENERIC_NAME_PARTS, " ")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/[^a-zA-Z0-9]+/g, " ")
      .trim();
    const tokens = stripped
      .split(/\s+/)
      .map((token) => foldName(token))
      .filter((token) => token.length >= 5);
    const best = tokens.sort((a, b) => b.length - a.length)[0];
    if (best) return best;
  }
  const domain = company.domain?.replace(/\.(com|com\.br|org|net|br)$/i, "").split(".")[0];
  if (domain && foldName(domain).length >= 5) return foldName(domain);
  return undefined;
}

export function adsCheckPriority(company: FoundCompany): number {
  let score = 0;
  if (company.domain) score += 50;
  const token = distinctiveAdsToken(company);
  if (token) score += 20 + Math.min(token.length, 12);
  return score;
}

export type SegmentAdvertiser = {
  pageId?: string;
  name: string;
  pageUrl?: string;
  domains: string[];
  adLibraryUrl?: string;
  phrase?: string;
};

export type SegmentAdsCache = {
  get(hash: string): Promise<SegmentAdvertiser[] | null>;
  set(hash: string, items: SegmentAdvertiser[], costMicros: number): Promise<void>;
};

export type SegmentAdsPull = (input: {
  keywords: string[];
  perTerm: number;
  country: string;
  deadlineMs: number;
  maxChargeUsd: number;
  token?: string;
}) => Promise<{ advertisers: SegmentAdvertiser[]; costUsd: number; complete: boolean }>;

type Row = Record<string, unknown>;
const record = (value: unknown): Row | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : undefined;
const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;
const first = (...values: unknown[]) => values.map(text).find((value) => value !== undefined);

/** Strips trackers and platform hosts so two spellings of the same site join as one key. */
export function normalizeJoinDomain(value: string): string | undefined {
  const raw = value.trim();
  if (!raw) return undefined;
  const domain = (normalizeDomain(raw) ?? raw.replace(/^https?:\/\//i, "").replace(/^www\./i, "").split("/")[0] ?? "")
    .toLowerCase()
    .replace(/\.$/, "");
  if (!domain || !domain.includes(".") || NOT_OWN_SITE.test(domain)) return undefined;
  return domain;
}

function collectDomainCandidates(row: Row): string[] {
  const out: string[] = [];
  const push = (value: unknown) => {
    if (typeof value === "string" && value.trim()) out.push(value.trim());
    else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === "string" && item.trim()) out.push(item.trim());
        else {
          const rec = record(item);
          if (rec) {
            for (const key of ["link_url", "linkUrl", "url", "website", "caption", "cta_url"]) {
              if (typeof rec[key] === "string" && rec[key]) out.push(String(rec[key]));
            }
          }
        }
      }
    }
  };
  const snapshot = record(row.snapshot);
  push(row.link_url);
  push(row.linkUrl);
  push(row.website);
  push(row.caption);
  push(row.cta_link);
  if (snapshot) {
    push(snapshot.link_url);
    push(snapshot.linkUrl);
    push(snapshot.caption);
    push(snapshot.cta_link);
    push(snapshot.cards);
    push(snapshot.images);
    push(snapshot.videos);
    push(snapshot.extra_links);
  }
  return out;
}

function pageIdOf(row: Row, snapshot?: Row): string | undefined {
  return first(
    snapshot?.page_id,
    snapshot?.pageId,
    snapshot?.pageID,
    row.page_id,
    row.pageId,
    row.pageID,
  );
}

/** Maps a Meta ad row into a deduped advertiser (page, site domains, Ad Library URL). */
export function advertiserOfMetaAd(row: unknown): SegmentAdvertiser | null {
  const item = record(row);
  if (!item) return null;
  const snapshot = record(item.snapshot);
  const name = first(snapshot?.page_name, snapshot?.pageName, item.page_name, item.pageName);
  if (!name) return null;
  const pageId = pageIdOf(item, snapshot);
  const archiveId = first(item.ad_archive_id, item.adArchiveID, item.adArchiveId, item.ad_archive_id);
  const pageUrl = first(
    snapshot?.page_profile_uri,
    snapshot?.page_profile_uri_v2,
    snapshot?.pageUrl,
    item.page_url,
    item.pageUrl,
    pageId ? `https://www.facebook.com/${pageId}` : undefined,
  );
  const domains = [
    ...new Set(collectDomainCandidates(item).map(normalizeJoinDomain).filter((value): value is string => Boolean(value))),
  ];
  const card = record(Array.isArray(snapshot?.cards) ? snapshot.cards[0] : undefined);
  const phrase = first(snapshot?.title, card?.title);
  return {
    name,
    ...(pageId ? { pageId } : {}),
    ...(pageUrl ? { pageUrl } : {}),
    domains,
    ...(archiveId ? { adLibraryUrl: `https://www.facebook.com/ads/library/?id=${archiveId}` } : {}),
    ...(phrase ? { phrase } : {}),
  };
}

/** Merges ads of the same Facebook page, keeping every landing domain and one Ad Library URL. */
export function dedupeAdvertisersByPage(items: readonly SegmentAdvertiser[]): SegmentAdvertiser[] {
  const byKey = new Map<string, SegmentAdvertiser>();
  for (const item of items) {
    const key = item.pageId ? `id:${item.pageId}` : `name:${foldName(item.name)}`;
    const kept = byKey.get(key);
    if (!kept) {
      byKey.set(key, { ...item, domains: [...item.domains] });
      continue;
    }
    const domains = [...new Set([...kept.domains, ...item.domains])];
    byKey.set(key, {
      ...kept,
      domains,
      pageUrl: kept.pageUrl ?? item.pageUrl,
      adLibraryUrl: kept.adLibraryUrl ?? item.adLibraryUrl,
      phrase: kept.phrase ?? item.phrase,
    });
  }
  return [...byKey.values()];
}

export function segmentAdsQueryHash(input: {
  country: string;
  keywords: readonly string[];
  perTerm: number;
}): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        v: 2,
        country: input.country.toUpperCase(),
        keywords: [...input.keywords],
        perTerm: input.perTerm,
        actor: ADS_ACTOR,
        status: "active",
      }),
    )
    .digest("hex")
    .slice(0, 32);
}

export function clearMemorySegmentAdsCache(): void {
  memorySegmentCache.clear();
}

export function withMemorySegmentAdsCache(inner?: SegmentAdsCache): SegmentAdsCache {
  return {
    async get(hash) {
      const hit = memorySegmentCache.get(hash);
      if (hit && hit.expiresAt > Date.now()) return hit.items;
      const fromInner = (await inner?.get(hash).catch(() => null)) ?? null;
      if (fromInner) {
        memorySegmentCache.set(hash, { items: fromInner, expiresAt: Date.now() + MEMORY_TTL_MS });
        return fromInner;
      }
      return null;
    },
    async set(hash, items, costMicros) {
      memorySegmentCache.set(hash, { items, expiresAt: Date.now() + MEMORY_TTL_MS });
      await inner?.set(hash, items, costMicros).catch(() => undefined);
    },
  };
}

/** 24h DiscoveryScrapeRun cache for a CNAE-segment Ad Library pull. */
export function createPrismaSegmentAdsCache(
  prisma: Pick<PrismaClient, "discoveryScrapeRun"> | { discoveryScrapeRun?: PrismaClient["discoveryScrapeRun"] },
): SegmentAdsCache {
  return {
    async get(hash) {
      if (!prisma.discoveryScrapeRun) return null;
      const row = await findCachedScrapeRun(
        { discoveryScrapeRun: prisma.discoveryScrapeRun },
        SEGMENT_CACHE_SIGNAL,
        hash,
      ).catch(() => null);
      if (!row || !Array.isArray(row.itemsJson)) return null;
      return row.itemsJson as unknown as SegmentAdvertiser[];
    },
    async set(hash, items, costMicros) {
      if (!prisma.discoveryScrapeRun || items.length === 0) return;
      await saveScrapeRunCache(
        { discoveryScrapeRun: prisma.discoveryScrapeRun },
        {
          signal: SEGMENT_CACHE_SIGNAL,
          actorId: ADS_ACTOR,
          queryHash: hash,
          queryText: "segment-meta-ads",
          itemsJson: items as never,
          itemCount: items.length,
          costMicros,
          ttlHours: SEGMENT_CACHE_TTL_HOURS,
        },
      );
    },
  };
}

function queriesOf(company: FoundCompany, country: string): { label: string; url: string }[] {
  const seen = new Set<string>();
  const out: { label: string; url: string }[] = [];
  const add = (label: string | undefined) => {
    const value = label?.trim();
    if (!value || value.length < 3) return;
    const key = foldName(value);
    if (key.length < 4 || seen.has(key)) return;
    seen.add(key);
    out.push({ label: value, url: publicAdLibrarySearchUrl(value, country) });
  };
  add(company.tradeName);
  add(company.legalName);
  add(company.name);
  if (company.domain) add(company.domain);
  return out;
}

function withAdEvidence(company: FoundCompany, url: string, phrase?: string): FoundCompany {
  return {
    ...company,
    evidence: {
      typeId: company.evidence?.typeId ?? "anuncios-meta",
      source: "anuncios",
      url,
      phrase: (phrase ?? "Anúncio ativo na Biblioteca de Anúncios da Meta").slice(0, 300),
      ...(company.evidence?.publishedAt ? { publishedAt: company.evidence.publishedAt } : {}),
    },
  };
}

function libraryUrlOf(advertiser: SegmentAdvertiser, country: string): string {
  return advertiser.adLibraryUrl ?? publicAdLibrarySearchUrl(advertiser.name, country);
}

function companyOfUnmatchedAdvertiser(advertiser: SegmentAdvertiser, country: string): FoundCompany {
  return {
    name: advertiser.name,
    ...(advertiser.domains[0] ? { domain: advertiser.domains[0] } : {}),
    country,
    evidence: {
      typeId: "anuncios-meta",
      source: "anuncios",
      url: libraryUrlOf(advertiser, country),
      phrase: (advertiser.phrase ?? "Anúncio ativo na Biblioteca de Anúncios da Meta").slice(0, 300),
    },
  };
}

function namesAndDomains(company: FoundCompany): string[] {
  return namesOf(company).concat(company.domain ? [company.domain] : []);
}

function domainIndexOf(pool: readonly FoundCompany[]): {
  exact: Map<string, FoundCompany[]>;
  labels: Map<string, FoundCompany[]>;
} {
  const exact = new Map<string, FoundCompany[]>();
  const labels = new Map<string, FoundCompany[]>();
  const add = (map: Map<string, FoundCompany[]>, key: string, company: FoundCompany) => {
    const list = map.get(key) ?? [];
    list.push(company);
    map.set(key, list);
  };
  for (const company of pool) {
    const domain = company.domain ? normalizeJoinDomain(company.domain) : undefined;
    if (!domain) continue;
    add(exact, domain, company);
    const label = registrableLabel(domain);
    if (label) add(labels, label, company);
  }
  return { exact, labels };
}

function advertiserDomains(advertiser: SegmentAdvertiser): string[] {
  const out: string[] = [];
  for (const raw of [...advertiser.domains, advertiser.pageUrl ?? ""]) {
    const domain = normalizeJoinDomain(raw);
    if (domain && !out.includes(domain)) out.push(domain);
  }
  return out;
}

/**
 * Joins one advertiser to the Receita pool: normalized domain first, then razão/fantasia fuzzy match.
 */
export function joinAdvertiserToPool(
  advertiser: SegmentAdvertiser,
  pool: readonly FoundCompany[],
  domainIndex: { exact: Map<string, FoundCompany[]>; labels: Map<string, FoundCompany[]> } | Map<string, FoundCompany[]>,
  claimed: Set<string>,
  country: string,
): FoundCompany | undefined {
  const index = "exact" in domainIndex
    ? domainIndex
    : { exact: domainIndex as Map<string, FoundCompany[]>, labels: new Map<string, FoundCompany[]>() };
  const claimKey = (company: FoundCompany) => company.cnpj ?? `name:${foldName(company.name)}`;
  const pick = (firms: FoundCompany[]) => firms.find((item) => !claimed.has(claimKey(item)));
  for (const domain of advertiserDomains(advertiser)) {
    const firm = pick(index.exact.get(domain) ?? []);
    if (firm) return withAdEvidence(firm, libraryUrlOf(advertiser, country), advertiser.phrase);
    const label = registrableLabel(domain);
    // A shared registrable label is enough only when it points to a single unclaimed firm.
    const labelled = label ? (index.labels.get(label) ?? []).filter((item) => !claimed.has(claimKey(item))) : [];
    if (labelled.length === 1) {
      return withAdEvidence(labelled[0]!, libraryUrlOf(advertiser, country), advertiser.phrase);
    }
  }
  for (const firm of pool) {
    if (claimed.has(claimKey(firm))) continue;
    if (advertiserMatchesCompany(advertiser.name, namesAndDomains(firm))) {
      return withAdEvidence(firm, libraryUrlOf(advertiser, country), advertiser.phrase);
    }
  }
  return undefined;
}

type RegistryScope = SearchScope & { hasEmailDomain?: boolean };

async function defaultPullSegmentAds(input: {
  keywords: string[];
  perTerm: number;
  country: string;
  deadlineMs: number;
  maxChargeUsd: number;
  token?: string;
  fetchImpl: typeof fetch;
}): Promise<{ advertisers: SegmentAdvertiser[]; costUsd: number; complete: boolean }> {
  if (!input.token || input.keywords.length === 0 || input.maxChargeUsd <= 0) {
    return { advertisers: [], costUsd: 0, complete: false };
  }
  const collected = await runApifyActorCollect({
    token: input.token,
    actorId: ADS_ACTOR,
    input: curiousCoderSegmentAdsInput(input.keywords, input.perTerm, input.country),
    timeoutSeconds: Math.min(90, Math.max(APIFY_DEFAULT_TIMEOUT_SECONDS, Math.ceil(input.deadlineMs / 1000) + 10)),
    deadlineMs: input.deadlineMs,
    maxChargeUsd: input.maxChargeUsd,
    fetcher: input.fetchImpl,
  });
  const advertisers = dedupeAdvertisersByPage(
    collected.rows.map(advertiserOfMetaAd).filter((row): row is SegmentAdvertiser => Boolean(row)),
  );
  const estimate = 0.0008 * Math.max(collected.rows.length, advertisers.length);
  return { advertisers, costUsd: estimate, complete: !collected.partial };
}

/** Interprets SearchScope.deadlineMs, which is a remaining duration, not a clock time. */
export function searchDeadlineAt(scope?: Pick<SearchScope, "deadlineMs">, now = Date.now()): number {
  const raw = scope?.deadlineMs;
  if (raw == null) return now + 50_000;
  // Values below 1e12 ms (2001-09) are a remaining duration; later values are already a clock deadline.
  return raw > 1_000_000_000_000 ? raw : now + raw;
}


export type SegmentIndexStore = {
  load(
    segment: string,
    country: string,
  ): Promise<{ advertisers: SegmentAdvertiser[]; fresh: boolean } | null>;
};

/** Maps the persisted Meta Ad Library index into the join shape used at search time. */
export function createPrismaSegmentIndex(
  prisma: Pick<PrismaClient, "metaAdLibraryAdvertiser" | "metaAdLibraryIndexRun"> | { metaAdLibraryAdvertiser?: PrismaClient["metaAdLibraryAdvertiser"]; metaAdLibraryIndexRun?: PrismaClient["metaAdLibraryIndexRun"] },
): SegmentIndexStore {
  return {
    async load(segment, country) {
      if (!prisma.metaAdLibraryAdvertiser || !prisma.metaAdLibraryIndexRun) return null;
      const loaded = await loadMetaAdSegmentIndex(
        { metaAdLibraryAdvertiser: prisma.metaAdLibraryAdvertiser, metaAdLibraryIndexRun: prisma.metaAdLibraryIndexRun },
        segment,
        country,
      );
      return {
        fresh: loaded.fresh,
        advertisers: loaded.advertisers.map((item) => ({
          name: item.pageName,
          ...(item.pageId ? { pageId: item.pageId } : {}),
          ...(item.pageUrl ? { pageUrl: item.pageUrl } : {}),
          domains: item.domains,
          ...(item.adLibraryUrl ? { adLibraryUrl: item.adLibraryUrl } : {}),
        })),
      };
    },
  };
}

export function createRegistryFirstAdsDiscovery(deps: {
  registryBase: Pick<RegistryBaseDiscovery, "covers" | "search">;
  keywordAds: DiscoveryProvider;
  token?: () => Promise<string | undefined>;
  fetchImpl?: typeof fetch;
  cache?: SegmentAdsCache;
  index?: SegmentIndexStore;
  poolCache?: {
    load<T>(key: string): Promise<T[] | null>;
    save<T>(key: string, items: T[], meta?: { segment?: string; state?: string }): Promise<void>;
  };
  lookupByName?: (input: {
    token: string;
    cnaes: string[];
    state?: string;
    limit?: number;
  }) => Promise<FoundCompany[]>;
  pullSegmentAds?: SegmentAdsPull;
}): DiscoveryProvider {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const cache = withMemorySegmentAdsCache(deps.cache);
  return {
    name: "registry-first-ads",
    async search(criteria, limit, onCost, onStats, scope) {
      if (criteria.signal === "anuncios-google" || criteria.signal === "anuncios-linkedin") {
        return deps.keywordAds.search(criteria, limit, onCost, onStats, scope);
      }
      const cnaes = cadastralCnaesForAds(criteria);
      const invert = hasCadastralAdsCut(criteria) && cnaes.length > 0;
      if (!invert || !(await deps.registryBase.covers({ ...criteria, signal: undefined, cnaes }))) {
        return deps.keywordAds.search(criteria, limit, onCost, onStats, scope);
      }

      const deadline = searchDeadlineAt(scope);
      const remainingMs = () => deadline - Date.now();
      const poolSize = criteria.state ? STATE_POOL_CAP : NATIONAL_POOL_CAP;
      const registryCriteria: DiscoveryCriteria = {
        ...criteria,
        signal: undefined,
        cnaes,
      };
      let registryStats: SearchStats | undefined;
      const poolKey = receitaPoolCacheKey({
        cnaes,
        state: criteria.state,
        country: criteria.country,
        mei: criteria.mei,
        openedFrom: criteria.openedFrom,
        openedTo: criteria.openedTo,
        branch: criteria.branch,
        limit: poolSize,
      });
      const poolStarted = Date.now();
      let pool: FoundCompany[] = (deps.poolCache ? await deps.poolCache.load<FoundCompany>(poolKey) : null) ?? [];
      let fromPoolCache = pool.length > 0;
      if (pool.length === 0) {
        pool = await deps.registryBase.search(
          registryCriteria,
          poolSize,
          onCost,
          (stats) => {
            registryStats = stats;
          },
          scope,
        );
        if (deps.poolCache && pool.length > 0) {
          await deps.poolCache.save(poolKey, pool, { segment: "contabilidade", state: criteria.state });
        }
      } else {
        registryStats = { returned: pool.length, named: pool.length, inPlace: pool.length };
      }
      const poolMs = Date.now() - poolStarted;

      if (pool.length === 0) {
        getLogger().info("registry-first ads empty receita pool, using keyword path", {
          cnaes,
          state: criteria.state,
        });
        return deps.keywordAds.search(criteria, limit, onCost, onStats, scope);
      }

      const country = criteria.country ?? "BR";
      const keywords = segmentKeywordsForAds(criteria);
      const token = deps.token ? await deps.token().catch(() => undefined) : undefined;
      let advertisers: SegmentAdvertiser[] = [];
      const missing: string[] = [];
      let fromCache = true;
      let spentUsd = 0;
      const segment = looksLikeAccountingQuery(criteria) ? "contabilidade" : undefined;
      let fromIndex = false;
      if (segment && deps.index) {
        const loaded = await deps.index.load(segment, country).catch(() => null);
        if (loaded && loaded.advertisers.length > 0) {
          advertisers = loaded.advertisers;
          fromIndex = true;
          fromCache = loaded.fresh;
        }
      }

      // Signals run live at search time; the nightly index is a warm cache, not a substitute.
      let liveBudget = fromIndex && fromCache ? SEARCH_LIVE_TOPUP_USD : MACRO_MAX_USD;
      liveBudget = await liveTopupBudget(liveBudget, token, fetchImpl);
      const liveKeywords = fromIndex && fromCache
        ? (looksLikeAccountingQuery(criteria) ? ["contabilidade online"] : keywords.slice(0, 1))
        : keywords;
      if (liveBudget > 0 && (!(fromIndex && fromCache) || remainingMs() > 12_000)) {
      for (const keyword of liveKeywords) {
        const queryHash = segmentAdsQueryHash({
          country,
          keywords: [keyword],
          perTerm: SEGMENT_ADS_PER_TERM,
        });
        const cachedItems = (await cache.get(queryHash)) ?? [];
        if (cachedItems.length > 0) {
          advertisers.push(...cachedItems);
        } else {
          missing.push(keyword);
          fromCache = false;
        }
      }

      if (missing.length > 0 && remainingMs() <= 6_000) {
        getLogger().warn("registry-first ads skipped segment pull: no time left", {
          remainingMs: remainingMs(),
          missing,
        });
      }

      if (missing.length > 0 && remainingMs() > 6_000) {
        if (!token && !deps.pullSegmentAds) {
          getLogger().warn("registry-first ads skipped segment pull: no Apify token", {
            remainingMs: remainingMs(),
          });
        }
        // One keyword at a time so a 55s round can finish and cache "contabilidade online"
        // (where Valorix-like firms advertise) instead of burning the count budget on the
        // first generic term. A later UF search continues with the remaining terms.
        const leftoverCap = () => Math.max(0.05, liveBudget - spentUsd);
        if (deps.pullSegmentAds) {
          const pullDeadline = Math.max(5_000, remainingMs() - 10_000);
          const pulled = await deps.pullSegmentAds({
            keywords: missing,
            perTerm: SEGMENT_ADS_PER_TERM,
            country,
            deadlineMs: pullDeadline,
            maxChargeUsd: leftoverCap(),
            token,
          });
          advertisers.push(...pulled.advertisers);
          spentUsd += pulled.costUsd;
          if (pulled.costUsd > 0) onCost?.("apify", Math.round(pulled.costUsd * 1_000_000));
          if (pulled.complete) {
            for (const keyword of missing) {
              const queryHash = segmentAdsQueryHash({
                country,
                keywords: [keyword],
                perTerm: SEGMENT_ADS_PER_TERM,
              });
              await cache.set(queryHash, pulled.advertisers, Math.round(pulled.costUsd * 1_000_000));
            }
          } else if (pulled.advertisers.length > 0) {
            for (const keyword of missing) {
              const queryHash = segmentAdsQueryHash({
                country,
                keywords: [keyword],
                perTerm: SEGMENT_ADS_PER_TERM,
              });
              memorySegmentCache.set(queryHash, {
                items: pulled.advertisers,
                expiresAt: Date.now() + MEMORY_TTL_MS,
              });
            }
          }
        } else {
          for (const keyword of missing) {
            if (remainingMs() < 12_000 || spentUsd >= liveBudget) break;
            const queryHash = segmentAdsQueryHash({
              country,
              keywords: [keyword],
              perTerm: SEGMENT_ADS_PER_TERM,
            });
            const pullDeadline = Math.max(5_000, remainingMs() - 10_000);
            const pulled = await defaultPullSegmentAds({
              keywords: [keyword],
              perTerm: SEGMENT_ADS_PER_TERM,
              country,
              deadlineMs: pullDeadline,
              maxChargeUsd: leftoverCap(),
              token,
              fetchImpl,
            });
            advertisers.push(...pulled.advertisers);
            spentUsd += pulled.costUsd;
            if (pulled.costUsd > 0) onCost?.("apify", Math.round(pulled.costUsd * 1_000_000));
            if (pulled.advertisers.length > 0 && pulled.complete) {
              await cache.set(queryHash, pulled.advertisers, Math.round(pulled.costUsd * 1_000_000));
            } else if (pulled.advertisers.length > 0) {
              memorySegmentCache.set(queryHash, {
                items: pulled.advertisers,
                expiresAt: Date.now() + MEMORY_TTL_MS,
              });
            }
          }
        }
      }
      }

      advertisers = dedupeAdvertisersByPage(advertisers);

      const claimed = new Set<string>();
      const matched: FoundCompany[] = [];
      const unmatched: FoundCompany[] = [];
      const remember = (company: FoundCompany) => {
        const key = company.cnpj ?? `name:${foldName(company.name)}`;
        if (claimed.has(key)) return false;
        claimed.add(key);
        matched.push(company);
        return true;
      };
      const domains = domainIndexOf(pool);
      // Join everyone in memory first (no enrichAll). Deliver only the cap after ranking,
      // so a distinctive later page is not dropped because earlier pages exhausted the budget.
      for (const advertiser of advertisers) {
        const joined = joinAdvertiserToPool(advertiser, pool, domains, claimed, country);
        if (joined) {
          remember(joined);
        } else if (unmatched.length < UNMATCHED_REVIEW_CAP) {
          const review = companyOfUnmatchedAdvertiser(advertiser, country);
          unmatched.push(review);
        }
      }
      const reverseStarted = Date.now();
      const lookup = deps.lookupByName ?? (async () => []);
      if (unmatched.length > 0) {
        const still: FoundCompany[] = [];
        let reverseTried = 0;
        for (const review of unmatched) {
          const token = distinctiveAdsToken({ name: review.name, domains: review.domain ? [review.domain] : [] } as FoundCompany)
            ?? brandTokens(review.name)[0];
          if (!token || remainingMs() < 4_000 || reverseTried >= REVERSE_LOOKUP_CAP) {
            still.push(review);
            continue;
          }
          reverseTried += 1;
          const hits = await lookup({
            token,
            cnaes,
            ...(criteria.state ? { state: criteria.state } : {}),
            limit: 8,
          }).catch(() => []);
          const fits = hits.filter(
            (firm) =>
              !claimed.has(firm.cnpj ?? `name:${foldName(firm.name)}`) &&
              (advertiserMatchesCompany(review.name, namesOf(firm)) ||
                (review.domain && firm.domain && domainsRelated(review.domain, firm.domain))),
          );
          // Accept only a unique confident token/domain match, so a short token cannot attach the wrong firm.
          if (fits.length === 1) {
            const joined = withAdEvidence(fits[0]!, review.evidence?.url ?? libraryUrlOf({
              name: review.name,
              domains: review.domain ? [review.domain] : [],
              adLibraryUrl: review.evidence?.url,
            }, country));
            if (remember(joined)) await scope?.onFound?.([joined]).catch(() => undefined);
          } else {
            still.push(review);
          }
        }
        unmatched.length = 0;
        unmatched.push(...still);
      }
      const reverseMs = Date.now() - reverseStarted;

      const deliverCap = Math.max(limit, unmatched.length > 0 ? limit + Math.min(10, UNMATCHED_REVIEW_CAP) : limit);
      const toDeliver = [...matched, ...unmatched].slice(0, deliverCap);
      for (const company of toDeliver) {
        await scope?.onFound?.([company]).catch(() => undefined);
      }

      const matchedKeys = new Set(matched.map((company) => company.cnpj ?? `name:${foldName(company.name)}`));
      const remaining = pool
        .filter((company) => !matchedKeys.has(company.cnpj ?? `name:${foldName(company.name)}`))
        .sort((a, b) => adsCheckPriority(b) - adsCheckPriority(a))
        .slice(0, NAME_CHECK_CAP);

      if (!(fromIndex && fromCache) && matched.length < limit && remaining.length > 0 && remainingMs() > 8_000 && spentUsd < REGISTRY_FIRST_ADS_MAX_USD) {
        const fromApify = await presenceViaApify({
          token: deps.token,
          fetchImpl,
          companies: remaining,
          country,
          onCost,
          scope,
          alreadySpentUsd: spentUsd,
        });
        for (const company of fromApify) {
          if (remember(company)) {
            await scope?.onFound?.([company]).catch(() => undefined);
          }
        }
      }

      getLogger().info("registry-first ads joined Receita pool to segment ads", {
        pool: pool.length,
        advertisers: advertisers.length,
        fromCache,
        fromIndex,
        fromPoolCache,
        poolMs,
        reverseMs,
        matched: matched.length,
        unmatched: unmatched.length,
        cnaes,
        state: criteria.state,
        keywords,
      });
      onStats?.({
        returned: pool.length,
        named: matched.length + unmatched.length,
        inPlace: matched.length,
        ...(matched.length === 0 && advertisers.length === 0 && registryStats?.sourceFailure
          ? { sourceFailure: registryStats.sourceFailure }
          : {}),
      });
      return [...matched, ...unmatched].slice(0, Math.max(limit, matched.length));
    },
  };
}

async function presenceViaApify(input: {
  token?: () => Promise<string | undefined>;
  fetchImpl: typeof fetch;
  companies: FoundCompany[];
  country: string;
  onCost?: (provider: string, micros: number) => void;
  scope?: SearchScope;
  alreadySpentUsd?: number;
}): Promise<FoundCompany[]> {
  if (!input.token || input.companies.length === 0) return [];
  const token = await input.token().catch(() => undefined);
  if (!token) return [];
  const found: FoundCompany[] = [];
  let spentUsd = input.alreadySpentUsd ?? 0;
  const entries = input.companies.flatMap((company) =>
    queriesOf(company, input.country)
      .slice(0, 2)
      .map((query) => ({ company, ...query })),
  );
  const batches = Math.min(APIFY_MAX_BATCHES, Math.ceil(entries.length / APIFY_NAME_BATCH));
  for (let i = 0; i < batches; i += 1) {
    if (spentUsd >= REGISTRY_FIRST_ADS_MAX_USD) break;
    if (input.scope?.maxSpendBrlMicros !== undefined && input.scope.maxSpendBrlMicros <= 0) break;
    const slice = entries.slice(i * APIFY_NAME_BATCH, (i + 1) * APIFY_NAME_BATCH);
    const urls = slice.map((entry) => entry.url);
    try {
      const rows = await runApifyActor({
        token,
        actorId: ADS_ACTOR,
        input: {
          ...curiousCoderAdsInput(
            slice.map((entry) => entry.label),
            APIFY_ADS_PER_NAME * slice.length,
            input.country,
          ),
          urls: urls.map((url) => ({ url })),
        },
        timeoutSeconds: Math.min(APIFY_DEFAULT_TIMEOUT_SECONDS, 45),
        fetcher: input.fetchImpl,
        maxChargeUsd: Math.max(0.05, REGISTRY_FIRST_ADS_MAX_USD - spentUsd),
      });
      const estimate = 0.0008 * Math.max(rows.length, slice.length);
      spentUsd += estimate;
      if (estimate > 0) input.onCost?.("apify", Math.round(estimate * 1_000_000));
      for (const row of rows) {
        const mapped = companyOfMetaAd(row, "anuncios-meta");
        if (!mapped) continue;
        const company =
          slice.find((item) => advertiserMatchesCompany(mapped.name, namesAndDomains(item.company)))
            ?.company ??
          input.companies.find((item) => advertiserMatchesCompany(mapped.name, namesAndDomains(item)));
        if (!company) continue;
        if (found.some((row) => row.cnpj && row.cnpj === company.cnpj)) continue;
        const url =
          mapped.evidence && !Array.isArray(mapped.evidence)
            ? mapped.evidence.url
            : publicAdLibrarySearchUrl(company.tradeName ?? company.name, input.country);
        found.push(
          withAdEvidence(
            company,
            url ?? publicAdLibrarySearchUrl(company.name, input.country),
            mapped.evidence && !Array.isArray(mapped.evidence) ? mapped.evidence.phrase : undefined,
          ),
        );
      }
    } catch (error) {
      if (error instanceof EnrichmentCallError && error.kind === "out_of_balance") break;
      getLogger().warn("registry-first meta by-name actor failed", {
        status: error instanceof EnrichmentCallError ? error.status : undefined,
      });
    }
  }
  return found;
}
