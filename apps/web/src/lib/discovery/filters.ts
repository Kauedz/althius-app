import type {
  Candidate,
  CompanySize,
  CreateRoundInput,
  DiscoverySegmentId,
  PostedWithin,
  Round,
} from "@althius/contracts";
import {
  criteriaForSegment,
  EMPRESA_NOVA_MAX_DAYS,
  isoDateDaysAgo,
  segmentById,
  splitCityPlace,
  validatePorteSimplesCombination,
} from "@althius/contracts";
import { SIGNAL_DISCOVERY_RECIPES } from "@althius/core/signal-catalog";

/** Yes, no, or either. */
export type Choice = "" | "yes" | "no";

/**
 * What the person picked on the left of Discovery. The same choices describe the next search and narrow the companies
 * already found. A registry choice (CNAE, size, head office, opening date, Simples, MEI) shows only companies whose
 * CNPJ the registry confirmed, so what is shown always matches what was asked.
 */
export type DiscoveryFilters = {
  /** Free-text niche or activity query (e.g. "importadoras", "clínicas odontológicas"). */
  query: string;
  /** A segment from an older search; new searches describe the companies by CNAE or free-text query. */
  segment: DiscoverySegmentId | "";
  signal: string;
  /** Every signal ticked in the picker; `signal` is the first, for older rows. */
  signals: string[];
  /** When several signals are chosen, every one must be confirmed. */
  allSignalsRequired: boolean;
  roles: string[];
  postedWithin: PostedWithin | "";
  cnaes: string[];
  /** Whether the CNAE must be the main activity, or may be a secondary one too. */
  cnaeScope: "any" | "primary";
  state: string;
  cities: string[];
  districts: string[];
  excludeCities: string[];
  excludeDistricts: string[];
  sizes: CompanySize[];
  capitalMin?: number | undefined;
  capitalMax?: number | undefined;
  branch: "" | "matriz" | "filial";
  openedFrom: string;
  openedTo: string;
  simples: Choice;
  mei: Choice;
  minRating?: number | undefined;
  hasWebsite: boolean;
  hasPhone: boolean;
  /** Only the cities named: a short run never widens to the neighbor cities. */
  strictPlace: boolean;
  legalNatureKind: "" | "privada" | "publica" | "sem_fins_lucrativos";
  /** Paste of CNPJs and names, one per line. */
  identifiers: string;
  partnerName: string;
  partnerCountMin?: number | undefined;
  partnerCountMax?: number | undefined;
  foreignPartner: Choice;
  branchCountMin?: number | undefined;
  branchCountMax?: number | undefined;
  radiusFromCnpj: string;
  radiusKm?: number | undefined;
  employeesMin?: number | undefined;
  employeesMax?: number | undefined;
  simplesAnnex: number[];
  hasDebt: Choice;
  debtKind: "" | "fgts" | "previdenciaria" | "naoPrevidenciaria";
  importer: boolean;
  exporter: boolean;
};

export const NO_FILTERS: DiscoveryFilters = {
  query: "",
  segment: "",
  signal: "",
  signals: [],
  allSignalsRequired: false,
  roles: [],
  postedWithin: "",
  cnaes: [],
  cnaeScope: "any",
  state: "",
  cities: [],
  districts: [],
  excludeCities: [],
  excludeDistricts: [],
  sizes: [],
  branch: "",
  openedFrom: "",
  openedTo: "",
  simples: "",
  mei: "",
  hasWebsite: false,
  hasPhone: false,
  strictPlace: false,
  legalNatureKind: "",
  identifiers: "",
  partnerName: "",
  foreignPartner: "",
  radiusFromCnpj: "",
  simplesAnnex: [],
  hasDebt: "",
  debtKind: "",
  importer: false,
  exporter: false,
};

