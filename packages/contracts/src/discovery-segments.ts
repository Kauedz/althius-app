import { CNAE_DIVISION_NAMES, cnaeByCode } from "./cnae-catalog.js";

/**
 * What a company does, as a person picks it. Each segment knows how to ask every discovery source: the English
 * industry name, Portuguese search words, concise 1-to-2-word Meta Ads search queries (Facebook Ads Library AND-joins
 * space-separated words, so queries stay short), CNAE prefixes, and matching signal niches.
 */
export const DISCOVERY_SEGMENTS = [
  {
    id: "construction",
    pt: "Construção civil",
    industry: "Construction",
    terms: "construção civil obras construtora",
    adQueries: ["construtora", "incorporadora"],
    cnaes: ["41", "42", "43"],
    nicheIds: ["industria-fornecedores-b2b", "vendas-e-gtm"],
  },
  {
    id: "engineering",
    pt: "Engenharia",
    industry: "Civil Engineering",
    terms: "engenharia projetos consultoria de engenharia",
    adQueries: ["engenharia", "laudo técnico"],
    cnaes: ["71"],
    nicheIds: ["industria-fornecedores-b2b", "vendas-e-gtm"],
  },
  {
    id: "real_estate",
    pt: "Imobiliário",
    industry: "Real Estate",
    terms: "imobiliária incorporadora imóveis",
    adQueries: ["imobiliária", "lançamento imóveis"],
    cnaes: ["68"],
    nicheIds: ["vendas-e-gtm", "juridico-empresarial"],
  },
  {
    id: "logistics",
    pt: "Logística e transporte",
    industry: "Logistics and Supply Chain",
    terms: "logística transportadora frete",
    adQueries: ["transportadora", "logística"],
    cnaes: ["49", "50", "51", "52"],
    nicheIds: ["logistica-e-transporte", "comex-e-importacao"],
  },
  {
    id: "foreign_trade",
    pt: "Comércio exterior",
    industry: "Import and Export",
    terms: "importadora exportadora comércio exterior",
    adQueries: ["comércio exterior", "importação"],
    cnaes: ["46", "52"],
    nicheIds: ["comex-e-importacao", "logistica-e-transporte"],
  },
  {
    id: "manufacturing",
    pt: "Indústria",
    industry: "Industrial Manufacturing",
    terms: "indústria fábrica manufatura",
    adQueries: ["indústria", "fábrica"],
    cnaes: ["25", "28", "22", "20", "24", "27", "10", "29", "23", "33"],
    nicheIds: ["industria-fornecedores-b2b", "logistica-e-transporte", "vendas-e-gtm"],
  },
  {
    id: "metals",
    pt: "Metalurgia e siderurgia",
    industry: "Metal Fabrication",
    terms: "metalurgia siderurgia aço",
    adQueries: ["metalúrgica", "estruturas metálicas"],
    cnaes: ["24", "25"],
    nicheIds: ["industria-fornecedores-b2b", "logistica-e-transporte"],
  },
  {
    id: "chemicals",
    pt: "Químicos",
    industry: "Chemical Manufacturing",
    terms: "indústria química químicos",
    adQueries: ["indústria química", "produtos químicos"],
    cnaes: ["20"],
    nicheIds: ["industria-fornecedores-b2b", "logistica-e-transporte"],
  },
  {
    id: "packaging",
    pt: "Embalagens e plásticos",
    industry: "Packaging and Containers",
    terms: "embalagens plásticos",
    adQueries: ["embalagens", "embalagem plástica"],
    cnaes: ["17", "22"],
    nicheIds: ["industria-fornecedores-b2b", "logistica-e-transporte"],
  },
  {
    id: "textile",
    pt: "Têxtil e confecção",
    industry: "Textile Manufacturing",
    terms: "indústria têxtil confecção vestuário",
    adQueries: ["confecção", "atacado roupas"],
    cnaes: ["13", "14"],
    nicheIds: ["industria-fornecedores-b2b", "vendas-e-gtm"],
  },
  {
    id: "automotive",
    pt: "Automotivo",
    industry: "Motor Vehicle Manufacturing",
    terms: "automotivo autopeças veículos",
    adQueries: ["autopeças", "concessionária"],
    cnaes: ["29", "45"],
    nicheIds: ["industria-fornecedores-b2b", "logistica-e-transporte", "vendas-e-gtm"],
  },
  {
    id: "machinery",
    pt: "Máquinas e equipamentos",
    industry: "Machinery Manufacturing",
    terms: "máquinas equipamentos industriais",
    adQueries: ["máquinas industriais", "equipamentos industriais"],
    cnaes: ["28", "33"],
    nicheIds: ["industria-fornecedores-b2b", "vendas-e-gtm"],
  },
  {
    id: "electronics",
    pt: "Eletroeletrônicos",
    industry: "Electrical Equipment Manufacturing",
    terms: "eletroeletrônicos eletrônicos",
    adQueries: ["automação industrial", "painel elétrico"],
    cnaes: ["26", "27"],
    nicheIds: ["industria-fornecedores-b2b", "tecnologia-e-ti"],
  },
  {
    id: "agribusiness",
    pt: "Agronegócio",
    industry: "Farming",
    terms: "agronegócio agropecuária fazenda",
    adQueries: ["agronegócio", "máquinas agrícolas"],
    cnaes: ["01", "02", "03"],
    nicheIds: ["agro-b2b", "logistica-e-transporte"],
  },
  {
    id: "food_beverage",
    pt: "Alimentos e bebidas",
    industry: "Food and Beverage Manufacturing",
    terms: "alimentos bebidas indústria alimentícia",
    adQueries: ["distribuidora alimentos", "indústria alimentos"],
    cnaes: ["10", "11"],
    nicheIds: ["industria-fornecedores-b2b", "logistica-e-transporte", "vendas-e-gtm"],
  },
  {
    id: "retail",
    pt: "Varejo",
    industry: "Retail",
    terms: "varejo lojas",
    adQueries: ["loja online", "ecommerce"],
    cnaes: ["47"],
    nicheIds: ["vendas-e-gtm", "logistica-e-transporte"],
  },
  {
    id: "wholesale",
    pt: "Distribuição e atacado",
    industry: "Wholesale",
    terms: "distribuidora atacado atacadista",
    adQueries: ["distribuidora", "atacado"],
    cnaes: ["46"],
    nicheIds: ["vendas-e-gtm", "logistica-e-transporte", "comex-e-importacao"],
  },
  {
    id: "health",
    pt: "Saúde",
    industry: "Hospitals and Health Care",
    terms: "saúde hospital clínica",
    adQueries: ["clínica médica", "odontologia"],
    cnaes: ["86", "87"],
    nicheIds: ["corretoras-de-beneficios", "vendas-e-gtm"],
  },
  {
    id: "pharma",
    pt: "Farmacêutico",
    industry: "Pharmaceutical Manufacturing",
    terms: "farmacêutica laboratório medicamentos",
    adQueries: ["farmácia manipulação", "laboratório"],
    cnaes: ["21", "4771"],
    nicheIds: ["industria-fornecedores-b2b", "vendas-e-gtm"],
  },
  {
    id: "education",
    pt: "Educação",
    industry: "Education",
    terms: "educação escola faculdade ensino",
    adQueries: ["pós graduação", "cursos"],
    cnaes: ["85"],
    nicheIds: ["vendas-e-gtm", "tecnologia-e-ti"],
  },
  {
    id: "software",
    pt: "Tecnologia e software",
    industry: "Software Development",
    terms: "software tecnologia desenvolvimento de sistemas",
    adQueries: ["software", "sistema erp"],
    cnaes: ["62", "63"],
    nicheIds: ["tecnologia-e-ti", "vendas-e-gtm"],
  },
  {
    id: "sales",
    pt: "Times de vendas B2B",
    industry: "Sales Enablement",
    terms: "times de vendas comerciais SaaS B2B",
    adQueries: ["crm vendas", "consultoria comercial"],
    cnaes: ["62", "70", "73", "82"],
    nicheIds: ["vendas-e-gtm", "tecnologia-e-ti"],
  },
  {
    id: "legal",
    pt: "Jurídico e jurimetria",
    industry: "Legal Services",
    terms: "advocacia jurídico escritório de advocacia jurimetria",
    adQueries: ["advocacia", "consultoria jurídica"],
    cnaes: ["6911", "6912"],
    nicheIds: ["juridico-empresarial", "vendas-e-gtm"],
  },
  {
    id: "telecom",
    pt: "Telecomunicações",
    industry: "Telecommunications",
    terms: "telecomunicações provedor internet",
    adQueries: ["internet fibra", "telecom"],
    cnaes: ["61"],
    nicheIds: ["tecnologia-e-ti", "vendas-e-gtm"],
  },
  {
    id: "energy",
    pt: "Energia",
    industry: "Utilities",
    terms: "energia elétrica geração solar",
    adQueries: ["energia solar", "usina solar"],
    cnaes: ["35", "4321"],
    nicheIds: ["energia-e-mercado-livre", "industria-fornecedores-b2b"],
  },
  {
    id: "oil_gas",
    pt: "Petróleo e gás",
    industry: "Oil and Gas",
    terms: "petróleo gás combustíveis",
    adQueries: ["combustíveis", "distribuidora gás"],
    cnaes: ["06", "19", "4681", "4682"],
    nicheIds: ["energia-e-mercado-livre", "industria-fornecedores-b2b", "logistica-e-transporte"],
  },
  {
    id: "mining",
    pt: "Mineração",
    industry: "Mining",
    terms: "mineração mineradora",
    adQueries: ["mineração", "agregados"],
    cnaes: ["05", "07", "08", "09"],
    nicheIds: ["industria-fornecedores-b2b", "logistica-e-transporte"],
  },
  {
    id: "finance",
    pt: "Serviços financeiros",
    industry: "Financial Services",
    terms: "serviços financeiros financeira banco",
    adQueries: ["crédito empresarial", "financeira"],
    cnaes: ["64", "66"],
    nicheIds: ["contabilidade-e-tributario", "juridico-empresarial", "vendas-e-gtm"],
  },
  {
    id: "insurance",
    pt: "Seguros",
    industry: "Insurance",
    terms: "seguros corretora de seguros",
    adQueries: ["corretora seguros", "plano saúde"],
    cnaes: ["65", "6622"],
    nicheIds: ["corretoras-de-beneficios", "vendas-e-gtm"],
  },
  {
    id: "marketing",
    pt: "Marketing e publicidade",
    industry: "Advertising Services",
    terms: "marketing publicidade agência",
    adQueries: ["agência marketing", "tráfego pago"],
    cnaes: ["73"],
    nicheIds: ["vendas-e-gtm", "tecnologia-e-ti"],
  },
  {
    id: "consulting",
    pt: "Consultoria empresarial",
    industry: "Business Consulting and Services",
    terms: "consultoria empresarial gestão",
    adQueries: ["consultoria empresarial", "bpo financeiro"],
    cnaes: ["70", "6920"],
    nicheIds: ["contabilidade-e-tributario", "vendas-e-gtm"],
  },
  {
    id: "hospitality",
    pt: "Turismo e hotelaria",
    industry: "Hospitality",
    terms: "turismo hotelaria hotel",
    adQueries: ["hotel", "agência turismo"],
    cnaes: ["55", "79"],
    nicheIds: ["vendas-e-gtm"],
  },
  {
    id: "security",
    pt: "Segurança",
    industry: "Security and Investigations",
    terms: "segurança patrimonial vigilância",
    adQueries: ["segurança patrimonial", "portaria remota"],
    cnaes: ["80"],
    nicheIds: ["industria-fornecedores-b2b", "vendas-e-gtm"],
  },
  {
    id: "facilities",
    pt: "Facilities e serviços",
    industry: "Facilities Services",
    terms: "facilities limpeza manutenção terceirização",
    adQueries: ["terceirização", "facilities"],
    cnaes: ["81", "82"],
    nicheIds: ["corretoras-de-beneficios", "vendas-e-gtm"],
  },
] as const;

