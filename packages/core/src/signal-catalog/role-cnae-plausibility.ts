import { resolveSegment, segmentForCnaes } from "@althius/contracts";
import type { RoleFamilyId } from "./discovery-role-families.js";
import { familyOfRole } from "./discovery-role-families.js";
import { SIGNAL_DISCOVERY_RECIPES } from "./uses.js";

type PlausibilityScore = 0 | 1 | 2 | 3;

export type RoleCnaeStatus = "ok" | "low" | "implausible";

export type RoleCnaeCheck = {
  status: RoleCnaeStatus;
  score: PlausibilityScore;
  divisions: string[];
  families: RoleFamilyId[];
  reason?: "implausible_sector";
  message?: string;
  guidance?: string;
  suggestions: string[];
};

export type RoleCnaeInput = {
  signal?: string | null;
  roles?: readonly string[] | null;
  jobRoles?: readonly string[] | null;
  cnaes?: readonly string[] | null;
  cnaeCodes?: readonly string[] | null;
  segment?: string | null;
  segmentId?: string | null;
};

const DEFAULT_SCORE: Readonly<Record<RoleFamilyId, PlausibilityScore>> = {
  sales: 2,
  legal: 1,
  technology: 1,
};

const SCORES: Readonly<Record<RoleFamilyId, Readonly<Record<string, PlausibilityScore>>>> = {
  sales: {
    "01": 2,
    "02": 2,
    "03": 2,
    "10": 2,
    "11": 2,
    "47": 2,
    "56": 1,
    "61": 3,
    "62": 3,
    "63": 3,
    "69": 1,
    "70": 2,
    "71": 2,
    "74": 2,
    "78": 2,
  },
  legal: {
    "01": 1,
    "02": 1,
    "03": 1,
    "10": 1,
    "11": 1,
    "47": 1,
    "56": 0,
    "61": 1,
    "62": 1,
    "63": 1,
    "69": 3,
    "70": 3,
    "71": 2,
    "74": 3,
    "78": 2,
  },
  technology: {
    "01": 1,
    "02": 1,
    "03": 1,
    "10": 1,
    "11": 1,
    "47": 1,
    "56": 0,
    "61": 3,
    "62": 3,
    "63": 3,
    "69": 0,
    "70": 2,
    "71": 2,
    "74": 1,
    "78": 2,
  },
};

const DIVISION_SUGGESTIONS: Readonly<Record<string, readonly string[]>> = {
  "10": ["Analista de produção", "Engenheiro de alimentos", "Supervisor de produção"],
  "11": ["Analista de produção", "Engenheiro de alimentos", "Supervisor de produção"],
  "47": ["Vendedor", "Gerente de loja", "Analista comercial"],
  "56": ["Gerente de restaurante", "Cozinheiro", "Gerente de operações"],
  "62": ["Desenvolvedor", "Analista de dados", "Tech Lead"],
  "63": ["Desenvolvedor", "Analista de dados", "Tech Lead"],
  "69": ["Advogado", "Analista jurídico", "Assistente jurídico"],
};

const FAMILY_SUGGESTIONS: Readonly<Record<RoleFamilyId, readonly string[]>> = {
  sales: ["Executivo de vendas", "Gerente comercial", "SDR"],
  legal: ["Advogado", "Analista jurídico", "Paralegal"],
  technology: ["Desenvolvedor", "Analista de dados", "Gerente de TI"],
};

function divisionOf(code: string): string | undefined {
  const digits = code.replace(/\D/g, "");
  const division = digits.slice(0, 2);
  return division.length === 2 ? division : undefined;
}

function divisionsOf(input: RoleCnaeInput): string[] {
  const explicit = (input.cnaes ?? input.cnaeCodes ?? [])
    .map(divisionOf)
    .filter((division): division is string => Boolean(division));
  if (explicit.length > 0) return [...new Set(explicit)];

  const segmentId = input.segment ?? input.segmentId;
  const resolved =
    resolveSegment(segmentId) ?? segmentForCnaes(input.cnaes ?? input.cnaeCodes ?? []);
  if (!resolved) return [];
  return [
    ...new Set(
      resolved.cnaes.map(divisionOf).filter((division): division is string => Boolean(division)),
    ),
  ];
}

export function checkRoleCnaePlausibility(input: RoleCnaeInput): RoleCnaeCheck | undefined {
  const signal = input.signal?.trim();
  if (!signal || SIGNAL_DISCOVERY_RECIPES[signal]?.source !== "jobs") return undefined;

  const roles = (input.roles ?? input.jobRoles ?? []).map((role) => role.trim()).filter(Boolean);
  const families = [
    ...new Set(roles.map(familyOfRole).filter((family): family is RoleFamilyId => Boolean(family))),
  ];
  if (families.length === 0) return undefined;

  const divisions = divisionsOf(input);
  if (divisions.length === 0) return undefined;

  let score: PlausibilityScore = 0;
  for (const family of families) {
    for (const division of divisions) {
      const value = SCORES[family][division] ?? DEFAULT_SCORE[family];
      if (value > score) score = value;
    }
  }

  const suggestions = [
    ...new Set([
      ...divisions.flatMap((division) => DIVISION_SUGGESTIONS[division] ?? []),
      ...families.flatMap((family) => FAMILY_SUGGESTIONS[family]),
    ]),
  ].slice(0, 4);
  const base = {
    score,
    divisions,
    families,
    suggestions,
  };

  if (score === 0) {
    const roleLabel = roles.slice(0, 3).join(", ");
    return {
      ...base,
      status: "implausible",
      reason: "implausible_sector",
      message: `${roleLabel} roles are implausible for CNAE ${divisions.join(", ")}.`,
      guidance: `Choose a role that fits the sector (${suggestions.join(", ")}) or change the CNAE before searching. Do not spend credits or call search providers yet.`,
    };
  }
  if (score === 1) {
    return {
      ...base,
      status: "low",
      message: `Expected fit is low for ${roles.slice(0, 3).join(", ")} with CNAE ${divisions.join(", ")}.`,
    };
  }
  return { ...base, status: "ok" };
}
