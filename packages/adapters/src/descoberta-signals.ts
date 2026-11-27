import type {
  CompanyBaseFilter,
  DescobertaCompany,
  DescobertaSignalHit,
  DiscoveryCriteria,
  PostedWithin,
} from "@althius/contracts";
import {
  applyDiscoveryDefaults,
  DESCOBERTA_SIGNAL_SCAN_MAX,
  DiscoveryCriteriaSchema,
} from "@althius/contracts";
import { SIGNAL_DISCOVERY_RECIPES } from "@althius/core/signal-catalog";
import {
  advertiserMatchesCompany,
  normalizeJoinDomain,
  registrableLabel,
} from "./registry-first-ads.js";

export type MetaIndexAdvertiserRow = {
  pageName: string;
  domains: readonly string[];
  adLibraryUrl?: string | null;
};

const DAY_MS = 86_400_000;
const META_INDEX_PHRASE = "Anúncio ativo no índice da Biblioteca de Anúncios da Meta";

function companyDomains(company: DescobertaCompany): string[] {
  const out: string[] = [];
  for (const raw of [company.website, company.emailDomain]) {
    if (!raw) continue;
    const normalized = normalizeJoinDomain(raw);
    if (normalized && !out.includes(normalized)) out.push(normalized);
  }
  return out;
}

function companyNames(company: DescobertaCompany): string[] {
  return [company.tradeName, company.legalName]
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value));
}

function buildAdvertiserLookup(advertisers: readonly MetaIndexAdvertiserRow[]) {
  const exact = new Map<string, MetaIndexAdvertiserRow>();
  const labels = new Map<string, MetaIndexAdvertiserRow[]>();
  for (const adv of advertisers) {
    for (const raw of adv.domains) {
      const domain = normalizeJoinDomain(raw);
      if (!domain) continue;
      if (!exact.has(domain)) exact.set(domain, adv);
      const label = registrableLabel(domain);
      if (label) {
        const list = labels.get(label) ?? [];
        if (!list.includes(adv)) list.push(adv);
        labels.set(label, list);
      }
    }
  }
  return { exact, labels };
}

function findMetaIndexMatch(
  company: DescobertaCompany,
  advertisers: readonly MetaIndexAdvertiserRow[],
  lookup: ReturnType<typeof buildAdvertiserLookup>,
): MetaIndexAdvertiserRow | undefined {
  for (const domain of companyDomains(company)) {
    const exactHit = lookup.exact.get(domain);
    if (exactHit) return exactHit;
    const label = registrableLabel(domain);
    const labelled = label ? (lookup.labels.get(label) ?? []) : [];
    if (labelled.length === 1) return labelled[0];
  }
  const names = companyNames(company);
  if (names.length === 0) return undefined;
  return advertisers.find((adv) => advertiserMatchesCompany(adv.pageName, names));
}

function openedWithinDays(openedAt: string | null, days: number, now: Date): boolean {
  if (!openedAt) return false;
  const parsed = Date.parse(`${openedAt.slice(0, 10)}T00:00:00.000Z`);
  if (!Number.isFinite(parsed)) return false;
  return now.getTime() - parsed <= days * DAY_MS;
}

function evaluateLocalRegistrySignal(
  company: DescobertaCompany,
  signal: string,
  signalWindowDays: number | undefined,
  now: Date,
): DescobertaSignalHit | null | "needs_live" {
  const recipe = SIGNAL_DISCOVERY_RECIPES[signal];
  if (recipe?.source !== "registry") return "needs_live";
  if (recipe.otherStateThanHeadOffice) return "needs_live";
  const windowDays = signalWindowDays ?? recipe.openedWithinDays ?? 30;
  if (recipe.branch === "filial" && company.headOffice) return null;
  if (!openedWithinDays(company.openedAt, windowDays, now)) return null;
  return {
    cnpj: company.cnpj,
    signal,
    source: "registry",
    phrase:
      recipe.branch === "filial"
        ? `Filial aberta em ${company.openedAt}`
        : `Empresa aberta em ${company.openedAt}`,
  };
}

/**
 * Resolves Descoberta signals locally first:
 * - Receita registry signals (`nova-empresa-aberta`, `nova-filial-ou-sede`) against the loaded company rows.
 * - `anuncios-meta` against the persisted nightly 04:00 Meta Ad Library index (`meta_ad_library_advertisers`).
 * Returns immediate local hits plus the minimal list of CNPJs and signals that still require live verification.
 */
