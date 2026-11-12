import type { DiscoveryCriteria } from "@althius/contracts";
import { splitCityPlace } from "@althius/contracts";
import { CNAE_SUBCLASSES } from "@althius/contracts/cnae-catalog";

/**
 * What the Brazilian company data service charges per company a search returns, in reais (its price list; the answer
 * says what it really charged). The base is paid for every company returned, even one the workspace already has.
 */
export const KIPFLOW_COMPANY_PRICE_BRL = {
  base: 0.02,
  address: 0.05,
  digitalPresence: 0.05,
} as const;

/** What one company of a search costs with the datasets a discovery search asks for: its site and its address. */
export const KIPFLOW_DISCOVERY_COMPANY_BRL =
  KIPFLOW_COMPANY_PRICE_BRL.base +
  KIPFLOW_COMPANY_PRICE_BRL.address +
  KIPFLOW_COMPANY_PRICE_BRL.digitalPresence;

/** The datasets of a discovery search: the address (city, point) and the site and social profiles. */
export const KIPFLOW_DISCOVERY_DATASETS = ["address", "digital_presence"] as const;

/** The most CNAE subclasses one filter lists before it widens to their classes. */
const MAX_SUBCLASSES = 60;
const MAX_CLASSES = 60;

type Condition = Record<string, unknown>;

/** The text the service matches places in: upper case, no accents. */
export function upperPlace(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/\s+/g, " ").trim();
}

/** Every seven-digit subclass the codes of a round stand for: a shorter code stands for all the subclasses under it. */
function subclassesOf(codes: string[]): string[] {
  return [
    ...new Set(
      codes.flatMap((raw) => {
        const code = raw.replace(/\D/g, "");
        if (!code) return [];
        return code.length === 7
          ? [code]
          : CNAE_SUBCLASSES.filter((item) => item.code.startsWith(code)).map((item) => item.code);
      }),
    ),
  ];
}

/**
 * The activity condition: the company's main activity. A secondary activity is not asked: the answer does not list
 * them (that costs more than the whole search), so a company that matched by one could not be checked afterwards. A very
 * wide choice lists classes instead of subclasses.
 */
function activityCondition(criteria: DiscoveryCriteria): Condition | undefined {
  const subclasses = subclassesOf(criteria.cnaes ?? []);
  if (subclasses.length === 0) return undefined;
  const wide = subclasses.length > MAX_SUBCLASSES;
  const values = wide ? [...new Set(subclasses.map((code) => code.slice(0, 5)))] : subclasses;
  if (wide && values.length > MAX_CLASSES) return undefined;
  return {
    [wide ? "cnae_principal_classe" : "cnae_principal_subclasse"]: { $in: values.map(Number) },
  };
}

function placeConditions(criteria: DiscoveryCriteria): Condition[] {
  const named = [criteria.city, ...(criteria.cities ?? [])]
    .filter((value): value is string => Boolean(value))
    .map(splitCityPlace);
  const conditions: Condition[] = [];
  if (named.length > 0) {
    const places = named.map((city) => ({
      municipio: upperPlace(city.name),
      ...((city.state ?? criteria.state) ? { sigla_uf: city.state ?? criteria.state } : {}),
    }));
    conditions.push(places.length === 1 ? (places[0] as Condition) : { $or: places });
  } else if (criteria.state) {
    conditions.push({ sigla_uf: criteria.state });
  }
  const excluded = (criteria.excludeCities ?? []).map((city) =>
    upperPlace(splitCityPlace(city).name),
  );
  if (excluded.length > 0) conditions.push({ municipio: { $nin: excluded } });
  if (criteria.districts?.length) {
    conditions.push({ bairro: { $in: criteria.districts.map(upperPlace) } });
  }
  if (criteria.excludeDistricts?.length) {
    conditions.push({ bairro: { $nin: criteria.excludeDistricts.map(upperPlace) } });
  }
  return conditions;
}

const PORTE = { me: "MICRO EMPRESA", epp: "PEQUENO PORTE", demais: "DEMAIS" } as const;

