import { formatCnae } from "./accounts.js";
import { CNAE_DIVISION_NAMES, cnaeByCode, searchCnaes } from "./cnae-catalog.js";

/** One guided business activity mapped to its CNAE subclass and rich pt-BR synonyms. */
export type CnaeActivityItem = {
  /** 7-digit CNAE code as registered in the Federal Revenue (e.g. "6911701"). */
  code: string;
  /** Friendly, layman-understandable title in Portuguese (e.g. "Advocacia"). */
  title: string;
  /** Primary business sector (e.g. "Jurídico", "Tecnologia e Software"). */
  sector: string;
  /** Formatted CNAE code (e.g. "6911-7/01"). */
  formattedCode: string;
  /** Official IBGE subclass description. */
  description: string;
  /** pt-BR synonyms, colloquial terms and keywords for search. */
  synonyms: readonly string[];
  /** Whether this is a high-frequency popular B2B suggestion shown before typing. */
  popular?: boolean;
};

export type CnaeActivityGroup = {
  sector: string;
  items: CnaeActivityItem[];
};

/** From this many letters a typed word may be just the beginning or the middle of a longer one. */
const MIN_PART_OF_WORD = 3;

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/**
 * Pre-indexed curated list of common B2B business activities in Brazil with friendly names and synonyms.
 * Covers over 60 common B2B segments aligned with DISCOVERY_SEGMENTS and Brazilian market practice.
 */
