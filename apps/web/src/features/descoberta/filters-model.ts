import type {
  AddCandidateInput,
  CompanyBaseFilter,
  CompanySize,
  DescobertaCompany,
  DiscoverySegmentId,
  TrafficBand,
  WebTech,
} from "@althius/contracts";
import { CompanyBaseFilterSchema, isoDateDaysAgo, segmentById } from "@althius/contracts";
import { revenueCeilings } from "../../lib/discovery/revenue-bands";
import { getCnaeHierarchy } from "./cnae-hierarchy";
import { bareDomain, formatCnpjDisplay, parseBulkIdentifiers, parseCompactNumber } from "./format";

export type BrazilMacroRegion = "Norte" | "Nordeste" | "Centro-Oeste" | "Sudeste" | "Sul";

export const BRAZIL_REGION_STATES: Readonly<Record<BrazilMacroRegion, readonly string[]>> = {
  Norte: ["AC", "AM", "AP", "PA", "RO", "RR", "TO"],
  Nordeste: ["AL", "BA", "CE", "MA", "PB", "PE", "PI", "RN", "SE"],
  "Centro-Oeste": ["DF", "GO", "MS", "MT"],
  Sudeste: ["ES", "MG", "RJ", "SP"],
  Sul: ["PR", "RS", "SC"],
};

export type DescobertaBaseId = "receita" | "ineditas";
export type SocialChannel = "instagram" | "facebook" | "linkedin" | "website" | "x";
export type SocialMatchMode = "must_contain" | "any" | "all";
export type TradeMode = "" | "importer" | "exporter" | "both";
export type TriBool = "" | "yes" | "no";

export interface DescobertaUiFilters {
  base: DescobertaBaseId;
  /** Hide companies already in Minhas Contas. */
  hideAccounts?: boolean;
  // 1. Nome ou CNPJ (com busca em massa)
  nameInput: string;
  names: string[];
  cnpjs: string[];
  bulkText: string;
  // 2. Site / Domínio
  domainQuery: string;
  // 3. Situação e Abertura
  situations: string[];
  openedFrom: string;
  openedTo: string;
  // 4. Segmento
  segments: DiscoverySegmentId[];
  // 5. CNAE Primário (5 níveis)
  primaryCnaes: string[];
  // 6. CNAE Secundário
  secondaryCnaes: string[];
  // 7. Faixa de Faturamento Anual (R$ min/máx, aceita 500K/3,5M)
  revenueMinInput: string;
  revenueMaxInput: string;
  // 8. Faixa de Funcionários
  employeesMinInput: string;
  employeesMaxInput: string;
  // 9. Porte (Simples, MEI, qtd filiais, capital social, natureza, matriz/filial)
  sizes: CompanySize[];
  legalNatureKind: "" | "privada" | "publica" | "sem_fins_lucrativos";
  branch: "" | "matriz" | "filial";
  simples: TriBool;
  mei: TriBool;
  branchCountMinInput: string;
  branchCountMaxInput: string;
  capitalMinInput: string;
  capitalMaxInput: string;
  // 10. Localização (UF, região, município, bairro, CEP, raio km de um CNPJ)
  regions: BrazilMacroRegion[];
  states: string[];
  cities: string[];
  excludeCities: string[];
  districts: string[];
  excludeDistricts: string[];
  postalCodes: string[];
  radiusFromCnpj: string;
  radiusKmInput: string;
  // 11. Sócios (nome, qualificação, qtd, estrangeiro)
  partnerName: string;
  partnerQualification: string;
  partnerCountMinInput: string;
  partnerCountMaxInput: string;
  foreignPartner: TriBool;
  // 12. Contatos e Redes Sociais (Instagram, Facebook, LinkedIn, Site, X; deve conter/ou/e)
  socialChannels: SocialChannel[];
  socialMatchMode: SocialMatchMode;
  /** The site's audience band (any of these) and the technologies on its homepage (any of these). */
  trafficBands: TrafficBand[];
  techs: WebTech[];
  hasPhone: TriBool;
  hasEmailDomain: TriBool;
  // 13. Dívidas Públicas (total, FGTS, previdenciária, não previdenciária)
  hasDebt: TriBool;
  debtKind: "" | "fgts" | "previdenciaria" | "naoPrevidenciaria";
  debtMinInput: string;
  // 14. Comércio Exterior (importa/exporta/ambos, ano)
  tradeMode: TradeMode;
  tradeYearInput: string;
  // 15. Tributação (anexo do Simples I–V)
  simplesAnnex: number[];
  // 16. Empresas abertas há pouco
  newCompanyDays: 30 | 60 | 90 | null;
}

