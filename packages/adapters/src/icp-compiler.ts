import { createHash } from "node:crypto";
import type {
  CompanyBaseFilter,
  DescobertaCompany,
  DiscoveryCriteria,
  IcpFirmographics,
  IcpPreviewSampleCompany,
  PreviewIcpOutput,
} from "@althius/contracts";
import { IcpFirmographicsSchema, safeToDiscoveryCriteria } from "@althius/contracts";
import type { CnpjBaseQuery, IcpCountCacheEntry, PrismaClient } from "@althius/db";
import {
  countDescoberta,
  getIcpCountCache,
  IcpValidationError,
  knownCnpjRoots,
  mapCnaeCountColumn,
  mapCountByState,
  mapCountColumn,
  searchDescoberta,
  upsertIcpCountCache,
} from "@althius/db";
import { companyBaseQueryOf } from "./descoberta-query.js";

/** Maximum number of sample companies returned by `icp.preview`. */
export const ICP_PREVIEW_SAMPLE_LIMIT = 20;

/** Default statement timeout (ms) for preview counts. */
export const ICP_PREVIEW_COUNT_TIMEOUT_MS = 2_500;

export interface CompileIcpOptions {
  spaceId: string;
  knownRoots?: readonly string[];
  icpId?: string | null;
  icpVersion?: number | null;
  limit?: number;
}

export interface CompiledIcpCriteria {
  firmographics: IcpFirmographics;
  tamFilter: CompanyBaseFilter;
  tamQuery: CnpjBaseQuery;
  icpFilter: CompanyBaseFilter | null;
  icpQuery: CnpjBaseQuery | null;
  icpError: string | null;
  knownRoots: string[];
  criteriaHash: string;
}

export interface TamCountResult {
  total: number;
  exact: boolean;
  atLeast?: boolean;
  fromMapAggregate?: boolean;
}

export interface PreviewIcpCountsInput {
  spaceId: string;
  firmographics: unknown;
  icpId?: string | null;
  icpVersion?: number | null;
}

export interface PreviewIcpCountsDeps {
  knownCnpjRoots?: typeof knownCnpjRoots;
  countDescoberta?: typeof countDescoberta;
  searchDescoberta?: typeof searchDescoberta;
  mapCountByState?: typeof mapCountByState;
  getIcpCountCache?: typeof getIcpCountCache;
  upsertIcpCountCache?: typeof upsertIcpCountCache;
  now?: () => Date;
  timeoutMs?: number;
  ttlMs?: number;
}

/**
 * Explicit mapper from a validated `DiscoveryCriteria` to `CompanyBaseFilter` (the input to `companyBaseQueryOf`).
 * Never passes raw objects blindly; only registry-executable fields are copied.
 */
