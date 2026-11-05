import { PLATFORM_ACTION_CREDITS } from "@althius/contracts";

// How each signal of the catalog is collected: by which collector, through which Treg endpoints or connectors, at
// what estimated price in platform credits, and whether it can be turned on today. The signals page reads this to
// show what a signal uses and to gate its activation; the collector tool reads it to know what to call.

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

/** The sources a collector can check for one account, each one call (or two) to one Treg endpoint or connector. */
export const SIGNAL_SOURCES = {
  news: { via: "treg", endpoints: ["treg.web.search.news"], credits: SOURCE },
  web: { via: "treg", endpoints: ["treg.web.search"], credits: SOURCE },
  serp: { via: "treg", endpoints: ["treg.google.serp.organic"], credits: SOURCE },
  "linkedin-jobs": { via: "treg", endpoints: ["crawl4ai.linkedin.search.jobs"], credits: SOURCE },
  "company-jobs": { via: "treg", endpoints: ["treg.companies.jobs.search"], credits: SOURCE },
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
  // Through the workspace's Apify, connected in Composio: Apify bills the workspace, so no platform credits.
  "reclame-aqui": { via: "apify", endpoints: [], credits: 0 },
  "gupy-jobs": { via: "apify", endpoints: [], credits: 0 },
} as const satisfies Record<
  string,
  { via: "treg" | "apify"; endpoints: readonly string[]; credits: number }
>;
export type SignalSourceId = keyof typeof SIGNAL_SOURCES;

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
  return {
    kind,
    sources,
    tregEndpoints: sources.flatMap((source) => [...SIGNAL_SOURCES[source].endpoints]),
    requiredConnectors: options.required ?? [],
    optionalConnectors: options.optional ?? [],
    creditsPerCheck:
      options.credits ?? sources.reduce((sum, source) => sum + SIGNAL_SOURCES[source].credits, 0),
    requiresApproval: options.approval ?? false,
    availability: options.availability ?? "ready",
  };
}

const JOBS: SignalSourceId[] = ["linkedin-jobs", "company-jobs"];
const NEWS: SignalSourceId[] = ["news"];
const beta = { availability: "beta" } as const;
const soon = { availability: "soon" } as const;

