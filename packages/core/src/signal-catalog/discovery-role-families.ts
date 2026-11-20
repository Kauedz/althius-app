export const MAX_JOB_QUERY_ROLES = 6;

const MAX_QUERIES_PER_ROLE = 3;
const MAX_ASKED_ROLES = 3;

const SENIORITY: Readonly<Record<string, readonly string[]>> = {
  estagio: ["estagio", "estagiario"],
  junior: ["junior", "jr"],
  pleno: ["pleno", "pl"],
  senior: ["senior", "sr"],
  coordenador: ["coordenador", "coord"],
  gerente: ["gerente", "manager"],
  head: ["head"],
  diretor: ["diretor", "director"],
};

type RoleFamily = {
  anchors: readonly string[];
  queries: readonly string[];
  seniorQueries: Readonly<Record<string, readonly string[]>>;
  negatives: readonly string[];
};

export type RoleFamilyId = "sales" | "legal" | "technology";

const FAMILIES: Readonly<Record<RoleFamilyId, RoleFamily>> = {
  sales: {
    anchors: [
      "venda",
      "vendas",
      "vendedor",
      "vendedora",
      "vendedores",
      "vendedoras",
      "comercial",
      "comerciais",
      "sdr",
      "bdr",
      "pre vendas",
      "inside sales",
      "closer",
      "executivo de contas",
      "account executive",
      "consultor de vendas",
      "representante comercial",
      "representante de vendas",
      "kam",
      "account manager",
    ],
    queries: [
      "vendas",
      "executivo de contas",
      "SDR",
      "pré-vendas",
      "inside sales",
      "representante comercial",
      "BDR",
      "closer",
      "KAM",
      "consultor de vendas",
      "comercial",
    ],
    seniorQueries: {
      estagio: ["estágio em vendas", "estagiário comercial"],
      junior: ["vendas júnior", "SDR júnior"],
      pleno: ["vendas pleno", "executivo de contas pleno"],
      senior: ["vendas sênior", "executivo de contas sênior"],
      coordenador: ["coordenador de vendas", "coordenador comercial"],
      gerente: ["gerente de vendas", "gerente comercial"],
      head: ["head de vendas", "head comercial"],
      diretor: ["diretor de vendas", "diretor comercial"],
    },
    negatives: [
      "vendedor de loja",
      "operador de caixa",
      "atendente",
      "atendimento ao cliente",
      "repositor de prateleira",
    ],
  },
  legal: {
    anchors: [
      "advogado",
      "advogada",
      "advogados",
      "advogadas",
      "juridico",
      "juridica",
      "juridicos",
      "juridicas",
      "paralegal",
      "counsel",
      "legal",
      "direito",
    ],
    queries: [
      "advogado",
      "jurídico",
      "analista jurídico",
      "assistente jurídico",
      "paralegal",
      "counsel",
    ],
    seniorQueries: {
      estagio: ["estágio jurídico", "estagiário jurídico"],
      junior: ["advogado júnior", "analista jurídico júnior"],
      pleno: ["advogado pleno", "analista jurídico pleno"],
      senior: ["advogado sênior", "consultor jurídico"],
      coordenador: ["coordenador jurídico", "advogado coordenador"],
      gerente: ["gerente jurídico", "advogado gerente"],
      head: ["head jurídico", "diretor jurídico"],
      diretor: ["diretor jurídico", "head jurídico"],
    },
    negatives: [
      "conhecimento juridico",
      "nocoes juridicas",
      "requisito juridico",
      "juridico como requisito",
    ],
  },
  technology: {
    anchors: [
      "desenvolvedor",
      "desenvolvedora",
      "dev",
      "programador",
      "programadora",
      "engenheiro de software",
      "engenheiro de sistemas",
      "engenharia de software",
      "analista de sistemas",
      "tech lead",
      "tecnologia",
      "analista de dados",
      "cientista de dados",
      "dados",
      "qa",
      "arquiteto de software",
      "ti",
    ],
    queries: [
      "desenvolvedor",
      "engenheiro de software",
      "dev",
      "tech lead",
      "analista de dados",
      "QA",
    ],
    seniorQueries: {
      estagio: ["estágio em tecnologia", "estagiário de TI"],
      junior: ["dev júnior", "analista de TI júnior"],
      pleno: ["dev pleno", "analista de sistemas pleno"],
      senior: ["dev sênior", "tech lead"],
      coordenador: ["coordenador de TI", "coordenador de tecnologia"],
      gerente: ["gerente de TI", "gerente de tecnologia"],
      head: ["head de tecnologia", "head de engenharia"],
      diretor: ["diretor de tecnologia", "CTO"],
    },
    negatives: ["tecnico de manutencao", "tecnico de manutenção"],
  },
};

