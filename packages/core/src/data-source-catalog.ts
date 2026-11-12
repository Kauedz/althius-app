import {
  DISCOVERY_CREDITS_PER_COMPANY,
  DISCOVERY_CREDITS_PER_COMPANY_PAID,
  PLATFORM_ACTION_CREDITS,
} from "@althius/contracts";

// Which tool answers each kind of data question, with its cost and what to try when it comes back
// empty. It guides the bot to pick a source by itself instead of asking the person, and to exhaust
// the sources it has before saying something could not be found. The tool column uses the real
// argument names of each tool. No supplier is named: the bot never needs one to choose.

export interface DataSourceTarget {
  name: string;
  tool: string;
  cost: string;
  description: string;
}

export interface DataSourceCatalogEntry {
  dataType: string;
  label: string;
  bestSource: DataSourceTarget;
  reserveSource: DataSourceTarget;
}

const credits = (amount: number) =>
  amount === 0 ? "grátis" : `${amount} crédito${amount === 1 ? "" : "s"}`;
const SIGNAL_COST = `${credits(PLATFORM_ACTION_CREDITS["signal.source"])} por fonte`;
const WEB: Pick<DataSourceTarget, "tool" | "cost"> = { tool: "web_search", cost: credits(0) };

export const DATA_SOURCE_CATALOG: readonly DataSourceCatalogEntry[] = [
  {
    dataType: "discovery",
    label: "Empresas para prospectar (segmento, região, porte, sinal de compra, vagas)",
    bestSource: {
      name: "Busca de empresas",
      tool: "discovery_search",
      cost: `${credits(DISCOVERY_CREDITS_PER_COMPANY)} por empresa entregue, ${credits(DISCOVERY_CREDITS_PER_COMPANY_PAID)} quando a busca pede site, nota do mapa, funcionários ou tributação`,
      description: "Encontra a quantidade exata de empresas pedida, com os dados cadastrais.",
    },
    reserveSource: {
      name: "Contas já cadastradas",
      tool: "account_list",
      cost: credits(0),
      description: "O que a equipe já tem cadastrado, quando a busca não entrega tudo.",
    },
  },
  {
    dataType: "email",
    label: "E-mail corporativo / contato do decisor",
    bestSource: {
      name: "Localizador de e-mail",
      tool: "enrich (kind: 'email')",
      cost: credits(PLATFORM_ACTION_CREDITS["enrich.email"]),
      description: "E-mail corporativo a partir do LinkedIn ou de nome + domínio.",
    },
    reserveSource: {
      name: "Busca pública",
      ...WEB,
      description: "E-mails públicos, menções e o padrão de e-mail da empresa.",
    },
  },
  {
    dataType: "phone",
    label: "Telefone / WhatsApp comercial",
    bestSource: {
      name: "Contatos oficiais da empresa",
      tool: "signal_collect (typeId: 'avaliacoes')",
      cost: SIGNAL_COST,
      description: "Telefones cadastrais oficiais da empresa.",
    },
    reserveSource: {
      name: "Busca pública",
      ...WEB,
      description: "Telefones e contatos no site da empresa.",
    },
  },
  {
    dataType: "company",
    label: "Dados da empresa (CNPJ, setor, porte, fundação)",
    bestSource: {
      name: "Dados cadastrais da empresa",
      tool: "enrich (kind: 'company')",
      cost: credits(PLATFORM_ACTION_CREDITS["enrich.company"]),
      description: "Dados estruturados da empresa por domínio, nome ou LinkedIn.",
    },
    reserveSource: {
      name: "Busca pública",
      ...WEB,
      description: "Site e registros públicos da empresa.",
    },
  },
  {
    dataType: "jobs",
    label: "Vagas de emprego e contratações de uma empresa",
    bestSource: {
      name: "Vagas abertas da empresa",
      tool: "signal_collect (typeId: 'abertura-de-vagas', com accountId ou company; o cargo vai em topic)",
      cost: SIGNAL_COST,
      description:
        "Vagas abertas da empresa pedida, seja ela uma conta ou só um nome. Já tenta as fontes da plataforma e depois as conectadas.",
    },
    reserveSource: {
      name: "Busca pública",
      ...WEB,
      description: "Página de carreiras e anúncios de vaga da empresa.",
    },
  },
  {
    dataType: "reviews",
    label: "Avaliações, reclamações e reputação",
    bestSource: {
      name: "Reclamações e nota da empresa",
      tool: "signal_collect (typeId: 'avaliacoes')",
      cost: SIGNAL_COST,
      description: "Nota da empresa, taxas de resposta e reclamações recentes.",
    },
    reserveSource: {
      name: "Avaliações no mapa",
      tool: "signal_collect (typeId: 'avaliacoes-google-maps')",
      cost: SIGNAL_COST,
      description: "Avaliações e ficha da empresa no mapa.",
    },
  },
  {
    dataType: "ads",
    label: "Anúncios ativos (Meta, Google, LinkedIn)",
    bestSource: {
      name: "Anúncios em veiculação",
      tool: "signal_collect (typeId: 'anuncios')",
      cost: SIGNAL_COST,
      description: "Anúncios em veiculação no Facebook, Instagram, Google e LinkedIn.",
    },
    reserveSource: {
      name: "Busca pública",
      ...WEB,
      description: "Bibliotecas públicas de anúncios.",
    },
  },
  {
    dataType: "people",
    label: "Decisores e cargos (comitê de compras, perfil profissional)",
    bestSource: {
      name: "Comitê de compras da conta",
      tool: "committee_find",
      cost: `até ${credits(PLATFORM_ACTION_CREDITS["enrich.committee_member"])} por pessoa encontrada`,
      description: "Pessoas do comitê de compras com cargo, LinkedIn, e-mail e telefone.",
    },
    reserveSource: {
      name: "Perfil profissional de uma pessoa",
      tool: "enrich (kind: 'person')",
      cost: credits(PLATFORM_ACTION_CREDITS["enrich.person"]),
      description: "Cargo, empresa e LinkedIn de uma pessoa específica.",
    },
  },
  {
    dataType: "news",
    label: "Notícias, imprensa e investimentos",
    bestSource: {
      name: "Notícias recentes",
      tool: "signal_collect (typeId: 'noticias')",
      cost: SIGNAL_COST,
      description: "Notícias recentes da imprensa sobre a empresa.",
    },
    reserveSource: {
      name: "Busca pública",
      ...WEB,
      description: "Busca geral sobre a empresa.",
    },
  },
];

/**
 * Formats the data source catalog into system prompt guidance for the bot,
 * directing it to choose autonomously based on data type, cost, and availability
 * without asking the user.
 */
export function renderDataSourceCatalogInstructions(): string {
  const header =
    "When asked to find companies, enrich contacts or research a company (e-mail, phone, company data, jobs, reviews, ads, people, news), autonomously select the best source from the catalog below based on the requested data type, cost, and availability. Decide and execute directly using the appropriate tool instead of asking the user which source or tool to use. If the best source is unavailable or returns no results, fall back to the reserve source automatically. Use what you have before giving up: never answer that you could not verify something while a source in this catalog or a connected app is still untried. When every source is exhausted, say what you checked and what would let you see more:";

  const rows = DATA_SOURCE_CATALOG.map(
    (entry) =>
      `- ${entry.label}: Best = ${entry.bestSource.tool} (${entry.bestSource.name}, cost: ${entry.bestSource.cost}). Reserve = ${entry.reserveSource.tool} (${entry.reserveSource.name}, cost: ${entry.reserveSource.cost}).`,
  );

  return `${header}\n${rows.join("\n")}`;
}
