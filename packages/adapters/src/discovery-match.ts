import type { DiscoveryCriteria } from "@althius/contracts";
import { normalizeCnpj } from "@althius/contracts";
import type { CnpjBaseResult, DiscoveryMatchEventInput, PrismaClient } from "@althius/db";
import {
  cnpjCandidatesForPlaces,
  cnpjEstablishmentsByCnpjs,
  cnpjNameIndexReady,
  findCachedDiscoveryEntity,
  knownCnpjRoots,
  recordDiscoveryMatchEvents,
  upsertDiscoveryEntityCache,
} from "@althius/db";
import { companyOfBase, foldKey } from "./cnpj-base.js";
import type { ScrapedCompanyItem } from "./discovery-actor-mappers.js";
import { scrapedItemToFoundCompany } from "./discovery-actor-mappers.js";
import type { FoundCompany, LeftReason } from "./discovery-provider.js";
import { fitsRegistry } from "./discovery-provider.js";
import { DomainOwnerClient, lookupByEmailDomain } from "./domain-owner.js";
import {
  asksRegistry,
  matchOf,
  namePatterns,
  registryMiss,
  subclassesOf,
} from "./platform-maps-discovery.js";
import { extractCnpjsFromWebsite } from "./site-cnpj.js";

export type MatchTier = "high" | "medium" | "low" | "none";
export type MatchLayer = "A" | "B" | "C" | "D" | "E" | "none";

const GENERIC_OVERLAP_WORDS = new Set([
  "ltda",
  "eireli",
  "epp",
  "sa",
  "me",
  "ss",
  "sociedade",
  "empresa",
  "comercio",
  "industria",
  "servicos",
  "servico",
  "solucoes",
  "solucao",
  "tecnologia",
  "informatica",
  "sistemas",
  "sistema",
  "software",
  "digital",
  "cloud",
  "saas",
  "erp",
  "crm",
  "app",
  "hub",
  "lab",
  "tech",
  "pay",
  "shop",
  "store",
  "gestao",
  "consultoria",
  "assessoria",
  "comercial",
  "marketing",
  "vendas",
  "online",
  "brasil",
  "brazil",
  "grupo",
  "rede",
  "holding",
  "do",
  "da",
  "de",
  "dos",
  "das",
  "em",
  "para",
  "e",
]);

function distinctiveTokens(value: string | null | undefined): string[] {
  if (!value) return [];
  return foldKey(value)
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !GENERIC_OVERLAP_WORDS.has(token));
}

function registrableLabel(domain: string | undefined): string | null {
  if (!domain) return null;
  const host = domain.toLowerCase().replace(/^www\./, "");
  const label = host.split(".")[0] ?? "";
  return label.length >= 4 && !GENERIC_OVERLAP_WORDS.has(label) ? label : null;
}

/** Computes overlap and domain-label affinity between an external company and an active Receita establishment row. */
export function computeMatchAffinity(
  companyName: string,
  domain: string | undefined,
  row: CnpjBaseResult,
): { nameOverlap: number; domainLabelMatch: boolean } {
  const companyTokens = new Set(distinctiveTokens(companyName));
  const registryTokens = new Set([
    ...distinctiveTokens(row.tradeName),
    ...distinctiveTokens(row.legalName),
  ]);
  const overlap = [...companyTokens].filter((t) => registryTokens.has(t)).length;
  const label = registrableLabel(domain);
  const foldedRegistry = foldKey(`${row.tradeName ?? ""} ${row.legalName ?? ""}`).replace(
    /[^a-z0-9]/g,
    "",
  );
  const domainLabelMatch = Boolean(
    label &&
      (foldedRegistry.includes(label) ||
        [...registryTokens].some((t) => t.length >= 4 && label.includes(t))),
  );
  return { nameOverlap: overlap, domainLabelMatch };
}

export function tierOfConfidence(confidence: number): MatchTier {
  if (confidence >= 85) return "high";
  if (confidence >= 65) return "medium";
  if (confidence > 0) return "low";
  return "none";
}

function pickBestRow(
  companyName: string,
  domain: string | undefined,
  rows: CnpjBaseResult[],
): { row: CnpjBaseResult; nameOverlap: number; domainLabelMatch: boolean } | null {
  if (rows.length === 0) return null;
  return rows
    .map((row) => ({ row, ...computeMatchAffinity(companyName, domain, row) }))
    .sort(
      (a, b) =>
        b.nameOverlap - a.nameOverlap ||
        Number(b.domainLabelMatch) - Number(a.domainLabelMatch) ||
        Number(b.row.headOffice) - Number(a.row.headOffice),
    )[0]!;
}