export type DiscoverySegment = (typeof DISCOVERY_SEGMENTS)[number];
export type DiscoverySegmentId = DiscoverySegment["id"];

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

const SEGMENT_ALIASES: Record<string, DiscoverySegmentId> = {
  tecnologia: "software",
  "tecnologia e software": "software",
  ti: "software",
  saas: "software",
  juridico: "legal",
  advocacia: "legal",
  comex: "foreign_trade",
  "comercio exterior": "foreign_trade",
  logistica: "logistics",
  transporte: "logistics",
  industria: "manufacturing",
  manufatura: "manufacturing",
  agro: "agribusiness",
  agronegocio: "agribusiness",
  construcao: "construction",
  "construcao civil": "construction",
  saude: "health",
  vendas: "sales",
  comercial: "sales",
  financeiro: "finance",
  contabilidade: "consulting",
  beneficios: "insurance",
  marketing: "marketing",
  energia: "energy",
};

export function segmentById(id: string | undefined | null) {
  return DISCOVERY_SEGMENTS.find((segment) => segment.id === id);
}

/** Resolves a segment id, Portuguese name, English industry name, or common alias to the canonical segment. */
export function resolveSegment(raw: string | undefined | null): DiscoverySegment | undefined {
  if (!raw) return undefined;
  const direct = segmentById(raw);
  if (direct) return direct;
  const key = fold(raw);
  if (!key) return undefined;
  const aliased = SEGMENT_ALIASES[key];
  if (aliased) return segmentById(aliased);
  return DISCOVERY_SEGMENTS.find(
    (segment) =>
      fold(segment.id) === key ||
      fold(segment.pt) === key ||
      fold(segment.industry) === key ||
      fold(segment.pt).includes(key),
  );
}