/** Whether anything was picked. */
export function anyFilter(filters: DiscoveryFilters): boolean {
  return (
    (Object.keys(NO_FILTERS) as (keyof DiscoveryFilters)[]).some((key) => {
      const value = filters[key];
      const none = NO_FILTERS[key];
      return Array.isArray(value) ? value.length > 0 : value !== none;
    }) ||
    filters.minRating !== undefined ||
    filters.capitalMin !== undefined ||
    filters.capitalMax !== undefined
  );
}

/**
 * Whether the choices say what companies to look for: a free-text niche/activity query, a CNAE, a segment,
 * or a signal (a signal of job postings with the roles it looks for, one of ads with the activity it advertises).
 */
export function describesSearch(filters: DiscoveryFilters): boolean {
  const recipe = filters.signal ? SIGNAL_DISCOVERY_RECIPES[filters.signal] : undefined;
  return (
    filters.query.trim().length >= 2 ||
    filters.cnaes.length > 0 ||
    Boolean(segmentById(filters.segment)) ||
    // Ads are found by the activity, which a CNAE, segment, or query gives: the signal alone says nothing,
    // and a dear search over every company must not start from it.
    (recipe !== undefined &&
      recipe.source !== "ads" &&
      (recipe.source !== "jobs" || filters.roles.length > 0))
  );
}

const choice = (value: Choice) => (value === "yes" ? true : value === "no" ? false : undefined);
const choiceOf = (value: boolean | undefined): Choice =>
  value === true ? "yes" : value === false ? "no" : "";
const list = <T>(key: string, values: T[]) => (values.length > 0 ? { [key]: values } : {});

/**
 * The choices as the criteria of a search. The source the person chose is written down, the map included, so a search
 * that chose none (a signal's goes where its recipe says) can be sent to the best source there is when it runs.
 */
export function criteriaOf(filters: DiscoveryFilters): CreateRoundInput["criteria"] {
  const segment = segmentById(filters.segment);
  const simples = choice(filters.simples);
  const mei = choice(filters.mei);
  const trimmedQuery = filters.query.trim();
  const signals = (
    filters.signals.length > 0 ? filters.signals : filters.signal ? [filters.signal] : []
  ).slice(0, 6);
  const jobsSignal = signals.some((item) => SIGNAL_DISCOVERY_RECIPES[item]?.source === "jobs");
  return {
    ...(segment ? criteriaForSegment(segment.id) : {}),
    ...(trimmedQuery ? { query: trimmedQuery.slice(0, 300) } : {}),
    ...(signals[0] ? { signal: signals[0], jobRoles: filters.roles } : {}),
    ...(signals.length > 1 ? { signals } : {}),
    ...(filters.allSignalsRequired && signals.length > 1 ? { allSignalsRequired: true } : {}),
    ...(jobsSignal && filters.postedWithin ? { postedWithin: filters.postedWithin } : {}),
    ...list("cnaes", filters.cnaes),
    ...(filters.cnaes.length > 0 && filters.cnaeScope === "primary"
      ? { cnaeScope: "primary" }
      : {}),
    ...(filters.state ? { state: filters.state } : {}),
    ...list("cities", filters.cities),
    ...list("districts", filters.districts),
    ...list("excludeCities", filters.excludeCities),
    ...list("excludeDistricts", filters.excludeDistricts),
    ...list("sizes", filters.sizes),
    ...(filters.capitalMin !== undefined ? { capitalMin: filters.capitalMin } : {}),
    ...(filters.capitalMax !== undefined ? { capitalMax: filters.capitalMax } : {}),
    ...(filters.branch ? { branch: filters.branch } : {}),
    ...(filters.openedFrom ? { openedFrom: filters.openedFrom } : {}),
    ...(filters.openedTo ? { openedTo: filters.openedTo } : {}),
    ...(simples !== undefined ? { simples } : {}),
    ...(mei !== undefined ? { mei } : {}),
    ...(filters.minRating !== undefined ? { minRating: filters.minRating } : {}),
    ...(filters.hasWebsite ? { hasWebsite: true } : {}),
    ...(filters.hasPhone ? { hasPhone: true } : {}),
    ...(filters.strictPlace ? { strictPlace: true } : {}),
    ...(filters.legalNatureKind ? { legalNatureKind: filters.legalNatureKind } : {}),
    ...identifiersOf(filters.identifiers),
    ...(filters.partnerName.trim() ? { partnerName: filters.partnerName.trim() } : {}),
    ...(filters.partnerCountMin !== undefined ? { partnerCountMin: filters.partnerCountMin } : {}),
    ...(filters.partnerCountMax !== undefined ? { partnerCountMax: filters.partnerCountMax } : {}),
    ...(choice(filters.foreignPartner) !== undefined
      ? { foreignPartner: choice(filters.foreignPartner) }
      : {}),
    ...(filters.branchCountMin !== undefined ? { branchCountMin: filters.branchCountMin } : {}),
    ...(filters.branchCountMax !== undefined ? { branchCountMax: filters.branchCountMax } : {}),
    ...(digits(filters.radiusFromCnpj).length === 14
      ? { radiusFromCnpj: digits(filters.radiusFromCnpj) }
      : {}),
    ...(filters.radiusKm !== undefined ? { radiusKm: filters.radiusKm } : {}),
    ...(filters.employeesMin !== undefined ? { employeesMin: filters.employeesMin } : {}),
    ...(filters.employeesMax !== undefined ? { employeesMax: filters.employeesMax } : {}),
    ...list("simplesAnnex", filters.simplesAnnex),
    ...(choice(filters.hasDebt) !== undefined ? { hasDebt: choice(filters.hasDebt) } : {}),
    ...(filters.debtKind ? { debtKind: filters.debtKind } : {}),
    ...(filters.importer ? { importer: true } : {}),
    ...(filters.exporter ? { exporter: true } : {}),
    country: "BR",
  } as CreateRoundInput["criteria"];
}

