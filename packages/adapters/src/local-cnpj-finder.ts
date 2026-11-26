import type { CnpjBaseResult } from "@althius/db";
import { cnpjCandidatesForPlaces, cnpjNameIndexReady } from "@althius/db";
import { foldKey } from "./cnpj-base.js";
import { matchOf, namePatterns } from "./platform-maps-discovery.js";

type Db = Parameters<typeof cnpjCandidatesForPlaces>[0];

/** What a company is told by in the registry: its name and the place it is in, and what else the account knows. */
export type CnpjPlace = {
  name: string;
  /** The state is required. The city narrows the lookup when known; without a city, only a unique name in that state matches. */
  city?: string | undefined;
  state?: string | undefined;
  postalCode?: string | undefined;
  domain?: string | undefined;
  /** The company's own phone, DDD and number, when known. */
  phone?: string | undefined;
};

/** The company the registry's data says it is, and how it was told. */
export type LocalCnpjMatch = {
  cnpj: string;
  legalName: string | null;
  city: string | null;
  method: string;
};

/**
 * How sure a registry row must be the company before it is taken: every distinctive word of its name (a score of 1.9 or
 * more), or the same phone. The same CEP is not enough: a building holds many companies.
 */
const CONFIDENT_SCORE = 1.9;
const CONFIDENT_METHODS = new Set(["phone"]);

/** The most rows read for one company. */
const ROW_LIMIT = 200;

/**
 * Finds the CNPJ of a company in the Federal Revenue's data imported into the database, by its name in its city. It is
 * free, and it answers only when it is sure: a name whose words all appear in the registry's, in that city, for one
 * company and one only (its head office when it has branches). A name that fits two companies, or only in part, answers
 * nothing, since a wrong CNPJ would bring another company's partners and records. Without the city and state, or while
 * the trigram indexes of the names are not built (a lookup would read the whole table), nothing is looked up.
 */
export async function findCnpjLocally(db: Db, place: CnpjPlace): Promise<LocalCnpjMatch | null> {
  const state = place.state?.trim().toUpperCase();
  const city = place.city?.trim();
  if (state?.length !== 2) return null;
  const patterns = namePatterns(place.name);
  if (patterns.length === 0) return null;
  if (!(await cnpjNameIndexReady(db))) return null;
  const rows: CnpjBaseResult[] = await cnpjCandidatesForPlaces(db, {
    state,
    ...(city ? { cityKey: foldKey(city) } : {}),
    cnaes: [],
    anyCnae: true,
    phones: [],
    namePatterns: patterns,
    nameIndexed: true,
    ...(place.postalCode ? { postalCodes: [place.postalCode] } : {}),
    limit: ROW_LIMIT,
  }).catch(() => []);
  const asked = {
    name: place.name,
    ...(place.domain ? { domain: place.domain } : {}),
    ...(place.postalCode ? { location: { postalCode: place.postalCode } } : {}),
    ...(place.phone ? { profile: { phone: place.phone } } : {}),
  };
  // One entry per company (its root), with its best score and its head office when the rows hold it.
  const byRoot = new Map<string, { score: number; method: string; row: CnpjBaseResult }>();
  for (const row of rows) {
    const { score, method } = matchOf(asked, row);
    if (score < CONFIDENT_SCORE && !CONFIDENT_METHODS.has(method ?? "")) continue;
    const seen = byRoot.get(row.root);
    const better =
      !seen ||
      score > seen.score ||
      (score === seen.score && row.headOffice && !seen.row.headOffice);
    if (better) byRoot.set(row.root, { score, method: method ?? "name", row });
  }
  const companies = [...byRoot.values()];
  if (companies.length !== 1) return null;
  const [only] = companies;
  if (!only) return null;
  return {
    cnpj: only.row.cnpj,
    legalName: only.row.legalName ?? null,
    city: only.row.cityName ?? null,
    method: only.method,
  };
}
