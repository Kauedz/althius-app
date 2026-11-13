// What the workspace learns from the companies it won: the "Empresas ideais" group of the company profile
// (vault/company.md). The group is derived, never typed: it is rebuilt from the won accounts, so taking a win back
// is just a rebuild. Pure and deterministic, with no model in it.

import type { CompanyProfileItem } from "./company-profile.js";
import { parseCompanyProfile, writeCompanyProfile } from "./company-profile.js";

/** What the account record says about a won company. Anything it does not know is left out, never guessed. */
export interface WonCompany {
  name: string;
  sector?: string | null | undefined;
  size?: string | null | undefined;
  city?: string | null | undefined;
  state?: string | null | undefined;
}

/** Companies listed one by one; the pattern still counts every won company. */
export const IDEAL_COMPANIES_MAX_LISTED = 20;
/** A trait is a pattern once at least this many won companies share it. */
const PATTERN_MIN_COMPANIES = 2;
const LABEL_MAX = 30;

const clean = (value: string | null | undefined) => value?.replace(/\s+/g, " ").trim() ?? "";

function traitsOf(company: WonCompany): string[] {
  const place = [clean(company.city), clean(company.state)].filter(Boolean).join("/");
  return [clean(company.sector), clean(company.size), place].filter(Boolean);
}

function companyItem(company: WonCompany): CompanyProfileItem {
  const name = clean(company.name).replace(/:\s/g, " - ");
  const traits = traitsOf(company);
  if (traits.length === 0) return { text: name };
  // A label longer than the profile allows would read as text, so the name is cut to fit.
  const label = name.length > LABEL_MAX ? `${name.slice(0, LABEL_MAX - 1).trimEnd()}…` : name;
  return { label, text: traits.join(" · ") };
}

/** The most common value of a trait among the won companies, when at least two share it. */
function commonTrait(
  values: Array<string | null | undefined>,
): { value: string; count: number } | null {
  const counts = new Map<string, { value: string; count: number }>();
  for (const raw of values) {
    const value = clean(raw);
    if (!value) continue;
    const key = value.toLowerCase();
    const seen = counts.get(key);
    if (seen) seen.count += 1;
    else counts.set(key, { value, count: 1 });
  }
  // On a tie the one counted first (the most recent win) stays: the sort is stable.
  const top = [...counts.values()].sort((a, b) => b.count - a.count)[0];
  return top && top.count >= PATTERN_MIN_COMPANIES ? top : null;
}

/** The pattern of the won companies, in counts of what they share, or null while no trait repeats. */
function patternItem(companies: readonly WonCompany[]): CompanyProfileItem | null {
  const total = companies.length;
  const parts: string[] = [];
  const traits: Array<[string, Array<string | null | undefined>]> = [
    ["Setor", companies.map((company) => company.sector)],
    ["Porte", companies.map((company) => company.size)],
    ["Estado", companies.map((company) => company.state?.toUpperCase())],
  ];
  for (const [name, values] of traits) {
    const common = commonTrait(values);
    if (common) parts.push(`${name} ${common.value} (${common.count} de ${total})`);
  }
  return parts.length > 0 ? { label: "Padrão", text: parts.join("; ") } : null;
}

/**
 * The items of the group, newest win first as given: the pattern, then the companies. Nothing is invented: a trait the
 * records do not have is not written, and the pattern only shows what at least two companies share.
 */
export function idealCompanyItems(companies: readonly WonCompany[]): CompanyProfileItem[] {
  const named = companies.filter((company) => clean(company.name));
  const pattern = patternItem(named);
  return [
    ...(pattern ? [pattern] : []),
    ...named.slice(0, IDEAL_COMPANIES_MAX_LISTED).map(companyItem),
  ];
}

/** `markdown` with the "Empresas ideais" group rebuilt from the won companies; everything else in it is kept. */
export function withIdealCompanies(markdown: string, companies: readonly WonCompany[]): string {
  const profile = parseCompanyProfile(markdown);
  profile.nodes.ideal_companies = idealCompanyItems(companies);
  return writeCompanyProfile(markdown, profile);
}