/**
 * The sizes a search asks for, with its MEI choice folded in: the MEI is the smallest size, so "only MEI" and "no MEI"
 * are sizes like the others, and the screen has no separate choice for it.
 */
function sizesWithMei(criteria: Round["criteria"]): CompanySize[] {
  const sizes = criteria.sizes ?? [];
  if (criteria.mei === true) return ["mei"];
  if (criteria.mei === false) {
    return sizes.length > 0 ? sizes.filter((size) => size !== "mei") : ["me", "epp", "demais"];
  }
  return sizes;
}

/** A saved search's criteria back as choices, so opening it shows what it looks for. */
export function filtersOf(criteria: Round["criteria"]): DiscoveryFilters {
  const segment = segmentById(criteria.segment);
  return {
    query: segment ? "" : (criteria.query ?? ""),
    segment: (segment?.id ?? "") as DiscoverySegmentId | "",
    signal: criteria.signal ?? criteria.signals?.[0] ?? "",
    signals: criteria.signals && criteria.signals.length > 1 ? criteria.signals : [],
    allSignalsRequired: criteria.allSignalsRequired === true,
    roles: criteria.jobRoles ?? [],
    postedWithin: criteria.postedWithin ?? "",
    cnaes: criteria.cnaes ?? [],
    cnaeScope: criteria.cnaeScope === "primary" ? "primary" : "any",
    state: criteria.state ?? "",
    cities: [criteria.city, ...(criteria.cities ?? [])].filter((city): city is string =>
      Boolean(city),
    ),
    districts: criteria.districts ?? [],
    excludeCities: criteria.excludeCities ?? [],
    excludeDistricts: criteria.excludeDistricts ?? [],
    sizes: sizesWithMei(criteria),
    capitalMin: criteria.capitalMin,
    capitalMax: criteria.capitalMax,
    branch: criteria.branch ?? "",
    openedFrom: criteria.openedFrom ?? "",
    openedTo: criteria.openedTo ?? "",
    simples: choiceOf(criteria.simples),
    mei: "",
    minRating: criteria.minRating,
    hasWebsite: criteria.hasWebsite ?? false,
    hasPhone: criteria.hasPhone ?? false,
    strictPlace: criteria.strictPlace ?? false,
    legalNatureKind: criteria.legalNatureKind ?? "",
    identifiers: identifiersText(criteria.cnpjs, criteria.names),
    partnerName: criteria.partnerName ?? "",
    partnerCountMin: criteria.partnerCountMin,
    partnerCountMax: criteria.partnerCountMax,
    foreignPartner: choiceOf(criteria.foreignPartner),
    branchCountMin: criteria.branchCountMin,
    branchCountMax: criteria.branchCountMax,
    radiusFromCnpj: criteria.radiusFromCnpj ?? "",
    radiusKm: criteria.radiusKm,
    employeesMin: criteria.employeesMin,
    employeesMax: criteria.employeesMax,
    simplesAnnex: criteria.simplesAnnex ?? [],
    hasDebt: choiceOf(criteria.hasDebt),
    debtKind: criteria.debtKind ?? "",
    importer: criteria.importer ?? false,
    exporter: criteria.exporter ?? false,
  };
}