export const CNAE_ACTIVITIES: readonly CnaeActivityItem[] = [
  // --- Jurídico ---
  {
    code: "6911701",
    title: "Advocacia",
    sector: "Jurídico",
    formattedCode: "6911-7/01",
    description: "Serviços advocatícios",
    synonyms: [
      "juridico",
      "jurídico",
      "advogado",
      "advogados",
      "advog",
      "advocacia",
      "direito",
      "escritorio de advocacia",
      "contencioso",
      "consultoria juridica",
      "processos judiciais",
    ],
    popular: true,
  },
  {
    code: "6911702",
    title: "Serviços jurídicos",
    sector: "Jurídico",
    formattedCode: "6911-7/02",
    description: "Atividades auxiliares da justiça",
    synonyms: [
      "juridico",
      "jurídico",
      "servicos juridicos",
      "auxiliar da justica",
      "pericia judicial",
      "perito",
      "mediacao",
      "arbitragem",
      "conciliacao",
      "advog",
      "jurimetria",
    ],
    popular: true,
  },
  {
    code: "6912500",
    title: "Cartórios",
    sector: "Jurídico",
    formattedCode: "6912-5/00",
    description: "Cartórios",
    synonyms: [
      "cartorio",
      "cartório",
      "tabelionato",
      "registro civil",
      "registro de imoveis",
      "notas",
      "protesto",
      "juridico",
      "jurídico",
      "escritura",
      "advog",
      "servicos juridicos e cartoriais",
    ],
    popular: true,
  },

  // --- Tecnologia e Software ---
  {
    code: "6201501",
    title: "Desenvolvimento de software sob encomenda",
    sector: "Tecnologia e Software",
    formattedCode: "6201-5/01",
    description: "Desenvolvimento de programas de computador sob encomenda",
    synonyms: [
      "software",
      "ti",
      "programacao",
      "desenvolvimento de sistemas",
      "programador",
      "dev",
      "tech",
      "aplicativos",
      "apps",
      "computacao",
      "desenvolvedora",
      "fabrica de software",
    ],
    popular: true,
  },
  {
    code: "6201502",
    title: "Web design e desenvolvimento web",
    sector: "Tecnologia e Software",
    formattedCode: "6201-5/02",
    description: "Web design",
    synonyms: [
      "web design",
      "sites",
      "websites",
      "desenvolvimento web",
      "ui/ux",
      "frontend",
      "ti",
      "software",
      "criacao de sites",
    ],
  },
  {
    code: "6202300",
    title: "Software customizável",
    sector: "Tecnologia e Software",
    formattedCode: "6202-3/00",
    description: "Desenvolvimento e licenciamento de programas de computador customizáveis",
    synonyms: [
      "software",
      "ti",
      "customizavel",
      "sistemas integrados",
      "erp",
      "crm",
      "licenciamento de software",
      "tech",
    ],
    popular: true,
  },
  {
    code: "6203100",
    title: "Software padrão e SaaS",
    sector: "Tecnologia e Software",
    formattedCode: "6203-1/00",
    description: "Desenvolvimento e licenciamento de programas de computador não customizáveis",
    synonyms: [
      "software",
      "ti",
      "saas",
      "software como servico",
      "aplicativos prontos",
      "licencas",
      "cloud",
      "plataforma",
    ],
    popular: true,
  },
  {
    code: "6204000",
    title: "Consultoria em TI",
    sector: "Tecnologia e Software",
    formattedCode: "6204-0/00",
    description: "Consultoria em tecnologia da informação",
    synonyms: [
      "ti",
      "software",
      "consultoria em ti",
      "transformacao digital",
      "seguranca da informacao",
      "infraestrutura ti",
      "cloud computing",
      "tech",
    ],
    popular: true,
  },
  {
    code: "6209100",
    title: "Suporte técnico e manutenção em TI",
    sector: "Tecnologia e Software",
    formattedCode: "6209-1/00",
    description: "Suporte técnico, manutenção e outros serviços em tecnologia da informação",
    synonyms: [
      "ti",
      "suporte tecnico",
      "helpdesk",
      "manutencao de computadores",
      "redes de computadores",
      "hardware",
      "software",
    ],
  },
  {
    code: "6311900",
    title: "Hospedagem e serviços de dados na nuvem",
    sector: "Tecnologia e Software",
    formattedCode: "6311-9/00",
    description:
      "Tratamento de dados, provedores de serviços de aplicação e serviços de hospedagem na internet",
    synonyms: [
      "hospedagem",
      "cloud",
      "data center",
      "servidores",
      "banco de dados",
      "tratamento de dados",
      "ti",
      "software",
    ],
  },
  {
    code: "6319400",
    title: "Portais e provedores de conteúdo",
    sector: "Tecnologia e Software",
    formattedCode: "6319-4/00",
    description: "Portais, provedores de conteúdo e outros serviços de informação na internet",
    synonyms: [
      "portal",
      "conteudo web",
      "provedor de conteudo",
      "ti",
      "internet",
      "midia digital",
      "plataformas online",
    ],
  },
  {
    code: "6110803",
    title: "Provedores de internet e banda larga",
    sector: "Tecnologia e Software",
    formattedCode: "6110-8/03",
    description: "Serviços de comunicação multimídia - SCM",
    synonyms: [
      "provedor",
      "provedor de internet",
      "isp",
      "banda larga",
      "fibra optica",
      "telecom",
      "telecomunicacoes",
      "ti",
    ],
  },

  // --- Consultoria e Gestão ---
  {
    code: "7020400",
    title: "Consultoria empresarial",
    sector: "Consultoria e Gestão",
    formattedCode: "7020-4/00",
    description:
      "Atividades de consultoria em gestão empresarial, exceto consultoria técnica específica",
    synonyms: [
      "consultoria",
      "gestao empresarial",
      "administracao",
      "planejamento estrategico",
      "processos",
      "consultoria de negocios",
      "reestruturacao",
    ],
    popular: true,
  },
  {
    code: "6920601",
    title: "Contabilidade",
    sector: "Consultoria e Gestão",
    formattedCode: "6920-6/01",
    description: "Atividades de contabilidade",
    synonyms: [
      "contabilidade",
      "contador",
      "escritorio contabil",
      "fiscal",
      "tributario",
      "balancos",
      "folha de pagamento",
      "bpo financeiro",
    ],
    popular: true,
  },
  {
    code: "6920602",
    title: "Auditoria e consultoria tributária",
    sector: "Consultoria e Gestão",
    formattedCode: "6920-6/02",
    description: "Atividades de consultoria e auditoria contábil e tributária",
    synonyms: [
      "auditoria",
      "auditor",
      "tributario",
      "consultoria tributaria",
      "compliance",
      "planejamento fiscal",
    ],
  },
  {
    code: "8211300",
    title: "Apoio administrativo e BPO",
    sector: "Consultoria e Gestão",
    formattedCode: "8211-3/00",
    description: "Serviços combinados de escritório e apoio administrativo",
    synonyms: [
      "bpo",
      "apoio administrativo",
      "servicos administrativos",
      "secretariado",
      "terceirizacao de escritorio",
      "backoffice",
    ],
  },

  // --- Marketing e Comunicação ---
  {
    code: "7311400",
    title: "Agências de publicidade e marketing",
    sector: "Marketing e Comunicação",
    formattedCode: "7311-4/00",
    description: "Agências de publicidade",
    synonyms: [
      "marketing",
      "publicidade",
      "agencia de marketing",
      "agencia de publicidade",
      "propaganda",
      "social media",
      "trafego pago",
      "branding",
      "comunicacao",
    ],
    popular: true,
  },
  {
    code: "7319002",
    title: "Promoção de vendas e trade marketing",
    sector: "Marketing e Comunicação",
    formattedCode: "7319-0/02",
    description: "Promoção de vendas",
    synonyms: ["promocao de vendas", "trade marketing", "merchandising", "vendas", "promotores"],
  },
  {
    code: "7319003",
    title: "Marketing direto",
    sector: "Marketing e Comunicação",
    formattedCode: "7319-0/03",
    description: "Marketing direto",
    synonyms: [
      "marketing direto",
      "email marketing",
      "mala direta",
      "inbound marketing",
      "lead generation",
      "marketing",
    ],
  },
  {
    code: "7320300",
    title: "Pesquisas de mercado e opinião",
    sector: "Marketing e Comunicação",
    formattedCode: "7320-3/00",
    description: "Pesquisas de mercado e de opinião pública",
    synonyms: [
      "pesquisa de mercado",
      "pesquisa de opiniao",
      "analise de mercado",
      "consumer insights",
      "estudos de mercado",
    ],
  },
  {
    code: "7410202",
    title: "Design de interiores e decoração",
    sector: "Marketing e Comunicação",
    formattedCode: "7410-2/02",
    description: "Design de interiores",
    synonyms: [
      "design de interiores",
      "decoracao",
      "decorador",
      "ambientacao",
      "arquitetura de interiores",
    ],
  },
  {
    code: "7420001",
    title: "Fotografia comercial e corporativa",
    sector: "Marketing e Comunicação",
    formattedCode: "7420-0/01",
    description: "Atividades de produção de fotografias, exceto aérea e submarina",
    synonyms: [
      "fotografia",
      "fotografo",
      "estudio fotografico",
      "fotos de produtos",
      "foto corporativa",
    ],
  },
  {
    code: "5911199",
    title: "Produção de vídeo e audiovisual",
    sector: "Marketing e Comunicação",
    formattedCode: "5911-1/99",
    description:
      "Atividades de produção cinematográfica, de vídeos e de programas de televisão não especificadas anteriormente",
    synonyms: [
      "video",
      "audiovisual",
      "produtora de video",
      "comerciais",
      "institucional",
      "filmagens",
      "animacao",
    ],
  },
  {
    code: "8230001",
    title: "Organização de eventos e feiras",
    sector: "Marketing e Comunicação",
    formattedCode: "8230-0/01",
    description: "Serviços de organização de feiras, congressos, exposições e festas",
    synonyms: [
      "eventos",
      "feiras de negocios",
      "congressos",
      "organizadora de eventos",
      "convencoes",
      "estandes",
    ],
  },

  // --- Engenharia e Arquitetura ---
  {
    code: "7112000",
    title: "Engenharia e projetos técnicos",
    sector: "Engenharia e Arquitetura",
    formattedCode: "7112-0/00",
    description: "Serviços de engenharia",
    synonyms: [
      "engenharia",
      "projetos de engenharia",
      "engenheiro",
      "calculo estrutural",
      "consultoria de engenharia",
      "laudos tecnicos",
      "obras",
    ],
    popular: true,
  },
  {
    code: "7111100",
    title: "Arquitetura e urbanismo",
    sector: "Engenharia e Arquitetura",
    formattedCode: "7111-1/00",
    description: "Serviços de arquitetura",
    synonyms: [
      "arquitetura",
      "arquiteto",
      "urbanismo",
      "projetos arquitetonicos",
      "plantas",
      "reformas arquitetonicas",
    ],
    popular: true,
  },
  {
    code: "7120100",
    title: "Ensaios e análises técnicas",
    sector: "Engenharia e Arquitetura",
    formattedCode: "7120-1/00",
    description: "Ensaios de materiais e de produtos; análise e controle de qualidade",
    synonyms: [
      "analises tecnicas",
      "controle de qualidade",
      "ensaios de materiais",
      "laboratorio de ensaios",
      "calibracao",
      "metrologia",
      "inspecao",
    ],
  },

  // --- Construção e Imobiliário ---
  {
    code: "4120400",
    title: "Construção de edifícios e obras civis",
    sector: "Construção e Imobiliário",
    formattedCode: "4120-4/00",
    description: "Construção de edifícios",
    synonyms: [
      "construcao civil",
      "construtora",
      "edificios",
      "obras",
      "predios",
      "engenharia civil",
      "empreiteira",
    ],
    popular: true,
  },
  {
    code: "4110700",
    title: "Incorporação imobiliária",
    sector: "Construção e Imobiliário",
    formattedCode: "4110-7/00",
    description: "Incorporação de empreendimentos imobiliários",
    synonyms: [
      "incorporadora",
      "incorporacao imobiliaria",
      "loteamentos",
      "lancamentos imobiliarios",
      "empreendimentos",
    ],
  },
  {
    code: "4211101",
    title: "Obras viárias e infraestrutura",
    sector: "Construção e Imobiliário",
    formattedCode: "4211-1/01",
    description: "Construção de rodovias e ferrovias",
    synonyms: [
      "infraestrutura",
      "rodovias",
      "pavimentacao",
      "asfalto",
      "ferrovias",
      "obras pesadas",
    ],
  },
  {
    code: "4313400",
    title: "Terraplenagem e demolição",
    sector: "Construção e Imobiliário",
    formattedCode: "4313-4/00",
    description: "Obras de terraplenagem",
    synonyms: ["terraplenagem", "terraplanagem", "demolicao", "escavacao", "fundacoes", "aterro"],
  },
  {
    code: "4321500",
    title: "Instalações elétricas industriais e prediais",
    sector: "Construção e Imobiliário",
    formattedCode: "4321-5/00",
    description: "Instalação e manutenção elétrica",
    synonyms: [
      "instalacao eletrica",
      "eletricista industrial",
      "alta tensao",
      "painel eletrico",
      "subestacao",
      "manutencao eletrica",
    ],
  },
  {
    code: "4322301",
    title: "Instalações hidráulicas e sanitárias",
    sector: "Construção e Imobiliário",
    formattedCode: "4322-3/01",
    description: "Instalações hidráulicas, sanitárias e de gás",
    synonyms: [
      "instalacao hidraulica",
      "encanamento industrial",
      "tubulacoes",
      "saneamento",
      "gas",
    ],
  },
  {
    code: "4322302",
    title: "Climatização, ar-condicionado e HVAC",
    sector: "Construção e Imobiliário",
    formattedCode: "4322-3/02",
    description:
      "Instalação e manutenção de sistemas centrais de ar condicionado, de ventilação e refrigeração",
    synonyms: [
      "ar condicionado",
      "climatizacao",
      "hvac",
      "refrigeracao",
      "ventilacao",
      "sistemas de ar condicionado",
    ],
    popular: true,
  },
  {
    code: "6821801",
    title: "Imobiliárias e corretagem",
    sector: "Construção e Imobiliário",
    formattedCode: "6821-8/01",
    description: "Corretagem na compra e venda e avaliação de imóveis",
    synonyms: [
      "imobiliaria",
      "corretor de imoveis",
      "venda de imoveis",
      "locacao de imoveis",
      "avaliacao imobiliaria",
    ],
    popular: true,
  },
  {
    code: "6822600",
    title: "Administração de condomínios e imóveis",
    sector: "Construção e Imobiliário",
    formattedCode: "6822-6/00",
    description: "Gestão e administração da propriedade imobiliária",
    synonyms: [
      "administradora de condominios",
      "gestao condominial",
      "sindico profissional",
      "administracao de imoveis",
    ],
  },

  // --- Logística e Transporte ---
  {
    code: "4930202",
    title: "Transporte rodoviário de cargas",
    sector: "Logística e Transporte",
    formattedCode: "4930-2/02",
    description:
      "Transporte rodoviário de carga, exceto produtos perigosos e mudanças, intermunicipal, interestadual e internacional",
    synonyms: [
      "transportadora",
      "transporte de carga",
      "frete",
      "caminhao",
      "carretas",
      "logistica de transporte",
      "frotas de carga",
    ],
    popular: true,
  },
  {
    code: "4930201",
    title: "Transporte de carga municipal e distribuição urbana",
    sector: "Logística e Transporte",
    formattedCode: "4930-2/01",
    description: "Transporte rodoviário de carga, exceto produtos perigosos e mudanças, municipal",
    synonyms: [
      "transportadora municipal",
      "frete local",
      "distribuicao urbana",
      "entregas urbanas",
    ],
  },
  {
    code: "5211701",
    title: "Armazéns gerais",
    sector: "Logística e Transporte",
    formattedCode: "5211-7/01",
    description: "Armazéns gerais - emissão de warrant",
    synonyms: ["armazens gerais", "armazenagem", "deposito", "warrant", "silagem", "logistica"],
  },
  {
    code: "5211799",
    title: "Centros de distribuição e armazenagem",
    sector: "Logística e Transporte",
    formattedCode: "5211-7/99",
    description: "Depósitos de mercadorias para terceiros, exceto armazéns gerais e guarda-móveis",
    synonyms: [
      "centro de distribuicao",
      "cd",
      "armazenamento",
      "fulfillment",
      "estoque terceirizado",
      "logistica",
    ],
    popular: true,
  },
  {
    code: "5250801",
    title: "Comissárias de despacho e aduana",
    sector: "Logística e Transporte",
    formattedCode: "5250-8/01",
    description: "Comissária de despachos",
    synonyms: [
      "despachante aduaneiro",
      "aduana",
      "comercio exterior",
      "importacao",
      "exportacao",
      "desembaraco aduaneiro",
    ],
  },
  {
    code: "5250803",
    title: "Agenciamento de cargas e fretes",
    sector: "Logística e Transporte",
    formattedCode: "5250-8/03",
    description: "Agenciamento de cargas, exceto para o transporte marítimo",
    synonyms: [
      "agenciamento de carga",
      "agente de carga",
      "freight forwarder",
      "logistica internacional",
      "agenciador de frete",
    ],
  },
  {
    code: "5320202",
    title: "Entregas rápidas e motofrete",
    sector: "Logística e Transporte",
    formattedCode: "5320-2/02",
    description: "Serviços de entrega rápida",
    synonyms: ["motoboy", "motofrete", "courier", "entrega expressa", "delivery corporativo"],
  },
  {
    code: "7711000",
    title: "Locação de veículos e gestão de frotas",
    sector: "Logística e Transporte",
    formattedCode: "7711-0/00",
    description: "Locação de automóveis sem condutor",
    synonyms: [
      "locadora de veiculos",
      "aluguel de carros",
      "gestao de frotas",
      "terceirizacao de frota",
      "rent a car",
    ],
  },

  // --- Facilities e Serviços ---
  {
    code: "8121400",
    title: "Limpeza predial e comercial",
    sector: "Facilities e Serviços",
    formattedCode: "8121-4/00",
    description: "Limpeza em prédios e em domicílios",
    synonyms: [
      "limpeza",
      "conservacao",
      "facilities",
      "empresa de limpeza",
      "servicos de limpeza predial",
      "limpeza corporativa",
      "asneio",
    ],
    popular: true,
  },
  {
    code: "8122200",
    title: "Dedetização e controle de pragas",
    sector: "Facilities e Serviços",
    formattedCode: "8122-2/00",
    description: "Imunização e controle de pragas urbanas",
    synonyms: [
      "dedetizacao",
      "dedetizadora",
      "controle de pragas",
      "desinsetizacao",
      "desratizacao",
      "sanitizacao",
    ],
  },
  {
    code: "8011101",
    title: "Segurança patrimonial e vigilância",
    sector: "Facilities e Serviços",
    formattedCode: "8011-1/01",
    description: "Atividades de vigilância e segurança privada",
    synonyms: [
      "seguranca patrimonial",
      "vigilancia privada",
      "vigilante",
      "escolta armada",
      "seguranca armada",
      "guarda",
    ],
    popular: true,
  },
  {
    code: "8020001",
    title: "Monitoramento de segurança eletrônica",
    sector: "Facilities e Serviços",
    formattedCode: "8020-0/01",
    description: "Atividades de monitoramento de sistemas de segurança eletrônico",
    synonyms: [
      "seguranca eletronica",
      "alarme",
      "cameras de seguranca",
      "cftv",
      "portaria remota",
      "monitoramento 24 horas",
    ],
  },
  {
    code: "7739099",
    title: "Locação de máquinas e equipamentos comerciais",
    sector: "Facilities e Serviços",
    formattedCode: "7739-0/99",
    description:
      "Aluguel de outras máquinas e equipamentos comerciais e industriais não especificados anteriormente, sem operador",
    synonyms: [
      "locacao de maquinas",
      "aluguel de equipamentos",
      "plataformas elevatorias",
      "geradores",
      "compressores",
    ],
  },
  {
    code: "8220200",
    title: "Call center e teleatendimento",
    sector: "Facilities e Serviços",
    formattedCode: "8220-2/00",
    description: "Atividades de teleatendimento",
    synonyms: [
      "call center",
      "teleatendimento",
      "telemarketing",
      "contact center",
      "sac",
      "ouvidoria",
    ],
  },
  {
    code: "8291100",
    title: "Cobrança e recuperação de crédito",
    sector: "Facilities e Serviços",
    formattedCode: "8291-1/00",
    description: "Atividades de cobrança e informações cadastrais",
    synonyms: [
      "cobranca",
      "recuperacao de credito",
      "assessoria de cobranca",
      "inadimplencia",
      "analise de credito",
    ],
  },

  // --- RH e Pessoas ---
  {
    code: "7810800",
    title: "Recrutamento, seleção e trabalho temporário",
    sector: "RH e Pessoas",
    formattedCode: "7810-8/00",
    description: "Locação de mão-de-obra temporária",
    synonyms: [
      "recursos humanos",
      "rh",
      "recrutamento e selecao",
      "agencia de empregos",
      "headhunter",
      "trabalho temporario",
      "talentos",
    ],
    popular: true,
  },
  {
    code: "7820500",
    title: "Terceirização de mão de obra",
    sector: "RH e Pessoas",
    formattedCode: "7820-5/00",
    description: "Locação de mão-de-obra temporária",
    synonyms: [
      "terceirizacao de mao de obra",
      "trabalhadores temporarios",
      "cessao de mao de obra",
      "rh",
    ],
  },

  // --- Saúde ---
  {
    code: "8610101",
    title: "Hospitais",
    sector: "Saúde",
    formattedCode: "8610-1/01",
    description:
      "Atividades de atendimento hospitalar, exceto pronto-socorro e assistência a pacientes com transtornos mentais e dependência química",
    synonyms: ["hospital", "hospitalar", "internacao", "leitos", "centro cirurgico", "saude"],
    popular: true,
  },
  {
    code: "8630501",
    title: "Clínicas médicas e consultórios",
    sector: "Saúde",
    formattedCode: "8630-5/01",
    description:
      "Atividade médica ambulatorial com recursos para realização de procedimentos cirúrgicos",
    synonyms: [
      "clinica medica",
      "consultorio medico",
      "medicina",
      "cirurgias ambulatoriais",
      "medico",
      "saude",
    ],
    popular: true,
  },
  {
    code: "8640202",
    title: "Laboratórios de análises clínicas",
    sector: "Saúde",
    formattedCode: "8640-2/02",
    description: "Laboratórios clínicos",
    synonyms: [
      "laboratorio",
      "analises clinicas",
      "exames de sangue",
      "diagnostico por imagem",
      "patologia clinica",
    ],
    popular: true,
  },
  {
    code: "8630504",
    title: "Clínicas odontológicas",
    sector: "Saúde",
    formattedCode: "8630-5/04",
    description: "Atividade odontológica",
    synonyms: [
      "dentista",
      "odontologia",
      "consultorio odontologico",
      "implantes dentarios",
      "ortodontia",
    ],
  },
  {
    code: "6550200",
    title: "Planos de saúde",
    sector: "Saúde",
    formattedCode: "6550-2/00",
    description: "Planos de saúde",
    synonyms: ["plano de saude", "convenio medico", "operadora de saude", "assistencia medica"],
  },
  {
    code: "2121101",
    title: "Indústria farmacêutica e medicamentos",
    sector: "Saúde",
    formattedCode: "2121-1/01",
    description: "Fabricação de medicamentos alopáticos para uso humano",
    synonyms: ["farmaceutica", "laboratorio farmaceutico", "medicamentos", "remedios", "farmacos"],
  },

  // --- Educação ---
  {
    code: "8513900",
    title: "Escolas e colégios",
    sector: "Educação",
    formattedCode: "8513-9/00",
    description: "Ensino fundamental",
    synonyms: ["escola", "colegio", "ensino fundamental", "ensino medio", "instituicao de ensino"],
  },
  {
    code: "8532500",
    title: "Faculdades e universidades",
    sector: "Educação",
    formattedCode: "8532-5/00",
    description: "Educação superior - graduação e pós-graduação",
    synonyms: ["faculdade", "universidade", "ensino superior", "graduacao", "pos graduacao", "ead"],
  },
  {
    code: "8599603",
    title: "Cursos livres e treinamentos corporativos",
    sector: "Educação",
    formattedCode: "8599-6/03",
    description: "Treinamento em informática",
    synonyms: [
      "treinamento corporativo",
      "cursos livres",
      "capacitacao profissional",
      "workshops",
      "educacao corporativa",
    ],
    popular: true,
  },
  {
    code: "8593700",
    title: "Escolas de idiomas",
    sector: "Educação",
    formattedCode: "8593-7/00",
    description: "Ensino de idiomas",
    synonyms: ["escola de ingles", "escola de idiomas", "curso de ingles", "linguas estrangeiras"],
  },

  // --- Financeiro e Seguros ---
  {
    code: "6422100",
    title: "Bancos e fintechs",
    sector: "Financeiro e Seguros",
    formattedCode: "6422-1/00",
    description: "Bancos múltiplos, com carteira comercial",
    synonyms: [
      "banco",
      "fintech",
      "instituicao financeira",
      "servicos financeiros",
      "conta digital",
      "credito",
    ],
    popular: true,
  },
  {
    code: "6622300",
    title: "Corretoras de seguros",
    sector: "Financeiro e Seguros",
    formattedCode: "6622-3/00",
    description:
      "Corretores e agentes de seguros, de planos de previdência complementar e de saúde",
    synonyms: [
      "seguros",
      "corretora de seguros",
      "apolice",
      "corretor",
      "previdencia privada",
      "seguro auto",
      "seguro de vida",
    ],
    popular: true,
  },
  {
    code: "6619302",
    title: "Correspondentes bancários e crédito",
    sector: "Financeiro e Seguros",
    formattedCode: "6619-3/02",
    description: "Correspondentes de instituições financeiras",
    synonyms: ["correspondente bancario", "emprestimos", "financiamento", "credito consignado"],
  },

  // --- Indústria e Manufatura ---
  {
    code: "2539001",
    title: "Usinagem, torneamento e solda",
    sector: "Indústria e Manufatura",
    formattedCode: "2539-0/01",
    description: "Usinagem, torneamento e solda",
    synonyms: [
      "usinagem",
      "torno",
      "solda",
      "caldeiraria",
      "metalurgica",
      "pecas metalicas",
      "cnc",
    ],
    popular: true,
  },
  {
    code: "2511000",
    title: "Estruturas metálicas e serralheria industrial",
    sector: "Indústria e Manufatura",
    formattedCode: "2511-0/00",
    description: "Fabricação de estruturas metálicas",
    synonyms: [
      "estruturas metalicas",
      "galpoes",
      "serralheria industrial",
      "coberturas metalicas",
      "siderurgia",
    ],
  },
  {
    code: "2869100",
    title: "Fabricação de máquinas industriais",
    sector: "Indústria e Manufatura",
    formattedCode: "2869-1/00",
    description:
      "Fabricação de máquinas e equipamentos para uso industrial específico não especificados anteriormente",
    synonyms: [
      "maquinas industriais",
      "fabricacao de maquinas",
      "equipamentos industriais",
      "automacao",
    ],
  },
  {
    code: "3314710",
    title: "Manutenção de máquinas industriais",
    sector: "Indústria e Manufatura",
    formattedCode: "3314-7/10",
    description:
      "Manutenção e reparação de máquinas e equipamentos para uso geral não especificados anteriormente",
    synonyms: ["manutencao industrial", "reparo de maquinas", "assistencia tecnica industrial"],
  },
  {
    code: "2099199",
    title: "Indústria química e matérias-primas",
    sector: "Indústria e Manufatura",
    formattedCode: "2099-1/99",
    description: "Fabricação de outros produtos químicos não especificados anteriormente",
    synonyms: ["quimica", "industria quimica", "produtos quimicos", "solventes", "resinas"],
  },
  {
    code: "2222600",
    title: "Fabricação de embalagens plásticas",
    sector: "Indústria e Manufatura",
    formattedCode: "2222-6/00",
    description: "Fabricação de embalagens de material plástico",
    synonyms: ["embalagens plasticas", "plasticos", "filmes plasticos", "potes", "frascos"],
  },
  {
    code: "1732000",
    title: "Fabricação de caixas e embalagens de papelão",
    sector: "Indústria e Manufatura",
    formattedCode: "1732-0/00",
    description: "Fabricação de embalagens de papelão ondulado",
    synonyms: ["caixas de papelao", "papelao ondulado", "embalagens de papel", "cartonagem"],
  },
  {
    code: "3839499",
    title: "Reciclagem e recuperação de materiais",
    sector: "Indústria e Manufatura",
    formattedCode: "3839-4/99",
    description: "Recuperação de materiais não especificados anteriormente",
    synonyms: [
      "reciclagem",
      "sucata",
      "recuperacao de materiais",
      "sustentabilidade",
      "economia circular",
    ],
  },

  // --- Comércio Atacadista ---
  {
    code: "4639701",
    title: "Distribuidora e atacado de alimentos",
    sector: "Comércio Atacadista",
    formattedCode: "4639-7/01",
    description: "Comércio atacadista de produtos alimentícios em geral",
    synonyms: [
      "distribuidora de alimentos",
      "atacado alimenticio",
      "comercio atacadista alimentos",
      "mantimentos",
    ],
    popular: true,
  },
  {
    code: "4679699",
    title: "Atacado de materiais de construção",
    sector: "Comércio Atacadista",
    formattedCode: "4679-6/99",
    description: "Comércio atacadista de materiais de construção em geral",
    synonyms: [
      "atacado material de construcao",
      "distribuidora construcao",
      "materiais de construcao",
    ],
  },
  {
    code: "4663000",
    title: "Atacado de máquinas e peças industriais",
    sector: "Comércio Atacadista",
    formattedCode: "4663-0/00",
    description:
      "Comércio atacadista de máquinas e equipamentos para uso industrial; partes e peças",
    synonyms: [
      "atacado maquinas",
      "distribuidora maquinas",
      "equipamentos industriais",
      "pecas industriais",
    ],
  },
  {
    code: "4644301",
    title: "Distribuidora de medicamentos",
    sector: "Comércio Atacadista",
    formattedCode: "4644-3/01",
    description: "Comércio atacadista de medicamentos e drogas de uso humano",
    synonyms: [
      "distribuidora de medicamentos",
      "atacado farmaceutico",
      "farmacos",
      "remedios atacado",
    ],
  },
  {
    code: "4530701",
    title: "Distribuidora de autopeças",
    sector: "Comércio Atacadista",
    formattedCode: "4530-7/01",
    description: "Comércio por atacado de peças e acessórios novos para veículos automotores",
    synonyms: ["autopecas", "distribuidora de autopecas", "pecas automotivas atacado"],
  },

  // --- Alimentos e Bebidas ---
  {
    code: "1091101",
    title: "Padarias e confeitarias (produção própria)",
    sector: "Alimentos e Bebidas",
    formattedCode: "1091-1/01",
    description:
      "Fabricação de produtos de padaria e confeitaria com predominância de produção própria",
    synonyms: [
      "padaria",
      "padarias e confeitarias",
      "confeitaria",
      "panificadora",
      "paes",
      "panificacao",
      "bolos",
    ],
    popular: true,
  },
  {
    code: "1091102",
    title: "Padarias e confeitarias",
    sector: "Alimentos e Bebidas",
    formattedCode: "1091-1/02",
    description:
      "Fabricação de produtos de padaria e confeitaria com predominância de produção própria",
    synonyms: [
      "padaria",
      "padarias e confeitarias",
      "confeitaria",
      "panificadora",
      "paes",
      "panificacao",
    ],
  },
  {
    code: "4721102",
    title: "Padarias e confeitarias (revenda)",
    sector: "Alimentos e Bebidas",
    formattedCode: "4721-1/02",
    description: "Padaria e confeitaria com predominância de revenda",
    synonyms: [
      "padaria",
      "padarias e confeitarias",
      "confeitaria",
      "panificadora",
      "paes",
      "panificacao",
    ],
  },
  {
    code: "5611201",
    title: "Restaurantes e bares",
    sector: "Alimentos e Bebidas",
    formattedCode: "5611-2/01",
    description: "Restaurantes e similares",
    synonyms: ["restaurante", "bar", "gastronomia", "bistro", "refeicoes", "alimentacao"],
    popular: true,
  },
  {
    code: "5620101",
    title: "Alimentação corporativa e refeições coletivas",
    sector: "Alimentos e Bebidas",
    formattedCode: "5620-1/01",
    description: "Fornecimento de alimentos preparados preponderantemente para empresas",
    synonyms: [
      "refeicoes coletivas",
      "alimentacao corporativa",
      "catering",
      "cozinha industrial",
      "refeicoes empresariais",
    ],
  },

  // --- Energia e Utilidades ---
  {
    code: "3511501",
    title: "Geração de energia solar e elétrica",
    sector: "Energia e Utilidades",
    formattedCode: "3511-5/01",
    description: "Geração de energia elétrica",
    synonyms: [
      "energia solar",
      "fotovoltaica",
      "geracao eletrica",
      "energia limpa",
      "usina solar",
      "energia",
    ],
  },
  {
    code: "3811400",
    title: "Gestão e coleta de resíduos",
    sector: "Energia e Utilidades",
    formattedCode: "3811-4/00",
    description: "Coleta de resíduos não perigosos",
    synonyms: ["coleta de lixo", "gestao de residuos", "descarte", "meio ambiente", "reciclagem"],
  },
] as const;

