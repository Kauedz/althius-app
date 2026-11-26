import type { DiscoverySegmentId } from "@althius/contracts";
import type { SignalUse } from "./types.js";

/**
 * What each signal is for. `acompanhar` watches a company the workspace already has ("did this account change?");
 * `descobrir` finds companies it does not have yet by what they are doing ("who is doing this now?"); `ambos` serves
 * both. Every signal of the catalog is listed here, and a test fails for one that is not.
 */
export const SIGNAL_USES: Record<string, SignalUse> = {
  // Both: observable about any company, and a reason to buy at the moment it happens.
  vagas: "ambos",
  licitacoes: "ambos",
  "financiamento-bndes-finep": "ambos",
  // The ads library lists every advertiser of a keyword, so it finds companies too, not only watches one.
  anuncios: "ambos",

  // Discover: the Federal Revenue records it about companies the workspace does not know yet.
  registro: "descobrir",

  // Follow: they only mean something for a company already known.
  movimentacao: "acompanhar",
  noticias: "acompanhar",
  publicacoes: "acompanhar",
  reputacao: "acompanhar",
  mencoes: "acompanhar",
  tecnologia: "acompanhar",
  reengajamento: "acompanhar",
  "lead-oculto": "acompanhar",
  "engajou-instagram": "acompanhar",
};

/**
 * Where a market search looks for a signal, and what it asks there:
 * - `jobs`: job postings across companies (LinkedIn Jobs + Gupy), for the roles chosen; `minPostings` keeps companies posting that many.
 * - `registry`: the Federal Revenue's imported CNPJ data, by opening date, head office or branch, a branch in another
 *   state than its head office, or CNAE codes (prefixes stand for every subclass under them).
 * - `tenders`: public contracts signed on the national procurement portal (PNCP), by their supplier.
 * - `bndes`: financing BNDES contracted, from its open data.
 * - `ads`: companies running ads now, from the Meta ads library, for the words of the activity searched.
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
  | { source: "bndes"; withinDays: number }
  | { source: "ads" };

/**
 * The signals (or kinds of one) a market search can already look for, and where it looks. A search can choose one only
 * when it has a recipe here: a choice with none would find nothing. Keyed by the id of a kind, or of a signal that has
 * no kinds.
 */
export const SIGNAL_DISCOVERY_RECIPES: Record<string, SignalDiscoveryRecipe> = {
  // Job postings across companies, for the roles of the niche.
  "abertura-de-vagas": { source: "jobs" },
  // A company hiring for several roles at once is growing a team.
  "crescimento-de-equipes": { source: "jobs", minPostings: 3 },
  // The Federal Revenue's own data: what it records is the signal itself.
  "nova-empresa-aberta": { source: "registry", openedWithinDays: 30 },
  "nova-filial-ou-sede": { source: "registry", openedWithinDays: 180, branch: "filial" },
  "expansao-geografica": {
    source: "registry",
    openedWithinDays: 365,
    branch: "filial",
    otherStateThanHeadOffice: true,
  },
  // Public contracts signed in the last month, on the national procurement portal.
  licitacoes: { source: "tenders", withinDays: 30 },
  // Financing BNDES contracted in the last year.
  "financiamento-bndes-finep": { source: "bndes", withinDays: 365 },
  // Companies with ads running now on Meta (Facebook and Instagram) for the activity searched.
  "anuncios-meta": { source: "ads" },
  "anuncios-google": { source: "ads" },
  "anuncios-linkedin": { source: "ads" },
};

/** What leads the signal suggestion when a workspace prospects one segment: its niches and, in order, its signals. */
export interface SegmentSuggestions {
  /** The niches whose roles and signals matter most for this segment. */
  nicheIds: string[];
  /** The signals (or kinds of one) that lead the suggestion, most relevant first. Ids resolve through the catalog. */
  signalIds: string[];
}

/**
 * Discoverable-only signal order per segment, strictly limited to signals that have a live recipe in
 * SIGNAL_DISCOVERY_RECIPES so Discovery never proposes monitoring-only or unimplemented signals as search filters.
 */
