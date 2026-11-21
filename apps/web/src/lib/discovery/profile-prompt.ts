import type { CompanySize } from "@althius/contracts";
import { BRAZIL_STATES } from "@althius/contracts";
import type { CnaeActivityItem } from "@althius/contracts/cnae-synonyms";
import type { DiscoveryFilters } from "./filters";

/** The longest custom profile a search carries to the bot. */
export const MAX_PROFILE_PROMPT = 800;
const MAX_CNAES = 5;

const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Whole-phrase match on folded text, so "ti" never matches inside "atividade". */
function hasPhrase(haystack: string, phrase: string): boolean {
  const needle = fold(phrase);
  if (needle.length < 3) return false;
  return ` ${haystack} `.includes(` ${needle} `);
}

export type ProfileSuggestion =
  | { kind: "cnae"; code: string; label: string }
  | { kind: "state"; code: string; label: string }
  | { kind: "size"; code: CompanySize; label: string }
  | { kind: "branch"; code: "matriz" | "filial"; label: string }
  | { kind: "hasWebsite"; label: string }
  | { kind: "hasPhone"; label: string };

const SIZE_WORDS: { words: string[]; code: CompanySize; label: string }[] = [
  { words: ["mei", "microempreendedor"], code: "mei", label: "MEI" },
  {
    words: ["microempresa", "micro empresa", "micro empresas", "microempresas"],
    code: "me",
    label: "ME",
  },
  {
    words: ["pequena empresa", "pequenas empresas", "pequeno porte", "epp", "pequenas"],
    code: "epp",
    label: "EPP",
  },
  {
    words: [
      "media empresa",
      "medias empresas",
      "grande empresa",
      "grandes empresas",
      "medio porte",
      "grande porte",
      "industrias grandes",
    ],
    code: "demais",
    label: "Médio/grande porte",
  },
];

/**
 * Reads a free-text company profile ("distribuidoras de alimentos de médio porte em SP com site") into
 * filter suggestions the person can review as chips before searching. Only company (B2B) facts:
 * activity (CNAE), state, size, head office or branch, website and phone. Anything it cannot map
 * (niche, buying signals, tone) still reaches the bot as the custom profile, which it uses to
 * refine the search and rank what it finds.
 */
export function interpretProfilePrompt(
  prompt: string,
  activities: readonly CnaeActivityItem[],
): ProfileSuggestion[] {
  const text = fold(prompt);
  if (!text) return [];
  const out: ProfileSuggestion[] = [];

  const cnaes: ProfileSuggestion[] = [];
  for (const activity of activities) {
    if (cnaes.length >= MAX_CNAES) break;
    const terms = [activity.title, ...activity.synonyms];
    if (terms.some((term) => hasPhrase(text, term))) {
      cnaes.push({ kind: "cnae", code: activity.code, label: activity.title });
    }
  }
  out.push(...cnaes);

  const raw = ` ${prompt} `;
  for (const state of BRAZIL_STATES) {
    const byName = hasPhrase(text, state.name);
    // The two-letter code only counts in capitals and on its own ("em SP", "SP,"), never "es" or "to".
    const byCode = new RegExp(`[^A-Za-z]${state.code}[^A-Za-z]`).test(raw);
    if (byName || byCode) {
      out.push({ kind: "state", code: state.code, label: state.name });
      break;
    }
  }

  for (const size of SIZE_WORDS) {
    if (size.words.some((word) => hasPhrase(text, word))) {
      out.push({ kind: "size", code: size.code, label: size.label });
    }
  }
  if (hasPhrase(text, "matriz") || hasPhrase(text, "matrizes")) {
    out.push({ kind: "branch", code: "matriz", label: "Matriz" });
  } else if (hasPhrase(text, "filial") || hasPhrase(text, "filiais")) {
    out.push({ kind: "branch", code: "filial", label: "Filial" });
  }
  if (
    hasPhrase(text, "com site") ||
    hasPhrase(text, "tenham site") ||
    hasPhrase(text, "com website")
  ) {
    out.push({ kind: "hasWebsite", label: "Com site" });
  }
  if (hasPhrase(text, "com telefone") || hasPhrase(text, "tenham telefone")) {
    out.push({ kind: "hasPhone", label: "Com telefone" });
  }
  return out;
}

/** Applies the chosen suggestions on top of the current filters. */
export function applyProfileSuggestions(
  filters: DiscoveryFilters,
  suggestions: readonly ProfileSuggestion[],
): DiscoveryFilters {
  const next: DiscoveryFilters = {
    ...filters,
    cnaes: [...filters.cnaes],
    sizes: [...filters.sizes],
  };
  for (const item of suggestions) {
    switch (item.kind) {
      case "cnae":
        if (!next.cnaes.includes(item.code) && next.cnaes.length < 10) next.cnaes.push(item.code);
        break;
      case "state":
        if (next.state !== item.code) {
          next.state = item.code;
          next.cities = [];
          next.districts = [];
        }
        break;
      case "size":
        if (!next.sizes.includes(item.code)) next.sizes.push(item.code);
        break;
      case "branch":
        next.branch = item.code;
        break;
      case "hasWebsite":
        next.hasWebsite = true;
        break;
      case "hasPhone":
        next.hasPhone = true;
        break;
    }
  }
  return next;
}

export function suggestionKey(item: ProfileSuggestion): string {
  return "code" in item ? `${item.kind}:${item.code}` : item.kind;
}

/** A custom search saved by the person: the profile text and the filters it was run with. */
export type ProfilePreset = { id: string; name: string; prompt: string; filters: DiscoveryFilters };

const PRESETS_KEY = "althius:discovery-profile-presets";

export function readProfilePresets(): ProfilePreset[] {
  try {
    const raw = window.localStorage.getItem(PRESETS_KEY);
    const value: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(value)
      ? value.filter(
          (item): item is ProfilePreset =>
            typeof item === "object" &&
            item !== null &&
            typeof (item as ProfilePreset).id === "string" &&
            typeof (item as ProfilePreset).name === "string" &&
            typeof (item as ProfilePreset).prompt === "string",
        )
      : [];
  } catch {
    return [];
  }
}

export function writeProfilePresets(presets: readonly ProfilePreset[]): void {
  try {
    window.localStorage.setItem(PRESETS_KEY, JSON.stringify(presets.slice(0, 20)));
  } catch {
    // Storage may be full or blocked; presets are a convenience.
  }
}