const BY_CODE = new Map(CNAE_ACTIVITIES.map((item) => [item.code, item]));

/** Returns a curated activity by its unformatted 7-digit code. */
export function activityByCode(code: string): CnaeActivityItem | undefined {
  const digits = code.replace(/\D/g, "");
  const direct = BY_CODE.get(digits);
  if (direct) return direct;

  const official = cnaeByCode(digits);
  if (!official) return undefined;

  return {
    code: official.code,
    title: official.description,
    sector: CNAE_DIVISION_NAMES[official.division] ?? "Atividades econômicas",
    formattedCode: formatCnae(official.code),
    description: official.description,
    synonyms: [],
    popular: false,
  };
}

/**
 * Popular B2B activity suggestions to show when no search text is typed, grouped by sector.
 */
export function getPopularCnaeActivities(): CnaeActivityGroup[] {
  const popular = CNAE_ACTIVITIES.filter((item) => item.popular);
  return groupActivitiesBySector(popular);
}

/**
 * Groups an array of activities by sector.
 */
export function groupActivitiesBySector(items: readonly CnaeActivityItem[]): CnaeActivityGroup[] {
  const order: string[] = [];
  const map = new Map<string, CnaeActivityItem[]>();

  for (const item of items) {
    let group = map.get(item.sector);
    if (!group) {
      group = [];
      map.set(item.sector, group);
      order.push(item.sector);
    }
    group.push(item);
  }

  return order.map((sector) => ({
    sector,
    items: map.get(sector) ?? [],
  }));
}

