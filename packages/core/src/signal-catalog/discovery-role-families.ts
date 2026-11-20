export const MAX_JOB_QUERY_ROLES = 6;

const MAX_QUERIES_PER_ROLE = 3;
const MAX_ASKED_ROLES = 3;

export const ROLE_SENIORITIES = [
  "estagio",
  "junior",
  "pleno",
  "senior",
  "coordenador",
  "gerente",
  "head",
  "diretor",
] as const;
export type RoleSeniority = (typeof ROLE_SENIORITIES)[number];

const SENIORITY: Readonly<Record<RoleSeniority, readonly string[]>> = {
  estagio: ["estagio", "estagiario"],
  junior: ["junior", "jr"],
  pleno: ["pleno", "pl"],
  senior: ["senior", "sr"],
  // A supervisor leads a team at the same step as a coordinator.
  coordenador: ["coordenador", "coord", "supervisor"],
  gerente: ["gerente", "manager"],
  head: ["head"],
  diretor: ["diretor", "director"],
};

/** Sales roles that are an individual contributor's by name: an SDR is never a manager, nor a manager an SDR. */
const ENTRY_LEVEL_ROLES = ["sdr", "bdr", "pre vendas"];
const INDIVIDUAL_SENIORITIES = ["estagio", "junior", "pleno", "senior"];
/** Leadership levels in order: a role asked at one also takes the level next to it, a head for a manager. */
const LEADERSHIP_LADDER = ["coordenador", "gerente", "head", "diretor"];

/**
 * A narrower trade inside a family: a role that names one takes only titles of the same trade, so an SDR is not matched
 * by any sales title nor a data analyst by any technology one. `leads` names the trade whose titles also count when they
 * carry a lead word or a senior level ("Lead Developer", "Engenheiro de Software Sênior" for a tech lead).
 */
type RoleSpecialty = { anchors: readonly string[]; leads?: readonly string[] };

type RoleFamily = {
  anchors: readonly string[];
  /** Checked in order: the first a role names is its trade. */
  specialties?: readonly RoleSpecialty[];
  queries: readonly string[];
  seniorQueries: Readonly<Record<string, readonly string[]>>;
  negatives: readonly string[];
};

/** Words that make a title the lead of a trade. */
const LEAD_WORDS = ["lead", "lider", "lideranca"];

const SALES_PRESALES: RoleSpecialty = {
  anchors: [
    "sdr",
    "bdr",
    "ldr",
    "pre vendas",
    "pre venda",
    "pre vendedor",
    "inside sales",
    "sales development",
    "business development representative",
    "lead development",
    "representante de vendas internas",
    "representante de desenvolvimento de negocios",
    "prospeccao",
    "prospector",
    "hunter",
    "auxiliar de vendas",
  ],
};

const SALES_CLOSING: RoleSpecialty = {
  anchors: [
    "closer",
    "executivo de contas",
    "executivo de vendas",
    "executivo de negocios",
    "executivo comercial",
    "account executive",
    "key account",
    "kam",
    "account manager",
    "gerente de contas",
    "consultor comercial",
    "consultor de vendas",
    "vendedor interno",
  ],
};

const TECH_DEV: RoleSpecialty = {
  anchors: [
    "desenvolvedor",
    "dev",
    "developer",
    "programador",
    "engenheiro de software",
    "engenharia de software",
    "software engineer",
    "backend engineer",
    "frontend engineer",
    "full stack",
    "fullstack",
    "front end",
    "back end",
    "arquiteto de software",
  ],
};

const TECH_LEAD: RoleSpecialty = {
  anchors: [
    "tech lead",
    "technical lead",
    "lider tecnico",
    "lider de desenvolvimento",
    "lider de engenharia",
    "engineering manager",
    "gerente de engenharia",
    "head de engenharia",
    "staff engineer",
    "principal engineer",
    "arquiteto de software",
  ],
  leads: TECH_DEV.anchors,
};

