import type { DiscoveryActor, PrismaClient } from "./client.js";
import type { Prisma } from "./generated/prisma/client.js";

export type SeedDiscoveryActorInput = {
  signal: string;
  actorId: string;
  build?: string | null;
  priority: number;
  enabled?: boolean;
  mapper: string;
  inputTemplate: Prisma.InputJsonValue;
  maxWaitSecs?: number;
  memoryMbytes?: number;
  estCostMicros?: number;
};

function jobActorsForSignal(signal: string): SeedDiscoveryActorInput[] {
  return [
    {
      signal,
      actorId: "curious_coder~linkedin-jobs-scraper",
      build: "1.7.21",
      priority: 1,
      mapper: "jobs_linkedin_curious",
      inputTemplate: {
        urls: "{{urls}}",
        limitPerSource: "{{limit}}",
        scrapeCompany: true,
        autoConvertToAiSearch: false,
      },
      maxWaitSecs: 90,
      memoryMbytes: 1024,
      estCostMicros: 2000,
    },
    {
      signal,
      actorId: "valig~linkedin-jobs-scraper",
      priority: 2,
      mapper: "jobs_linkedin_fallback",
      inputTemplate: {
        keywords: "{{keywordsOr}}",
        location: "{{location}}",
        datePosted: "{{postedWithin}}",
        limit: "{{limit}}",
      },
      maxWaitSecs: 90,
      memoryMbytes: 1024,
      estCostMicros: 2500,
    },
    {
      signal,
      actorId: "bebity~linkedin-jobs-scraper",
      priority: 3,
      mapper: "jobs_linkedin_fallback",
      inputTemplate: {
        titles: "{{queries}}",
        locations: ["{{location}}"],
        publishedAt: "{{postedWithin}}",
        rows: "{{limit}}",
      },
      maxWaitSecs: 90,
      memoryMbytes: 1024,
      estCostMicros: 2500,
    },
    {
      signal,
      actorId: "zen-studio~gupy-jobs-scraper",
      // First for Gupy (57 users/month, every run of the last 30 days succeeded). One search term per run.
      priority: 4,
      mapper: "jobs_gupy",
      inputTemplate: { searchTerm: "{{query}}", state: "{{stateName}}", maxResults: "{{limit}}" },
      maxWaitSecs: 90,
      memoryMbytes: 1024,
      estCostMicros: 3000,
    },
    {
      signal,
      actorId: "latinamericadata~gupy-vagas-brasil",
      // Reserve for Gupy: few users, and with a state filter or several terms it answered an error row in tests.
      priority: 5,
      mapper: "jobs_gupy",
      inputTemplate: { searchTerms: "{{queries}}", maxItems: "{{limit}}" },
      maxWaitSecs: 90,
      memoryMbytes: 1024,
      estCostMicros: 3000,
    },
  ];
}

const MAPS_TEMPLATE = {
  searchStringsArray: "{{queries}}",
  locationQuery: "{{location}}",
  countryCode: "{{countryLower}}",
  language: "pt-BR",
  maxCrawledPlacesPerSearch: "{{limit}}",
  skipClosedPlaces: true,
} satisfies Prisma.InputJsonValue;

