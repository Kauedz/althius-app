import type {
  AddCandidateInput,
  CompanyBaseFilter,
  CompanySize,
  CreateRoundInput,
  DescobertaCompany,
  DiscoverySegmentId,
  PostedWithin,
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
  // 1. Nome ou CNPJ (com busca em massa)
  nameInput: string;
  names: string[];
  cnpjs: string[];
  bulkText: string;
  // 2. Site / Domínio
  domainQuery: string;
  hasWebsiteOnly: boolean;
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
  // 16. Sinais
  signals: string[];
  allSignalsRequired: boolean;
  jobRoles: string[];
  postedWithin: PostedWithin | "";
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
  hasWebsiteOnly: false,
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
  hasPhone: "",
  hasEmailDomain: "",
  hasDebt: "",
  debtKind: "",
  debtMinInput: "",
  tradeMode: "",
  tradeYearInput: "",
  simplesAnnex: [],
  signals: [],
  allSignalsRequired: false,
  jobRoles: [],
  postedWithin: "",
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

/** Builds a validated CompanyBaseFilter payload for `descoberta.search` / `mapAggregates`. */
export function toCompanyBaseFilter(ui: DescobertaUiFilters): CompanyBaseFilter {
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
  const tradeYear = parseIntField(ui.tradeYearInput);

  const radiusCnpjDigits = ui.radiusFromCnpj.replace(/\D/g, "");
  const radiusKm = parseCompactNumber(ui.radiusKmInput);

  // Social channels: in "all" or "must_contain" mode (or when 1 channel is picked in "any" mode),
  // apply SQL-level boolean filters directly; multi-channel "any" (OU) is refined client-side.
  const applySocialOnServer =
    ui.socialMatchMode !== "any" || ui.socialChannels.filter((ch) => ch !== "x").length <= 1;
  const hasWebsite =
    ui.hasWebsiteOnly ||
    Boolean(ui.domainQuery.trim()) ||
    (applySocialOnServer && ui.socialChannels.includes("website"));
  const hasInstagram = applySocialOnServer && ui.socialChannels.includes("instagram");
  const hasLinkedin = applySocialOnServer && ui.socialChannels.includes("linkedin");
  const hasFacebook = applySocialOnServer && ui.socialChannels.includes("facebook");

  // Signals that map onto registry fields:
  let openedFrom = ui.openedFrom;
  const openedTo = ui.openedTo;
  if (!openedFrom && ui.newCompanyDays) {
    openedFrom = isoDateDaysAgo(new Date(), ui.newCompanyDays);
  } else if (!openedFrom && ui.signals.includes("nova-empresa-aberta")) {
    openedFrom = isoDateDaysAgo(new Date(), 30);
  }
  const effectiveBranch =
    ui.branch ||
    (ui.signals.includes("nova-filial-ou-sede") || ui.signals.includes("expansao-geografica")
      ? "filial"
      : "");

  const postalCodes = ui.postalCodes
    .map((cep) => cep.replace(/\D/g, ""))
    .filter((cep) => cep.length === 8)
    .slice(0, 50);

  const raw: Record<string, unknown> = {
    ...(ui.base === "ineditas" ? { excludeKnown: true } : {}),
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
    ...(effectiveBranch ? { branch: effectiveBranch } : {}),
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
    ...(ui.tradeMode === "importer" || ui.tradeMode === "both" ? { importer: true } : {}),
    ...(ui.tradeMode === "exporter" || ui.tradeMode === "both" ? { exporter: true } : {}),
    ...(tradeYear !== undefined && tradeYear >= 1997 && tradeYear <= 2100 ? { tradeYear } : {}),
    ...(hasWebsite ? { hasWebsite: true } : {}),
    ...(hasInstagram ? { hasInstagram: true } : {}),
    ...(hasLinkedin ? { hasLinkedin: true } : {}),
    ...(hasFacebook ? { hasFacebook: true } : {}),
    ...(triToBool(ui.hasPhone) === true ? { hasPhone: true } : {}),
    ...(triToBool(ui.hasEmailDomain) === true ? { hasEmailDomain: true } : {}),
    ...(radiusCnpjDigits.length === 14 && radiusKm && radiusKm > 0 && radiusKm <= 1000
      ? { radiusFromCnpj: radiusCnpjDigits, radiusKm }
      : {}),
  };

  const parsed = CompanyBaseFilterSchema.safeParse(raw);
  return parsed.success ? parsed.data : {};
}

/** Post-filters rows for UI-only refinements (domain substring, OU social match, X link). */
export function filterReturnedCompanies(
  items: readonly DescobertaCompany[],
  ui: DescobertaUiFilters,
): DescobertaCompany[] {
  const domainNeedle = ui.domainQuery.trim().toLowerCase();
  const multiAnySocial = ui.socialMatchMode === "any" && ui.socialChannels.length > 1;
  const wantsX = ui.socialChannels.includes("x") && ui.socialMatchMode !== "any";

  if (!domainNeedle && !multiAnySocial && !wantsX) return [...items];

  return items.filter((item) => {
    if (domainNeedle) {
      const host = bareDomain(item.website) ?? "";
      const emailHost = (item.emailDomain ?? "").toLowerCase();
      if (!host.includes(domainNeedle) && !emailHost.includes(domainNeedle)) return false;
    }
    if (wantsX) {
      // Enrichment currently stores website/instagram/linkedin/facebook; X is absent unless enriched.
      return false;
    }
    if (multiAnySocial) {
      const matchesOne = ui.socialChannels.some((channel) => {
        if (channel === "website") return Boolean(item.website);
        if (channel === "instagram") return Boolean(item.instagram);
        if (channel === "linkedin") return Boolean(item.linkedin);
        if (channel === "facebook") return Boolean(item.facebook);
        return false;
      });
      if (!matchesOne) return false;
    }
    return true;
  });
}

/** Counts active filter criteria for the "Filtros (n)" header badge. */
export function countActiveFilters(ui: DescobertaUiFilters): number {
  let count = 0;
  if (ui.base === "ineditas") count += 1;
  if (ui.nameInput.trim() || ui.names.length > 0 || ui.cnpjs.length > 0 || ui.bulkText.trim()) {
    count += 1;
  }
  if (ui.domainQuery.trim() || ui.hasWebsiteOnly) count += 1;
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
  if (ui.hasDebt || ui.debtKind || ui.debtMinInput.trim()) count += 1;
  if (ui.tradeMode || ui.tradeYearInput.trim()) count += 1;
  if (ui.simplesAnnex.length > 0) count += 1;
  if (ui.signals.length > 0) count += 1;
  return count;
}

/** Converts UI filters to `CreateRoundInput["criteria"]` when saving a search or running a live signal round. */
export function toRoundCriteria(ui: DescobertaUiFilters): CreateRoundInput["criteria"] {
  const base = toCompanyBaseFilter(ui);
  const firstSegment = ui.segments[0];
  const seg = firstSegment ? segmentById(firstSegment) : undefined;
  const queryText =
    ui.nameInput.trim() ||
    ui.names[0] ||
    seg?.pt ||
    (base.cnaes?.[0] ? `CNAE ${base.cnaes[0]}` : "Empresas ativas");

  return {
    query: queryText.slice(0, 300),
    ...(firstSegment ? { segment: firstSegment } : {}),
    ...(ui.signals[0] ? { signal: ui.signals[0] } : {}),
    ...(ui.signals.length > 1 ? { signals: ui.signals.slice(0, 6) } : {}),
    ...(ui.jobRoles.length > 0 ? { jobRoles: ui.jobRoles.slice(0, 6) } : {}),
    ...(ui.postedWithin ? { postedWithin: ui.postedWithin } : {}),
    ...(base.cnaes ? { cnaes: base.cnaes } : {}),
    ...(base.cnaeScope ? { cnaeScope: base.cnaeScope } : {}),
    ...(base.states?.[0] ? { state: base.states[0] } : {}),
    ...(base.cities ? { cities: base.cities } : {}),
    ...(base.districts ? { districts: base.districts } : {}),
    ...(base.excludeCities ? { excludeCities: base.excludeCities } : {}),
    ...(base.excludeDistricts ? { excludeDistricts: base.excludeDistricts } : {}),
    ...(base.sizes ? { sizes: base.sizes } : {}),
    ...(base.capitalMin !== undefined ? { capitalMin: base.capitalMin } : {}),
    ...(base.capitalMax !== undefined ? { capitalMax: base.capitalMax } : {}),
    ...(base.branch ? { branch: base.branch } : {}),
    ...(base.openedFrom ? { openedFrom: base.openedFrom } : {}),
    ...(base.openedTo ? { openedTo: base.openedTo } : {}),
    ...(base.simples !== undefined ? { simples: base.simples } : {}),
    ...(base.mei !== undefined ? { mei: base.mei } : {}),
    ...(base.legalNatureKind ? { legalNatureKind: base.legalNatureKind } : {}),
    ...(base.employeesMin !== undefined ? { employeesMin: base.employeesMin } : {}),
    ...(base.employeesMax !== undefined ? { employeesMax: base.employeesMax } : {}),
    ...(base.hasWebsite ? { hasWebsite: true } : {}),
    ...(base.hasPhone ? { hasPhone: true } : {}),
    country: "BR",
  };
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

export function loadRecentSearches(spaceKey: string): SavedDescobertaPreset[] {
  return readJsonStorage<SavedDescobertaPreset[]>(`${RECENT_STORAGE_PREFIX}${spaceKey}`, []);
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
  return readJsonStorage<SavedDescobertaPreset[]>(`${SAVED_STORAGE_PREFIX}${spaceKey}`, []);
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