/** What a search for this segment sends: the English industry, the Portuguese words, and the segment itself. */
export function criteriaForSegment(id: DiscoverySegmentId) {
  const segment = DISCOVERY_SEGMENTS.find((item) => item.id === id);
  if (!segment) throw new Error(`Unknown segment ${id}`);
  return { segment: segment.id, industry: segment.industry, query: segment.terms };
}

/** Returns the curated CNAE prefixes for a segment id or label. */
export function segmentCnaes(raw: string | undefined | null): readonly string[] {
  return resolveSegment(raw)?.cnaes ?? [];
}

/** Returns concise 1-to-2-word Meta Ads query phrases for a segment id or label. */
export function segmentAdQueries(raw: string | undefined | null): readonly string[] {
  return resolveSegment(raw)?.adQueries ?? [];
}

/** Returns the primary concise Meta Ads query phrase for a segment id or label. */
export function segmentAdTerms(raw: string | undefined | null): string | undefined {
  return segmentAdQueries(raw)[0];
}

const CNAE_AD_KEYWORDS: ReadonlyArray<readonly [prefix: string, queries: readonly string[]]> = [
  ["6920", ["contabilidade", "bpo financeiro"]],
  ["6911", ["advocacia", "consultoria jurídica"]],
  ["6912", ["advocacia", "consultoria jurídica"]],
  ["4321", ["energia solar", "instalação elétrica"]],
  ["4681", ["combustíveis", "lubrificantes"]],
  ["4682", ["distribuidora gás", "combustíveis"]],
  ["4771", ["farmácia manipulação", "drogaria"]],
  ["6622", ["corretora seguros", "plano saúde"]],
  ["56", ["restaurantes", "food service"]],
];