/** Default discovery actor registry seeded on startup (never overwrites operator overrides). */
export const DEFAULT_DISCOVERY_ACTORS: readonly SeedDiscoveryActorInput[] = [
  {
    signal: "anuncios-meta",
    actorId: "curious_coder~facebook-ads-library-scraper",
    build: "2.7.29",
    priority: 1,
    mapper: "meta_ads_curious",
    inputTemplate: {
      urls: "{{urlObjects}}",
      count: "{{limit}}",
      scrapeAdDetails: false,
      "scrapePageAds.activeStatus": "active",
      "scrapePageAds.countryCode": "{{country}}",
    },
    maxWaitSecs: 120,
    memoryMbytes: 1024,
    estCostMicros: 750,
  },
  {
    signal: "anuncios-meta",
    actorId: "apify~facebook-ads-scraper",
    build: "0.0.410",
    priority: 2,
    mapper: "meta_ads_apify",
    inputTemplate: {
      startUrls: "{{urlObjects}}",
      resultsLimit: "{{limit}}",
      isDetailsPerAd: false,
    },
    maxWaitSecs: 120,
    memoryMbytes: 1024,
    estCostMicros: 5800,
  },
  {
    signal: "anuncios-linkedin",
    actorId: "silva95gustavo~linkedin-ad-library-scraper",
    priority: 1,
    mapper: "linkedin_ads_silva",
    inputTemplate: {
      startUrls: "{{urlObjects}}",
      resultsLimit: "{{limit}}",
      skipDetails: true,
    },
    maxWaitSecs: 120,
    memoryMbytes: 1024,
    estCostMicros: 550,
  },
  ...jobActorsForSignal("abertura-de-vagas"),
  ...jobActorsForSignal("crescimento-de-equipes"),
  {
    signal: "maps",
    actorId: "compass~crawler-google-places",
    build: "0.14.793",
    priority: 1,
    mapper: "maps_compass",
    inputTemplate: MAPS_TEMPLATE,
    maxWaitSecs: 120,
    memoryMbytes: 1024,
    estCostMicros: 4000,
  },
  {
    signal: "maps",
    actorId: "compass~google-maps-extractor",
    build: "0.1.692",
    priority: 2,
    mapper: "maps_compass",
    inputTemplate: MAPS_TEMPLATE,
    maxWaitSecs: 120,
    memoryMbytes: 1024,
    estCostMicros: 4000,
  },
  {
    signal: "maps",
    actorId: "lukaskrivka~google-maps-with-contact-details",
    build: "0.0.480",
    priority: 3,
    mapper: "maps_compass",
    inputTemplate: MAPS_TEMPLATE,
    maxWaitSecs: 120,
    memoryMbytes: 1024,
    estCostMicros: 5000,
  },
  {
    signal: "engajou-instagram",
    actorId: "apify~instagram-comment-scraper",
    priority: 1,
    mapper: "instagram_comments",
    inputTemplate: { directUrls: "{{urls}}", resultsLimit: "{{limit}}" },
    maxWaitSecs: 60,
    memoryMbytes: 1024,
    estCostMicros: 2000,
  },
  {
    signal: "engajou-instagram",
    actorId: "apify~instagram-profile-scraper",
    priority: 2,
    mapper: "instagram_profiles",
    inputTemplate: { usernames: "{{queries}}" },
    maxWaitSecs: 60,
    memoryMbytes: 1024,
    estCostMicros: 2000,
  },
  ...committeeActors(),
];

/** The registry signal whose rows order (and can disable) the buying-committee people actors. */
export const COMMITTEE_ACTORS_SIGNAL = "comite-de-compra";

/** The buying-committee people actors in the order they are tried; their inputs live in code, the rows only order them. */
function committeeActors(): SeedDiscoveryActorInput[] {
  return [
    "pipelinelabs~lead-scraper-apollo-zoominfo-lusha-ppe",
    "microworlds~leads-finder",
    "harvestapi~linkedin-company-employees",
    "steadyfetch~linkedin-company-employees-scraper",
    "evascrape~b2b-leads-finder",
    "code_crafter~leads-finder",
  ].map((actorId, index) => ({
    // Spelled out: the seed list is built before COMMITTEE_ACTORS_SIGNAL below is initialized.
    signal: "comite-de-compra",
    actorId,
    priority: index + 1,
    mapper: "committee_people",
    inputTemplate: {},
    maxWaitSecs: 60,
  }));
}

type ActorDb = Pick<PrismaClient, "discoveryActor">;

/**
 * Input templates shipped before the actors' input schemas were checked: valig and bebity ignore `urls` (valig then
 * returns generic United States jobs), and the Gupy actors expect `searchTerm` as one string and `searchTerms`/`maxItems`.
 * A row still holding one of these exact templates was never edited by an operator, so it is moved to the current seed.
 */
const STALE_JOB_TEMPLATES: Record<string, readonly string[]> = {
  "curious_coder~linkedin-jobs-scraper": [
    JSON.stringify({ urls: "{{urls}}", limitPerSource: "{{limit}}", scrapeCompany: true }),
    JSON.stringify({ urls: "{{urls}}", scrapeCompany: true, limitPerSource: "{{limit}}" }),
  ],
  "valig~linkedin-jobs-scraper": [
    JSON.stringify({ urls: "{{urls}}", limit: "{{limit}}" }),
    // Shipped with the month fixed before the search's postedWithin reached the actor.
    JSON.stringify({
      keywords: "{{keywordsOr}}",
      location: "{{location}}",
      datePosted: "r2592000",
      limit: "{{limit}}",
    }),
  ],
  "bebity~linkedin-jobs-scraper": [
    JSON.stringify({ urls: "{{urls}}", rows: "{{limit}}" }),
    JSON.stringify({ rows: "{{limit}}", urls: "{{urls}}" }),
    JSON.stringify({
      titles: "{{queries}}",
      locations: ["{{location}}"],
      publishedAt: "r2592000",
      rows: "{{limit}}",
    }),
  ],
  "zen-studio~gupy-jobs-scraper": [
    JSON.stringify({ searchTerm: "{{queries}}", maxResults: "{{limit}}" }),
    JSON.stringify({ maxResults: "{{limit}}", searchTerm: "{{queries}}" }),
  ],
  "latinamericadata~gupy-vagas-brasil": [
    JSON.stringify({ query: "{{queries}}", maxResults: "{{limit}}" }),
    JSON.stringify({ maxResults: "{{limit}}", query: "{{queries}}" }),
  ],
};