/** Empty unrestricted filter state ("Filtros básicos" turned OFF). */
export const EMPTY_DESCOBERTA_FILTERS: DescobertaUiFilters = {
  base: "receita",
  nameInput: "",
  names: [],
  cnpjs: [],
  bulkText: "",
  domainQuery: "",
  situations: [],
  openedFrom: "",
  openedTo: "",
  segments: [],
  primaryCnaes: [],
  secondaryCnaes: [],
  revenueMinInput: "",
  revenueMaxInput: "",
  employeesMinInput: "",
  employeesMaxInput: "",
  sizes: [],
  legalNatureKind: "",
  branch: "",
  simples: "",
  mei: "",
  branchCountMinInput: "",
  branchCountMaxInput: "",
  capitalMinInput: "",
  capitalMaxInput: "",
  regions: [],
  states: [],
  cities: [],
  excludeCities: [],
  districts: [],
  excludeDistricts: [],
  postalCodes: [],
  radiusFromCnpj: "",
  radiusKmInput: "",
  partnerName: "",
  partnerQualification: "",
  partnerCountMinInput: "",
  partnerCountMaxInput: "",
  foreignPartner: "",
  socialChannels: [],
  socialMatchMode: "must_contain",
  trafficBands: [],
  techs: [],
  hasPhone: "",
  hasEmailDomain: "",
  hasDebt: "",
  debtKind: "",
  debtMinInput: "",
  tradeMode: "",
  tradeYearInput: "",
  simplesAnnex: [],
  newCompanyDays: null,
};

/** Default state with "Filtros básicos" ON (Ativa, Privada, Matriz). */
export const DEFAULT_DESCOBERTA_FILTERS: DescobertaUiFilters = {
  ...EMPTY_DESCOBERTA_FILTERS,
  situations: ["02"],
  legalNatureKind: "privada",
  branch: "matriz",
};

/** Whether "Filtros básicos" (Ativa + Privada + Matriz) is currently active. */
export function isBasicFiltersActive(ui: DescobertaUiFilters): boolean {
  return ui.situations.includes("02") && ui.legalNatureKind === "privada" && ui.branch === "matriz";
}

/** Toggles "Filtros básicos" (Ativa, Privada, Matriz) on or off. */
export function withBasicFilters(ui: DescobertaUiFilters, on: boolean): DescobertaUiFilters {
  if (on) {
    return {
      ...ui,
      situations: ui.situations.includes("02") ? ui.situations : ["02", ...ui.situations],
      legalNatureKind: "privada",
      branch: "matriz",
    };
  }
  return {
    ...ui,
    situations: ui.situations.filter((code) => code !== "02"),
    legalNatureKind: ui.legalNatureKind === "privada" ? "" : ui.legalNatureKind,
    branch: ui.branch === "matriz" ? "" : ui.branch,
  };
}

/** Maps a BRL min/max annual revenue filter onto overlapping Receita Federal porte bands. */
export function sizesForRevenueBounds(
  minBrl: number | undefined,
  maxBrl: number | undefined,
  year: number = new Date().getFullYear(),
): CompanySize[] {
  if (minBrl === undefined && maxBrl === undefined) return [];
  const ceilings = revenueCeilings(year);
  const bands: ReadonlyArray<{ size: CompanySize; low: number; high: number }> = [
    { size: "mei", low: 0, high: ceilings.mei },
    { size: "me", low: ceilings.mei, high: ceilings.me },
    { size: "epp", low: ceilings.me, high: ceilings.epp },
    { size: "demais", low: ceilings.epp, high: Number.POSITIVE_INFINITY },
  ];
  return bands
    .filter((band) => {
      if (minBrl !== undefined && band.high < minBrl) return false;
      if (maxBrl !== undefined && band.low > maxBrl) return false;
      return true;
    })
    .map((band) => band.size);
}

function triToBool(value: TriBool): boolean | undefined {
  if (value === "yes") return true;
  if (value === "no") return false;
  return undefined;
}

function parseIntField(raw: string): number | undefined {
  const num = parseCompactNumber(raw);
  return num !== undefined ? Math.max(0, Math.floor(num)) : undefined;
}