const TECH_DATA: RoleSpecialty = {
  anchors: [
    "analista de dados",
    "data analyst",
    "cientista de dados",
    "data scientist",
    "data science",
    "engenheiro de dados",
    "data engineer",
    "analista de bi",
    "bi analyst",
    "business intelligence",
    "analytics engineer",
  ],
};

export const ROLE_FAMILY_IDS = ["sales", "legal", "technology"] as const;
export type RoleFamilyId = (typeof ROLE_FAMILY_IDS)[number];

/** A model's plan for the job search: the family, the terms to search, titles to leave out and the level. */
export type JobRolePlan = {
  family: RoleFamilyId;
  terms: string[];
  negatives: string[];
  seniority?: RoleSeniority;
};

const FAMILIES: Readonly<Record<RoleFamilyId, RoleFamily>> = {
  sales: {
    specialties: [SALES_PRESALES, SALES_CLOSING],
    anchors: [
      "consultor de negocios",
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
      "sales manager",
      "sales development",
      "business development",
      "business developer",
      "desenvolvimento de negocios",
      "desenvolvedor de negocios",
      "executivo de negocios",
      "executiva de negocios",
      "gerente de negocios",
      "gerente de contas",
      "executiva de contas",
      "prospeccao",
      "prospector",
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
      "pos vendas",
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
    specialties: [TECH_LEAD, TECH_DATA, TECH_DEV],
    anchors: [
      "desenvolvedor",
      "desenvolvedora",
      "dev",
      "programador",
      "programadora",
      "engenheiro de software",
      "engenheira de software",
      "software engineer",
      "developer",
      "backend engineer",
      "frontend engineer",
      "engineering manager",
      "engenheiro de sistemas",
      "engenharia de software",
      "analista de sistemas",
      "tech lead",
      "lider tecnico",
      "lider de desenvolvimento",
      "tecnologia",
      "analista de dados",
      "data analyst",
      "analista de bi",
      "business intelligence",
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
    negatives: [
      "tecnico de manutencao",
      "desenvolvedor de negocios",
      "desenvolvimento de negocios",
      "business developer",
      "protecao de dados",
      "entrada de dados",
      "desenvolvedor de produto",
      "desenvolvimento de produto",
    ],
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

/** Job words written in the feminine, folded to the form the families list. */
const GENDERED: Readonly<Record<string, string>> = {
  advogada: "advogado",
  advogadas: "advogados",
  vendedora: "vendedor",
  vendedoras: "vendedores",
  executiva: "executivo",
  consultora: "consultor",
  desenvolvedora: "desenvolvedor",
  programadora: "programador",
  engenheira: "engenheiro",
  coordenadora: "coordenador",
  diretora: "diretor",
  supervisora: "supervisor",
  estagiaria: "estagiario",
  prospectora: "prospector",
  juridica: "juridico",
  juridicas: "juridicos",
  interna: "interno",
  externa: "externo",
};

function wordsOf(value: string): string[] {
  return fold(value)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((word) => GENDERED[word] ?? word);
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

function seniorityFits(titleSeniority: string, roleSeniorities: readonly string[]): boolean {
  const titleStep = LEADERSHIP_LADDER.indexOf(titleSeniority);
  return roleSeniorities.some((roleSeniority) => {
    if (roleSeniority === titleSeniority) return true;
    const roleStep = LEADERSHIP_LADDER.indexOf(roleSeniority);
    return titleStep >= 0 && roleStep >= 0 && Math.abs(titleStep - roleStep) === 1;
  });
}

/** The seniorities named, or the individual ones an entry-level role implies when none is named. */
function impliedSenioritiesOf(words: readonly string[]): string[] {
  const named = senioritiesOf(words);
  if (named.length > 0) return named;
  return hasAnyPhrase(words, ENTRY_LEVEL_ROLES) ? INDIVIDUAL_SENIORITIES : [];
}

function familyAnchors(family: RoleFamily): readonly string[] {
  return [...family.anchors, ...(family.specialties ?? []).flatMap((trade) => trade.anchors)];
}

function specialtyOf(family: RoleFamily, words: readonly string[]): RoleSpecialty | undefined {
  return family.specialties?.find((trade) => hasAnyPhrase(words, trade.anchors));
}

function fitsSpecialty(trade: RoleSpecialty, words: readonly string[]): boolean {
  if (hasAnyPhrase(words, trade.anchors)) return true;
  const leading =
    LEAD_WORDS.some((word) => words.includes(word)) || senioritiesOf(words).includes("senior");
  return Boolean(trade.leads && leading && hasAnyPhrase(words, trade.leads));
}

/** What a technology word can be developed: "desenvolvedor de software" is a developer, "de mercado" is not. */
const BUILT_IN_TECHNOLOGY = new Set([
  "software",
  "sistemas",
  "sistema",
  "aplicativos",
  "aplicacoes",
  "apps",
  "jogos",
  "games",
  "web",
  "bi",
  "dados",
  "integracoes",
  "automacao",
  "testes",
]);

/** "Desenvolvedor de negócios", "desenvolvimento de produto": a business title that only shares the word. */
function businessDevelopment(words: readonly string[]): boolean {
  return words.some(
    (word, index) =>
      (word === "desenvolvedor" || word === "desenvolvimento") &&
      ["de", "do", "da", "dos", "das"].includes(words[index + 1] ?? "") &&
      words[index + 2] !== undefined &&
      !BUILT_IN_TECHNOLOGY.has(words[index + 2] ?? ""),
  );
}

/** A helper of a trade is not the trade: "Ajudante de Motorista" is not a driver. */
const HELPER_WORDS = ["ajudante", "auxiliar"];

export function familyOfRole(role: string): RoleFamilyId | undefined {
  const words = wordsOf(role);
  return (Object.keys(FAMILIES) as RoleFamilyId[]).find((id) =>
    hasAnyPhrase(words, familyAnchors(FAMILIES[id])),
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

/** Words that name a team or an area rather than a job: "time comercial", "área de vendas". */
const AREA_WORDS = new Set([
  "time",
  "equipe",
  "area",
  "setor",
  "departamento",
  "pessoas",
  "pessoal",
]);

/**
 * A family asked for as a whole area, and the people to look for in it at a company, from first contact to the one
 * who signs. Ordered by what a committee search should find first.
 */
const COMMITTEE_PERSONAS: Readonly<
  Record<RoleFamilyId, { personas: readonly string[]; titles: readonly string[] }>
> = {
  sales: {
    personas: ["comercial", "vendas", "venda", "sales"],
    titles: ["gerente comercial", "SDR", "closer", "diretor comercial", "executivo de contas"],
  },
  legal: {
    personas: ["juridico", "juridica", "legal"],
    titles: ["diretor jurídico", "gerente jurídico", "coordenador jurídico", "advogado"],
  },
  technology: {
    personas: ["tecnologia", "ti", "tech", "technology", "engenharia"],
    titles: ["CTO", "gerente de TI", "head de tecnologia", "tech lead"],
  },
};

function personaOf(role: string): RoleFamilyId | undefined {
  const words = wordsOf(role).filter((word) => !STOP_WORDS.has(word) && !AREA_WORDS.has(word));
  if (words.length === 0) return undefined;
  return ROLE_FAMILY_IDS.find((id) =>
    words.every((word) => COMMITTEE_PERSONAS[id].personas.includes(word)),
  );
}

/**
 * The job titles a committee search asks for. A role that only names an area of a known family ("comercial", "time
 * de vendas") becomes that family's titles, so "comercial" looks for SDRs, closers and sales managers; any other role
 * is kept as asked. Specific roles keep their place, and areas share what is left of `max`.
 */
export function committeeRoleTitles(roles: readonly string[], max: number): string[] {
  const asked = roles.map((role) => role.trim()).filter(Boolean);
  const areas = asked.filter((role) => personaOf(role) !== undefined).length;
  const specific = asked.length - areas;
  const perArea = areas === 0 ? 0 : Math.max(1, Math.floor((max - specific) / areas));
  const titles: string[] = [];
  const push = (title: string) => {
    if (!titles.some((existing) => fold(existing) === fold(title))) titles.push(title);
  };
  for (const role of asked) {
    const family = personaOf(role);
    if (!family) push(role);
    else for (const title of COMMITTEE_PERSONAS[family].titles.slice(0, perArea)) push(title);
  }
  return titles.slice(0, max);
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
      if (HELPER_WORDS.some((word) => titleWords.includes(word) && !roleWords.includes(word))) {
        return false;
      }
      return meaningful.length > 0 && meaningful.every((word) => titleWords.includes(word));
    }

    const family = FAMILIES[familyId];
    if (!hasAnyPhrase(titleWords, familyAnchors(family))) return false;
    if (hasAnyPhrase(titleWords, family.negatives)) return false;
    if (familyId === "technology" && businessDevelopment(titleWords)) return false;
    const trade = specialtyOf(family, roleWords);
    if (trade && !fitsSpecialty(trade, titleWords)) return false;

    const roleSeniorities = impliedSenioritiesOf(roleWords);
    if (roleSeniorities.length > 0) {
      const titleSeniorities = impliedSenioritiesOf(titleWords);
      // A role that leads a team takes only titles that lead one too: a sales manager is not hired as a salesperson.
      const leads = roleSeniorities.some((seniority) => LEADERSHIP_LADDER.includes(seniority));
      if (leads && titleSeniorities.length === 0) return false;
      if (
        titleSeniorities.length > 0 &&
        !titleSeniorities.some((seniority) => seniorityFits(seniority, roleSeniorities))
      ) {
        return false;
      }
    }
    return true;
  });
}

const MAX_PLAN_NEGATIVES = 6;

function planStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const kept: string[] = [];
  for (const item of value) {
    const clean = typeof item === "string" ? item.trim() : "";
    if (clean && clean.length <= 80 && !kept.some((existing) => fold(existing) === fold(clean))) {
      kept.push(clean);
    }
  }
  return kept;
}

/**
 * The plan a model gave, checked: a term outside the family is dropped, and a plan that is not valid JSON, names
 * another family than the roles asked, or keeps no term is undefined, so the search falls back to the dictionary.
 */
export function validJobRolePlan(
  raw: unknown,
  askedRoles: readonly string[],
): JobRolePlan | undefined {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return undefined;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const input = value as Record<string, unknown>;
  const family = ROLE_FAMILY_IDS.find((id) => id === input.family);
  if (!family) return undefined;
  if (askedRoles.length > 0 && !askedRoles.some((role) => familyOfRole(role) === family)) {
    return undefined;
  }
  const terms = planStrings(input.terms)
    .filter((term) => familyOfRole(term) === family)
    .slice(0, MAX_JOB_QUERY_ROLES);
  if (terms.length === 0) return undefined;
  const seniority = ROLE_SENIORITIES.find((level) => level === input.seniority);
  return {
    family,
    terms,
    negatives: planStrings(input.negatives).slice(0, MAX_PLAN_NEGATIVES),
    ...(seniority ? { seniority } : {}),
  };
}

/** Whether a title the roles already let through also keeps clear of the plan's negatives and fits its level. */
export function jobTitleFitsPlan(title: string | undefined, plan: JobRolePlan): boolean {
  if (!title) return false;
  const words = wordsOf(title);
  if (hasAnyPhrase(words, plan.negatives)) return false;
  if (!plan.seniority) return true;
  const titleSeniorities = impliedSenioritiesOf(words);
  return (
    titleSeniorities.length === 0 ||
    titleSeniorities.some((seniority) => seniorityFits(seniority, [plan.seniority!]))
  );
}