const STOP_WORDS = new Set([
  "a",
  "as",
  "da",
  "das",
  "de",
  "do",
  "dos",
  "e",
  "em",
  "jr",
  "o",
  "os",
  "para",
  "pl",
  "sr",
]);

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

function wordsOf(value: string): string[] {
  return fold(value)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function hasPhrase(words: readonly string[], phrase: string): boolean {
  const target = wordsOf(phrase);
  if (target.length === 0 || target.length > words.length) return false;
  for (let start = 0; start <= words.length - target.length; start += 1) {
    if (target.every((word, index) => words[start + index] === word)) return true;
  }
  return false;
}

function hasAnyPhrase(words: readonly string[], phrases: readonly string[]): boolean {
  return phrases.some((phrase) => hasPhrase(words, phrase));
}

function senioritiesOf(words: readonly string[]): string[] {
  return Object.entries(SENIORITY)
    .filter(([, variants]) => variants.some((variant) => words.includes(variant)))
    .map(([seniority]) => seniority);
}

export function familyOfRole(role: string): RoleFamilyId | undefined {
  const words = wordsOf(role);
  return (Object.keys(FAMILIES) as RoleFamilyId[]).find((id) =>
    hasAnyPhrase(words, FAMILIES[id].anchors),
  );
}

function cleanRole(role: string): string {
  const trimmed = role.trim();
  return trimmed.replace(/\s+(?:em\s+)?geral$/i, "").trim() || trimmed;
}

function queriesForRole(role: string): string[] {
  const familyId = familyOfRole(role);
  const queries: string[] = [];
  const push = (value: string) => {
    const clean = value.trim();
    if (clean && !queries.some((existing) => fold(existing) === fold(clean))) queries.push(clean);
  };

  push(cleanRole(role));
  if (!familyId) return queries;

  const family = FAMILIES[familyId];
  const seniorities = senioritiesOf(wordsOf(role));
  if (seniorities.length > 0) {
    for (const seniority of seniorities) {
      for (const query of family.seniorQueries[seniority] ?? []) push(query);
    }
  } else {
    for (const query of family.queries) push(query);
  }
  return queries;
}

export function expandJobRoles(roles: readonly string[]): string[] {
  const asked = roles
    .map((role) => role.trim())
    .filter(Boolean)
    .slice(0, MAX_ASKED_ROLES);
  if (asked.length === 0) return [];
  const perRole = Math.min(
    MAX_QUERIES_PER_ROLE,
    Math.max(1, Math.floor(MAX_JOB_QUERY_ROLES / asked.length)),
  );
  const expanded: string[] = [];
  for (const role of asked) {
    for (const query of queriesForRole(role).slice(0, perRole)) {
      if (expanded.length >= MAX_JOB_QUERY_ROLES) return expanded;
      if (!expanded.some((existing) => fold(existing) === fold(query))) expanded.push(query);
    }
  }
  return expanded;
}

export function jobTitleMatchesRoles(title: string | undefined, roles: readonly string[]): boolean {
  if (!title) return false;
  const titleWords = wordsOf(title);
  if (titleWords.length === 0) return false;

  return roles.some((role) => {
    const roleWords = wordsOf(role);
    if (roleWords.length === 0) return false;
    const familyId = familyOfRole(role);
    if (!familyId) {
      const meaningful = roleWords.filter((word) => word.length >= 2 && !STOP_WORDS.has(word));
      return meaningful.length > 0 && meaningful.every((word) => titleWords.includes(word));
    }

    const family = FAMILIES[familyId];
    if (!hasAnyPhrase(titleWords, family.anchors)) return false;
    if (hasAnyPhrase(titleWords, family.negatives)) return false;

    const roleSeniorities = senioritiesOf(roleWords);
    if (roleSeniorities.length > 0) {
      const titleSeniorities = senioritiesOf(titleWords);
      if (
        titleSeniorities.length > 0 &&
        !titleSeniorities.some((seniority) => roleSeniorities.includes(seniority))
      ) {
        return false;
      }
    }
    return true;
  });
}