export type CompanyBaseFilterResult =
  | { ok: true; filter: CompanyBaseFilter }
  | { ok: false; fields: string[] };

/**
 * Validates the panel's filters into a CompanyBaseFilter. An invalid filter is reported, never dropped:
 * dropping it would search the whole base.
 */
export function buildCompanyBaseFilter(ui: DescobertaUiFilters): CompanyBaseFilterResult {
  const hierarchy = getCnaeHierarchy();
  const bulk = parseBulkIdentifiers(ui.bulkText);
  const inlineDigits = ui.nameInput.replace(/\D/g, "");
  const inlineIsCnpj =
    /^[\d.\-/\s]+$/.test(ui.nameInput.trim()) &&
    (inlineDigits.length === 8 || inlineDigits.length === 14);

  const allCnpjs = [
    ...new Set([
      ...ui.cnpjs.map((item) => item.replace(/\D/g, "")),
      ...bulk.cnpjs,
      ...(inlineIsCnpj ? [inlineDigits] : []),
    ]),
  ]
    .filter((code) => code.length === 8 || code.length === 14)
    .slice(0, 200);

  const inlineName = !inlineIsCnpj && ui.nameInput.trim().length >= 2 ? [ui.nameInput.trim()] : [];
  const allNames = [...new Set([...ui.names, ...bulk.names, ...inlineName])]
    .filter((name) => name.trim().length >= 2)
    .slice(0, 50);

  const segmentPrefixes = ui.segments.flatMap((segId) => segmentById(segId)?.cnaes ?? []);
  const primaryExpanded = hierarchy.expandToPrefixes(ui.primaryCnaes, 25);
  const secondaryExpanded = hierarchy.expandToPrefixes(ui.secondaryCnaes, 25);
  const combinedCnaes = [
    ...new Set([...primaryExpanded, ...secondaryExpanded, ...segmentPrefixes]),
  ].slice(0, 25);

  const cnaeScope: "primary" | "any" | undefined =
    combinedCnaes.length === 0
      ? undefined
      : secondaryExpanded.length > 0
        ? "any"
        : primaryExpanded.length > 0
          ? "primary"
          : "any";

  const regionStates = ui.regions.flatMap((reg) => BRAZIL_REGION_STATES[reg] ?? []);
  const combinedStates = [...new Set([...ui.states, ...regionStates])].slice(0, 27);

  const revMin = parseCompactNumber(ui.revenueMinInput);
  const revMax = parseCompactNumber(ui.revenueMaxInput);
  const revSizes = sizesForRevenueBounds(revMin, revMax);
  const effectiveSizes: CompanySize[] =
    ui.sizes.length > 0 && revSizes.length > 0
      ? ui.sizes.filter((size) => revSizes.includes(size))
      : ui.sizes.length > 0
        ? ui.sizes
        : revSizes;

  const employeesMin = parseIntField(ui.employeesMinInput);
  const employeesMax = parseIntField(ui.employeesMaxInput);
  const branchCountMin = parseIntField(ui.branchCountMinInput);
  const branchCountMax = parseIntField(ui.branchCountMaxInput);
  const capitalMin = parseCompactNumber(ui.capitalMinInput);
  const capitalMax = parseCompactNumber(ui.capitalMaxInput);
  const partnerCountMin = parseIntField(ui.partnerCountMinInput);
  const partnerCountMax = parseIntField(ui.partnerCountMaxInput);
  const debtMin = parseCompactNumber(ui.debtMinInput);

  const radiusCnpjDigits = ui.radiusFromCnpj.replace(/\D/g, "");
  const radiusKm = parseCompactNumber(ui.radiusKmInput);

  // Social channels run on the server: "todos"/"deve conter" need each channel, "qualquer" (OU) needs one.
  // X is not collected by the enrichment yet, so it is offered as "em breve" and never sent.
  const channels = ui.socialChannels.filter(
    (ch): ch is "website" | "instagram" | "linkedin" | "facebook" => ch !== "x",
  );
  const anyMode = ui.socialMatchMode === "any" && channels.length > 1;
  const hasWebsite = !anyMode && channels.includes("website");
  const hasInstagram = !anyMode && channels.includes("instagram");
  const hasLinkedin = !anyMode && channels.includes("linkedin");
  const hasFacebook = !anyMode && channels.includes("facebook");
  const domain = ui.domainQuery.trim();

  let openedFrom = ui.openedFrom;
  const openedTo = ui.openedTo;
  if (!openedFrom && ui.newCompanyDays) {
    openedFrom = isoDateDaysAgo(new Date(), ui.newCompanyDays);
  }

  const postalCodes = ui.postalCodes
    .map((cep) => cep.replace(/\D/g, ""))
    .filter((cep) => cep.length === 8)
    .slice(0, 50);

  const raw: Record<string, unknown> = {
    ...(ui.base === "ineditas" ? { excludeKnown: true } : {}),
    ...(ui.hideAccounts ? { hideAccounts: true } : {}),
    ...(combinedCnaes.length > 0 ? { cnaes: combinedCnaes, cnaeScope } : {}),
    ...(combinedStates.length > 0 ? { states: combinedStates } : {}),
    ...(ui.cities.length > 0 ? { cities: ui.cities.slice(0, 30) } : {}),
    ...(ui.excludeCities.length > 0 ? { excludeCities: ui.excludeCities.slice(0, 30) } : {}),
    ...(ui.districts.length > 0 ? { districts: ui.districts.slice(0, 20) } : {}),
    ...(ui.excludeDistricts.length > 0
      ? { excludeDistricts: ui.excludeDistricts.slice(0, 30) }
      : {}),
    ...(postalCodes.length > 0 ? { postalCodes } : {}),
    ...(ui.legalNatureKind ? { legalNatureKind: ui.legalNatureKind } : {}),
    ...(ui.situations.length > 0 ? { situations: ui.situations.slice(0, 6) } : {}),
    ...(allCnpjs.length > 0 ? { cnpjs: allCnpjs } : {}),
    ...(allNames.length > 0 ? { names: allNames } : {}),
    ...(ui.partnerName.trim().length >= 2 ? { partnerName: ui.partnerName.trim() } : {}),
    ...(ui.partnerQualification.trim()
      ? { partnerQualification: ui.partnerQualification.trim() }
      : {}),
    ...(partnerCountMin !== undefined ? { partnerCountMin } : {}),
    ...(partnerCountMax !== undefined ? { partnerCountMax } : {}),
    ...(triToBool(ui.foreignPartner) !== undefined
      ? { foreignPartner: triToBool(ui.foreignPartner) }
      : {}),
    ...(ui.branch ? { branch: ui.branch } : {}),
    ...(branchCountMin !== undefined ? { branchCountMin } : {}),
    ...(branchCountMax !== undefined ? { branchCountMax } : {}),
    ...(openedFrom ? { openedFrom } : {}),
    ...(openedTo ? { openedTo } : {}),
    ...(capitalMin !== undefined ? { capitalMin } : {}),
    ...(capitalMax !== undefined ? { capitalMax } : {}),
    ...(effectiveSizes.length > 0 && effectiveSizes.length < 4 ? { sizes: effectiveSizes } : {}),
    ...(triToBool(ui.simples) !== undefined ? { simples: triToBool(ui.simples) } : {}),
    ...(triToBool(ui.mei) !== undefined ? { mei: triToBool(ui.mei) } : {}),
    ...(employeesMin !== undefined ? { employeesMin } : {}),
    ...(employeesMax !== undefined ? { employeesMax } : {}),
    ...(ui.simplesAnnex.length > 0 ? { simplesAnnex: ui.simplesAnnex.slice(0, 5) } : {}),
    ...(triToBool(ui.hasDebt) !== undefined ? { hasDebt: triToBool(ui.hasDebt) } : {}),
    ...(ui.debtKind ? { debtKind: ui.debtKind } : {}),
    ...(debtMin !== undefined ? { debtMin } : {}),
    // Comércio exterior is "em breve": the MDIC list is discontinued, so it is never sent (it only gave 0 rows).
    ...(hasWebsite ? { hasWebsite: true } : {}),
    ...(hasInstagram ? { hasInstagram: true } : {}),
    ...(hasLinkedin ? { hasLinkedin: true } : {}),
    ...(hasFacebook ? { hasFacebook: true } : {}),
    ...(anyMode ? { socialAny: channels } : {}),
    ...(ui.trafficBands.length > 0 ? { trafficBand: ui.trafficBands } : {}),
    ...(ui.techs.length > 0 ? { techs: ui.techs } : {}),
    ...(domain ? { domain } : {}),
    ...(triToBool(ui.hasPhone) === true ? { hasPhone: true } : {}),
    ...(triToBool(ui.hasEmailDomain) === true ? { hasEmailDomain: true } : {}),
    ...(radiusCnpjDigits.length === 14 && radiusKm && radiusKm > 0 && radiusKm <= 1000
      ? { radiusFromCnpj: radiusCnpjDigits, radiusKm }
      : {}),
  };

  const parsed = CompanyBaseFilterSchema.safeParse(raw);
  if (parsed.success) return { ok: true, filter: parsed.data };
  const fields = [
    ...new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? "filters"))),
  ];
  return { ok: false, fields };
}