const GENERIC_CNAE_WORDS = new Set([
  "atividades",
  "servicos",
  "comercio",
  "fabricacao",
  "producao",
  "outras",
  "outros",
  "relacionados",
  "especificados",
  "anteriormente",
  "encomenda",
  "programas",
  "computador",
  "exclusivamente",
  "varejista",
  "atacadista",
]);

function fallbackAdQueryForCnae(digits: string): string | undefined {
  const description =
    cnaeByCode(digits)?.description ?? CNAE_DIVISION_NAMES[digits.slice(0, 2)] ?? "";
  if (!description) return undefined;
  const words = description
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => word.length >= 4 && !GENERIC_CNAE_WORDS.has(fold(word)))
    .slice(0, 2);
  return words.length > 0 ? words.join(" ").toLowerCase() : undefined;
}

/**
 * Resolves concise Meta Ads query phrases for one or more CNAE codes/prefixes, interleaving one query per distinct
 * CNAE activity so a multi-CNAE search covers every selected branch instead of collapsing to the first match.
 */
export function adQueriesForCnaes(cnaes: readonly string[], limit = 4): string[] {
  const groups: string[][] = [];
  for (const raw of cnaes) {
    const digits = raw.replace(/\D/g, "");
    if (!digits) continue;
    const exactPrefix = CNAE_AD_KEYWORDS.find(([prefix]) => digits.startsWith(prefix))?.[1];
    const fromSegment = segmentForCnaes([digits])?.adQueries;
    const queries = exactPrefix ?? fromSegment;
    if (queries?.length) {
      groups.push([...queries]);
      continue;
    }
    const fallback = fallbackAdQueryForCnae(digits);
    if (fallback) groups.push([fallback]);
  }
  const seen = new Set<string>();
  const out: string[] = [];
  const depth = Math.max(0, ...groups.map((group) => group.length));
  for (let i = 0; i < depth && out.length < limit; i += 1) {
    for (const group of groups) {
      const term = group[i];
      if (!term) continue;
      const key = fold(term);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(term);
      if (out.length >= limit) break;
    }
  }
  return out;
}

/** Finds the closest matching segment for a set of CNAE codes or prefixes. */
export function segmentForCnaes(cnaes: readonly string[]): DiscoverySegment | undefined {
  const digits = cnaes.map((c) => c.replace(/\D/g, "")).filter(Boolean);
  if (digits.length === 0) return undefined;
  let best: { segment: DiscoverySegment; score: number } | undefined;
  for (const segment of DISCOVERY_SEGMENTS) {
    let score = 0;
    for (const cnae of digits) {
      for (const prefix of segment.cnaes) {
        if (cnae.startsWith(prefix) || prefix.startsWith(cnae)) {
          score += Math.min(cnae.length, prefix.length);
        }
      }
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { segment, score };
    }
  }
  return best?.segment;
}
