// Catalog of data and enrichment sources ordered by data type, with the best source, its cost,
// and the reserve fallback. Guides the bot to select autonomously instead of asking the user.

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

export const DATA_SOURCE_CATALOG: readonly DataSourceCatalogEntry[] = [
  {
    dataType: "email",
    label: "E-mail corporativo / contato do decisor",
    bestSource: {
      name: "Treg Work Email Finder",
      tool: "enrich (kind: 'email')",
      cost: "6 créditos",
      description: "Busca de e-mail corporativo verificado a partir de LinkedIn URL ou nome + domínio.",
    },
    reserveSource: {
      name: "Busca pública na web",
      tool: "web_search",
      cost: "0 créditos",
      description: "Pesquisa por e-mails públicos, menções e padrões de e-mail corporativo.",
    },
  },
  {
    dataType: "phone",
    label: "Telefone / WhatsApp comercial",
    bestSource: {
      name: "Reclame Aqui (contatos oficiais) / Teste de WhatsApp",
      tool: "signal_collect (fonte 'reclame-aqui') ou probe_send",
      cost: "0 créditos da plataforma (Apify) / 1 crédito (probe_send)",
      description: "Extrai telefones cadastrais oficiais da empresa ou testa se o número possui WhatsApp ativo.",
    },
    reserveSource: {
      name: "Busca web corporativa",
      tool: "web_search",
      cost: "0 créditos",
      description: "Pesquisa por telefones e contatos no site corporativo ou Google.",
    },
  },
  {
    dataType: "company",
    label: "Dados da empresa (CNPJ, setor, porte, fundação)",
    bestSource: {
      name: "Treg Company Enrichment",
      tool: "enrich (kind: 'company')",
      cost: "3 créditos",
      description: "Dados estruturados de empresa por domínio, nome ou LinkedIn.",
    },
    reserveSource: {
      name: "Reclame Aqui / Busca Web",
      tool: "signal_collect (fonte 'reclame-aqui') ou web_search",
      cost: "0 créditos",
      description: "Perfil da empresa no Reclame Aqui com CNPJ, contatos e porte, ou busca Google.",
    },
  },
  {
    dataType: "jobs",
    label: "Vagas de emprego e contratações",
    bestSource: {
      name: "Gupy Jobs (zen-studio/gupy-jobs-scraper)",
      tool: "signal_collect (fonte 'gupy-jobs')",
      cost: "0 créditos da plataforma (Apify)",
      description: "Extração direta de vagas abertas na Gupy por empresa, modalidade e local.",
    },
    reserveSource: {
      name: "LinkedIn Jobs / Página de Carreiras",
      tool: "signal_collect (fontes 'linkedin-jobs' e 'company-jobs')",
      cost: "1 crédito por fonte",
      description: "Vagas no LinkedIn e página de carreiras da empresa.",
    },
  },
  {
    dataType: "reviews",
    label: "Avaliações, reclamações e reputação",
    bestSource: {
      name: "Reclame Aqui (blackfalcondata/reclameaqui-scraper)",
      tool: "signal_collect (fonte 'reclame-aqui')",
      cost: "0 créditos da plataforma (Apify)",
      description: "Nota da empresa, taxas de resposta e solução, e reclamações recentes com réplica.",
    },
    reserveSource: {
      name: "Google Maps Reviews / memo23 Reclame Aqui",
      tool: "signal_collect (fonte 'maps-reviews')",
      cost: "1 crédito",
      description: "Avaliações no Google Maps e ficha da empresa no Maps.",
    },
  },
  {
    dataType: "ads",
    label: "Anúncios ativos (Meta, Google, LinkedIn)",
    bestSource: {
      name: "Meta Ads / Google Ads / LinkedIn Ads",
      tool: "signal_collect (fontes 'meta-ads', 'google-ads', 'linkedin-ads')",
      cost: "1 crédito por fonte",
      description: "Anúncios em veiculação no Facebook, Instagram, Google e LinkedIn.",
    },
    reserveSource: {
      name: "Biblioteca de Anúncios web",
      tool: "web_search",
      cost: "0 créditos",
      description: "Pesquisa na Biblioteca de Anúncios da Meta ou Google Ad Transparency.",
    },
  },
  {
    dataType: "people",
    label: "Decisores e cargos (LinkedIn, perfil)",
    bestSource: {
      name: "Treg Person Enrichment",
      tool: "enrich (kind: 'person')",
      cost: "3 créditos",
      description: "Enriquecimento de perfil profissional, cargo, empresa e LinkedIn.",
    },
    reserveSource: {
      name: "Google SERP / LinkedIn",
      tool: "web_search",
      cost: "0 créditos",
      description: "Pesquisa web por perfis de decisores no LinkedIn e no site corporativo.",
    },
  },
  {
    dataType: "news",
    label: "Notícias, imprensa e investimentos",
    bestSource: {
      name: "Treg News Search",
      tool: "signal_collect (fonte 'news')",
      cost: "1 crédito",
      description: "Notícias recentes indexadas da imprensa brasileira e mundial.",
    },
    reserveSource: {
      name: "Google SERP / Busca web",
      tool: "signal_collect (fontes 'web' e 'serp') ou web_search",
      cost: "1 crédito ou 0 créditos",
      description: "Busca orgânica geral no Google.",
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
    "When asked to enrich contacts, find leads, or research (e-mail, phone, company, jobs, reviews, ads, people, news), autonomously select the best source from the catalog below based on the requested data type, cost, and availability. Decide and execute directly using the appropriate tool instead of asking the user which source or tool to use. If the best source is unavailable or returns no results, fall back to the reserve source automatically:";

  const rows = DATA_SOURCE_CATALOG.map(
    (entry) =>
      `- ${entry.label}: Best = ${entry.bestSource.tool} (${entry.bestSource.name}, cost: ${entry.bestSource.cost}). Reserve = ${entry.reserveSource.tool} (${entry.reserveSource.name}, cost: ${entry.reserveSource.cost}).`,
  );

  return `${header}\n${rows.join("\n")}`;
}