/** A filter the base cannot take: which fields (CompanyBaseFilter keys) are wrong. */
export class DescobertaFilterError extends Error {
  constructor(readonly fields: string[]) {
    super(`Invalid Descoberta filters: ${fields.join(", ")}`);
    this.name = "DescobertaFilterError";
  }
}

/** Builds a validated CompanyBaseFilter payload for `descoberta.search` / `mapAggregates`; throws when invalid. */
export function toCompanyBaseFilter(ui: DescobertaUiFilters): CompanyBaseFilter {
  const result = buildCompanyBaseFilter(ui);
  if (!result.ok) throw new DescobertaFilterError(result.fields);
  return result.filter;
}

/** Counts active filter criteria for the "Filtros (n)" header badge. */
export function countActiveFilters(ui: DescobertaUiFilters): number {
  let count = 0;
  if (ui.base === "ineditas") count += 1;
  if (ui.hideAccounts) count += 1;
  if (ui.nameInput.trim() || ui.names.length > 0 || ui.cnpjs.length > 0 || ui.bulkText.trim()) {
    count += 1;
  }
  if (ui.domainQuery.trim()) count += 1;
  if (ui.situations.length > 0) count += 1;
  if (ui.openedFrom || ui.openedTo || ui.newCompanyDays) count += 1;
  if (ui.segments.length > 0) count += 1;
  if (ui.primaryCnaes.length > 0) count += 1;
  if (ui.secondaryCnaes.length > 0) count += 1;
  if (ui.revenueMinInput.trim() || ui.revenueMaxInput.trim()) count += 1;
  if (ui.employeesMinInput.trim() || ui.employeesMaxInput.trim()) count += 1;
  if (ui.sizes.length > 0) count += 1;
  if (ui.legalNatureKind) count += 1;
  if (ui.branch) count += 1;
  if (ui.simples) count += 1;
  if (ui.mei) count += 1;
  if (ui.branchCountMinInput.trim() || ui.branchCountMaxInput.trim()) count += 1;
  if (ui.capitalMinInput.trim() || ui.capitalMaxInput.trim()) count += 1;
  if (
    ui.regions.length > 0 ||
    ui.states.length > 0 ||
    ui.cities.length > 0 ||
    ui.excludeCities.length > 0 ||
    ui.districts.length > 0 ||
    ui.excludeDistricts.length > 0 ||
    ui.postalCodes.length > 0 ||
    (ui.radiusFromCnpj.replace(/\D/g, "").length === 14 && ui.radiusKmInput.trim())
  ) {
    count += 1;
  }
  if (
    ui.partnerName.trim() ||
    ui.partnerQualification.trim() ||
    ui.partnerCountMinInput.trim() ||
    ui.partnerCountMaxInput.trim() ||
    ui.foreignPartner
  ) {
    count += 1;
  }
  if (ui.socialChannels.length > 0 || ui.hasPhone || ui.hasEmailDomain) count += 1;
  if (ui.trafficBands.length > 0 || ui.techs.length > 0) count += 1;
  if (ui.hasDebt || ui.debtKind || ui.debtMinInput.trim()) count += 1;
  if (ui.simplesAnnex.length > 0) count += 1;
  return count;
}

