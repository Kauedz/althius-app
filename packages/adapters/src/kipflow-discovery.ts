import type { DiscoveryCriteria, TaxRegime } from "@althius/contracts";
import { brlToCostMicros, normalizeDomain, segmentCnaes, splitCityPlace } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { knownCnpjRoots } from "@althius/db";
import { getLogger } from "@althius/logging";
import type { ProviderBudget } from "./chained-enrichment.js";
import type {
  DiscoveryProvider,
  FoundCompany,
  SearchScope,
  SearchStats,
} from "./discovery-provider.js";
import { type CostReport, EnrichmentCallError } from "./enrichment.js";
import { kipflowCall } from "./kipflow-client.js";
import {
  asksBeyondRegistry,
  KIPFLOW_DISCOVERY_COMPANY_BRL,
  KIPFLOW_DISCOVERY_DATASETS,
  kipflowCanAnswer,
  kipflowFilterOf,
} from "./kipflow-filters.js";
import { underCeiling } from "./provider-hold.js";

/** The service lists at most this many companies a page. */
const PAGE_SIZE_MAX = 50;
/** One search reads at most this many pages: the price dial of a search, since every company returned is billed. */
const MAX_PAGES = 3;
/** A page is asked a little larger than what is missing, because some of what comes is already in the workspace. */
const SPARE = 1.3;

type Row = Record<string, unknown>;

const record = (value: unknown): Row | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : undefined;

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

const titled = (value: string | undefined) =>
  value
    ? value
        .toLocaleLowerCase("pt-BR")
        .replace(
          /(^|\s)(\p{L})/gu,
          (_, space: string, letter: string) => `${space}${letter.toLocaleUpperCase("pt-BR")}`,
        )
    : undefined;

const digits = (value: unknown) => (typeof value === "string" ? value.replace(/\D/g, "") : "");

/** The website the service is surest of, as a bare domain. */
function domainOf(presence: Row | undefined): string | undefined {
  const sites = Array.isArray(presence?.websites) ? (presence?.websites as unknown[]) : [];
  const ranked = sites
    .map(record)
    .filter((site): site is Row => Boolean(site))
    .sort((a, b) => Number(b.confidence_score ?? 0) - Number(a.confidence_score ?? 0));
  for (const site of ranked) {
    const domain = normalizeDomain(text(site.url) ?? "");
    if (domain) return domain;
  }
  return undefined;
}

/** One company of the service's answer as a company found, or null when it has no CNPJ to stand on. */
export function companyOfKipflow(row: unknown): FoundCompany | null {
  const item = record(row);
  const cnpj = digits(item?.cnpj);
  if (!item || cnpj.length !== 14) return null;
  const location = record(item.location);
  const city = titled(text(location?.city));
  const state = text(location?.state_code);
  const activities = (Array.isArray(item.activities) ? item.activities : [])
    .map(record)
    .filter((activity): activity is Row => Boolean(activity));
  const main = activities.find((activity) => activity.is_primary === true) ?? activities[0];
  const code = digits(main?.code);
  const description = text(main?.description);
  const domain = domainOf(record(item.digital_presence));
  const simples = item.simples_nacional === true;
  const mei = item.mei === true;
  const taxation = text(item.tax_regime)?.toUpperCase() ?? "";
  const taxRegime: TaxRegime | undefined =
    simples || mei
      ? "simples"
      : taxation.includes("PRESUMIDO") && !taxation.includes("REAL")
        ? "presumido"
        : taxation.includes("REAL") && !taxation.includes("PRESUMIDO")
          ? "real"
          : undefined;
  const postalCode = digits(location?.postal_code);
  const latitude = Number(location?.latitude);
  const longitude = Number(location?.longitude);
  const openedAt = text(item.activity_start_date)?.slice(0, 10);
  const shown = Object.fromEntries(
    Object.entries({
      street: titled(text(location?.street)),
      number: text(location?.number),
      district: titled(text(location?.neighborhood)),
      city,
      state,
      ...(/^\d{8}$/.test(postalCode) ? { postalCode } : {}),
      ...(Number.isFinite(latitude) &&
      latitude !== 0 &&
      Number.isFinite(longitude) &&
      longitude !== 0
        ? { latitude, longitude }
        : {}),
    }).filter(([, value]) => value !== undefined),
  );
  return {
    name: titled(text(item.trade_name)) ?? titled(text(item.legal_name)) ?? cnpj,
    cnpj,
    ...(domain ? { domain } : {}),
    ...(description ? { industry: description } : {}),
    ...(city ? { city } : {}),
    ...(state ? { state } : {}),
    country: "BR",
    ...(taxRegime ? { taxRegime } : {}),
    location: shown,
    profile: {
      ...(code ? { cnae: { code, description: description ?? "" } } : {}),
      ...(item.simples_nacional === true || item.simples_nacional === false ? { simples } : {}),
      ...(item.mei === true || item.mei === false ? { mei } : {}),
      ...(openedAt ? { openedAt } : {}),
      branch: item.is_headquarters === false ? "filial" : "matriz",
      registryStatus: "ATIVA",
    },
  };
}