/** Keys sorted, so a template reads the same whatever order Postgres keeps its keys in. */
function canonicalTemplate(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return JSON.stringify(value);
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return JSON.stringify(Object.fromEntries(entries));
}

/** Whether a stored template is one of the known broken defaults for that actor. */
export function isStaleJobTemplate(actorId: string, template: unknown): boolean {
  const stale = STALE_JOB_TEMPLATES[actorId];
  if (!stale) return false;
  const current = canonicalTemplate(template);
  return stale.some((entry) => canonicalTemplate(JSON.parse(entry)) === current);
}

/** Inserts missing discovery actor rows without clobbering existing operator/health edits. */
export async function seedDiscoveryActors(
  db: ActorDb,
  actors: readonly SeedDiscoveryActorInput[] = DEFAULT_DISCOVERY_ACTORS,
): Promise<number> {
  let created = 0;
  for (const actor of actors) {
    const existing = await db.discoveryActor.findUnique({
      where: { signal_actorId: { signal: actor.signal, actorId: actor.actorId } },
      select: { id: true, inputTemplate: true },
    });
    if (existing) {
      if (isStaleJobTemplate(actor.actorId, existing.inputTemplate)) {
        await db.discoveryActor.update({
          where: { id: existing.id },
          data: { inputTemplate: actor.inputTemplate, priority: actor.priority },
        });
      }
      continue;
    }
    await db.discoveryActor.upsert({
      where: { signal_actorId: { signal: actor.signal, actorId: actor.actorId } },
      create: {
        signal: actor.signal,
        actorId: actor.actorId,
        build: actor.build ?? null,
        priority: actor.priority,
        enabled: actor.enabled ?? true,
        mapper: actor.mapper,
        inputTemplate: actor.inputTemplate,
        maxWaitSecs: actor.maxWaitSecs ?? 90,
        memoryMbytes: actor.memoryMbytes ?? 1024,
        estCostMicros: actor.estCostMicros ?? 0,
      },
      update: {},
    });
    created += 1;
  }
  return created;
}

/** Lists configured discovery actors for one signal, ordered by priority ascending. */
export async function listDiscoveryActorsForSignal(
  db: ActorDb,
  signal: string,
  options: { onlyEnabled?: boolean } = {},
): Promise<DiscoveryActor[]> {
  const onlyEnabled = options.onlyEnabled ?? true;
  return db.discoveryActor.findMany({
    where: { signal, ...(onlyEnabled ? { enabled: true } : {}) },
    orderBy: [{ priority: "asc" }, { id: "asc" }],
  });
}

/** Lists all configured discovery actors across signals for health checks and reporting. */
export async function listAllDiscoveryActors(db: ActorDb): Promise<DiscoveryActor[]> {
  return db.discoveryActor.findMany({
    orderBy: [{ signal: "asc" }, { priority: "asc" }, { id: "asc" }],
  });
}

/** Records an observed per-item cost (smoothing into existing EMA when available). */
export async function recordDiscoveryActorCost(
  db: ActorDb,
  id: string,
  observedCostMicros: number,
): Promise<void> {
  if (!Number.isFinite(observedCostMicros) || observedCostMicros < 0) return;
  const current = await db.discoveryActor.findUnique({
    where: { id },
    select: { observedCostMicros: true },
  });
  const rounded = Math.round(observedCostMicros);
  const smoothed =
    current?.observedCostMicros != null
      ? Math.round(current.observedCostMicros * 0.7 + rounded * 0.3)
      : rounded;
  await db.discoveryActor.update({
    where: { id },
    data: { observedCostMicros: smoothed },
  });
}

/** Records daily health probe outcome and optionally demotes/disables persistently failing primaries. */
export async function recordDiscoveryActorHealth(
  db: ActorDb,
  id: string,
  result: { ok: boolean; note?: string; now?: Date; disableOnFailure?: boolean },
): Promise<void> {
  await db.discoveryActor.update({
    where: { id },
    data: {
      lastHealthAt: result.now ?? new Date(),
      lastHealthOk: result.ok,
      healthNote: result.note ?? null,
      ...(result.ok === false && result.disableOnFailure ? { enabled: false } : {}),
    },
  });
}