export const SIGNAL_COLLECTORS: Record<string, SignalCollector> = {
  "abertura-de-vagas": collector("treg", JOBS, { optional: ["apify"] }),
  "vagas-no-indeed": collector("treg", ["serp"], beta),
  "primeira-contratacao": collector("treg", JOBS, beta),
  "contratacao-gtm-revops": collector("treg", JOBS),
  "crescimento-de-equipes": collector("treg", ["web"], beta),
  "dores-em-vagas": collector("treg", JOBS),
  "nova-lideranca": collector("treg", ["web"], beta),
  "novas-contratacoes": collector("treg", ["web"], beta),
  promocoes: collector("treg", ["web"], beta),
  "anuncio-de-movimentacao": collector("treg", ["web"], beta),
  "antigos-compradores": collector("treg", ["web"], beta),
  rodadas: collector("treg", NEWS),
  "fusoes-aquisicoes": collector("treg", NEWS),
  "investimentos-anunciados": collector("treg", NEWS),
  "situacao-financeira": collector("public-free", [], beta),
  reestruturacao: collector("treg", NEWS),
  "novo-escritorio": collector("treg", ["news", "linkedin-jobs"], beta),
  "expansao-geografica": collector("treg", ["news", "linkedin-jobs"], beta),
  "terrenos-imoveis": collector("treg", NEWS, beta),
  "alvaras-de-obras": collector("public-free", [], beta),
  "registros-empresariais": collector("public-free", [], beta),
  licitacoes: collector("public-free", [], beta),
  "mudanca-de-ferramenta": collector("public-free", [], beta),
  "tecnologia-identificada": collector("public-free", [], beta),
  migracoes: collector("treg", ["linkedin-jobs", "news"], beta),
  certificacoes: collector("treg", ["web"]),
  incidentes: collector("treg", NEWS),
  "noticias-relevantes": collector("treg", NEWS),
  lancamentos: collector("treg", NEWS),
  "novos-projetos": collector("treg", NEWS),
  parcerias: collector("treg", NEWS),
  "mencao-de-parceiro": collector("treg", ["web"], beta),
  conferencias: collector("treg", ["web"], beta),
  "podcasts-entrevistas": collector("treg", ["youtube", "spotify"]),
  publicacoes: collector("treg", ["linkedin-posts"]),
  "anuncios-linkedin": collector("treg", ["linkedin-ads"]),
  "anuncios-meta": collector("treg", ["meta-ads"]),
  avaliacoes: collector("connector", ["reclame-aqui"], { required: ["apify"] }),
  "avaliacoes-google-maps": collector("treg", ["maps-reviews"]),
  "mencoes-a-concorrentes": collector("treg", ["serp"], beta),
  "relatos-de-problemas": collector("connector", ["reclame-aqui", "maps-reviews"], {
    required: ["apify"],
  }),
  "saida-de-fornecedor": collector("treg", ["web"], beta),
  discussoes: collector("treg", ["serp"], beta),
  repositorios: collector("public-free", [], beta),
  "pesquisa-de-temas": collector("connector", [], soon),
  "interesse-em-concorrentes": collector("treg", ["serp"], beta),
  "visitas-ao-site": collector("connector", [], soon),
  "pagina-de-precos": collector("connector", [], soon),
  "paginas-especificas": collector("connector", [], soon),
  "negociacao-parada": collector("internal", [], beta),
  "sem-resposta": collector("internal", [], beta),
  "proposta-recusada": collector("internal", [], { ...beta, optional: ["crm"] }),
  "lead-oculto": collector("active-probe", [], {
    required: ["whatsapp-probe"],
    credits: PROBE_TEST_CREDITS,
    approval: true,
  }),
  "erros-no-site": collector("public-free", [], beta),
  formularios: collector("active-probe", [], { ...soon, approval: true, credits: 3 }),
  "outras-verificacoes": collector("internal", [], beta),
  "anuncios-google": collector("treg", ["google-ads"]),
  "publicacoes-da-empresa": collector("treg", ["linkedin-posts", "instagram", "facebook"]),
  "nova-empresa-aberta": collector("public-free", [], beta),
  "nova-cooperativa": collector("public-free", [], beta),
  "entrada-de-socio": collector("public-free", [], beta),
  "mudanca-de-porte-ou-regime": collector("public-free", [], beta),
  "nova-filial-ou-sede": collector("public-free", [], beta),
  "financiamento-bndes-finep": collector("public-free", [], beta),
  "nova-mercadoria-importada": collector("connector", [], soon),
  "mudanca-regulatoria-e-licenca": collector("public-free", [], beta),
  "processos-e-recuperacao": collector("treg", NEWS),
  "meta-esg-publicada": collector("treg", ["web"]),
  "grupo-a-e-cnae-eletrointensivo": collector("internal", [], beta),
  "calendario-e-plano-safra": collector("internal", [], beta),
};

const UNKNOWN: SignalCollector = collector("internal", [], beta);

/** How a signal is collected; a signal the catalog does not know is searched for by the bot. */
export function signalCollector(typeId: string): SignalCollector {
  return SIGNAL_COLLECTORS[typeId] ?? UNKNOWN;
}

/** Why a signal cannot be turned on for a workspace, or null when it can. */
export function signalActivationBlock(
  typeId: string,
  connected: ReadonlySet<SignalConnectorId>,
): { reason: "soon" } | { reason: "connector"; connector: SignalConnectorId } | null {
  const found = signalCollector(typeId);
  if (found.availability === "soon") return { reason: "soon" };
  const missing = found.requiredConnectors.find((connector) => !connected.has(connector));
  return missing ? { reason: "connector", connector: missing } : null;
}