/** Converts a `DescobertaCompany` row into `AddCandidateInput` for sending to Contas or Exclusions. */
export function candidateInputOfCompany(company: DescobertaCompany): AddCandidateInput {
  const name =
    company.tradeName?.trim() || company.legalName?.trim() || formatCnpjDisplay(company.cnpj);
  const domain = bareDomain(company.website);
  return {
    name: name.slice(0, 200),
    cnpj: company.cnpj,
    ...(domain ? { domain } : {}),
    ...(company.cnaeText ? { segment: company.cnaeText.slice(0, 120) } : {}),
    location: {
      ...(company.street ? { street: company.street } : {}),
      ...(company.number ? { number: company.number } : {}),
      ...(company.district ? { district: company.district } : {}),
      ...(company.postalCode ? { postalCode: company.postalCode } : {}),
      city: company.city,
      state: company.state,
      country: "BR",
      ...(company.latitude !== null && company.longitude !== null
        ? { latitude: company.latitude, longitude: company.longitude }
        : {}),
    },
  };
}

export interface SavedDescobertaPreset {
  id: string;
  name: string;
  savedAt: string;
  filters: DescobertaUiFilters;
}

const RECENT_STORAGE_PREFIX = "althius.descoberta.recent.";
const SAVED_STORAGE_PREFIX = "althius.descoberta.saved.";
const TAGS_STORAGE_PREFIX = "althius.descoberta.tags.";

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    if (typeof window === "undefined" || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key: string, value: unknown): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors.
  }
}