export function discoveryCriteriaToCompanyBaseFilter(
  criteria: DiscoveryCriteria,
): CompanyBaseFilter {
  return {
    ...(criteria.query ? { query: criteria.query } : {}),
    ...(criteria.cnaes && criteria.cnaes.length > 0 ? { cnaes: [...criteria.cnaes] } : {}),
    ...(criteria.cnaeScope ? { cnaeScope: criteria.cnaeScope } : {}),
    ...(criteria.state ? { state: criteria.state } : {}),
    ...(criteria.city ? { city: criteria.city } : {}),
    ...(criteria.cities && criteria.cities.length > 0 ? { cities: [...criteria.cities] } : {}),
    ...(criteria.districts && criteria.districts.length > 0
      ? { districts: [...criteria.districts] }
      : {}),
    ...(criteria.excludeCities && criteria.excludeCities.length > 0
      ? { excludeCities: [...criteria.excludeCities] }
      : {}),
    ...(criteria.excludeDistricts && criteria.excludeDistricts.length > 0
      ? { excludeDistricts: [...criteria.excludeDistricts] }
      : {}),
    ...(criteria.legalNatureKind ? { legalNatureKind: criteria.legalNatureKind } : {}),
    situations:
      criteria.situations && criteria.situations.length > 0 ? [...criteria.situations] : ["02"],
    ...(criteria.cnpjs && criteria.cnpjs.length > 0 ? { cnpjs: [...criteria.cnpjs] } : {}),
    ...(criteria.names && criteria.names.length > 0 ? { names: [...criteria.names] } : {}),
    ...(criteria.partnerName ? { partnerName: criteria.partnerName } : {}),
    ...(criteria.partnerQualification
      ? { partnerQualification: criteria.partnerQualification }
      : {}),
    ...(criteria.partnerCountMin !== undefined
      ? { partnerCountMin: criteria.partnerCountMin }
      : {}),
    ...(criteria.partnerCountMax !== undefined
      ? { partnerCountMax: criteria.partnerCountMax }
      : {}),
    ...(criteria.foreignPartner !== undefined ? { foreignPartner: criteria.foreignPartner } : {}),
    ...(criteria.branch ? { branch: criteria.branch } : {}),
    ...(criteria.branchCountMin !== undefined ? { branchCountMin: criteria.branchCountMin } : {}),
    ...(criteria.branchCountMax !== undefined ? { branchCountMax: criteria.branchCountMax } : {}),
    ...(criteria.openedFrom ? { openedFrom: criteria.openedFrom } : {}),
    ...(criteria.openedTo ? { openedTo: criteria.openedTo } : {}),
    ...(criteria.capitalMin !== undefined ? { capitalMin: criteria.capitalMin } : {}),
    ...(criteria.capitalMax !== undefined ? { capitalMax: criteria.capitalMax } : {}),
    ...(criteria.sizes && criteria.sizes.length > 0 ? { sizes: [...criteria.sizes] } : {}),
    ...(criteria.simples !== undefined ? { simples: criteria.simples } : {}),
    ...(criteria.mei !== undefined ? { mei: criteria.mei } : {}),
    ...(criteria.employeesMin !== undefined ? { employeesMin: criteria.employeesMin } : {}),
    ...(criteria.employeesMax !== undefined ? { employeesMax: criteria.employeesMax } : {}),
    ...(criteria.simplesAnnex && criteria.simplesAnnex.length > 0
      ? { simplesAnnex: [...criteria.simplesAnnex] }
      : {}),
    ...(criteria.hasDebt !== undefined ? { hasDebt: criteria.hasDebt } : {}),
    ...(criteria.debtKind ? { debtKind: criteria.debtKind } : {}),
    ...(criteria.debtMin !== undefined ? { debtMin: criteria.debtMin } : {}),
    ...(criteria.importer !== undefined ? { importer: criteria.importer } : {}),
    ...(criteria.exporter !== undefined ? { exporter: criteria.exporter } : {}),
    ...(criteria.tradeYear !== undefined ? { tradeYear: criteria.tradeYear } : {}),
    ...(criteria.hasWebsite !== undefined ? { hasWebsite: criteria.hasWebsite } : {}),
    ...(criteria.hasPhone !== undefined ? { hasPhone: criteria.hasPhone } : {}),
    ...(criteria.radiusFromCnpj ? { radiusFromCnpj: criteria.radiusFromCnpj } : {}),
    ...(criteria.radiusKm !== undefined ? { radiusKm: criteria.radiusKm } : {}),
  };
}

/**
 * Extracts only the addressable-market (TAM) subset of firmographics:
 * CNAE, cnaeScope, state, city/cities, excludeCities, and situations (default active `"02"`).
 * Deliberately excludes porte, capital, simples, mei, employees, and workspace exclusions.
 */
export function extractTamFilter(firmographics: IcpFirmographics): CompanyBaseFilter {
  return {
    ...(firmographics.cnaes && firmographics.cnaes.length > 0
      ? { cnaes: [...firmographics.cnaes] }
      : {}),
    ...(firmographics.cnaeScope ? { cnaeScope: firmographics.cnaeScope } : {}),
    ...(firmographics.state ? { state: firmographics.state } : {}),
    ...(firmographics.city ? { city: firmographics.city } : {}),
    ...(firmographics.cities && firmographics.cities.length > 0
      ? { cities: [...firmographics.cities] }
      : {}),
    ...(firmographics.excludeCities && firmographics.excludeCities.length > 0
      ? { excludeCities: [...firmographics.excludeCities] }
      : {}),
    situations:
      firmographics.situations && firmographics.situations.length > 0
        ? [...firmographics.situations]
        : ["02"],
  };
}

