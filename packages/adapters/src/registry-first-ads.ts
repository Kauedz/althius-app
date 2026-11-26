import type { DiscoveryCriteria } from "@althius/contracts";
import { segmentCnaes } from "@althius/contracts";
import { getLogger } from "@althius/logging";
import {
  APIFY_DEFAULT_TIMEOUT_SECONDS,
  runApifyActor,
} from "./apify-client.js";
import type { RegistryBaseDiscovery } from "./cnpj-base.js";
import type {
  DiscoveryProvider,
  FoundCompany,
  SearchScope,
  SearchStats,
} from "./discovery-provider.js";
import { EnrichmentCallError } from "./enrichment.js";
import { ACCOUNTING_CNAE, looksLikeAccountingQuery, publicAdLibrarySearchUrl } from "./meta-ad-library.js";
import {
  ADS_ACTOR,
  companyOfMetaAd,
  curiousCoderAdsInput,
} from "./platform-ads-discovery.js";
import type { WebSearchHit, WebSearchProvider } from "@althius/adapter-kit";

/** Soft cap for the Apify part of a registry-first Meta search. */
export const REGISTRY_FIRST_ADS_MAX_USD = 0.5;
const POOL_MULTIPLIER = 8;
const POOL_CAP = 80;
const APIFY_NAME_BATCH = 8;
const APIFY_ADS_PER_NAME = 4;
const APIFY_MAX_BATCHES = 3;

export function foldName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^a-z0-9]+/g, "");
}

