import type { DiscoveryCriteria } from "@althius/contracts";

/** CNAE classes for recruitment, temporary labor, and HR supply (Receita). */
export const STAFFING_CNAE_PREFIXES = ["7810", "7820", "7830"] as const;

const STAFFING_NAME =
  /\b(rhf|recursos humanos|human resources|talentos|recrutamento|consultoria de rh|sele[cç][aã]o de pessoal|staffing|headhunter|head hunter|empregos?|randstad|michael page|robert half|alava|tem-se|people search|hunter de talentos)\b/i;

const STAFFING_EXACT = new Set([
  "top people",
  "empregga",
  "rhf talentos",
  "rhf talentos sao paulo",
  "rhf talentos são paulo",
  "rh shopping",
  "bm vagas",
]);

const STAFFING_ROLE =
  /\b(recrutador|recrutamento|talentos|headhunter|staffing|consultor(?:a)? de rh|analista de rh|recursos humanos)\b/i;

function foldName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function isStaffingAgencyName(name: string): boolean {
  const folded = foldName(name);
  if (!folded) return false;
  if (STAFFING_EXACT.has(folded)) return true;
  if (/(^|\s)rh(\s|$)/.test(folded)) return true;
  return STAFFING_NAME.test(folded);
}

export function isStaffingCnae(code: string | undefined): boolean {
  if (!code) return false;
  const digits = code.replace(/\D/g, "");
  return STAFFING_CNAE_PREFIXES.some((prefix) => digits.startsWith(prefix));
}

/** True when the round is itself looking for staffing / RH firms. */
export function staffingFiltersSelected(
  criteria: Pick<DiscoveryCriteria, "cnaes" | "jobRoles" | "query">,
): boolean {
  if ((criteria.cnaes ?? []).some((code) => isStaffingCnae(code))) return true;
  const roles = [...(criteria.jobRoles ?? []), criteria.query ?? ""];
  return roles.some((role) => STAFFING_ROLE.test(foldName(role)));
}

export function isExcludedStaffingCompany(
  company: { name: string; profile?: { cnae?: { code?: string } | undefined } | undefined },
  criteria: Pick<DiscoveryCriteria, "cnaes" | "jobRoles" | "query">,
): boolean {
  if (staffingFiltersSelected(criteria)) return false;
  return isStaffingAgencyName(company.name) || isStaffingCnae(company.profile?.cnae?.code);
}