function normalizeKnownRoots(roots: readonly string[] | undefined): string[] {
  if (!roots || roots.length === 0) return [];
  return [
    ...new Set(roots.map((root) => root.replace(/\D/g, "").slice(0, 8)).filter(Boolean)),
  ].sort();
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

function sha256Hex(payload: string): string {
  return createHash("sha256").update(payload).digest("hex");
}

/** Computes a deterministic SHA-256 cache key for a workspace's compiled TAM/ICP queries and exclusions. */
export function computeIcpCriteriaHash(input: {
  spaceId: string;
  country: string;
  tamQuery: CnpjBaseQuery;
  icpQuery: CnpjBaseQuery | null;
  knownRoots: readonly string[];
  icpId?: string | null;
  icpVersion?: number | null;
}): string {
  const sortedRoots = normalizeKnownRoots(input.knownRoots);
  const knownRootsHash = sha256Hex(sortedRoots.join(","));
  return sha256Hex(
    canonicalJson({
      spaceId: input.spaceId,
      icpId: input.icpId ?? null,
      icpVersion: input.icpVersion ?? null,
      country: input.country,
      tamQuery: input.tamQuery,
      icpQuery: input.icpQuery,
      knownRootsHash,
    }),
  );
}

/**
 * Compiles stored or draft firmographics into TAM and ICP `CnpjBaseQuery` instances via `companyBaseQueryOf`.
 * Incomplete drafts still compile a usable `tamQuery` while leaving `icpQuery` null with a clear `icpError`.
 */
export function compileIcpCriteria(
  firmographics: unknown,
  options: CompileIcpOptions,
): CompiledIcpCriteria {
  const base = IcpFirmographicsSchema.safeParse(firmographics);
  if (!base.success) {
    const reason = base.error.issues[0]?.message ?? "Firmographics inválidos.";
    throw new IcpValidationError(reason);
  }

  const limit = options.limit ?? ICP_PREVIEW_SAMPLE_LIMIT;
  const knownRoots = normalizeKnownRoots(options.knownRoots);
  const tamFilter = extractTamFilter(base.data);
  const tamQuery = companyBaseQueryOf(tamFilter, { knownRoots: [], limit });

  const converted = safeToDiscoveryCriteria(base.data);
  let icpFilter: CompanyBaseFilter | null = null;
  let icpQuery: CnpjBaseQuery | null = null;
  let icpError: string | null = null;

  if (converted.success) {
    icpFilter = discoveryCriteriaToCompanyBaseFilter(converted.data);
    icpQuery = companyBaseQueryOf(icpFilter, { knownRoots, limit });
  } else {
    icpError =
      converted.error.issues[0]?.message ??
      "Firmographics incompletos ou inválidos para calcular o ICP.";
  }

  const criteriaHash = computeIcpCriteriaHash({
    spaceId: options.spaceId,
    country: base.data.country,
    tamQuery,
    icpQuery,
    knownRoots,
    icpId: options.icpId,
    icpVersion: options.icpVersion,
  });

  return {
    firmographics: base.data,
    tamFilter,
    tamQuery,
    icpFilter,
    icpQuery,
    icpError,
    knownRoots,
    criteriaHash,
  };
}

/** Whether a TAM query can use the pre-aggregated `cnpj_map_counts` / `cnpj_map_cnae_counts` tables. */
export function canUseTamMapAggregate(tamQuery: CnpjBaseQuery): boolean {
  return Boolean(mapCountColumn(tamQuery) || mapCnaeCountColumn(tamQuery));
}

/**
 * Counts TAM companies, preferring the pre-aggregated `cnpj_map_counts` / `cnpj_map_cnae_counts`
 * tables (via `mapCountByState`) for UF and UF+CNAE filters, falling back to `countDescoberta`.
 */
export async function countTamCompanies(
  prisma: Pick<PrismaClient, "$queryRaw">,
  tamQuery: CnpjBaseQuery,
  options?: {
    timeoutMs?: number;
    mapCountByState?: typeof mapCountByState;
    countDescoberta?: typeof countDescoberta;
  },
): Promise<TamCountResult> {
  const timeoutMs = options?.timeoutMs ?? ICP_PREVIEW_COUNT_TIMEOUT_MS;
  const mapCountFn = options?.mapCountByState ?? mapCountByState;
  const countFn = options?.countDescoberta ?? countDescoberta;

  if (canUseTamMapAggregate(tamQuery)) {
    try {
      const rows = await mapCountFn(prisma, tamQuery, timeoutMs);
      const total = rows.reduce((sum, row) => sum + Number(row.count), 0);
      const exact = Boolean(
        mapCountColumn(tamQuery) || !tamQuery.anyCnae || tamQuery.cnaes.length <= 1,
      );
      return { total, exact, fromMapAggregate: true };
    } catch {
      // Fall back to capped count / EXPLAIN estimate when map aggregate is unavailable or times out.
    }
  }

  const result = await countFn(prisma, tamQuery, timeoutMs);
  return { ...result, fromMapAggregate: false };
}

/** Converts a `DescobertaCompany` into the compact sample DTO returned by `icp.preview` (no unmasked contacts). */
export function toPreviewSampleCompany(company: DescobertaCompany): IcpPreviewSampleCompany {
  return {
    cnpj: company.cnpj,
    root: company.root,
    name: company.tradeName?.trim() || company.legalName?.trim() || company.cnpj,
    state: company.state,
    city: company.city,
    cnae: company.cnae,
    size: company.size,
  };
}

function fromCacheHit(hit: IcpCountCacheEntry): PreviewIcpOutput {
  return {
    tam: hit.tam,
    icp: hit.icp,
    excluded: hit.excluded,
    sample: hit.sample,
    exact: hit.exact,
    cached: true,
    computedAt: hit.computedAt,
  };
}

/**
 * Compiles firmographics, checks the 15-minute `IcpCountCache`, and on miss runs TAM count,
 * ICP count (subtracting workspace `knownCnpjRoots`), and up to 20 sample companies.
 */
export async function previewIcpCounts(
  prisma: PrismaClient,
  input: PreviewIcpCountsInput,
  deps?: PreviewIcpCountsDeps,
): Promise<PreviewIcpOutput> {
  const now = deps?.now?.() ?? new Date();
  const timeoutMs = deps?.timeoutMs ?? ICP_PREVIEW_COUNT_TIMEOUT_MS;
  const knownRootsFn = deps?.knownCnpjRoots ?? knownCnpjRoots;
  const countFn = deps?.countDescoberta ?? countDescoberta;
  const searchFn = deps?.searchDescoberta ?? searchDescoberta;
  const mapCountFn = deps?.mapCountByState ?? mapCountByState;
  const getCacheFn = deps?.getIcpCountCache ?? getIcpCountCache;
  const upsertCacheFn = deps?.upsertIcpCountCache ?? upsertIcpCountCache;

  const knownRoots = await knownRootsFn(prisma, input.spaceId);
  const compiled = compileIcpCriteria(input.firmographics, {
    spaceId: input.spaceId,
    knownRoots,
    icpId: input.icpId,
    icpVersion: input.icpVersion,
    limit: ICP_PREVIEW_SAMPLE_LIMIT,
  });

  if (!compiled.icpQuery) {
    throw new IcpValidationError(
      compiled.icpError ?? "Firmographics incompletos ou inválidos para calcular o ICP.",
    );
  }

  const hasCacheModel = Boolean(deps?.getIcpCountCache || prisma.icpCountCache?.findFirst);
  if (hasCacheModel) {
    const cached = await getCacheFn(prisma, input.spaceId, compiled.criteriaHash, now);
    if (cached) return fromCacheHit(cached);
  }

  const [tamCount, icpCount, searchResult] = await Promise.all([
    countTamCompanies(prisma, compiled.tamQuery, {
      timeoutMs,
      mapCountByState: mapCountFn,
      countDescoberta: countFn,
    }),
    countFn(prisma, compiled.icpQuery, timeoutMs),
    searchFn(prisma, { ...compiled.icpQuery, limit: ICP_PREVIEW_SAMPLE_LIMIT }),
  ]);

  const tam = tamCount.total;
  const icp = icpCount.total;
  const excluded = Math.max(tam - icp, 0);
  const exact = Boolean(tamCount.exact && icpCount.exact);
  const sample = searchResult.items.slice(0, ICP_PREVIEW_SAMPLE_LIMIT).map(toPreviewSampleCompany);

  let computedAt = now.toISOString();
  const canUpsertCache = Boolean(deps?.upsertIcpCountCache || prisma.icpCountCache?.upsert);
  if (canUpsertCache) {
    const saved = await upsertCacheFn(
      prisma,
      input.spaceId,
      {
        criteriaHash: compiled.criteriaHash,
        icpId: input.icpId ?? null,
        icpVersion: input.icpVersion ?? null,
        tam,
        icp,
        excluded,
        exact,
        sample,
      },
      { now, ...(deps?.ttlMs !== undefined ? { ttlMs: deps.ttlMs } : {}) },
    );
    computedAt = saved.computedAt;
  }

  return {
    tam,
    icp,
    excluded,
    sample,
    exact,
    tamExact: tamCount.exact,
    ...(tamCount.atLeast ? { tamAtLeast: true } : {}),
    icpExact: icpCount.exact,
    ...(icpCount.atLeast ? { icpAtLeast: true } : {}),
    cached: false,
    computedAt,
  };
}