const fold = (value: string | null | undefined) =>
  (value ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

const among = (value: string | null | undefined, values: string[]) =>
  Boolean(value) && values.some((item) => fold(splitCityPlace(item).name) === fold(value));

const amongCities = (
  city: string | null | undefined,
  state: string | null | undefined,
  values: string[],
) => {
  if (!city) return false;
  const foldedCity = fold(splitCityPlace(city).name);
  return values.some((item) => {
    const parsed = splitCityPlace(item);
    return (
      fold(parsed.name) === foldedCity &&
      (!parsed.state || !state || state.toUpperCase() === parsed.state)
    );
  });
};

/** Whether a choice needs what the registry says of the company. */
export function asksRegistry(filters: DiscoveryFilters): boolean {
  return (
    filters.cnaes.length > 0 ||
    filters.sizes.length > 0 ||
    filters.capitalMin !== undefined ||
    filters.capitalMax !== undefined ||
    filters.branch !== "" ||
    filters.openedFrom !== "" ||
    filters.openedTo !== "" ||
    filters.simples !== "" ||
    filters.mei !== ""
  );
}

/**
 * Whether a company found fits the choices. A registry choice keeps only companies whose CNPJ the registry confirmed,
 * with the fact asked for; explicit location, signal and contact choices filter strictly against confirmed fields.
 */
export function fits(candidate: Candidate, filters: DiscoveryFilters): boolean {
  const location = candidate.location;
  const profile = candidate.profile ?? {};
  if (filters.state && location?.state?.toUpperCase() !== filters.state.toUpperCase()) {
    return false;
  }
  if (filters.cities.length > 0 && !amongCities(location?.city, location?.state, filters.cities)) {
    return false;
  }
  if (filters.districts.length > 0 && !among(location?.district, filters.districts)) return false;
  if (among(location?.city, filters.excludeCities)) return false;
  if (among(location?.district, filters.excludeDistricts)) return false;
  const selectedSignals = filters.signals.length
    ? filters.signals
    : filters.signal
      ? [filters.signal]
      : [];
  if (selectedSignals.length > 0 && !selectedSignals.includes(candidate.evidence?.typeId ?? "")) {
    return false;
  }
  if (asksRegistry(filters) && !candidate.legalIdentifier) return false;
  if (
    filters.sizes.length > 0 &&
    !(profile.size && filters.sizes.some((s) => s.toLowerCase() === profile.size?.toLowerCase()))
  ) {
    return false;
  }
  if (
    filters.capitalMin !== undefined &&
    (profile.capital === undefined || profile.capital < filters.capitalMin)
  ) {
    return false;
  }
  if (
    filters.capitalMax !== undefined &&
    (profile.capital === undefined || profile.capital > filters.capitalMax)
  ) {
    return false;
  }
  if (filters.cnaes.length > 0) {
    const codes = [
      profile.cnae?.code,
      ...(filters.cnaeScope === "primary"
        ? []
        : (profile.secondaryCnaes ?? []).map((item) => item.code)),
    ]
      .filter((code): code is string => Boolean(code))
      .map((code) => code.replace(/\D/g, ""));
    const wantedCnaes = filters.cnaes.map((c) => c.replace(/\D/g, "")).filter(Boolean);
    if (!wantedCnaes.some((wanted) => codes.some((code) => code.startsWith(wanted)))) {
      return false;
    }
  }
  if (filters.branch && profile.branch?.toLowerCase() !== filters.branch.toLowerCase())
    return false;
  if (filters.openedFrom && !(profile.openedAt && profile.openedAt >= filters.openedFrom)) {
    return false;
  }
  if (filters.openedTo && !(profile.openedAt && profile.openedAt <= filters.openedTo)) return false;
  const simples = choice(filters.simples);
  if (simples !== undefined && profile.simples !== simples) return false;
  const mei = choice(filters.mei);
  if (mei !== undefined && profile.mei !== mei) return false;
  if (filters.minRating !== undefined && (profile.rating ?? 0) < filters.minRating) return false;
  if (filters.hasWebsite && !candidate.domain) return false;
  if (filters.hasPhone && !profile.phone) return false;
  return true;
}

/** Validates filter combinations (such as porte x Simples Nacional) using the shared G26 contract rule. */
export function validateDiscoveryFilters(filters: DiscoveryFilters) {
  return validatePorteSimplesCombination({
    sizes: filters.sizes,
    simples: filters.simples,
    mei: filters.mei,
    cnaes: filters.cnaes,
  });
}

/** Selectable abertura windows for nova-empresa-aberta; the default matches EMPRESA_NOVA_MAX_DAYS. */
export const OPENED_PERIOD_DAYS = [30, 60, 90] as const;
export type OpenedPeriodDays = (typeof OPENED_PERIOD_DAYS)[number];
export const DEFAULT_OPENED_PERIOD_DAYS: OpenedPeriodDays =
  EMPRESA_NOVA_MAX_DAYS as OpenedPeriodDays;

/** Dates for a last-N-days abertura period (openedTo stays empty so the end is today). */
export function datesOfOpenedPeriod(days: OpenedPeriodDays, today: Date = new Date()) {
  return { openedFrom: isoDateDaysAgo(today, days), openedTo: "" as const };
}

/** Returns 30, 60 or 90 when openedFrom matches that many days ago and openedTo is unset. */
export function openedPeriodOf(
  openedFrom: string,
  openedTo: string,
  today: Date = new Date(),
): OpenedPeriodDays | undefined {
  if (!openedFrom || openedTo) return undefined;
  return OPENED_PERIOD_DAYS.find((days) => isoDateDaysAgo(today, days) === openedFrom);
}

const digits = (value: string) => value.replace(/\D/g, "");

/** Splits a paste of CNPJs and names, one per line or comma. */
export function identifiersOf(text: string): { cnpjs?: string[]; names?: string[] } {
  const cnpjs: string[] = [];
  const names: string[] = [];
  for (const part of text.split(/[\n,;]+/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const only = digits(trimmed);
    if (only.length === 8 || only.length === 14) cnpjs.push(only);
    else if (trimmed.length >= 2) names.push(trimmed.slice(0, 120));
  }
  return {
    ...(cnpjs.length ? { cnpjs: cnpjs.slice(0, 200) } : {}),
    ...(names.length ? { names: names.slice(0, 50) } : {}),
  };
}

function identifiersText(cnpjs?: string[], names?: string[]): string {
  return [...(cnpjs ?? []), ...(names ?? [])].join("\n");
}
