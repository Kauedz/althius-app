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

  // Discover: the Federal Revenue records it about companies the workspace does not know yet.
  registro: "descobrir",

  // Follow: they only mean something for a company already known.
  movimentacao: "acompanhar",
  noticias: "acompanhar",
  anuncios: "acompanhar",
  publicacoes: "acompanhar",
  reputacao: "acompanhar",
  mencoes: "acompanhar",
  tecnologia: "acompanhar",
  reengajamento: "acompanhar",
  "lead-oculto": "acompanhar",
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
  "nova-empresa-aberta": { source: "registry", openedWithinDays: 90 },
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
};
