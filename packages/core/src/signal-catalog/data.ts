import type { SignalFamily, SignalNiche, SignalType } from "./types.js";

export const SIGNAL_FAMILIES: SignalFamily[] = [
  { id: "pessoas-e-equipes", name: "Pessoas e equipes", group: "externo" },
  { id: "noticias-e-presenca", name: "Notícias e presença", group: "externo" },
  { id: "reputacao-e-mercado", name: "Reputação e mercado", group: "externo" },
  { id: "registros-e-contratos", name: "Registros e contratos", group: "externo" },
  { id: "relacionamento-e-testes", name: "Relacionamento e testes", group: "interno" },
];

export const SIGNAL_NICHES: SignalNiche[] = [
  {
    id: "comex-e-importacao",
    name: "Comex e importação",
    suggestedRoles: [
      "Analista de comércio exterior",
      "Coordenador de importação",
      "Especialista em drawback",
      "Despachante aduaneiro",
    ],
  },
  {
    id: "contabilidade-e-tributario",
    name: "Contabilidade e tributário",
    suggestedRoles: [
      "Analista fiscal",
      "Coordenador tributário",
      "Contador",
      "Analista de obrigações acessórias",
    ],
  },
  {
    id: "juridico-empresarial",
    name: "Jurídico empresarial",
    suggestedRoles: [
      "Advogado empresarial",
      "Analista jurídico",
      "Coordenador de contratos",
      "Compliance",
    ],
  },
  {
    id: "energia-e-mercado-livre",
    name: "Energia e mercado livre",
    suggestedRoles: [
      "Analista de energia",
      "Gestor de mercado livre",
      "Engenheiro eletricista",
      "Comprador de energia",
    ],
  },
  {
    id: "industria-fornecedores-b2b",
    name: "Indústria, fornecedores B2B",
    suggestedRoles: [
      "Engenheiro de manutenção",
      "Comprador industrial",
      "Coordenador de produção",
      "Engenheiro de processos",
    ],
  },
  {
    id: "logistica-e-transporte",
    name: "Logística e transporte",
    suggestedRoles: [
      "Analista de logística",
      "Coordenador de transporte",
      "Gerente de centro de distribuição",
      "Planejador de rotas",
    ],
  },
  {
    id: "corretoras-de-beneficios",
    name: "Corretoras de benefícios",
    suggestedRoles: [
      "Consultor de benefícios",
      "Analista de recursos humanos",
      "Coordenador de gente e gestão",
      "Gerente de benefícios",
    ],
  },
  {
    id: "agro-b2b",
    name: "Agro B2B",
    suggestedRoles: [
      "Agrônomo",
      "Gerente comercial agro",
      "Analista de crédito rural",
      "Coordenador de compras agrícolas",
    ],
  },
  {
    id: "vendas-e-gtm",
    name: "Vendas e GTM",
    suggestedRoles: ["SDR", "BDR", "Closer", "RevOps", "Gerente comercial"],
  },
];

const ALL_NICHES = SIGNAL_NICHES.map((niche) => niche.id);

/**
 * The signals as written; `use` is added by the catalog from `uses.ts`. A signal is a general source, and its kinds
 * narrow it with the words to search for and, when a kind reads fewer sources, which ones. A kind keeps the id the
 * signal had before the catalog was trimmed, when it had one, so what was saved under that id still means the same.
 */