function mergeMatchedCompany(
  item: ScrapedCompanyItem,
  row: CnpjBaseResult,
  signal: string | undefined,
  match: { method: string; confidence: number; tier: MatchTier; note?: string },
): FoundCompany {
  const base = companyOfBase(row, signal);
  const scraped = scrapedItemToFoundCompany(item);
  return {
    ...base,
    name: scraped.name,
    ...(scraped.domain ? { domain: scraped.domain } : {}),
    ...(scraped.industry && !base.industry ? { industry: scraped.industry } : {}),
    ...(scraped.employees !== undefined ? { employees: scraped.employees } : {}),
    evidence: item.evidence,
    location: { ...base.location, ...(scraped.location ?? {}) },
    profile: {
      ...base.profile,
      ...(scraped.profile ?? {}),
      match: {
        method: match.method,
        confidence: match.confidence,
        tier: match.tier,
        ...(match.note ? { note: match.note } : {}),
      },
    },
  };
}

export type LayeredMatchDb = Pick<
  PrismaClient,
  "$queryRaw" | "$executeRaw" | "discoveryCandidate" | "discoveryExclusion" | "targetAccount"
> &
  Partial<Pick<PrismaClient, "discoveryEntity" | "domainOwner" | "discoveryMatchEvent">>;

export type LayeredMatchOptions = {
  prisma: LayeredMatchDb;
  criteria: DiscoveryCriteria;
  items: ScrapedCompanyItem[];
  place?: { name?: string; state?: string };
  spaceId?: string;
  roundId?: string;
  actorId?: string;
  /** Default false: RDAP queries against rdap.registro.br remain disabled unless explicitly approved. */
  rdapEnabled?: boolean;
  /** Optional minimum confidence required for verified delivery (defaults to 85 -> "high" tier). */
  minVerifiedConfidence?: number;
  /** Keep active CNPJ "medium" matches (e.g. "marca/produto") as unconfirmed entries rather than dropping them. */
  includeUnconfirmedMedium?: boolean;
  fetchHtml?: (url: string) => Promise<string | null>;
  /** Past this instant the slow per-site footer reads are skipped; the base, email and cache layers still run. */
  deadlineAt?: number;
  rdapFetcher?: typeof fetch;
  domainOwnerClient?: DomainOwnerClient;
  knownRoots?: ReadonlySet<string>;
  onStats?: (stats: {
    left: Partial<Record<LeftReason, number>>;
    high: number;
    medium: number;
    low: number;
    fromCache: number;
  }) => void;
};

export type LayeredMatchOutput = {
  /** Verified companies (active CNPJ + confidence >= 85). */
  verified: FoundCompany[];
  /** Unconfirmed matches kept separately (e.g. medium "marca/produto" or unconfirmed registry hits). */
  unconfirmed: FoundCompany[];
  /** Events emitted across the whole funnel for audit and pilot precision measurement. */
  events: DiscoveryMatchEventInput[];
  fromCache: number;
};

type LayerVote = {
  layer: Exclude<MatchLayer, "none">;
  method: string;
  row: CnpjBaseResult;
  confidence: number;
  note?: string;
};

/**
 * Matches scraped company entities against Federal Revenue records in explicit reliability layers:
 *   C: Footer CNPJ on the site itself (/, /contato, /politica-de-privacidade) + active Receita validation
 *   B: Federal Revenue corporate email domain index (emailDomain)
 *   A: RDAP Registro.br (strictly behind `rdapEnabled = false` feature flag)
 *   D: Phone + postal code / street number
 *   E: Normalized name + city (capped below high threshold -> medium at most)
 * Only active CNPJs meeting plausibility (`high`, >= 85) enter `verified`; active CNPJs on product brands whose
 * name does not overlap (`Calima ERP` -> `PROJETUS TI`) are preserved as `medium` with `note: "marca/produto"`.
 */
