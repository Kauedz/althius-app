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
import { ACCOUNTING_CNAES, looksLikeAccountingQuery, publicAdLibrarySearchUrl } from "./meta-ad-library.js";
import {
  ADS_ACTOR,
  companyOfMetaAd,
  curiousCoderAdsInput,
} from "./platform-ads-discovery.js";
import type { WebSearchHit, WebSearchProvider } from "@althius/adapter-kit";

/** Soft cap for the Apify part of a registry-first Meta search. */
export const REGISTRY_FIRST_ADS_MAX_USD = 0.5;
const STATE_POOL_CAP = 2500;
const NATIONAL_POOL_CAP = 1500;
const APIFY_NAME_BATCH = 10;
const APIFY_ADS_PER_NAME = 4;
const APIFY_MAX_BATCHES = 4;
const SEARCH_CONCURRENCY = 8;
const STATE_CHECK_CAP = 160;
const NATIONAL_CHECK_CAP = 80;
const GENERIC_NAME_PARTS =
  /contabilidade|contabil|contador|consultoria|assessoria|auditoria|servicos|serviços|escritorio|escritório|online|digital|grupo|empresa|associados|associado|ltda|eireli|s\/s|ssa|me\b|epp\b|&|e\b/gi;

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

function hitMatchesCompany(hit: WebSearchHit, company: FoundCompany): boolean {
  const names = namesOf(company);
  if (company.domain) names.push(company.domain);
  const title = hit.title ?? "";
  const snippet = hit.snippet ?? "";
  const url = hit.url ?? "";
  if (advertiserMatchesCompany(title, names) || advertiserMatchesCompany(snippet, names)) return true;
  try {
    const q = new URL(url).searchParams.get("q") ?? "";
    if (q.length >= 4 && advertiserMatchesCompany(q, names)) return true;
  } catch {
    // Ignore malformed URLs.
  }
  if (company.domain && url.toLowerCase().includes(company.domain.toLowerCase())) return true;
  return false;
}

type RegistryScope = SearchScope & { hasEmailDomain?: boolean };

export function createRegistryFirstAdsDiscovery(deps: {
  registryBase: Pick<RegistryBaseDiscovery, "covers" | "search">;
  keywordAds: DiscoveryProvider;
  token?: () => Promise<string | undefined>;
  search?: WebSearchProvider;
  fetchImpl?: typeof fetch;
}): DiscoveryProvider {
  const fetchImpl = deps.fetchImpl ?? fetch;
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

      const deadline = scope?.deadlineMs ?? Date.now() + 50_000;
      const remainingMs = () => deadline - Date.now();
      const poolSize = criteria.state ? STATE_POOL_CAP : NATIONAL_POOL_CAP;
      const checkCap = criteria.state ? STATE_CHECK_CAP : NATIONAL_CHECK_CAP;
      const registryCriteria: DiscoveryCriteria = {
        ...criteria,
        signal: undefined,
        cnaes,
      };
      let registryStats: SearchStats | undefined;
      const withDomainScope = { ...(scope ?? { spaceId: "" }), hasEmailDomain: true } as RegistryScope;
      let pool = await deps.registryBase.search(
        registryCriteria,
        poolSize,
        onCost,
        (stats) => {
          registryStats = stats;
        },
        withDomainScope,
      );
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
      }

      if (pool.length === 0) {
        getLogger().info("registry-first ads empty receita pool, using keyword path", {
          cnaes,
          state: criteria.state,
        });
        return deps.keywordAds.search(criteria, limit, onCost, onStats, scope);
      }

      const ranked = [...pool].sort((a, b) => adsCheckPriority(b) - adsCheckPriority(a));
      const toCheck = ranked.slice(0, checkCap);
      const matched: FoundCompany[] = [];
      const pending: FoundCompany[] = [];
      const seen = new Set<string>();
      const remember = (company: FoundCompany) => {
        const key = company.cnpj ?? foldName(company.name);
        if (seen.has(key)) return false;
        seen.add(key);
        matched.push(company);
        return true;
      };

      if (deps.search) {
        await mapPool(toCheck, SEARCH_CONCURRENCY, async (company) => {
          if (matched.length >= limit || remainingMs() < 2_000) return;
          const found = await presenceViaSearch(deps.search!, company, criteria, scope?.signal);
          if (found && remember(found)) {
            await scope?.onFound?.([found]).catch(() => undefined);
          } else if (!found) {
            pending.push(company);
          }
        });
      } else {
        pending.push(...toCheck);
      }

      if (matched.length < limit && pending.length > 0 && remainingMs() > 5_000) {
        const fromApify = await presenceViaApify({
          token: deps.token,
          fetchImpl,
          companies: pending
            .sort((a, b) => adsCheckPriority(b) - adsCheckPriority(a))
            .slice(0, Math.max(0, (limit - matched.length) * 8)),
          country: criteria.country ?? "BR",
          onCost,
          scope,
        });
        for (const company of fromApify) {
          if (matched.length >= limit) break;
          if (remember(company)) {
            await scope?.onFound?.([company]).catch(() => undefined);
          }
        }
      }

      getLogger().info("registry-first ads checked Receita pool", {
        pool: pool.length,
        checked: toCheck.length,
        matched: matched.length,
        cnaes,
        state: criteria.state,
      });
      onStats?.({
        returned: pool.length,
        named: matched.length,
        inPlace: matched.length,
        ...(matched.length === 0 && registryStats?.sourceFailure
          ? { sourceFailure: registryStats.sourceFailure }
          : {}),
      });
      // Do not fall back to the keyword actor after a cadastral pool was searched: that hid the real miss.
      return matched.slice(0, limit);
    },
  };
}

async function mapPool<T>(items: T[], concurrency: number, visit: (item: T) => Promise<void>): Promise<void> {
  let index = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, async () => {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      if (current !== undefined) await visit(current);
    }
  });
  await Promise.all(workers);
}

async function presenceViaSearch(
  search: WebSearchProvider,
  company: FoundCompany,
  criteria: DiscoveryCriteria,
  signal?: AbortSignal,
): Promise<FoundCompany | undefined> {
  const country = criteria.country ?? "BR";
  const queries = queriesOf(company, country);
  const names = namesOf(company);
  for (const part of queries.slice(0, 3)) {
    const orBits = [`"${part.label}"`];
    if (company.domain && part.label !== company.domain) orBits.push(`"${company.domain}"`);
    const query = `${orBits.join(" OR ")} site:facebook.com/ads/library`;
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
    const hit = hits.find((row) => /facebook\.com\/ads\/library/i.test(row.url ?? "") && hitMatchesCompany(row, company));
    if (hit?.url) return withAdEvidence(company, hit.url);
    const libraryHit = hits.find((row) => {
      const url = row.url ?? "";
      if (!/facebook\.com\/ads\/library/i.test(url)) return false;
      try {
        const q = new URL(url).searchParams.get("q") ?? "";
        return q.length >= 4 && advertiserMatchesCompany(q, names.concat(company.domain ? [company.domain] : []));
      } catch {
        return false;
      }
    });
    if (libraryHit?.url) return withAdEvidence(company, libraryHit.url);
  }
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
  const urlsOf = (company: FoundCompany) => queriesOf(company, input.country);
  const entries = input.companies.flatMap((company) =>
    urlsOf(company)
      .slice(0, 3)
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
        const namesAndDomains = (company: FoundCompany) =>
          namesOf(company).concat(company.domain ? [company.domain] : []);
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
      getLogger().warn("registry-first meta actor failed", {
        status: error instanceof EnrichmentCallError ? error.status : undefined,
      });
    }
  }
  return found;
}
