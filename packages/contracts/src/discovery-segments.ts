/**
 * What a company does, as a person picks it. Each segment knows how to ask every discovery source: the English
 * industry name, Portuguese search words, Meta Ads commercial keywords, CNAE prefixes, and matching signal niches.
 */
export const DISCOVERY_SEGMENTS = [
  {
    id: "construction",
    pt: "Construção civil",
    industry: "Construction",
    terms: "construção civil obras construtora",
    adTerms: "construtora incorporadora apartamento financiamento obra",
    cnaes: ["41", "42", "43"],
    nicheIds: ["industria-fornecedores-b2b", "vendas-e-gtm"],
  },
  {
    id: "engineering",
    pt: "Engenharia",
    industry: "Civil Engineering",
    terms: "engenharia projetos consultoria de engenharia",
    adTerms: "projetos de engenharia laudo técnico consultoria engenharia",
    cnaes: ["71"],
    nicheIds: ["industria-fornecedores-b2b", "vendas-e-gtm"],
  },
  {
    id: "real_estate",
    pt: "Imobiliário",
    industry: "Real Estate",
    terms: "imobiliária incorporadora imóveis",
    adTerms: "imobiliária lançamento apartamentos imóveis à venda",
    cnaes: ["68"],
    nicheIds: ["vendas-e-gtm", "juridico-empresarial"],
  },
  {
    id: "logistics",
    pt: "Logística e transporte",
    industry: "Logistics and Supply Chain",
    terms: "logística transportadora frete",
    adTerms: "transportadora frete logística armazenagem cargas",
    cnaes: ["49", "50", "51", "52"],
    nicheIds: ["logistica-e-transporte", "comex-e-importacao"],
  },
  {
    id: "foreign_trade",
    pt: "Comércio exterior",
    industry: "Import and Export",
    terms: "importadora exportadora comércio exterior",
    adTerms: "importação exportação despacho aduaneiro comércio exterior",
    cnaes: ["46", "52"],
    nicheIds: ["comex-e-importacao", "logistica-e-transporte"],
  },
  {
    id: "manufacturing",
    pt: "Indústria",
    industry: "Industrial Manufacturing",
    terms: "indústria fábrica manufatura",
    adTerms: "fábrica indústria fornecedor industrial equipamentos peças",
    cnaes: ["25", "28", "22", "20", "24", "27", "10", "29", "23", "33"],
    nicheIds: ["industria-fornecedores-b2b", "logistica-e-transporte", "vendas-e-gtm"],
  },
  {
    id: "metals",
    pt: "Metalurgia e siderurgia",
    industry: "Metal Fabrication",
    terms: "metalurgia siderurgia aço",
    adTerms: "metalúrgica aço estruturas metálicas corte dobra chapas",
    cnaes: ["24", "25"],
    nicheIds: ["industria-fornecedores-b2b", "logistica-e-transporte"],
  },
  {
    id: "chemicals",
    pt: "Químicos",
    industry: "Chemical Manufacturing",
    terms: "indústria química químicos",
    adTerms: "produtos químicos indústria química solventes reagentes",
    cnaes: ["20"],
    nicheIds: ["industria-fornecedores-b2b", "logistica-e-transporte"],
  },
  {
    id: "packaging",
    pt: "Embalagens e plásticos",
    industry: "Packaging and Containers",
    terms: "embalagens plásticos",
    adTerms: "fábrica de embalagens caixa papelão embalagem plástica",
    cnaes: ["17", "22"],
    nicheIds: ["industria-fornecedores-b2b", "logistica-e-transporte"],
  },
  {
    id: "textile",
    pt: "Têxtil e confecção",
    industry: "Textile Manufacturing",
    terms: "indústria têxtil confecção vestuário",
    adTerms: "confecção atacado fábrica roupas tecidos uniformes",
    cnaes: ["13", "14"],
    nicheIds: ["industria-fornecedores-b2b", "vendas-e-gtm"],
  },
  {
    id: "automotive",
    pt: "Automotivo",
    industry: "Motor Vehicle Manufacturing",
    terms: "automotivo autopeças veículos",
    adTerms: "autopeças concessionária frota veículos peças automotivas",
    cnaes: ["29", "45"],
    nicheIds: ["industria-fornecedores-b2b", "logistica-e-transporte", "vendas-e-gtm"],
  },
  {
    id: "machinery",
    pt: "Máquinas e equipamentos",
    industry: "Machinery Manufacturing",
    terms: "máquinas equipamentos industriais",
    adTerms: "máquinas industriais equipamentos automação industrial",
    cnaes: ["28", "33"],
    nicheIds: ["industria-fornecedores-b2b", "vendas-e-gtm"],
  },
  {
    id: "electronics",
    pt: "Eletroeletrônicos",
    industry: "Electrical Equipment Manufacturing",
    terms: "eletroeletrônicos eletrônicos",
    adTerms: "equipamentos elétricos automação painel elétrico eletrônicos",
    cnaes: ["26", "27"],
    nicheIds: ["industria-fornecedores-b2b", "tecnologia-e-ti"],
  },
  {
    id: "agribusiness",
    pt: "Agronegócio",
    industry: "Farming",
    terms: "agronegócio agropecuária fazenda",
    adTerms: "agronegócio máquinas agrícolas insumos sementes fazenda",
    cnaes: ["01", "02", "03"],
    nicheIds: ["agro-b2b", "logistica-e-transporte"],
  },
  {
    id: "food_beverage",
    pt: "Alimentos e bebidas",
    industry: "Food and Beverage Manufacturing",
    terms: "alimentos bebidas indústria alimentícia",
    adTerms: "fábrica de alimentos distribuidora alimentos bebidas food service",
    cnaes: ["10", "11"],
    nicheIds: ["industria-fornecedores-b2b", "logistica-e-transporte", "vendas-e-gtm"],
  },
  {
    id: "retail",
    pt: "Varejo",
    industry: "Retail",
    terms: "varejo lojas",
    adTerms: "loja online comprar promoção entrega todo brasil",
    cnaes: ["47"],
    nicheIds: ["vendas-e-gtm", "logistica-e-transporte"],
  },
  {
    id: "wholesale",
    pt: "Distribuição e atacado",
    industry: "Wholesale",
    terms: "distribuidora atacado atacadista",
    adTerms: "distribuidora atacado fornecedor revenda atacadista",
    cnaes: ["46"],
    nicheIds: ["vendas-e-gtm", "logistica-e-transporte", "comex-e-importacao"],
  },
  {
    id: "health",
    pt: "Saúde",
    industry: "Hospitals and Health Care",
    terms: "saúde hospital clínica",
    adTerms: "clínica médica hospital exame consulta odontológica",
    cnaes: ["86", "87"],
    nicheIds: ["corretoras-de-beneficios", "vendas-e-gtm"],
  },
  {
    id: "pharma",
    pt: "Farmacêutico",
    industry: "Pharmaceutical Manufacturing",
    terms: "farmacêutica laboratório medicamentos",
    adTerms: "farmácia manipulação laboratório medicamentos suplementos",
    cnaes: ["21", "4771"],
    nicheIds: ["industria-fornecedores-b2b", "vendas-e-gtm"],
  },
  {
    id: "education",
    pt: "Educação",
    industry: "Education",
    terms: "educação escola faculdade ensino",
    adTerms: "curso graduação pós-graduação matrículas abertas escola",
    cnaes: ["85"],
    nicheIds: ["vendas-e-gtm", "tecnologia-e-ti"],
  },
  {
    id: "software",
    pt: "Tecnologia e software",
    industry: "Software Development",
    terms: "software tecnologia desenvolvimento de sistemas",
    adTerms: "sistema ERP CRM automação software gestão clínica empresa",
    cnaes: ["62", "63"],
    nicheIds: ["tecnologia-e-ti", "vendas-e-gtm"],
  },
  {
    id: "sales",
    pt: "Times de vendas B2B",
    industry: "Sales Enablement",
    terms: "times de vendas comerciais SaaS B2B",
    adTerms: "sistema vendas B2B CRM consultoria comercial prospecção",
    cnaes: ["62", "70", "73", "82"],
    nicheIds: ["vendas-e-gtm", "tecnologia-e-ti"],
  },
  {
    id: "legal",
    pt: "Jurídico e jurimetria",
    industry: "Legal Services",
    terms: "advocacia jurídico escritório de advocacia jurimetria",
    adTerms: "escritório de advocacia advogado trabalhista tributário empresarial",
    cnaes: ["6911", "6912"],
    nicheIds: ["juridico-empresarial", "vendas-e-gtm"],
  },
  {
    id: "telecom",
    pt: "Telecomunicações",
    industry: "Telecommunications",
    terms: "telecomunicações provedor internet",
    adTerms: "internet fibra empresarial provedor telecom pabx nuvem",
    cnaes: ["61"],
    nicheIds: ["tecnologia-e-ti", "vendas-e-gtm"],
  },
  {
    id: "energy",
    pt: "Energia",
    industry: "Utilities",
    terms: "energia elétrica geração solar",
    adTerms: "energia solar mercado livre de energia economia conta de luz",
    cnaes: ["35", "4321"],
    nicheIds: ["energia-e-mercado-livre", "industria-fornecedores-b2b"],
  },
  {
    id: "oil_gas",
    pt: "Petróleo e gás",
    industry: "Oil and Gas",
    terms: "petróleo gás combustíveis",
    adTerms: "combustíveis lubrificantes distribuição gás petróleo",
    cnaes: ["06", "19", "4681", "4682"],
    nicheIds: ["energia-e-mercado-livre", "industria-fornecedores-b2b", "logistica-e-transporte"],
  },
  {
    id: "mining",
    pt: "Mineração",
    industry: "Mining",
    terms: "mineração mineradora",
    adTerms: "mineração extração mineral agregados brita areia",
    cnaes: ["05", "07", "08", "09"],
    nicheIds: ["industria-fornecedores-b2b", "logistica-e-transporte"],
  },
  {
    id: "finance",
    pt: "Serviços financeiros",
    industry: "Financial Services",
    terms: "serviços financeiros financeira banco",
    adTerms: "crédito empresarial antecipação recebíveis consórcio financeira",
    cnaes: ["64", "66"],
    nicheIds: ["contabilidade-e-tributario", "juridico-empresarial", "vendas-e-gtm"],
  },
  {
    id: "insurance",
    pt: "Seguros",
    industry: "Insurance",
    terms: "seguros corretora de seguros",
    adTerms: "plano de saúde empresarial corretora de seguros seguro vida",
    cnaes: ["65", "6622"],
    nicheIds: ["corretoras-de-beneficios", "vendas-e-gtm"],
  },
  {
    id: "marketing",
    pt: "Marketing e publicidade",
    industry: "Advertising Services",
    terms: "marketing publicidade agência",
    adTerms: "agência de marketing tráfego pago performance branding vendas",
    cnaes: ["73"],
    nicheIds: ["vendas-e-gtm", "tecnologia-e-ti"],
  },
  {
    id: "consulting",
    pt: "Consultoria empresarial",
    industry: "Business Consulting and Services",
    terms: "consultoria empresarial gestão",
    adTerms: "consultoria empresarial BPO financeiro contabilidade consultiva",
    cnaes: ["70", "6920"],
    nicheIds: ["contabilidade-e-tributario", "vendas-e-gtm"],
  },
  {
    id: "hospitality",
    pt: "Turismo e hotelaria",
    industry: "Hospitality",
    terms: "turismo hotelaria hotel",
    adTerms: "hotel pousada resort agência de turismo viagens corporativas",
    cnaes: ["55", "79"],
    nicheIds: ["vendas-e-gtm"],
  },
  {
    id: "security",
    pt: "Segurança",
    industry: "Security and Investigations",
    terms: "segurança patrimonial vigilância",
    adTerms: "segurança patrimonial portaria remota monitoramento câmeras",
    cnaes: ["80"],
    nicheIds: ["industria-fornecedores-b2b", "vendas-e-gtm"],
  },
  {
    id: "facilities",
    pt: "Facilities e serviços",
    industry: "Facilities Services",
    terms: "facilities limpeza manutenção terceirização",
    adTerms: "terceirização limpeza portaria facilities manutenção predial",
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

/** Returns commercial Portuguese Meta Ads query phrases for a segment id or label. */
export function segmentAdTerms(raw: string | undefined | null): string | undefined {
  return resolveSegment(raw)?.adTerms;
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