export async function matchDiscoveryCompanies(
  options: LayeredMatchOptions,
): Promise<LayeredMatchOutput> {
  const {
    prisma,
    criteria,
    items,
    place,
    spaceId,
    roundId,
    actorId,
    fetchHtml,
    rdapFetcher,
    rdapEnabled = false,
    minVerifiedConfidence = 85,
  } = options;
  const known = options.knownRoots ?? new Set(spaceId ? await knownCnpjRoots(prisma, spaceId) : []);
  const ownerClient =
    options.domainOwnerClient ??
    new DomainOwnerClient({
      rdapEnabled,
      ...(rdapFetcher ? { fetcher: rdapFetcher } : {}),
    });

  // Prepare Layer D/E batch lookup once for items in this place so Postgres index scans stay vectorized.
  const cnaes = subclassesOf(criteria.cnaes ?? []);
  const nameIndexed = cnaes.length === 0 && (await cnpjNameIndexReady(prisma).catch(() => false));
  const batchPhones = items.flatMap((i) => (i.phone ? [i.phone.replace(/\D/g, "")] : []));
  const batchPostalCodes = items.flatMap((i) =>
    i.postalCode ? [i.postalCode.replace(/\D/g, "")] : [],
  );
  const batchPatterns = [...new Set(items.flatMap((i) => namePatterns(i.name)))];

  const batchRegistryRows: CnpjBaseResult[] =
    items.length > 0
      ? await cnpjCandidatesForPlaces(prisma, {
          ...(place?.state ? { state: place.state } : {}),
          ...(place?.name ? { cityKey: foldKey(place.name) } : {}),
          cnaes,
          anyCnae: criteria.cnaeScope !== "primary",
          phones: batchPhones,
          postalCodes: batchPostalCodes,
          namePatterns: batchPatterns,
          nameIndexed,
          limit: 2000,
        }).catch(() => [])
      : [];

  const left: Partial<Record<LeftReason, number>> = {};
  const leave = (reason: LeftReason) => {
    left[reason] = (left[reason] ?? 0) + 1;
  };
  const verified: FoundCompany[] = [];
  const unconfirmed: FoundCompany[] = [];
  const events: DiscoveryMatchEventInput[] = [];
  let highCount = 0;
  let mediumCount = 0;
  let lowCount = 0;
  let fromCache = 0;

  for (const item of items) {
    const entityKeyType = item.domain ? "domain" : "name";
    const entityKeyValue = (item.domain ?? foldKey(item.name)).slice(0, 200);
    let usedCache = false;
    const votes: LayerVote[] = [];
    let unfoundFooterCnpj = false;

    // Entity match cache check (90d positive, 14d negative) when DB supports it.
    let cachedRow: CnpjBaseResult | null = null;
    if (prisma.discoveryEntity && item.domain) {
      const cached = await findCachedDiscoveryEntity(
        { discoveryEntity: prisma.discoveryEntity },
        entityKeyType,
        entityKeyValue,
      ).catch(() => null);
      if (cached) {
        if (cached.cnpj) {
          const rows = await cnpjEstablishmentsByCnpjs(prisma, [cached.cnpj]).catch(() => []);
          if (rows[0]) {
            cachedRow = rows[0];
            usedCache = true;
            fromCache += 1;
          }
        } else if (cached.matchMethod === "negative") {
          usedCache = true;
          fromCache += 1;
        }
      }
    }

    if (cachedRow && usedCache) {
      const affinity = computeMatchAffinity(item.name, item.domain, cachedRow);
      const plausible = affinity.nameOverlap >= 1 || affinity.domainLabelMatch;
      votes.push({
        layer: "C",
        method: "cache",
        row: cachedRow,
        confidence: plausible ? 92 : 70,
        ...(!plausible ? { note: "marca/produto" } : {}),
      });
    } else if (!usedCache) {
      // Explicit CNPJ hint from scrape payload (e.g. snapshot.brazil_tax_id)
      if (item.cnpjHint) {
        const hintCnpj = normalizeCnpj(item.cnpjHint);
        if (hintCnpj) {
          const rows = await cnpjEstablishmentsByCnpjs(prisma, [hintCnpj]).catch(() => []);
          const picked = pickBestRow(item.name, item.domain, rows);
          if (picked) {
            const plausible = picked.nameOverlap >= 1 || picked.domainLabelMatch;
            votes.push({
              layer: "C",
              method: "scraped_cnpj",
              row: picked.row,
              confidence: plausible ? 94 : 70,
              ...(!plausible ? { note: "marca/produto" } : {}),
            });
          }
        }
      }

      // Layer C: CNPJ in website footer (/, /contato, /politica-de-privacidade, /sobre, /termos)
      if (item.domain && !(options.deadlineAt !== undefined && Date.now() > options.deadlineAt)) {
        const footer = await extractCnpjsFromWebsite(item.domain, {
          companyName: item.name,
          ...(fetchHtml ? { fetchHtml } : {}),
        }).catch(() => ({ cnpjs: [] }));
        if (footer.cnpjs.length > 0) {
          const rows = await cnpjEstablishmentsByCnpjs(prisma, footer.cnpjs).catch(() => []);
          const picked = pickBestRow(item.name, item.domain, rows);
          if (picked) {
            const plausible = picked.nameOverlap >= 1 || picked.domainLabelMatch;
            votes.push({
              layer: "C",
              method: "site_footer",
              row: picked.row,
              confidence: plausible ? 92 : 70,
              ...(!plausible ? { note: "marca/produto" } : {}),
            });
          } else {
            unfoundFooterCnpj = true;
          }
        }
      }

      // Layer B: Federal Revenue corporate emailDomain index
      if (item.domain) {
        const emailLookup = await lookupByEmailDomain(prisma, item.domain).catch(() => ({
          roots: [] as string[],
          rows: [] as CnpjBaseResult[],
        }));
        if (emailLookup.rows.length > 0) {
          const picked = pickBestRow(item.name, item.domain, emailLookup.rows);
          if (picked) {
            const plausible = picked.nameOverlap >= 1 || picked.domainLabelMatch;
            const conf = plausible ? (emailLookup.roots.length === 1 ? 93 : 88) : 72;
            votes.push({
              layer: "B",
              method: "email_domain",
              row: picked.row,
              confidence: conf,
              ...(!plausible ? { note: "marca/produto" } : {}),
            });
          }
        }
      }

      // Layer A: RDAP Registro.br (strictly behind `rdapEnabled = false` feature flag)
      if (item.domain && ownerClient.rdapEnabled) {
        const rdap = await ownerClient.lookupRdap(prisma, item.domain).catch(() => ({
          cnpj: null,
          status: "miss" as const,
        }));
        if (rdap.cnpj) {
          const rows = await cnpjEstablishmentsByCnpjs(prisma, [rdap.cnpj]).catch(() => []);
          const picked = pickBestRow(item.name, item.domain, rows);
          if (picked) {
            const plausible = picked.nameOverlap >= 1 || picked.domainLabelMatch;
            votes.push({
              layer: "A",
              method: "rdap",
              row: picked.row,
              confidence: plausible ? 95 : 70,
              ...(!plausible ? { note: "marca/produto" } : {}),
            });
          }
        }
      }

      // Layer D & E: Phone, CEP, street number, or normalized name + city (name alone capped at medium)
      if (votes.length === 0) {
        const fakeFound = scrapedItemToFoundCompany(item);
        const bestLegacy = batchRegistryRows
          .map((row) => ({ row, ...matchOf(fakeFound, row) }))
          .filter((candidate) => candidate.score >= 1)
          .sort((a, b) => b.score - a.score)[0];
        if (bestLegacy?.method) {
          const method = bestLegacy.method;
          if (method === "phone" || method === "phone_variant" || method === "address") {
            votes.push({
              layer: "D",
              method,
              row: bestLegacy.row,
              confidence: method === "phone" ? 90 : method === "phone_variant" ? 86 : 85,
            });
          } else if (method === "postal_code") {
            votes.push({
              layer: "D",
              method: "postal_code",
              row: bestLegacy.row,
              confidence: 76,
            });
          } else {
            // Normalized name + city or weak domain heuristic NEVER crosses into high on its own.
            votes.push({
              layer: "E",
              method: method === "domain" ? "domain" : "name_city",
              row: bestLegacy.row,
              confidence: bestLegacy.score >= 1.5 ? 72 : 66,
            });
          }
        }
      }
    }

    // Resolve agreement & conflicts across independent layers
    let finalConfidence = 0;
    let finalLayer: MatchLayer = "none";
    let finalMethod = "none";
    let finalNote: string | undefined;
    let finalRow: CnpjBaseResult | null = null;
    let conflict = false;

    if (votes.length > 0) {
      const sorted = [...votes].sort((a, b) => b.confidence - a.confidence);
      const top = sorted[0]!;
      finalRow = top.row;
      finalLayer = top.layer;
      finalMethod = top.method;
      finalConfidence = top.confidence;
      finalNote = top.note;

      const strongDisagreement = votes.find(
        (v) => v.row.root !== top.row.root && v.confidence >= 85 && top.confidence >= 85,
      );
      if (strongDisagreement) {
        conflict = true;
        finalConfidence = Math.min(60, finalConfidence);
        finalMethod = "conflict";
        finalNote = "conflict";
      } else {
        const agreeing = votes.filter(
          (v) => v.layer !== top.layer && v.row.root === top.row.root && v.confidence >= 65,
        );
        if (agreeing.length > 0) {
          finalConfidence = Math.min(99, finalConfidence + 6);
          finalMethod = `${top.method}+${agreeing[0]!.method}`.slice(0, 40);
        }
      }
    } else if (unfoundFooterCnpj) {
      finalLayer = "C";
      finalMethod = "site_footer";
      finalConfidence = 30;
      finalNote = "not_in_registry";
    }

    const tier = tierOfConfidence(finalConfidence);
    if (tier === "high") highCount += 1;
    else if (tier === "medium") mediumCount += 1;
    else lowCount += 1;

    // Cache entity outcome in `discovery_entities` (no people/PII, company keys only).
    if (!usedCache && prisma.discoveryEntity && item.domain) {
      await upsertDiscoveryEntityCache(
        { discoveryEntity: prisma.discoveryEntity },
        {
          keyType: entityKeyType,
          keyValue: entityKeyValue,
          displayName: item.name,
          domain: item.domain,
          cnpj: finalRow?.cnpj ?? null,
          matchMethod: finalRow ? finalMethod : "negative",
          confidence: finalConfidence,
          matchedAt: finalRow ? new Date() : null,
          payload: { name: item.name, domain: item.domain },
          ttlDays: finalRow ? 90 : 14,
        },
      ).catch(() => undefined);
    }

    let passedFilter = false;
    let delivered = false;
    let leftReason: LeftReason | undefined;

    if (!finalRow) {
      leftReason = "not_in_registry";
      leave(leftReason);
    } else if (known.has(finalRow.root)) {
      leftReason = "known";
      leave(leftReason);
    } else {
      const merged = mergeMatchedCompany(item, finalRow, criteria.signal, {
        method: finalMethod,
        confidence: finalConfidence,
        tier,
        ...(finalNote ? { note: finalNote } : {}),
      });
      if (!fitsRegistry(merged, criteria)) {
        leftReason = registryMiss(merged, criteria);
        leave(leftReason);
      } else {
        passedFilter = true;
        if (finalConfidence >= minVerifiedConfidence && !conflict) {
          verified.push(merged);
          delivered = true;
        } else if (
          options.includeUnconfirmedMedium !== false &&
          tier === "medium" &&
          finalRow.cnpj
        ) {
          // Product brand mismatch ("marca/produto") or medium name+city with active CNPJ kept strictly in unconfirmed!
          unconfirmed.push(merged);
          leftReason = "not_in_registry";
        } else {
          leftReason = "not_in_registry";
          leave(leftReason);
        }
      }
    }

    if (spaceId) {
      events.push({
        spaceId,
        ...(roundId ? { roundId } : {}),
        ...(criteria.signal ? { signal: criteria.signal } : {}),
        ...(actorId ? { actorId } : {}),
        entityName: item.name,
        ...(item.domain ? { domain: item.domain } : {}),
        domainOrigin: item.domainOrigin,
        ...(finalRow ? { cnpj: finalRow.cnpj } : {}),
        layer: finalLayer,
        method: finalMethod,
        confidence: finalConfidence,
        tier,
        conflict,
        passedFilter,
        delivered,
        ...(leftReason ? { leftReason } : {}),
        fromCache: usedCache,
      });
    }
  }

  if (spaceId && prisma.discoveryMatchEvent && events.length > 0) {
    await recordDiscoveryMatchEvents(
      { discoveryMatchEvent: prisma.discoveryMatchEvent },
      events,
    ).catch(() => undefined);
  }

  options.onStats?.({
    left,
    high: highCount,
    medium: mediumCount,
    low: lowCount,
    fromCache,
  });

  return { verified, unconfirmed, events, fromCache };
}

export { asksRegistry };
