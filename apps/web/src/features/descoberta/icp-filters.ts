import type { CompanySize, DiscoverySegmentId, IcpGrifo } from "@althius/contracts";
import { DISCOVERY_SEGMENTS, segmentById } from "@althius/contracts";
import type { BrazilMacroRegion, DescobertaUiFilters } from "./filters-model";
import { DEFAULT_DESCOBERTA_FILTERS } from "./filters-model";

const UF_BY_NAME: ReadonlyArray<readonly [string, string]> = [
  ["rio grande do norte", "RN"],
  ["rio grande do sul", "RS"],
  ["mato grosso do sul", "MS"],
  ["distrito federal", "DF"],
  ["espirito santo", "ES"],
  ["santa catarina", "SC"],
  ["rio de janeiro", "RJ"],
  ["minas gerais", "MG"],
  ["mato grosso", "MT"],
  ["pernambuco", "PE"],
  ["sao paulo", "SP"],
  ["tocantins", "TO"],
  ["maranhao", "MA"],
  ["rondonia", "RO"],
  ["amazonas", "AM"],
  ["alagoas", "AL"],
  ["paraiba", "PB"],
  ["sergipe", "SE"],
  ["roraima", "RR"],
  ["parana", "PR"],
  ["bahia", "BA"],
  ["ceara", "CE"],
  ["goias", "GO"],
  ["piaui", "PI"],
  ["amapa", "AP"],
  ["acre", "AC"],
  ["para", "PA"],
];

const ALL_UFS = new Set(UF_BY_NAME.map(([, uf]) => uf));

const REGION_MATCHERS: ReadonlyArray<readonly [RegExp, BrazilMacroRegion]> = [
  [/\bcentro[\s-]?oeste\b/, "Centro-Oeste"],
  [/\bnordeste\b/, "Nordeste"],
  [/\bsudeste\b/, "Sudeste"],
  [/\bnorte\b/, "Norte"],
  [/\bsul\b/, "Sul"],
];

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

/** Extracts Brazilian UFs and macro-regions mentioned in free-form ICP geography text. */
export function parseIcpGeography(regionText: string): {
  states: string[];
  regions: BrazilMacroRegion[];
} {
  const states: string[] = [];
  const regions: BrazilMacroRegion[] = [];

  for (const match of regionText.matchAll(/\b([A-Z]{2})\b/g)) {
    const code = match[1];
    if (code && ALL_UFS.has(code)) states.push(code);
  }

  const folded = fold(regionText);
  // Also match lowercase state abbreviations when clearly comma/slash separated (e.g. "sp, rj, mg").
  for (const part of folded.split(/[,;/|]+/)) {
    const token = part.trim().toUpperCase();
    if (token.length === 2 && ALL_UFS.has(token)) states.push(token);
  }

  for (const [name, uf] of UF_BY_NAME) {
    if (new RegExp(`\\b${name}\\b`).test(folded)) states.push(uf);
  }

  for (const [pattern, region] of REGION_MATCHERS) {
    if (pattern.test(folded)) regions.push(region);
  }

  return { states: unique(states), regions: unique(regions) };
}

