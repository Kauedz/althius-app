import type { IcpPreviewSampleCompany } from "@althius/contracts";
import { IcpPreviewSampleListSchema } from "@althius/contracts";
import type { PrismaClient } from "./client.js";
import type { Prisma } from "./generated/prisma/client.js";

/** Default TTL for cached ICP/TAM count previews (15 minutes). */
export const ICP_COUNT_CACHE_TTL_MS = 15 * 60 * 1000;

type CacheDb = Pick<PrismaClient, "icpCountCache">;

type IcpCountCacheRow = {
  id: string;
  spaceId: string;
  criteriaHash: string;
  icpId: string | null;
  icpVersion: number | null;
  tam: number;
  icp: number;
  excluded: number;
  exact: boolean;
  sample: unknown;
  computedAt: Date;
  expiresAt: Date;
};

export interface IcpCountCacheEntry {
  criteriaHash: string;
  icpId: string | null;
  icpVersion: number | null;
  tam: number;
  icp: number;
  excluded: number;
  exact: boolean;
  sample: IcpPreviewSampleCompany[];
  computedAt: string;
  expiresAt: string;
}

export interface UpsertIcpCountCacheInput {
  criteriaHash: string;
  icpId?: string | null;
  icpVersion?: number | null;
  tam: number;
  icp: number;
  excluded: number;
  exact: boolean;
  sample: IcpPreviewSampleCompany[];
}

function toCacheEntry(row: IcpCountCacheRow): IcpCountCacheEntry {
  const parsedSample = IcpPreviewSampleListSchema.safeParse(row.sample);
  return {
    criteriaHash: row.criteriaHash,
    icpId: row.icpId,
    icpVersion: row.icpVersion,
    tam: row.tam,
    icp: row.icp,
    excluded: row.excluded,
    exact: row.exact,
    sample: parsedSample.success ? parsedSample.data : [],
    computedAt: row.computedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}

/**
 * Looks up a non-expired cached preview count strictly scoped to `spaceId` and `criteriaHash`.
 * Returns `null` on miss or expiry.
 */
export async function getIcpCountCache(
  prisma: CacheDb,
  spaceId: string,
  criteriaHash: string,
  now: Date = new Date(),
): Promise<IcpCountCacheEntry | null> {
  const row = (await prisma.icpCountCache.findFirst({
    where: {
      spaceId,
      criteriaHash,
      expiresAt: { gt: now },
    },
  })) as unknown as IcpCountCacheRow | null;
  return row ? toCacheEntry(row) : null;
}

/**
 * Stores or refreshes a cached ICP/TAM count preview for `(spaceId, criteriaHash)` with a 15-minute default TTL.
 */
export async function upsertIcpCountCache(
  prisma: CacheDb,
  spaceId: string,
  entry: UpsertIcpCountCacheInput,
  options?: { now?: Date; ttlMs?: number },
): Promise<IcpCountCacheEntry> {
  const computedAt = options?.now ?? new Date();
  const ttlMs = options?.ttlMs ?? ICP_COUNT_CACHE_TTL_MS;
  const expiresAt = new Date(computedAt.getTime() + ttlMs);
  const sample = IcpPreviewSampleListSchema.parse(entry.sample) as unknown as Prisma.InputJsonValue;

  const saved = (await prisma.icpCountCache.upsert({
    where: {
      spaceId_criteriaHash: {
        spaceId,
        criteriaHash: entry.criteriaHash,
      },
    },
    create: {
      spaceId,
      criteriaHash: entry.criteriaHash,
      icpId: entry.icpId ?? null,
      icpVersion: entry.icpVersion ?? null,
      tam: entry.tam,
      icp: entry.icp,
      excluded: entry.excluded,
      exact: entry.exact,
      sample,
      computedAt,
      expiresAt,
    },
    update: {
      icpId: entry.icpId ?? null,
      icpVersion: entry.icpVersion ?? null,
      tam: entry.tam,
      icp: entry.icp,
      excluded: entry.excluded,
      exact: entry.exact,
      sample,
      computedAt,
      expiresAt,
    },
  })) as unknown as IcpCountCacheRow;

  return toCacheEntry(saved);
}
