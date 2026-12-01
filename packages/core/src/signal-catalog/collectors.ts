import { PLATFORM_ACTION_CREDITS } from "@althius/contracts";

// How each signal of the catalog is collected: by which collector, through which Treg endpoints or connectors, at
// what estimated price in platform credits, and whether it can be turned on today. The signals page reads this to
// show what a signal uses and to gate its activation; the collector tool reads it to know what to call. A kind of a
// signal may read fewer of its sources: `signalCollector` in the catalog index gives the one that applies.

/** Where a signal's evidence comes from. */
export type SignalCollectorKind =
  | "treg"
  | "connector"
  | "active-probe"
  | "internal"
  | "public-free";

/** A connection the workspace must (or may) add before a signal can run. */
export type SignalConnectorId = "apify" | "whatsapp-probe" | "crm";

/** `ready`: collected by its own collector; `beta`: the bot searches the web for it; `soon`: not collectable yet. */
export type SignalAvailability = "ready" | "beta" | "soon";

const SOURCE = PLATFORM_ACTION_CREDITS["signal.source"];

/** The days a check of one company is cached for cooldown helpers. */
export const PAID_CHECK_COOLDOWN_DAYS = 30;

/** The most paid checks one run may make, so a run that loses its way cannot spend a workspace's month. */
export const PAID_CHECKS_PER_RUN = 5;

/** The sources a collector can check for one account, each one call (or two) to one Treg endpoint or connector. */
export const SIGNAL_SOURCES = {
  news: { via: "treg", endpoints: ["treg.web.search.news"], credits: SOURCE },
  web: { via: "treg", endpoints: ["treg.web.search"], credits: SOURCE },
  serp: { via: "treg", endpoints: ["treg.google.serp.organic"], credits: SOURCE },
  "linkedin-jobs": { via: "treg", endpoints: ["crawl4ai.linkedin.search.jobs"], credits: SOURCE },
  "linkedin-posts": {
    via: "treg",
    endpoints: ["harvestapi.linkedin.company.posts"],
    credits: SOURCE,
  },
  "meta-ads": { via: "treg", endpoints: ["treg.meta-ads.library.advertiser"], credits: SOURCE },
  "google-ads": {
    via: "treg",
    endpoints: ["scrapecreators.x.v1-google-company-ads"],
    credits: SOURCE,
  },
  "linkedin-ads": { via: "treg", endpoints: ["anyapi.linkedin.ads_search"], credits: SOURCE },
  "maps-reviews": {
    via: "treg",
    endpoints: ["treg.google.serp.maps", "treg.google.maps.reviews"],
    credits: SOURCE,
  },
  instagram: { via: "treg", endpoints: ["treg.instagram.user.posts"], credits: SOURCE },
  facebook: { via: "treg", endpoints: ["treg.facebook.user.posts"], credits: SOURCE },
  youtube: { via: "treg", endpoints: ["treg.youtube.search.videos"], credits: SOURCE },
  spotify: { via: "treg", endpoints: ["scrapecreators.x.v1-spotify-search"], credits: SOURCE },
  // Through Apify: actor-billed, zero platform credits.
  "reclame-aqui": { via: "apify", endpoints: [], credits: 0 },
  "gupy-jobs": { via: "apify", endpoints: [], credits: 0 },
  // Native zero-credit public and internal sources (no Treg or external vendor needed).
  "pncp-tenders": { via: "public-free", endpoints: [], credits: 0 },
  "bndes-operations": { via: "public-free", endpoints: [], credits: 0 },
  "receita-registry": { via: "internal", endpoints: [], credits: 0 },
  "crm-history": { via: "internal", endpoints: [], credits: 0 },
  lawsuits: { via: "treg", endpoints: [], credits: 0 },
  debts: { via: "treg", endpoints: [], credits: 0 },
  perdcomp: { via: "treg", endpoints: [], credits: 0 },
  pat: { via: "treg", endpoints: [], credits: 0 },
  fleet: { via: "treg", endpoints: [], credits: 0 },
} as const satisfies Record<
  string,
  {
    via: "treg" | "apify" | "public-free" | "internal";
    endpoints: readonly string[];
    credits: number;
  }
>;
export type SignalSourceId = keyof typeof SIGNAL_SOURCES;