export function matchDescobertaSignalsFromIndex(input: {
  companies: readonly DescobertaCompany[];
  signals: readonly string[];
  allSignalsRequired?: boolean | undefined;
  signalWindowDays?: number | undefined;
  metaAdvertisers: readonly MetaIndexAdvertiserRow[];
  now?: Date | undefined;
}): {
  indexHits: DescobertaSignalHit[];
  pendingLiveCnpjs: string[];
  liveSignals: string[];
} {
  const now = input.now ?? new Date();
  const signals = [...new Set(input.signals)];
  const metaLookup = signals.includes("anuncios-meta")
    ? buildAdvertiserLookup(input.metaAdvertisers)
    : null;

  const locallyResolvedSignals = new Set<string>();
  const liveSignalSet = new Set<string>();
  for (const signal of signals) {
    const recipe = SIGNAL_DISCOVERY_RECIPES[signal];
    if (recipe?.source === "registry" && !recipe.otherStateThanHeadOffice) {
      locallyResolvedSignals.add(signal);
    } else {
      liveSignalSet.add(signal);
    }
  }

  const indexHits: DescobertaSignalHit[] = [];
  const pendingLiveCnpjs: string[] = [];

  for (const company of input.companies) {
    let failedLocalRequired = false;
    let needsLiveForCompany = false;
    const companyHits: DescobertaSignalHit[] = [];

    for (const signal of signals) {
      if (locallyResolvedSignals.has(signal)) {
        const hit = evaluateLocalRegistrySignal(company, signal, input.signalWindowDays, now);
        if (hit && hit !== "needs_live") {
          companyHits.push(hit);
        } else {
          failedLocalRequired = true;
        }
        continue;
      }

      if (signal === "anuncios-meta" && metaLookup) {
        const adv = findMetaIndexMatch(company, input.metaAdvertisers, metaLookup);
        if (adv) {
          companyHits.push({
            cnpj: company.cnpj,
            signal,
            source: "index",
            ...(adv.adLibraryUrl ? { url: adv.adLibraryUrl } : {}),
            phrase: META_INDEX_PHRASE,
          });
          continue;
        }
      }

      needsLiveForCompany = true;
    }

    if (input.allSignalsRequired) {
      if (failedLocalRequired) continue;
      if (needsLiveForCompany) {
        if (liveSignalSet.size > 0) pendingLiveCnpjs.push(company.cnpj);
      } else if (companyHits.length > 0) {
        indexHits.push(...companyHits);
      }
      continue;
    }

    if (companyHits.length > 0) {
      indexHits.push(...companyHits);
    } else if (needsLiveForCompany && liveSignalSet.size > 0) {
      pendingLiveCnpjs.push(company.cnpj);
    }
  }

  return {
    indexHits,
    pendingLiveCnpjs,
    liveSignals: [...liveSignalSet],
  };
}

/** Builds DiscoveryCriteria carrying up to 200 filtered CNPJs for the live phase of a signal scan. */
export function buildDescobertaSignalCriteria(input: {
  filters?: CompanyBaseFilter | undefined;
  signals: readonly string[];
  allSignalsRequired?: boolean | undefined;
  jobRoles?: readonly string[] | undefined;
  postedWithin?: PostedWithin | undefined;
  cnpjs: readonly string[];
}): DiscoveryCriteria {
  const filters = input.filters ?? {};
  const signals = [...new Set(input.signals)].slice(0, 6);
  const state = filters.state ?? (filters.states?.length === 1 ? filters.states[0] : undefined);
  const cities = filters.cities?.length
    ? filters.cities
    : filters.city
      ? [filters.city]
      : undefined;
  const raw: DiscoveryCriteria = {
    country: "BR",
    signal: signals[0],
    signals,
    ...(input.allSignalsRequired ? { allSignalsRequired: true } : {}),
    ...(input.jobRoles?.length ? { jobRoles: [...input.jobRoles] } : {}),
    ...(input.postedWithin ? { postedWithin: input.postedWithin } : {}),
    ...(filters.query ? { query: filters.query } : {}),
    ...(filters.cnaes?.length ? { cnaes: filters.cnaes } : {}),
    ...(filters.cnaeScope ? { cnaeScope: filters.cnaeScope } : {}),
    ...(state ? { state } : {}),
    ...(cities?.length === 1 ? { city: cities[0] } : cities?.length ? { cities } : {}),
    ...(filters.districts?.length ? { districts: filters.districts } : {}),
    ...(filters.excludeCities?.length ? { excludeCities: filters.excludeCities } : {}),
    ...(filters.excludeDistricts?.length ? { excludeDistricts: filters.excludeDistricts } : {}),
    ...(filters.legalNatureKind ? { legalNatureKind: filters.legalNatureKind } : {}),
    ...(filters.branch ? { branch: filters.branch } : {}),
    ...(filters.openedFrom ? { openedFrom: filters.openedFrom } : {}),
    ...(filters.openedTo ? { openedTo: filters.openedTo } : {}),
    ...(filters.capitalMin !== undefined ? { capitalMin: filters.capitalMin } : {}),
    ...(filters.capitalMax !== undefined ? { capitalMax: filters.capitalMax } : {}),
    ...(filters.sizes?.length ? { sizes: filters.sizes } : {}),
    ...(filters.simples !== undefined ? { simples: filters.simples } : {}),
    ...(filters.mei !== undefined ? { mei: filters.mei } : {}),
    ...(filters.hasWebsite ? { hasWebsite: true } : {}),
    ...(filters.hasPhone ? { hasPhone: true } : {}),
    cnpjs: input.cnpjs.slice(0, DESCOBERTA_SIGNAL_SCAN_MAX),
  };
  return DiscoveryCriteriaSchema.parse(applyDiscoveryDefaults(raw));
}
