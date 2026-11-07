import type { SignalUse } from "./types.js";

/**
 * What each signal is for. `acompanhar` watches a company the workspace already has ("did this account change?");
 * `descobrir` finds companies it does not have yet by what they are doing ("who is doing this now?"); `ambos` serves
 * both. Every signal of the catalog is listed here, and a test fails for one that is not.
 */
export const SIGNAL_USES: Record<string, SignalUse> = {
  // Both: observable about any company, and a reason to buy at the moment it happens.
  "abertura-de-vagas": "ambos",
  "primeira-contratacao": "ambos",
  "crescimento-de-equipes": "ambos",
  "nova-lideranca": "ambos",
  rodadas: "ambos",
  "fusoes-aquisicoes": "ambos",
  "investimentos-anunciados": "ambos",
  "situacao-financeira": "ambos",
  reestruturacao: "ambos",
  "novo-escritorio": "ambos",
  "expansao-geografica": "ambos",
  "terrenos-imoveis": "ambos",
  "alvaras-de-obras": "ambos",
  "registros-empresariais": "ambos",
  licitacoes: "ambos",
  lancamentos: "ambos",
  "novos-projetos": "ambos",
  certificacoes: "ambos",
  "anuncios-linkedin": "ambos",
  "anuncios-meta": "ambos",
  "anuncios-google": "ambos",
  "nova-filial-ou-sede": "ambos",
  "financiamento-bndes-finep": "ambos",
  "mudanca-regulatoria-e-licenca": "ambos",
  "processos-e-recuperacao": "ambos",
  "meta-esg-publicada": "ambos",
  "calendario-e-plano-safra": "ambos",

  // Discover: events that point at companies the workspace does not know yet.
  "nova-empresa-aberta": "descobrir",
  "entrada-de-socio": "descobrir",
  "mudanca-de-porte-ou-regime": "descobrir",
  "nova-cooperativa": "descobrir",
  "nova-mercadoria-importada": "descobrir",
  "grupo-a-e-cnae-eletrointensivo": "descobrir",

  // Follow: only mean something for a company already known, or are too generic to start a conversation with.
  "vagas-no-indeed": "acompanhar",
  "contratacao-gtm-revops": "acompanhar",
  "dores-em-vagas": "acompanhar",
  "novas-contratacoes": "acompanhar",
  promocoes: "acompanhar",
  "anuncio-de-movimentacao": "acompanhar",
  "antigos-compradores": "acompanhar",
  "mudanca-de-ferramenta": "acompanhar",
  "tecnologia-identificada": "acompanhar",
  migracoes: "acompanhar",
  incidentes: "acompanhar",
  "noticias-relevantes": "acompanhar",
  parcerias: "acompanhar",
  "mencao-de-parceiro": "acompanhar",
  conferencias: "acompanhar",
  "podcasts-entrevistas": "acompanhar",
  publicacoes: "acompanhar",
  "publicacoes-da-empresa": "acompanhar",
  avaliacoes: "acompanhar",
  "avaliacoes-google-maps": "acompanhar",
  "mencoes-a-concorrentes": "acompanhar",
  "relatos-de-problemas": "acompanhar",
  "saida-de-fornecedor": "acompanhar",
  discussoes: "acompanhar",
  repositorios: "acompanhar",
  "pesquisa-de-temas": "acompanhar",
  "interesse-em-concorrentes": "acompanhar",
  "visitas-ao-site": "acompanhar",
  "pagina-de-precos": "acompanhar",
  "paginas-especificas": "acompanhar",
  "negociacao-parada": "acompanhar",
  "sem-resposta": "acompanhar",
  "proposta-recusada": "acompanhar",
  "lead-oculto": "acompanhar",
  "erros-no-site": "acompanhar",
  formularios: "acompanhar",
  "outras-verificacoes": "acompanhar",
};

/**
 * Where a market search looks for a signal, and what it asks there:
 * - `jobs`: job postings across companies, for the roles chosen; `minPostings` keeps companies posting that many.
 * - `registry`: the Federal Revenue's imported CNPJ data, by opening date, head office or branch, a branch in another
 *   state than its head office, or CNAE codes (prefixes stand for every subclass under them).
 * - `tenders`: public contracts signed on the national procurement portal (PNCP), by their supplier.
 * - `bndes`: financing BNDES contracted, from its open data.
 */
export type SignalDiscoveryRecipe =
  | { source: "jobs"; minPostings?: number }
  | {
      source: "registry";
      openedWithinDays?: number;
      branch?: "filial";
      otherStateThanHeadOffice?: boolean;
      cnaes?: string[];
    }
  | { source: "tenders"; withinDays: number }
  | { source: "bndes"; withinDays: number };

/**
 * The signals a market search can already look for, and where it looks. A signal appears in the Discovery search only
 * when it has a recipe here: a signal with none would be a choice that finds nothing.
 */
export const SIGNAL_DISCOVERY_RECIPES: Record<string, SignalDiscoveryRecipe> = {
  // Job postings across companies, for the roles of the niche.
  "abertura-de-vagas": { source: "jobs" },
  // A company hiring for several roles at once is growing a team.
  "crescimento-de-equipes": { source: "jobs", minPostings: 3 },
  // The Federal Revenue's own data: what it records is the signal itself.
  "nova-empresa-aberta": { source: "registry", openedWithinDays: 90 },
  "nova-filial-ou-sede": { source: "registry", openedWithinDays: 180, branch: "filial" },
  "expansao-geografica": {
    source: "registry",
    openedWithinDays: 365,
    branch: "filial",
    otherStateThanHeadOffice: true,
  },
  // Paper and pulp, chemicals, non-metallic minerals (cement, glass, ceramics) and metallurgy: the electricity-heavy
  // industries of the CNAE.
  "grupo-a-e-cnae-eletrointensivo": { source: "registry", cnaes: ["17", "20", "23", "24"] },
  // Public contracts signed in the last month, on the national procurement portal.
  licitacoes: { source: "tenders", withinDays: 30 },
  // Financing BNDES contracted in the last year.
  "financiamento-bndes-finep": { source: "bndes", withinDays: 365 },
};
