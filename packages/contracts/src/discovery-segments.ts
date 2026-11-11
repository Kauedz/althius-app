/**
 * What a company does, as a person picks it. Each segment knows how to ask the data service: the English industry
 * name (most sources index by it) and the Portuguese words (for sources that read a description).
 */
export const DISCOVERY_SEGMENTS = [
  {
    id: "construction",
    pt: "Construção civil",
    industry: "Construction",
    terms: "construção civil obras construtora",
  },
  {
    id: "engineering",
    pt: "Engenharia",
    industry: "Civil Engineering",
    terms: "engenharia projetos consultoria de engenharia",
  },
  {
    id: "real_estate",
    pt: "Imobiliário",
    industry: "Real Estate",
    terms: "imobiliária incorporadora imóveis",
  },
  {
    id: "logistics",
    pt: "Logística e transporte",
    industry: "Logistics and Supply Chain",
    terms: "logística transportadora frete",
  },
  {
    id: "foreign_trade",
    pt: "Comércio exterior",
    industry: "Import and Export",
    terms: "importadora exportadora comércio exterior",
  },
  {
    id: "manufacturing",
    pt: "Indústria",
    industry: "Industrial Manufacturing",
    terms: "indústria fábrica manufatura",
  },
  {
    id: "metals",
    pt: "Metalurgia e siderurgia",
    industry: "Metal Fabrication",
    terms: "metalurgia siderurgia aço",
  },
  {
    id: "chemicals",
    pt: "Químicos",
    industry: "Chemical Manufacturing",
    terms: "indústria química químicos",
  },
  {
    id: "packaging",
    pt: "Embalagens e plásticos",
    industry: "Packaging and Containers",
    terms: "embalagens plásticos",
  },
  {
    id: "textile",
    pt: "Têxtil e confecção",
    industry: "Textile Manufacturing",
    terms: "indústria têxtil confecção vestuário",
  },
  {
    id: "automotive",
    pt: "Automotivo",
    industry: "Motor Vehicle Manufacturing",
    terms: "automotivo autopeças veículos",
  },
  {
    id: "machinery",
    pt: "Máquinas e equipamentos",
    industry: "Machinery Manufacturing",
    terms: "máquinas equipamentos industriais",
  },
  {
    id: "electronics",
    pt: "Eletroeletrônicos",
    industry: "Electrical Equipment Manufacturing",
    terms: "eletroeletrônicos eletrônicos",
  },
  {
    id: "agribusiness",
    pt: "Agronegócio",
    industry: "Farming",
    terms: "agronegócio agropecuária fazenda",
  },
  {
    id: "food_beverage",
    pt: "Alimentos e bebidas",
    industry: "Food and Beverage Manufacturing",
    terms: "alimentos bebidas indústria alimentícia",
  },
  { id: "retail", pt: "Varejo", industry: "Retail", terms: "varejo lojas" },
  {
    id: "wholesale",
    pt: "Distribuição e atacado",
    industry: "Wholesale",
    terms: "distribuidora atacado atacadista",
  },
  {
    id: "health",
    pt: "Saúde",
    industry: "Hospitals and Health Care",
    terms: "saúde hospital clínica",
  },
  {
    id: "pharma",
    pt: "Farmacêutico",
    industry: "Pharmaceutical Manufacturing",
    terms: "farmacêutica laboratório medicamentos",
  },
  {
    id: "education",
    pt: "Educação",
    industry: "Education",
    terms: "educação escola faculdade ensino",
  },
  {
    id: "software",
    pt: "Tecnologia e software",
    industry: "Software Development",
    terms: "software tecnologia desenvolvimento de sistemas",
  },
  {
    id: "sales",
    pt: "Times de vendas B2B",
    industry: "Sales Enablement",
    terms: "times de vendas comerciais SaaS B2B",
  },
  {
    id: "legal",
    pt: "Jurídico e jurimetria",
    industry: "Legal Services",
    terms: "advocacia jurídico escritório de advocacia jurimetria",
  },
  {
    id: "telecom",
    pt: "Telecomunicações",
    industry: "Telecommunications",
    terms: "telecomunicações provedor internet",
  },
  { id: "energy", pt: "Energia", industry: "Utilities", terms: "energia elétrica geração solar" },
  {
    id: "oil_gas",
    pt: "Petróleo e gás",
    industry: "Oil and Gas",
    terms: "petróleo gás combustíveis",
  },
  { id: "mining", pt: "Mineração", industry: "Mining", terms: "mineração mineradora" },
  {
    id: "finance",
    pt: "Serviços financeiros",
    industry: "Financial Services",
    terms: "serviços financeiros financeira banco",
  },
  { id: "insurance", pt: "Seguros", industry: "Insurance", terms: "seguros corretora de seguros" },
  {
    id: "marketing",
    pt: "Marketing e publicidade",
    industry: "Advertising Services",
    terms: "marketing publicidade agência",
  },
  {
    id: "consulting",
    pt: "Consultoria empresarial",
    industry: "Business Consulting and Services",
    terms: "consultoria empresarial gestão",
  },
  {
    id: "hospitality",
    pt: "Turismo e hotelaria",
    industry: "Hospitality",
    terms: "turismo hotelaria hotel",
  },
  {
    id: "security",
    pt: "Segurança",
    industry: "Security and Investigations",
    terms: "segurança patrimonial vigilância",
  },
  {
    id: "facilities",
    pt: "Facilities e serviços",
    industry: "Facilities Services",
    terms: "facilities limpeza manutenção terceirização",
  },
] as const;

export type DiscoverySegmentId = (typeof DISCOVERY_SEGMENTS)[number]["id"];

export function segmentById(id: string | undefined | null) {
  return DISCOVERY_SEGMENTS.find((segment) => segment.id === id);
}

/** What a search for this segment sends: the English industry, the Portuguese words, and the segment itself. */
export function criteriaForSegment(id: DiscoverySegmentId) {
  const segment = DISCOVERY_SEGMENTS.find((item) => item.id === id);
  if (!segment) throw new Error(`Unknown segment ${id}`);
  return { segment: segment.id, industry: segment.industry, query: segment.terms };
}