const fold = (value: string | undefined) =>
  (value ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/**
 * What the filters the service answered say about every company it returned, put on the company: the answer does not
 * carry the size, the head office or a regime it was not asked for, and a company the filters kept would otherwise
 * look unconfirmed. A city is written as the person wrote it, with its accents, which the service strips.
 */
export function completedByFilters(
  company: FoundCompany,
  criteria: DiscoveryCriteria,
): FoundCompany {
  const profile = { ...company.profile };
  const sizes = criteria.sizes ?? [];
  if (sizes.length === 1 && sizes[0] !== "mei" && !profile.size) profile.size = sizes[0];
  if (criteria.simples !== undefined && profile.simples === undefined)
    profile.simples = criteria.simples;
  if (criteria.mei !== undefined && profile.mei === undefined) profile.mei = criteria.mei;
  if (criteria.branch) profile.branch = criteria.branch;
  const named = [criteria.city, ...(criteria.cities ?? [])]
    .filter((value): value is string => Boolean(value))
    .map((value) => splitCityPlace(value).name);
  const written = named.find((name) => fold(name) === fold(company.city));
  return {
    ...company,
    ...(written ? { city: written, location: { ...company.location, city: written } } : {}),
    profile,
  };
}

/** What a kind of search asks of the service, and how it reads each row of the answer. */
export type KipflowSearchVariant = {
  path: string;
  datasets: readonly string[];
  maxPages: number;
  /**
   * A page asks for exactly what is missing, up to this many, and a short page does not end the search: the service
   * drops the companies that lack what is searched for and bills only the ones it returns, each dearly, so a page may
   * not overshoot what the person asked for.
   */
  exactPageCap?: number;
  /** What one company of this search costs at most, in reais, when the answer does not say what it charged. */
  unitBrl: number;
  extraBody?: Record<string, unknown>;
  /** The company inside a row of the answer. */
  rowOf: (row: unknown) => unknown;
  /** What the row adds to the company: the signal that brought it, and its site when the row says it. */
  enrich?: (row: unknown, company: FoundCompany, criteria: DiscoveryCriteria) => FoundCompany;
  canAnswer: (criteria: DiscoveryCriteria) => boolean;
};

/** Every company of the filters, with its address and its site: what a search with no signal asks. */
const COMPANIES: KipflowSearchVariant = {
  path: "/v2/companies/search",
  datasets: KIPFLOW_DISCOVERY_DATASETS,
  maxPages: MAX_PAGES,
  unitBrl: KIPFLOW_DISCOVERY_COMPANY_BRL,
  rowOf: (row) => row,
  canAnswer: kipflowCanAnswer,
};

const SIGNAL_SOURCE = "Dados de empresas";

/** Whether a search for a signal the company data lists by itself has what to start from: an activity or a state. */
function canAnswerSignal(signal: string) {
  return (criteria: DiscoveryCriteria) =>
    criteria.signal === signal &&
    (criteria.country ?? "BR") === "BR" &&
    Boolean(criteria.cnaes?.length || segmentCnaes(criteria.segment).length || criteria.state) &&
    !criteria.districts?.length &&
    !criteria.excludeDistricts?.length &&
    criteria.minRating === undefined &&
    criteria.minReviews === undefined &&
    !criteria.hasPhone;
}

/** The companies that have vehicles in their name: R$ 3,84 each for the fleet, and the vehicles are not asked. */
export const KIPFLOW_FLEET_SEARCH: KipflowSearchVariant = {
  path: "/v2/companies/fleet/search",
  datasets: KIPFLOW_DISCOVERY_DATASETS,
  maxPages: 10,
  exactPageCap: 5,
  unitBrl: 3.96,
  // One vehicle is the least the service lists, and it is billed only when the company has one to list.
  extraBody: { vehicles_size: 1 },
  rowOf: (row) => record(row)?.company,
  enrich: (row, company, criteria) => {
    const total = Number(record(record(row)?.fleet)?.total_vehicles);
    if (!Number.isFinite(total) || total <= 0) return company;
    return {
      ...company,
      evidence: {
        typeId: criteria.signal ?? "frota",
        phrase: `Frota de ${total} ${total === 1 ? "veículo" : "veículos"}`,
        source: SIGNAL_SOURCE,
      },
    };
  },
  canAnswer: canAnswerSignal("frota"),
};

/** The companies that sell online: R$ 1,15 for each store they have, which the service does not let be limited. */
export const KIPFLOW_ECOMMERCE_SEARCH: KipflowSearchVariant = {
  path: "/v2/companies/ecommerces/search",
  datasets: ["address"],
  maxPages: 3,
  exactPageCap: 10,
  unitBrl: 1.22,
  rowOf: (row) => record(row)?.company,
  enrich: (row, company, criteria) => {
    const listed = record(row)?.ecommerces;
    const shops = (Array.isArray(listed) ? listed : []).map(record);
    const host = normalizeDomain(text(shops[0]?.url) ?? "");
    if (!host) return company;
    return {
      ...company,
      ...(company.domain ? {} : { domain: host }),
      evidence: {
        typeId: criteria.signal ?? "loja-virtual",
        phrase: `Loja virtual em ${host}${shops.length > 1 ? ` e mais ${shops.length - 1}` : ""}`,
        source: SIGNAL_SOURCE,
      },
    };
  },
  canAnswer: canAnswerSignal("loja-virtual"),
};

/**
 * Finds companies by the Brazilian company data service: the filters of the round are asked of the service, which
 * answers with the CNPJ already matched to the company, so no step of the cascade has to look for it. It is the way to
 * find companies by what the Federal Revenue's data does not hold (how many people the group employs, its taxation, a
 * site), and by the activity where the database does not hold the state. Every company returned is billed, so a search
 * asks for the pages it needs and no more, stops when the month's ceiling is reached, and never asks for what the
 * workspace already has twice. Failures throw `EnrichmentCallError`.
 */
export class KipflowDiscovery implements DiscoveryProvider {
  constructor(
    private readonly options: {
      prisma: PrismaClient;
      token: () => Promise<string | undefined>;
      budget?: ProviderBudget;
      organizationOf?: (spaceId: string) => Promise<string>;
      fetcher?: typeof fetch;
      /** What it searches: every company of the filters, or the ones that have a fleet, or an online store. */
      variant?: KipflowSearchVariant;
    },
  ) {}

  private get variant(): KipflowSearchVariant {
    return this.options.variant ?? COMPANIES;
  }

  /** Whether the service has a key and this search is one it can answer. */
  async covers(criteria: DiscoveryCriteria): Promise<boolean> {
    return this.variant.canAnswer(criteria) && Boolean(await this.options.token());
  }

  async search(
    criteria: DiscoveryCriteria,
    limit: number,
    onCost?: CostReport,
    onStats?: (stats: SearchStats) => void,
    scope?: SearchScope,
  ): Promise<FoundCompany[]> {
    // A dear search with nothing to start from would list the whole country at the price of each company.
    if (this.variant.exactPageCap && !this.variant.canAnswer(criteria)) return [];
    const token = await this.options.token();
    if (!token) throw new EnrichmentCallError("not_configured", "Lookup is not set up.");
    const target = Math.max(1, scope?.target ?? limit);
    const known = new Set(scope ? await knownCnpjRoots(this.options.prisma, scope.spaceId) : []);
    const filter = kipflowFilterOf(criteria);
    const organizationId =
      this.options.budget && scope && this.options.organizationOf
        ? await this.options.organizationOf(scope.spaceId)
        : undefined;
    const deadline = scope?.deadlineMs ? Date.now() + scope.deadlineMs : undefined;

    const found: FoundCompany[] = [];
    const seen = new Set<string>();
    let returned = 0;
    let alreadyKnown = 0;
    let withoutSite = 0;
    const { variant } = this;
    for (let page = 0; page < variant.maxPages && found.length < target; page += 1) {
      if (deadline !== undefined && Date.now() >= deadline) break;
      const missing = target - found.length;
      // A search of every company asks a little more than is missing, some being known; a dear one asks no more than is.
      const size = variant.exactPageCap
        ? Math.min(variant.exactPageCap, missing)
        : Math.min(PAGE_SIZE_MAX, Math.max(5, Math.ceil(missing * SPARE)));
      let pageCost = 0;
      let answer: Awaited<ReturnType<typeof kipflowCall>>;
      try {
        // The page's price is known before it is asked for: that much room is kept under the ceiling, and the real cost replaces it.
        answer = await underCeiling(
          this.options.budget?.hold,
          organizationId,
          "kipflow",
          brlToCostMicros(size * variant.unitBrl),
          (report) =>
            kipflowCall({
              token,
              method: "POST",
              path: variant.path,
              body: {
                $filter: filter,
                $page: page,
                $size: size,
                datasets: [...variant.datasets],
                ...variant.extraBody,
              },
              referenceBrl: size * variant.unitBrl,
              onCost: (micros) => {
                pageCost += micros;
                report(micros);
              },
              ...(this.options.fetcher ? { fetcher: this.options.fetcher } : {}),
            }),
        );
      } catch (error) {
        if (error instanceof EnrichmentCallError && error.kind === "limit_reached") {
          getLogger().warn("company data search stopped at the monthly ceiling");
          // What was found before is still given: only a search that found nothing tells the person.
          if (found.length === 0) throw error;
          break;
        }
        throw error;
      }
      if (pageCost > 0) {
        onCost?.(pageCost);
        scope?.onProviderCost?.("kipflow", pageCost);
      }
      const rows = Array.isArray(answer) ? answer : [];
      returned += rows.length;
      for (const row of rows) {
        const listed = companyOfKipflow(variant.rowOf(row));
        if (!listed?.cnpj) continue;
        const completed = completedByFilters(listed, criteria);
        const company = variant.enrich ? variant.enrich(row, completed, criteria) : completed;
        if (!company.cnpj) continue;
        // The service does not filter by site: a company without one is paid for and left out.
        if (criteria.hasWebsite === true && !company.domain) {
          withoutSite += 1;
          continue;
        }
        if (known.has(company.cnpj.slice(0, 8)) || seen.has(company.cnpj.slice(0, 8))) {
          alreadyKnown += 1;
          continue;
        }
        seen.add(company.cnpj.slice(0, 8));
        found.push(company);
      }
      // A page that came back short is the last one the filter has, unless the service drops what it does not bill.
      if (!variant.exactPageCap && rows.length < size) break;
    }
    const delivered = found.slice(0, target);
    onStats?.({
      returned,
      named: returned,
      inPlace: returned,
      ...(alreadyKnown > 0 || withoutSite > 0
        ? {
            left: {
              ...(alreadyKnown > 0 ? { known: alreadyKnown } : {}),
              ...(withoutSite > 0 ? { no_site: withoutSite } : {}),
            },
          }
        : {}),
    });
    return delivered;
  }
}

/**
 * Puts the company data service in front of the other sources of a search. It answers when it has a key and the search
 * asks what the imported registry does not hold (a site, how many people the group employs, its taxation), or when the
 * registry does not hold the place; what the registry answers free stays with it, and a search with a source chosen
 * (`via`) is left to that source. When the service fails or its share of the month's ceiling is spent, the search goes
 * on to the other sources, as it did before the service existed. An empty answer is an answer: it is not asked again
 * elsewhere.
 */
export function withKipflowFirst(
  others: DiscoveryProvider,
  kipflow: Pick<KipflowDiscovery, "covers" | "search">,
  registryBase: { covers(criteria: DiscoveryCriteria): Promise<boolean> },
): DiscoveryProvider {
  return {
    async search(criteria, limit, onCost, onStats, scope) {
      if (
        criteria.via === undefined &&
        (await kipflow.covers(criteria)) &&
        (asksBeyondRegistry(criteria) || !(await registryBase.covers(criteria)))
      ) {
        try {
          return await kipflow.search(criteria, limit, onCost, onStats, scope);
        } catch (error) {
          getLogger().warn("company data search failed, trying the other sources", {
            kind: error instanceof EnrichmentCallError ? error.kind : "unknown",
          });
        }
      }
      return others.search(criteria, limit, onCost, onStats, scope);
    },
  };
}