/**
 * "Only companies with a website" used to be a switch of its own beside the Site channel. A search saved with it
 * keeps meaning the same thing: the Site channel is added, so no hidden filter is left behind.
 */
function withoutWebsiteSwitch(preset: SavedDescobertaPreset): SavedDescobertaPreset {
  const { hasWebsiteOnly, ...saved } = preset.filters as DescobertaUiFilters & {
    hasWebsiteOnly?: boolean;
  };
  // A search saved before a filter existed has no value for it: it starts empty instead of breaking the panel.
  const filters: DescobertaUiFilters = { ...EMPTY_DESCOBERTA_FILTERS, ...saved };
  if (!hasWebsiteOnly) return { ...preset, filters };
  const channels = filters.socialChannels ?? [];
  return {
    ...preset,
    filters: {
      ...filters,
      socialChannels: channels.includes("website") ? channels : [...channels, "website"],
    },
  };
}

export function loadRecentSearches(spaceKey: string): SavedDescobertaPreset[] {
  return readJsonStorage<SavedDescobertaPreset[]>(`${RECENT_STORAGE_PREFIX}${spaceKey}`, []).map(
    withoutWebsiteSwitch,
  );
}

export function pushRecentSearch(
  spaceKey: string,
  name: string,
  filters: DescobertaUiFilters,
): SavedDescobertaPreset[] {
  const existing = loadRecentSearches(spaceKey).filter((item) => item.name !== name);
  const next: SavedDescobertaPreset[] = [
    {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name,
      savedAt: new Date().toISOString(),
      filters,
    },
    ...existing,
  ].slice(0, 6);
  writeJsonStorage(`${RECENT_STORAGE_PREFIX}${spaceKey}`, next);
  return next;
}

export function loadSavedPresets(spaceKey: string): SavedDescobertaPreset[] {
  return readJsonStorage<SavedDescobertaPreset[]>(`${SAVED_STORAGE_PREFIX}${spaceKey}`, []).map(
    withoutWebsiteSwitch,
  );
}

export function saveFilterPreset(
  spaceKey: string,
  name: string,
  filters: DescobertaUiFilters,
): SavedDescobertaPreset[] {
  const existing = loadSavedPresets(spaceKey);
  const next: SavedDescobertaPreset[] = [
    {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: name.trim(),
      savedAt: new Date().toISOString(),
      filters,
    },
    ...existing.filter((item) => item.name.toLowerCase() !== name.trim().toLowerCase()),
  ].slice(0, 25);
  writeJsonStorage(`${SAVED_STORAGE_PREFIX}${spaceKey}`, next);
  return next;
}

export function deleteSavedPreset(spaceKey: string, id: string): SavedDescobertaPreset[] {
  const next = loadSavedPresets(spaceKey).filter((item) => item.id !== id);
  writeJsonStorage(`${SAVED_STORAGE_PREFIX}${spaceKey}`, next);
  return next;
}

export function loadCompanyTags(spaceKey: string): Record<string, string[]> {
  return readJsonStorage<Record<string, string[]>>(`${TAGS_STORAGE_PREFIX}${spaceKey}`, {});
}

export function setCompanyTagsMap(spaceKey: string, next: Record<string, string[]>): void {
  writeJsonStorage(`${TAGS_STORAGE_PREFIX}${spaceKey}`, next);
}