const TAXATION = {
  presumido: ["LUCRO PRESUMIDO", "LUCRO PRESUMIDO/REAL", "LUCRO PRESUMIDO/ARBITRADO"],
  real: ["LUCRO REAL", "LUCRO REAL/ARBITRADO", "LUCRO PRESUMIDO/REAL"],
} as const;

function sizeConditions(criteria: DiscoveryCriteria): Condition[] {
  const conditions: Condition[] = [];
  const sizes = criteria.sizes ?? [];
  if (sizes.length > 0) {
    const ports = sizes.filter((size) => size !== "mei").map((size) => PORTE[size]);
    const options: Condition[] = [];
    if (ports.length > 0) options.push({ porte: { $in: ports } });
    if (sizes.includes("mei")) options.push({ opcao_pelo_mei: "TRUE" });
    conditions.push(options.length === 1 ? (options[0] as Condition) : { $or: options });
  }
  if (criteria.mei !== undefined)
    conditions.push({ opcao_pelo_mei: criteria.mei ? "TRUE" : "FALSE" });
  if (criteria.simples !== undefined) {
    conditions.push({ opcao_pelo_simples: criteria.simples ? "TRUE" : "FALSE" });
  }
  if (criteria.employeesMin !== undefined || criteria.employeesMax !== undefined) {
    conditions.push({
      qtde_funcionarios_grupo: {
        ...(criteria.employeesMin !== undefined ? { $gte: criteria.employeesMin } : {}),
        ...(criteria.employeesMax !== undefined ? { $lte: criteria.employeesMax } : {}),
      },
    });
  }
  if (criteria.taxRegimes?.length) {
    const options = criteria.taxRegimes.map(
      (regime): Condition =>
        regime === "simples"
          ? { opcao_pelo_simples: "TRUE" }
          : { forma_de_tributacao: { $in: [...TAXATION[regime]] } },
    );
    conditions.push(options.length === 1 ? (options[0] as Condition) : { $or: options });
  }
  return conditions;
}

/**
 * Whether the data service can answer a search by itself: it needs activity codes to start from (a state alone would
 * list every company of it), and nothing only a map or a signal's own source knows (a rating, reviews, a phone, a
 * signal, a company without a site, a secondary activity).
 */
export function kipflowCanAnswer(criteria: DiscoveryCriteria): boolean {
  return Boolean(
    !criteria.signal &&
      (criteria.country ?? "BR") === "BR" &&
      activityCondition(criteria) !== undefined &&
      criteria.minRating === undefined &&
      criteria.minReviews === undefined &&
      !criteria.hasPhone &&
      criteria.hasWebsite !== false &&
      criteria.cnaeScope !== "any",
  );
}

/**
 * Whether the search asks a fact the Federal Revenue's own data, imported into the database, does not have: how many
 * people the company's group employs, its taxation beyond Simples, or whether it has a site.
 */
export function asksBeyondRegistry(criteria: DiscoveryCriteria): boolean {
  return Boolean(
    criteria.employeesMin !== undefined ||
      criteria.employeesMax !== undefined ||
      criteria.taxRegimes?.some((regime) => regime !== "simples") ||
      criteria.hasWebsite === true,
  );
}

/** The `$filter` of a search of active companies, head offices unless branches are asked. */
export function kipflowFilterOf(criteria: DiscoveryCriteria): Condition {
  const conditions: Condition[] = [{ situacao_cadastral: "ATIVA" }];
  const activity = activityCondition(criteria);
  if (activity) conditions.push(activity);
  conditions.push(...placeConditions(criteria));
  conditions.push({ matriz: criteria.branch !== "filial" });
  conditions.push(...sizeConditions(criteria));
  if (criteria.openedFrom || criteria.openedTo) {
    conditions.push({
      data_inicio_atividade: {
        ...(criteria.openedFrom ? { $gte: criteria.openedFrom } : {}),
        ...(criteria.openedTo ? { $lte: criteria.openedTo } : {}),
      },
    });
  }
  if (criteria.hasWebsite === true) conditions.push({ sites: { $exists: true } });
  return { $and: conditions };
}

/** What a search of this many companies costs at most, in reais, before it runs. */
export function kipflowSearchCostBrl(companies: number): number {
  return Math.round(Math.max(0, companies) * KIPFLOW_DISCOVERY_COMPANY_BRL * 100) / 100;
}