export const SIGNAL_TYPE_DEFINITIONS: Omit<SignalType, "use">[] = [
  {
    id: "vagas",
    familyId: "pessoas-e-equipes",
    name: "Vagas",
    description: "Vagas abertas pela empresa, por função ou área.",
    nicheIds: ALL_NICHES,
    kinds: [
      { id: "abertura-de-vagas", name: "Abertura de vagas" },
      { id: "primeira-contratacao", name: "Primeira vaga da função" },
      { id: "crescimento-de-equipes", name: "Crescimento de equipe" },
      {
        id: "contratacao-gtm-revops",
        name: "Vendas, marketing e RevOps",
        topic: "vendas marketing RevOps SDR",
      },
      { id: "dores-em-vagas", name: "Dores e projetos descritos nas vagas" },
    ],
  },
  {
    id: "movimentacao",
    familyId: "pessoas-e-equipes",
    name: "Movimentação de pessoas",
    description: "Quem entra, sai ou muda de cargo na empresa e entre os seus compradores.",
    nicheIds: ALL_NICHES,
    kinds: [
      {
        id: "nova-lideranca",
        name: "Nova liderança",
        topic: "novo diretor nova diretora novo CEO nomeado assume",
      },
      { id: "promocoes", name: "Promoção ou saída", topic: "promovido promoção deixa a empresa" },
      { id: "antigos-compradores", name: "Antigo comprador em outra empresa" },
    ],
  },
  {
    id: "noticias",
    familyId: "noticias-e-presenca",
    name: "Notícias",
    description: "O que saiu na imprensa sobre a empresa, do tipo que você escolher.",
    nicheIds: ALL_NICHES,
    kinds: [
      { id: "rodadas", name: "Captação de investimento", topic: "rodada de investimento captação" },
      { id: "fusoes-aquisicoes", name: "Fusão ou aquisição", topic: "fusão aquisição adquire" },
      {
        id: "investimentos-anunciados",
        name: "Investimento anunciado",
        topic: "anuncia investimento",
      },
      { id: "reestruturacao", name: "Reestruturação", topic: "reestruturação demissões" },
      {
        id: "incidentes",
        name: "Incidente de segurança",
        topic: "ataque hacker vazamento incidente",
      },
      { id: "lancamentos", name: "Lançamento de produto", topic: "lança novo produto" },
      {
        id: "novos-projetos",
        name: "Novo projeto ou mudança estratégica",
        topic: "novo projeto estratégia",
      },
      { id: "parcerias", name: "Parceria", topic: "parceria acordo" },
      {
        id: "processos-e-recuperacao",
        name: "Processo ou recuperação judicial",
        topic: "recuperação judicial processo falência",
      },
      {
        id: "terrenos-imoveis",
        name: "Imóveis e nova unidade",
        topic: "nova unidade fábrica terreno inauguração",
      },
      { id: "noticias-relevantes", name: "Qualquer notícia" },
    ],
  },
  {
    id: "anuncios",
    familyId: "noticias-e-presenca",
    name: "Anúncios",
    description: "Anúncios que a empresa está veiculando, no canal que você escolher.",
    nicheIds: ALL_NICHES,
    kinds: [
      { id: "anuncios-meta", name: "Meta (Facebook e Instagram)", sources: ["meta-ads"] },
      { id: "anuncios-google", name: "Google", sources: ["google-ads"] },
      { id: "anuncios-linkedin", name: "LinkedIn", sources: ["linkedin-ads"] },
    ],
  },
  {
    id: "publicacoes",
    familyId: "noticias-e-presenca",
    name: "Publicações e conteúdo",
    description: "O que a empresa publica, por canal.",
    nicheIds: ALL_NICHES,
    kinds: [
      { id: "publicacoes-linkedin", name: "Publicações no LinkedIn", sources: ["linkedin-posts"] },
      {
        id: "publicacoes-da-empresa",
        name: "Instagram e Facebook",
        sources: ["instagram", "facebook"],
      },
      { id: "podcasts-entrevistas", name: "Vídeos e podcasts", sources: ["youtube", "spotify"] },
      {
        id: "conferencias",
        name: "Eventos e conferências",
        topic: "palestrante evento conferência",
        sources: ["web"],
      },
    ],
  },
  {
    id: "reputacao",
    familyId: "reputacao-e-mercado",
    name: "Reputação",
    description: "O que clientes dizem da empresa: avaliações e relatos de problemas.",
    nicheIds: ALL_NICHES,
    kinds: [
      { id: "avaliacoes-google-maps", name: "Google Maps", sources: ["maps-reviews"] },
      { id: "avaliacoes", name: "Reclame Aqui", sources: ["reclame-aqui"] },
      {
        id: "relatos-de-problemas",
        name: "Relatos de problemas",
        sources: ["reclame-aqui", "maps-reviews"],
      },
    ],
  },
  {
    id: "mencoes",
    familyId: "reputacao-e-mercado",
    name: "Menções e concorrência",
    description: "Quando a empresa aparece ao lado de uma marca, um concorrente ou um problema.",
    nicheIds: ALL_NICHES,
    kinds: [
      { id: "mencoes-a-concorrentes", name: "Marca ou concorrente" },
      {
        id: "saida-de-fornecedor",
        name: "Troca de fornecedor",
        topic: "troca de fornecedor deixa de usar",
      },
      { id: "discussoes", name: "Discussões em comunidades", topic: "fórum discussão reddit" },
    ],
  },
  {
    id: "tecnologia",
    familyId: "reputacao-e-mercado",
    name: "Tecnologia",
    description: "Ferramentas que a empresa adota, troca ou abandona.",
    nicheIds: ALL_NICHES,
    kinds: [
      {
        id: "mudanca-de-ferramenta",
        name: "Troca ou adoção de ferramenta",
        topic: "migra adota implanta ferramenta sistema",
        sources: ["web"],
      },
      {
        id: "migracoes",
        name: "Migração anunciada",
        topic: "migração",
        sources: ["news", "linkedin-jobs"],
      },
      {
        id: "certificacoes",
        name: "Certificação",
        topic: "recebe certificação ISO",
        sources: ["web"],
      },
    ],
  },
  {
    id: "registro",
    familyId: "registros-e-contratos",
    name: "Registro na Receita",
    description: "O que a Receita Federal registra: empresas novas, filiais e expansão.",
    nicheIds: ALL_NICHES,
    kinds: [
      { id: "nova-empresa-aberta", name: "Empresa nova" },
      { id: "nova-filial-ou-sede", name: "Nova filial ou mudança de sede" },
      { id: "expansao-geografica", name: "Expansão para outro estado" },
    ],
  },
  {
    id: "licitacoes",
    familyId: "registros-e-contratos",
    name: "Contratos públicos",
    description: "Contratos assinados no portal nacional de contratações (PNCP).",
    nicheIds: ALL_NICHES,
    kinds: [],
  },
  {
    id: "financiamento-bndes-finep",
    familyId: "registros-e-contratos",
    name: "Financiamento BNDES/Finep",
    description: "Financiamentos contratados com o BNDES.",
    nicheIds: ALL_NICHES,
    kinds: [],
  },
  {
    id: "reengajamento",
    familyId: "relacionamento-e-testes",
    name: "Reengajamento",
    description: "Contas que esfriaram: negociação parada, sem resposta ou proposta recusada.",
    nicheIds: ALL_NICHES,
    kinds: [
      { id: "negociacao-parada", name: "Negociação parada" },
      { id: "sem-resposta", name: "Ausência de resposta" },
      { id: "proposta-recusada", name: "Proposta recusada" },
    ],
  },
  {
    id: "lead-oculto",
    familyId: "relacionamento-e-testes",
    name: "Teste de atendimento (lead oculto)",
    description: "Um cliente oculto escreve para a empresa e mede como ela atende.",
    nicheIds: ALL_NICHES,
    kinds: [],
  },
  {
    id: "processos-judiciais",
    familyId: "registros-e-contratos",
    name: "Processos judiciais",
    description: "Ações em que a empresa é autora ou ré, nos tribunais.",
    nicheIds: ALL_NICHES,
    kinds: [],
  },
  {
    id: "divida-ativa",
    familyId: "registros-e-contratos",
    name: "Dívida ativa",
    description: "Dívidas da empresa inscritas e o quanto devem, segundo o cadastro oficial.",
    nicheIds: ALL_NICHES,
    kinds: [],
  },
  {
    id: "compensacao-tributaria",
    familyId: "registros-e-contratos",
    name: "Compensação de tributos",
    description:
      "Pedidos de restituição e declarações de compensação que a empresa enviou à Receita.",
    nicheIds: ALL_NICHES,
    kinds: [],
  },
  {
    id: "cadastro-pat",
    familyId: "registros-e-contratos",
    name: "Cadastro no PAT",
    description: "Se a empresa está no Programa de Alimentação do Trabalhador, e com que dados.",
    nicheIds: ALL_NICHES,
    kinds: [],
  },
  {
    id: "frota",
    familyId: "registros-e-contratos",
    name: "Frota de veículos",
    description: "Veículos registrados no CNPJ da empresa: quantos e de que tipo.",
    nicheIds: ALL_NICHES,
    kinds: [],
  },
  {
    id: "loja-virtual",
    familyId: "noticias-e-presenca",
    name: "Loja virtual",
    description: "Empresas que vendem pela internet, com o endereço da loja.",
    nicheIds: ALL_NICHES,
    kinds: [],
  },
  {
    id: "diario-oficial",
    familyId: "registros-e-contratos",
    name: "Diário oficial",
    description: "Publicações da empresa no diário oficial da União, dos estados e dos municípios.",
    nicheIds: ALL_NICHES,
    kinds: [],
  },
  {
    id: "licenca-ambiental",
    familyId: "registros-e-contratos",
    name: "Licença ambiental",
    description: "Licenças e autorizações ambientais concedidas à empresa.",
    nicheIds: ALL_NICHES,
    kinds: [],
  },
  {
    id: "comercio-exterior",
    familyId: "registros-e-contratos",
    name: "Comércio exterior",
    description: "Importações e exportações declaradas pela empresa.",
    nicheIds: ALL_NICHES,
    kinds: [],
  },
];