export const COMPANY_DATA_CHECK_PRICE_BRL = {
  lawsuits: 5,
  debts: 0.49,
  perdcomp: 0.73,
  pat: 0.04,
  fleet: 3.84,
} as const;

export interface SignalCollector {
  kind: SignalCollectorKind;
  /** What is checked for each account, in order. */
  sources: SignalSourceId[];
  /** The Treg catalog endpoints those sources call. */
  tregEndpoints: string[];
  /** Connections the signal cannot run without. */
  requiredConnectors: SignalConnectorId[];
  /** Connections that add sources when present. */
  optionalConnectors: SignalConnectorId[];
  /** Estimated platform credits per account checked (or per test, for an active probe). */
  creditsPerCheck: number;
  /** Each run reaches out to the company, so a person approves it first. */
  requiresApproval: boolean;
  availability: SignalAvailability;
}

/** The credits one test of the hidden-customer probe costs. */
export const PROBE_TEST_CREDITS = PLATFORM_ACTION_CREDITS["signal.probe"];

/** A collector over some sources: its endpoints and its price follow from them. */
export function collectorOver(
  base: Pick<SignalCollector, "kind" | "requiredConnectors" | "optionalConnectors">,
  sources: SignalSourceId[],
  extra: Partial<SignalCollector> = {},
): SignalCollector {
  return {
    ...base,
    sources,
    tregEndpoints: sources.flatMap((source) => [...SIGNAL_SOURCES[source].endpoints]),
    creditsPerCheck: sources.reduce((sum, source) => sum + SIGNAL_SOURCES[source].credits, 0),
    requiresApproval: false,
    availability: "ready",
    ...extra,
  };
}

function collector(
  kind: SignalCollectorKind,
  sources: SignalSourceId[],
  options: {
    availability?: SignalAvailability;
    required?: SignalConnectorId[];
    optional?: SignalConnectorId[];
    credits?: number;
    approval?: boolean;
  } = {},
): SignalCollector {
  return collectorOver(
    {
      kind,
      requiredConnectors: options.required ?? [],
      optionalConnectors: options.optional ?? [],
    },
    sources,
    {
      ...(options.credits !== undefined ? { creditsPerCheck: options.credits } : {}),
      requiresApproval: options.approval ?? false,
      availability: options.availability ?? "ready",
    },
  );
}

/**
 * Sources tried only when a signal's own sources found nothing or did not answer: the workspace's
 * connected apps come after the platform's sources, never instead of them.
 */
export const SIGNAL_FALLBACK_SOURCES: Record<string, SignalSourceId[]> = {
  vagas: ["gupy-jobs"],
};

const beta = { availability: "beta" } as const;

/** The collector of each signal, over every source it can read; a kind may read fewer. */
export const SIGNAL_COLLECTORS: Record<string, SignalCollector> = {
  vagas: collector("treg", ["linkedin-jobs"], { optional: ["apify"] }),
  movimentacao: collector("treg", ["web"], beta),
  noticias: collector("treg", ["news"]),
  anuncios: collector("treg", ["meta-ads", "google-ads", "linkedin-ads"]),
  publicacoes: collector("treg", ["linkedin-posts", "instagram", "facebook", "youtube", "spotify"]),
  reputacao: collector("treg", ["maps-reviews", "reclame-aqui"], { optional: ["apify"] }),
  mencoes: collector("treg", ["serp", "web"], beta),
  tecnologia: collector("treg", ["web", "news", "linkedin-jobs"], beta),
  registro: collector("public-free", ["receita-registry"]),
  licitacoes: collector("public-free", ["pncp-tenders"]),
  "financiamento-bndes-finep": collector("public-free", ["bndes-operations"]),
  reengajamento: collector("internal", ["crm-history"]),
  "lead-oculto": collector("active-probe", [], {
    required: ["whatsapp-probe"],
    credits: PROBE_TEST_CREDITS,
    approval: true,
  }),
  "engajou-instagram": collector("internal", [], {
    optional: ["apify"],
    availability: "beta",
  }),
};

/** What a signal the catalog does not know is searched for with: the bot looks on the web. */
export const UNKNOWN_COLLECTOR: SignalCollector = collector("internal", [], beta);