/**
 * Searches CNAE activities by text:
 * - Tolerant to accents and case.
 * - Matches word stems, synonyms, friendly title, sector, code, and official IBGE description.
 * - Falls back to searching the full IBGE catalog if no direct curated match is found.
 */
export function searchCnaeActivities(query: string, limit = 50): CnaeActivityItem[] {
  const trimmed = query.trim();
  if (!trimmed) {
    return CNAE_ACTIVITIES.filter((item) => item.popular).slice(0, limit);
  }

  const cleanDigits = trimmed.replace(/[\s./-]/g, "");
  const isDigits = /^\d+$/.test(cleanDigits);

  if (isDigits) {
    const fromCurated = CNAE_ACTIVITIES.filter((item) => item.code.startsWith(cleanDigits));
    const seenCodes = new Set(fromCurated.map((item) => item.code));

    const fromOfficial = searchCnaes(cleanDigits, limit)
      .filter((item) => !seenCodes.has(item.code))
      .map((item) => ({
        code: item.code,
        title: item.description,
        sector: CNAE_DIVISION_NAMES[item.division] ?? "Atividades econômicas",
        formattedCode: formatCnae(item.code),
        description: item.description,
        synonyms: [],
      }));

    return [...fromCurated, ...fromOfficial].slice(0, limit);
  }

  const foldedQuery = fold(trimmed);
  const words = foldedQuery.split(/\s+/).filter(Boolean);

  const scoredMatches: { item: CnaeActivityItem; score: number }[] = [];

  for (const item of CNAE_ACTIVITIES) {
    const foldedTitle = fold(item.title);
    const foldedSector = fold(item.sector);
    const foldedDesc = fold(item.description);
    const foldedSynonyms = item.synonyms.map(fold);

    // A word of one or two letters ("ti") only counts as a whole word: as a part of other words it would
    // match nearly every activity ("atividades", "gestao").
    const found = (text: string, word: string) =>
      word.length >= MIN_PART_OF_WORD
        ? text.includes(word)
        : text.split(/[^a-z0-9]+/).includes(word);
    const matchesAllWords = words.every(
      (word) =>
        found(foldedTitle, word) ||
        found(foldedSector, word) ||
        found(foldedDesc, word) ||
        foldedSynonyms.some((s) => found(s, word)),
    );

    if (matchesAllWords) {
      let score = 0;
      if (foldedTitle === foldedQuery) score += 100;
      else if (foldedTitle.startsWith(foldedQuery)) score += 60;
      else if (foldedTitle.includes(foldedQuery)) score += 40;

      if (foldedSynonyms.some((s) => s === foldedQuery)) score += 80;
      else if (foldedSynonyms.some((s) => s.startsWith(foldedQuery))) score += 50;
      else if (foldedSynonyms.some((s) => s.includes(foldedQuery))) score += 30;

      if (item.popular) score += 10;

      scoredMatches.push({ item, score });
    }
  }

  scoredMatches.sort((a, b) => b.score - a.score);
  const curatedResults = scoredMatches.map((m) => m.item);

  // If we haven't reached the limit, search official catalog to guarantee 100% IBGE coverage
  const seenCodes = new Set(curatedResults.map((item) => item.code));
  const remainingLimit = limit - curatedResults.length;

  if (remainingLimit > 0 && trimmed.length >= MIN_PART_OF_WORD) {
    const officialResults = searchCnaes(trimmed, remainingLimit + 20)
      .filter((item) => !seenCodes.has(item.code))
      .slice(0, remainingLimit)
      .map((item) => ({
        code: item.code,
        title: item.description,
        sector: CNAE_DIVISION_NAMES[item.division] ?? "Atividades econômicas",
        formattedCode: formatCnae(item.code),
        description: item.description,
        synonyms: [],
      }));

    return [...curatedResults, ...officialResults];
  }

  return curatedResults.slice(0, limit);
}
