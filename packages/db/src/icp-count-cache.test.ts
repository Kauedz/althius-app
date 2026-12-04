import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  getIcpCountCache,
  ICP_COUNT_CACHE_TTL_MS,
  upsertIcpCountCache,
} from "./icp-count-cache.js";

type StoredRow = {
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

function createFakeCacheDb() {
  let seq = 1;
  const rows: StoredRow[] = [];

  const db = {
    icpCountCache: {
      findFirst: async ({
        where,
      }: {
        where: { spaceId: string; criteriaHash: string; expiresAt: { gt: Date } };
      }) => {
        return (
          rows.find(
            (row) =>
              row.spaceId === where.spaceId &&
              row.criteriaHash === where.criteriaHash &&
              row.expiresAt.getTime() > where.expiresAt.gt.getTime(),
          ) ?? null
        );
      },
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { spaceId_criteriaHash: { spaceId: string; criteriaHash: string } };
        create: Omit<StoredRow, "id">;
        update: Partial<StoredRow>;
      }) => {
        const existing = rows.find(
          (row) =>
            row.spaceId === where.spaceId_criteriaHash.spaceId &&
            row.criteriaHash === where.spaceId_criteriaHash.criteriaHash,
        );
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const inserted: StoredRow = {
          id: `cache-${seq++}`,
          ...create,
        };
        rows.push(inserted);
        return inserted;
      },
    },
  };

  return { db: db as never, rows };
}

describe("IcpCountCache data access & RLS migration", () => {
  it("hits before 15-minute TTL expiry, misses after expiry, and refreshes on upsert", async () => {
    const { db, rows } = createFakeCacheDb();
    const t0 = new Date("2026-12-03T12:00:00.000Z");

    const saved = await upsertIcpCountCache(
      db,
      "space-a",
      {
        criteriaHash: "hash-1",
        icpId: "icp-1",
        icpVersion: 1,
        tam: 1000,
        icp: 250,
        excluded: 750,
        exact: true,
        sample: [
          {
            cnpj: "12345678000190",
            root: "12345678",
            name: "Acme",
            state: "SP",
            city: "São Paulo",
          },
        ],
      },
      { now: t0 },
    );

    expect(saved.computedAt).toBe(t0.toISOString());
    expect(new Date(saved.expiresAt).getTime() - t0.getTime()).toBe(ICP_COUNT_CACHE_TTL_MS);

    // Hit 14 minutes later.
    const t1 = new Date(t0.getTime() + 14 * 60 * 1000);
    const hit = await getIcpCountCache(db, "space-a", "hash-1", t1);
    expect(hit).not.toBeNull();
    expect(hit?.tam).toBe(1000);
    expect(hit?.icp).toBe(250);
    expect(hit?.sample).toHaveLength(1);

    // Miss at/after 15-minute TTL.
    const t2 = new Date(t0.getTime() + ICP_COUNT_CACHE_TTL_MS);
    expect(await getIcpCountCache(db, "space-a", "hash-1", t2)).toBeNull();

    // Upsert refreshes existing row in place rather than duplicating.
    const refreshed = await upsertIcpCountCache(
      db,
      "space-a",
      {
        criteriaHash: "hash-1",
        icpId: "icp-1",
        icpVersion: 1,
        tam: 1050,
        icp: 260,
        excluded: 790,
        exact: true,
        sample: [],
      },
      { now: t2 },
    );
    expect(rows).toHaveLength(1);
    expect(refreshed.tam).toBe(1050);
    expect(
      await getIcpCountCache(db, "space-a", "hash-1", new Date(t2.getTime() + 1000)),
    ).not.toBeNull();
  });

  it("isolates cached counts strictly between spaces", async () => {
    const { db } = createFakeCacheDb();
    const now = new Date("2026-12-03T12:00:00.000Z");

    await upsertIcpCountCache(
      db,
      "space-a",
      {
        criteriaHash: "same-hash",
        tam: 500,
        icp: 100,
        excluded: 400,
        exact: true,
        sample: [],
      },
      { now },
    );

    expect(await getIcpCountCache(db, "space-a", "same-hash", now)).not.toBeNull();
    expect(await getIcpCountCache(db, "space-b", "same-hash", now)).toBeNull();
  });

  it("migration enables RLS tenant + system policies and spaceId FK on icp_count_cache", () => {
    const sql = readFileSync(
      resolve(__dirname, "../prisma/migrations/20270118000000_icp_count_cache/migration.sql"),
      "utf8",
    );
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "icp_count_cache"');
    expect(sql).toContain('ADD CONSTRAINT "icp_count_cache_spaceId_fkey"');
    expect(sql).toContain('ALTER TABLE "icp_count_cache" ENABLE ROW LEVEL SECURITY;');
    expect(sql).toContain('CREATE POLICY "icp_count_cache_tenant" ON "icp_count_cache"');
    expect(sql).toContain('CREATE POLICY "icp_count_cache_system" ON "icp_count_cache"');
  });
});