export const DISCOVERY_SEGMENT_SIGNALS: Partial<Record<DiscoverySegmentId, string[]>> = {
  sales: ["crescimento-de-equipes", "abertura-de-vagas", "anuncios-meta", "nova-empresa-aberta"],
  software: ["crescimento-de-equipes", "abertura-de-vagas", "anuncios-meta", "nova-empresa-aberta"],
  marketing: ["anuncios-meta", "abertura-de-vagas", "nova-empresa-aberta"],
  legal: ["abertura-de-vagas", "anuncios-meta", "licitacoes", "nova-empresa-aberta"],
  foreign_trade: [
    "abertura-de-vagas",
    "nova-filial-ou-sede",
    "expansao-geografica",
    "financiamento-bndes-finep",
  ],
  manufacturing: [
    "nova-filial-ou-sede",
    "licitacoes",
    "financiamento-bndes-finep",
    "abertura-de-vagas",
    "expansao-geografica",
  ],
  metals: ["nova-filial-ou-sede", "licitacoes", "financiamento-bndes-finep", "abertura-de-vagas"],
  chemicals: [
    "nova-filial-ou-sede",
    "licitacoes",
    "abertura-de-vagas",
    "financiamento-bndes-finep",
  ],
  construction: [
    "licitacoes",
    "nova-filial-ou-sede",
    "financiamento-bndes-finep",
    "abertura-de-vagas",
  ],
  agribusiness: ["financiamento-bndes-finep", "abertura-de-vagas", "nova-filial-ou-sede"],
  logistics: ["nova-filial-ou-sede", "licitacoes", "abertura-de-vagas", "expansao-geografica"],
  retail: ["anuncios-meta", "nova-filial-ou-sede", "abertura-de-vagas", "nova-empresa-aberta"],
  wholesale: ["abertura-de-vagas", "anuncios-meta", "nova-filial-ou-sede", "licitacoes"],
  health: ["anuncios-meta", "nova-empresa-aberta", "abertura-de-vagas", "licitacoes"],
  education: ["anuncios-meta", "abertura-de-vagas", "nova-filial-ou-sede"],
  real_estate: ["anuncios-meta", "nova-empresa-aberta", "abertura-de-vagas"],
  finance: ["anuncios-meta", "abertura-de-vagas", "nova-empresa-aberta"],
  insurance: ["anuncios-meta", "abertura-de-vagas", "nova-empresa-aberta"],
  consulting: ["abertura-de-vagas", "anuncios-meta", "licitacoes", "nova-empresa-aberta"],
  energy: ["financiamento-bndes-finep", "licitacoes", "nova-filial-ou-sede", "abertura-de-vagas"],
};

export const SEGMENT_SUGGESTIONS: Partial<Record<DiscoverySegmentId, SegmentSuggestions>> = {
  // Sales teams and SaaS B2B: companies hiring sellers and changing commercial leadership.
  sales: {
    nicheIds: ["vendas-e-gtm"],
    signalIds: [
      "contratacao-gtm-revops",
      "nova-lideranca",
      "abertura-de-vagas",
      "crescimento-de-equipes",
    ],
  },
  // Legal and jurimetrics: judicial recovery news, hiring, public contracts, and ads.
  legal: {
    nicheIds: ["juridico-empresarial"],
    signalIds: ["processos-e-recuperacao", "abertura-de-vagas", "licitacoes", "anuncios-meta"],
  },
  // Importers and foreign trade: new branches, geographic expansion, hiring, and financing.
  foreign_trade: {
    nicheIds: ["comex-e-importacao"],
    signalIds: [
      "nova-filial-ou-sede",
      "expansao-geografica",
      "abertura-de-vagas",
      "financiamento-bndes-finep",
    ],
  },
  // Industry and its suppliers: new plants, public contracts, financing, operational hiring.
  manufacturing: {
    nicheIds: ["industria-fornecedores-b2b", "logistica-e-transporte"],
    signalIds: [
      "nova-filial-ou-sede",
      "licitacoes",
      "abertura-de-vagas",
      "financiamento-bndes-finep",
    ],
  },
  construction: {
    nicheIds: ["industria-fornecedores-b2b"],
    signalIds: [
      "licitacoes",
      "nova-filial-ou-sede",
      "abertura-de-vagas",
      "financiamento-bndes-finep",
    ],
  },
  agribusiness: {
    nicheIds: ["agro-b2b"],
    signalIds: ["financiamento-bndes-finep", "abertura-de-vagas", "nova-filial-ou-sede"],
  },
  logistics: {
    nicheIds: ["logistica-e-transporte"],
    signalIds: ["nova-filial-ou-sede", "licitacoes", "abertura-de-vagas", "expansao-geografica"],
  },
};