/** Decodes a base64url-encoded CompanyBaseFilter from `/app/contas?f=...`, returning undefined if invalid. */
export function decodeDescobertaUrlFilters(raw: string | null): CompanyBaseFilter | undefined {
  if (!raw || raw.length > 4_000) return undefined;
  try {
    const normalized = raw.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (ch) => ch.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    const parsed = CompanyBaseFilterSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** Hydrates the Descobrir filter panel UI state from a validated CompanyBaseFilter. */
export function uiFiltersFromCompanyBaseFilter(base: CompanyBaseFilter): DescobertaUiFilters {
  const states = [...new Set([...(base.states ?? []), ...(base.state ? [base.state] : [])])];
  const cities = [...new Set([...(base.cities ?? []), ...(base.city ? [base.city] : [])])];
  const socialChannels: SocialChannel[] = [];
  if (base.hasWebsite) socialChannels.push("website");
  if (base.hasInstagram) socialChannels.push("instagram");
  if (base.hasLinkedin) socialChannels.push("linkedin");
  if (base.hasFacebook) socialChannels.push("facebook");
  const tradeMode: TradeMode =
    base.importer && base.exporter
      ? "both"
      : base.importer
        ? "importer"
        : base.exporter
          ? "exporter"
          : "";
  return {
    ...DEFAULT_DESCOBERTA_FILTERS,
    base: base.excludeKnown ? "ineditas" : "receita",
    ...(base.hideAccounts ? { hideAccounts: true } : {}),
    nameInput: base.query ?? "",
    names: base.names ?? [],
    cnpjs: base.cnpjs ?? [],
    domainQuery: base.domain ?? "",
    situations: base.situations ?? DEFAULT_DESCOBERTA_FILTERS.situations,
    openedFrom: base.openedFrom ?? "",
    openedTo: base.openedTo ?? "",
    primaryCnaes: base.cnaes ?? [],
    employeesMinInput: base.employeesMin !== undefined ? String(base.employeesMin) : "",
    employeesMaxInput: base.employeesMax !== undefined ? String(base.employeesMax) : "",
    sizes: base.sizes ?? [],
    legalNatureKind: base.legalNatureKind ?? "",
    branch: base.branch ?? "",
    simples: base.simples === true ? "yes" : base.simples === false ? "no" : "",
    mei: base.mei === true ? "yes" : base.mei === false ? "no" : "",
    branchCountMinInput: base.branchCountMin !== undefined ? String(base.branchCountMin) : "",
    branchCountMaxInput: base.branchCountMax !== undefined ? String(base.branchCountMax) : "",
    capitalMinInput: base.capitalMin !== undefined ? String(base.capitalMin) : "",
    capitalMaxInput: base.capitalMax !== undefined ? String(base.capitalMax) : "",
    states,
    cities,
    excludeCities: base.excludeCities ?? [],
    districts: base.districts ?? [],
    excludeDistricts: base.excludeDistricts ?? [],
    postalCodes: base.postalCodes ?? [],
    radiusFromCnpj: base.radiusFromCnpj ?? "",
    radiusKmInput: base.radiusKm !== undefined ? String(base.radiusKm) : "",
    partnerName: base.partnerName ?? "",
    partnerQualification: base.partnerQualification ?? "",
    partnerCountMinInput: base.partnerCountMin !== undefined ? String(base.partnerCountMin) : "",
    partnerCountMaxInput: base.partnerCountMax !== undefined ? String(base.partnerCountMax) : "",
    foreignPartner:
      base.foreignPartner === true ? "yes" : base.foreignPartner === false ? "no" : "",
    socialChannels:
      base.socialAny && base.socialAny.length > 0 ? [...base.socialAny] : socialChannels,
    socialMatchMode: base.socialAny && base.socialAny.length > 0 ? "any" : "must_contain",
    trafficBands: base.trafficBand ?? [],
    techs: base.techs ?? [],
    hasPhone: base.hasPhone === true ? "yes" : base.hasPhone === false ? "no" : "",
    hasEmailDomain:
      base.hasEmailDomain === true ? "yes" : base.hasEmailDomain === false ? "no" : "",
    hasDebt: base.hasDebt === true ? "yes" : base.hasDebt === false ? "no" : "",
    debtKind: base.debtKind ?? "",
    debtMinInput: base.debtMin !== undefined ? String(base.debtMin) : "",
    tradeMode,
    tradeYearInput: base.tradeYear !== undefined ? String(base.tradeYear) : "",
    simplesAnnex: base.simplesAnnex ?? [],
  };
}