/** Extracts explicit CNAE codes and matching discovery segment ids from ICP industry/company text. */
export function parseIcpIndustry(text: string): {
  segments: DiscoverySegmentId[];
  primaryCnaes: string[];
} {
  const primaryCnaes: string[] = [];
  // Explicit formatted CNAEs like 6201-5/01 or "CNAE 4930"
  for (const match of text.matchAll(/\b(\d{4}-\d\/\d{2})\b/g)) {
    if (match[1]) primaryCnaes.push(match[1].replace(/\D/g, ""));
  }
  for (const match of text.matchAll(/cnae[s]?\s*[:#-]?\s*(\d{2,7})/gi)) {
    if (match[1]) primaryCnaes.push(match[1]);
  }

  const folded = fold(text);
  const scored: Array<{ id: DiscoverySegmentId; score: number }> = [];

  for (const segment of DISCOVERY_SEGMENTS) {
    const candidates = [
      fold(segment.pt),
      fold(segment.industry),
      ...fold(segment.terms).split(/\s+/),
    ].filter((token) => token.length >= 4);

    let score = 0;
    const ptFull = fold(segment.pt);
    if (ptFull.length >= 4 && folded.includes(ptFull)) {
      score += 4;
    }
    for (const token of unique(candidates)) {
      if (token.length < 4) continue;
      if (new RegExp(`\\b${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(folded)) {
        score += 1;
      }
    }
    if (score > 0) scored.push({ id: segment.id, score });
  }

  scored.sort((a, b) => b.score - a.score);
  const segments = scored.slice(0, 4).map((entry) => entry.id);

  return {
    segments,
    primaryCnaes: unique(primaryCnaes).slice(0, 10),
  };
}

/** Parses an integer range from free text like "50 a 500", "50-200", "acima de 100", "até 300". */
export function parseNumericRange(text: string): { min: string; max: string } {
  const cleaned = fold(text).replace(/\./g, "");
  if (!cleaned.trim()) return { min: "", max: "" };

  const between = cleaned.match(/(\d+)\s*(?:a|-|–|ate|to)\s*(\d+)/);
  if (between?.[1] && between[2]) {
    return { min: between[1], max: between[2] };
  }
  const minOnly = cleaned.match(/(?:acima de|mais de|minimo|>=?|\+)\s*(\d+)|(\d+)\s*\+/);
  if (minOnly?.[1] || minOnly?.[2]) {
    return { min: minOnly[1] ?? minOnly[2] ?? "", max: "" };
  }
  const maxOnly = cleaned.match(/(?:ate|menos de|maximo|<=?)\s*(\d+)/);
  if (maxOnly?.[1]) {
    return { min: "", max: maxOnly[1] };
  }
  return { min: "", max: "" };
}

/** Parses compact BRL revenue bounds like "5M a 50M", "acima de 2M", "500K - 3M". */
export function parseRevenueRange(text: string): { min: string; max: string } {
  const cleaned = text
    .replace(/r\$/gi, "")
    .replace(/milh(?:ao|ão|oes|ões)/gi, "M")
    .replace(/bilh(?:ao|ão|oes|ões)/gi, "B")
    .replace(/\bmil\b/gi, "K")
    .trim();
  if (!cleaned) return { min: "", max: "" };

  const token = "(\\d+(?:[.,]\\d+)?\\s*[kmbKMB]?)";
  const between = cleaned.match(new RegExp(`${token}\\s*(?:a|-|–|até|ate|to)\\s*${token}`, "i"));
  if (between?.[1] && between[2]) {
    return {
      min: between[1].replace(/\s+/g, "").toUpperCase(),
      max: between[2].replace(/\s+/g, "").toUpperCase(),
    };
  }
  const minOnly = cleaned.match(
    new RegExp(`(?:acima de|mais de|mínimo|minimo|>=?|\\+)\\s*${token}|${token}\\s*\\+`, "i"),
  );
  if (minOnly?.[1] || minOnly?.[2]) {
    return {
      min: (minOnly[1] ?? minOnly[2] ?? "").replace(/\s+/g, "").toUpperCase(),
      max: "",
    };
  }
  const maxOnly = cleaned.match(
    new RegExp(`(?:até|ate|menos de|máximo|maximo|<=?)\\s*${token}`, "i"),
  );
  if (maxOnly?.[1]) {
    return { min: "", max: maxOnly[1].replace(/\s+/g, "").toUpperCase() };
  }
  return { min: "", max: "" };
}

/** Extracts Federal Revenue porte hints (MEI, ME, EPP, Médio/Grande → Demais). */
export function parseCompanySizes(text: string): CompanySize[] {
  const folded = fold(text);
  const sizes: CompanySize[] = [];
  if (/\bmei\b/.test(folded)) sizes.push("mei");
  if (/\b(me|microempresa|micro)\b/.test(folded)) sizes.push("me");
  if (/\b(epp|pequeno porte|pequena)\b/.test(folded)) sizes.push("epp");
  if (/\b(demais|medio|media|grande|enterprise|mid-market|midmarket)\b/.test(folded)) {
    sizes.push("demais");
  }
  return unique(sizes);
}

export type IcpDiscoveryPreset = {
  filters: DescobertaUiFilters;
  summary: string;
  hasCriteria: boolean;
};

/** Translates the saved ICP (`vault/icp-grifo.md`) into ready-to-run Descoberta UI filters. */
export function icpToDescobertaFilters(grifo: IcpGrifo): IcpDiscoveryPreset {
  const org = grifo.organizacaoAlvo;
  const industrySource = [org.segmentoIndustria, org.tipoEmpresa].filter(Boolean).join(" · ");
  const { segments, primaryCnaes } = parseIcpIndustry(industrySource);
  const { states, regions } = parseIcpGeography(org.regiaoAtuacao);
  const employees = parseNumericRange(org.numeroColaboradores);
  const revenue = parseRevenueRange(org.receitaAnual);
  const sizes = parseCompanySizes(
    [org.tipoEmpresa, org.numeroColaboradores, org.receitaAnual].filter(Boolean).join(" "),
  );

  // Only fall back to free-text query when the segment text is short and did not map to structured segments/CNAEs.
  const rawSegment = org.segmentoIndustria.trim().split(/\n/)[0]?.trim() ?? "";
  const fallbackNameInput =
    segments.length === 0 &&
    primaryCnaes.length === 0 &&
    rawSegment.length > 0 &&
    rawSegment.length <= 60
      ? rawSegment
      : "";

  const filters: DescobertaUiFilters = {
    ...DEFAULT_DESCOBERTA_FILTERS,
    segments,
    primaryCnaes,
    states,
    regions,
    sizes,
    employeesMinInput: employees.min,
    employeesMaxInput: employees.max,
    revenueMinInput: revenue.min,
    revenueMaxInput: revenue.max,
    nameInput: fallbackNameInput,
  };

  const parts: string[] = [];
  if (segments.length > 0) {
    parts.push(
      segments
        .slice(0, 2)
        .map((id) => segmentById(id)?.pt ?? id)
        .join(", "),
    );
  } else if (primaryCnaes.length > 0) {
    parts.push(`CNAE ${primaryCnaes.slice(0, 2).join(", ")}`);
  } else if (fallbackNameInput) {
    parts.push(fallbackNameInput);
  }
  if (states.length > 0) parts.push(states.slice(0, 3).join(", "));
  else if (regions.length > 0) parts.push(regions.slice(0, 2).join(", "));
  if (employees.min || employees.max) {
    parts.push(`${employees.min || "0"}–${employees.max || "+"} func.`);
  }
  if (revenue.min || revenue.max) {
    parts.push(`R$ ${revenue.min || "0"}–${revenue.max || "+"}`);
  }

  const hasCriteria =
    segments.length > 0 ||
    primaryCnaes.length > 0 ||
    states.length > 0 ||
    regions.length > 0 ||
    sizes.length > 0 ||
    Boolean(employees.min || employees.max || revenue.min || revenue.max || fallbackNameInput);

  return {
    filters,
    summary: parts.join(" · "),
    hasCriteria,
  };
}

/** Merges the current Descoberta filters back into the saved ICP without erasing unrelated fields. */
export function applyDescobertaFiltersToIcp(current: IcpGrifo, ui: DescobertaUiFilters): IcpGrifo {
  const nextOrg = { ...current.organizacaoAlvo };

  const industryParts: string[] = [];
  for (const segId of ui.segments) {
    const seg = segmentById(segId);
    industryParts.push(seg ? seg.pt : segId);
  }
  for (const cnae of ui.primaryCnaes) {
    industryParts.push(`CNAE ${cnae}`);
  }
  if (industryParts.length === 0 && ui.nameInput.trim()) {
    industryParts.push(ui.nameInput.trim());
  }
  if (industryParts.length > 0) {
    nextOrg.segmentoIndustria = industryParts.join(", ");
  }

  const geoParts = [...ui.states, ...ui.regions, ...ui.cities.slice(0, 3)];
  if (geoParts.length > 0) {
    nextOrg.regiaoAtuacao = geoParts.join(", ");
  }

  if (ui.employeesMinInput.trim() || ui.employeesMaxInput.trim()) {
    nextOrg.numeroColaboradores =
      ui.employeesMinInput.trim() && ui.employeesMaxInput.trim()
        ? `${ui.employeesMinInput.trim()} a ${ui.employeesMaxInput.trim()}`
        : ui.employeesMinInput.trim()
          ? `Acima de ${ui.employeesMinInput.trim()}`
          : `Até ${ui.employeesMaxInput.trim()}`;
  }

  if (ui.revenueMinInput.trim() || ui.revenueMaxInput.trim()) {
    nextOrg.receitaAnual =
      ui.revenueMinInput.trim() && ui.revenueMaxInput.trim()
        ? `R$ ${ui.revenueMinInput.trim()} a ${ui.revenueMaxInput.trim()}`
        : ui.revenueMinInput.trim()
          ? `Acima de R$ ${ui.revenueMinInput.trim()}`
          : `Até R$ ${ui.revenueMaxInput.trim()}`;
  }

  if (ui.sizes.length > 0) {
    const sizeLabels: Record<CompanySize, string> = {
      mei: "MEI",
      me: "Microempresa (ME)",
      epp: "Pequeno porte (EPP)",
      demais: "Médio/Grande porte (Demais)",
    };
    nextOrg.tipoEmpresa = ui.sizes.map((s) => sizeLabels[s]).join(", ");
  }

  return {
    ...current,
    organizacaoAlvo: nextOrg,
  };
}