/** CNAEs used to start an ads search from the Receita base, including the accounting hint. */
export function cadastralCnaesForAds(criteria: DiscoveryCriteria): string[] {
  if (criteria.cnaes && criteria.cnaes.length > 0) {
    return criteria.cnaes.map((code) => code.replace(/\D/g, "")).filter(Boolean);
  }
  const fromSegment = [...segmentCnaes(criteria.segment)];
  if (fromSegment.length > 0) return fromSegment;
  if (looksLikeAccountingQuery(criteria)) return [ACCOUNTING_CNAE];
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

export function advertiserMatchesCompany(advertiserName: string, companyNames: readonly string[]): boolean {
  const ad = foldName(advertiserName);
  if (ad.length < 4) return false;
  for (const raw of companyNames) {
    const name = foldName(raw);
    if (!name || name.length < 4) continue;
    if (ad === name) return true;
    if (ad.length >= 5 && name.includes(ad)) return true;
    if (name.length >= 5 && ad.includes(name)) return true;
  }
  return false;
}

function namesOf(company: FoundCompany): string[] {
  const profile = company.profile as { legalName?: string; tradeName?: string } | undefined;
  return [...new Set([company.name, profile?.legalName, profile?.tradeName].filter((value): value is string => Boolean(value)))];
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

export function createRegistryFirstAdsDiscovery(deps: {
  registryBase: Pick<RegistryBaseDiscovery, "covers" | "search">;
  keywordAds: DiscoveryProvider;
  token?: () => Promise<string | undefined>;
  search?: WebSearchProvider;
  fetchImpl?: typeof fetch;
}): DiscoveryProvider {
  const fetchImpl = deps.fetchImpl ?? fetch;
  return {
    async search(criteria, limit, onCost, onStats, scope) {
      if (criteria.signal === "anuncios-google" || criteria.signal === "anuncios-linkedin") {
        return deps.keywordAds.search(criteria, limit, onCost, onStats, scope);
      }
      const cnaes = cadastralCnaesForAds(criteria);
      const invert = hasCadastralAdsCut(criteria) && cnaes.length > 0;
      if (!invert || !(await deps.registryBase.covers({ ...criteria, signal: undefined, cnaes }))) {
        return deps.keywordAds.search(criteria, limit, onCost, onStats, scope);
      }

      const poolSize = Math.min(POOL_CAP, Math.max(limit * POOL_MULTIPLIER, 20));
      const registryCriteria: DiscoveryCriteria = {
        ...criteria,
        signal: undefined,
        cnaes,
      };
      let registryStats: SearchStats | undefined;
      const pool = await deps.registryBase.search(
        registryCriteria,
        poolSize,
        onCost,
        (stats) => {
          registryStats = stats;
        },
        scope,
      );

      if (pool.length === 0) {
        return deps.keywordAds.search(criteria, limit, onCost, onStats, scope);
      }

      const matched: FoundCompany[] = [];
      const pending: FoundCompany[] = [];
      for (const company of pool) {
        if (matched.length >= limit) break;
        const found = deps.search ? await presenceViaSearch(deps.search, company, criteria, scope?.signal) : undefined;
        if (found) {
          matched.push(found);
        } else {
          pending.push(company);
        }
      }

      if (matched.length < limit && pending.length > 0) {
        const fromApify = await presenceViaApify({
          token: deps.token,
          fetchImpl,
          companies: pending.slice(0, Math.max(0, (limit - matched.length) * 3)),
          country: criteria.country ?? "BR",
          onCost,
          scope,
        });
        for (const company of fromApify) {
          if (matched.length >= limit) break;
          if (!matched.some((row) => (row.cnpj && row.cnpj === company.cnpj) || foldName(row.name) === foldName(company.name))) {
            matched.push(company);
          }
        }
      }

      onStats?.({
        returned: pool.length,
        named: matched.length,
        inPlace: matched.length,
        ...(matched.length === 0 && registryStats?.sourceFailure
          ? { sourceFailure: registryStats.sourceFailure }
          : {}),
      });
      return matched.slice(0, limit);
    },
  };
}

async function presenceViaSearch(
  search: WebSearchProvider,
  company: FoundCompany,
  criteria: DiscoveryCriteria,
  signal?: AbortSignal,
): Promise<FoundCompany | undefined> {
  const country = criteria.country ?? "BR";
  const names = namesOf(company);
  for (const name of names.slice(0, 2)) {
    const query = `"${name}" site:facebook.com/ads/library`;
    let hits: WebSearchHit[] = [];
    try {
      hits = await search.search(
        { query, maxResults: 5, ...(signal ? { signal } : {}) },
        {
          operationId: "discovery-ads-registry-first",
          traceId: "",
          spaceId: "",
          userId: "",
          ...(signal ? { signal } : {}),
        },
      );
    } catch {
      continue;
    }
    const hit = hits.find((row) => {
      const url = row.url ?? "";
      if (!/facebook\.com\/ads\/library/i.test(url)) return false;
      const title = row.title ?? row.snippet ?? "";
      return advertiserMatchesCompany(title, names) || advertiserMatchesCompany(name, names);
    });
    if (hit?.url) {
      return withAdEvidence(company, hit.url);
    }
    // A library URL that already carries this name as q= is enough when the title is generic.
    const byQuery = hits.find((row) => {
      const url = row.url ?? "";
      if (!/facebook\.com\/ads\/library/i.test(url)) return false;
      try {
        const q = new URL(url).searchParams.get("q") ?? "";
        return q.length >= 4 && advertiserMatchesCompany(q, names);
      } catch {
        return false;
      }
    });
    if (byQuery?.url) return withAdEvidence(company, byQuery.url);
  }
  void country;
  return undefined;
}

async function presenceViaApify(input: {
  token?: () => Promise<string | undefined>;
  fetchImpl: typeof fetch;
  companies: FoundCompany[];
  country: string;
  onCost?: (provider: string, micros: number) => void;
  scope?: SearchScope;
}): Promise<FoundCompany[]> {
  if (!input.token || input.companies.length === 0) return [];
  const token = await input.token().catch(() => undefined);
  if (!token) return [];
  const found: FoundCompany[] = [];
  let spentUsd = 0;
  const batches = Math.min(APIFY_MAX_BATCHES, Math.ceil(input.companies.length / APIFY_NAME_BATCH));
  for (let i = 0; i < batches; i += 1) {
    if (spentUsd >= REGISTRY_FIRST_ADS_MAX_USD) break;
    if (input.scope?.maxSpendBrlMicros !== undefined && input.scope.maxSpendBrlMicros <= 0) break;
    const slice = input.companies.slice(i * APIFY_NAME_BATCH, (i + 1) * APIFY_NAME_BATCH);
    const urls = slice.map((company) => publicAdLibrarySearchUrl(company.name, input.country));
    try {
      const rows = await runApifyActor({
        token,
        actorId: ADS_ACTOR,
        input: {
          ...curiousCoderAdsInput(
            slice.map((company) => company.name),
            APIFY_ADS_PER_NAME * slice.length,
            input.country,
          ),
          urls: urls.map((url) => ({ url })),
        },
        timeoutSeconds: APIFY_DEFAULT_TIMEOUT_SECONDS,
        fetcher: input.fetchImpl,
        maxChargeUsd: Math.max(0.05, REGISTRY_FIRST_ADS_MAX_USD - spentUsd),
      });
      const estimate = 0.0008 * Math.max(rows.length, slice.length);
      spentUsd += estimate;
      if (estimate > 0) input.onCost?.("apify", Math.round(estimate * 1_000_000));
      for (const row of rows) {
        const mapped = companyOfMetaAd(row, "anuncios-meta");
        if (!mapped) continue;
        const company = slice.find((item) => advertiserMatchesCompany(mapped.name, namesOf(item)));
        if (!company) continue;
        const url =
          mapped.evidence && !Array.isArray(mapped.evidence)
            ? mapped.evidence.url
            : publicAdLibrarySearchUrl(company.name, input.country);
        found.push(withAdEvidence(company, url ?? publicAdLibrarySearchUrl(company.name, input.country), mapped.evidence && !Array.isArray(mapped.evidence) ? mapped.evidence.phrase : undefined));
      }
    } catch (error) {
      if (error instanceof EnrichmentCallError && error.kind === "out_of_balance") break;
      getLogger().warn("registry-first meta actor failed", {
        status: error instanceof EnrichmentCallError ? error.status : undefined,
      });
    }
  }
  return found;
}
