import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "./client.js";

const STALE_MS = 7 * 24 * 60 * 60 * 1000;

export type ReceitaPoolCacheKeyInput = {
  cnaes: string[];
  state?: string;
  country?: string;
  mei?: boolean;
  openedFrom?: string;
  openedTo?: string;
  branch?: string;
  limit: number;
};

export function receitaPoolCacheKey(input: ReceitaPoolCacheKeyInput): string {
  const normalized = {
    cnaes: [...input.cnaes]
      .map((code) => code.replace(/\D/g, ""))
      .filter(Boolean)
      .sort(),
    state: input.state ?? "",
    country: input.country ?? "BR",
    mei: input.mei ?? null,
    openedFrom: input.openedFrom ?? "",
    openedTo: input.openedTo ?? "",
    branch: input.branch ?? "",
    limit: input.limit,
  };
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

type Db = Pick<PrismaClient, "receitaPoolCache">;

export async function loadReceitaPoolCache<T>(
  db: Db,
  key: string,
  now = new Date(),
): Promise<T[] | null> {
  const row = await db.receitaPoolCache.findUnique({ where: { cacheKey: key } });
  if (!row || row.expiresAt.getTime() <= now.getTime()) return null;
  return Array.isArray(row.itemsJson) ? (row.itemsJson as T[]) : null;
}

export async function saveReceitaPoolCache<T>(
  db: Db,
  input: { key: string; items: T[]; segment?: string; state?: string; now?: Date },
): Promise<void> {
  const now = input.now ?? new Date();
  const expiresAt = new Date(now.getTime() + STALE_MS);
  await db.receitaPoolCache.upsert({
    where: { cacheKey: input.key },
    create: {
      id: randomUUID(),
      cacheKey: input.key,
      segment: input.segment ?? null,
      state: input.state ?? null,
      itemCount: input.items.length,
      itemsJson: input.items as never,
      createdAt: now,
      expiresAt,
    },
    update: {
      segment: input.segment ?? null,
      state: input.state ?? null,
      itemCount: input.items.length,
      itemsJson: input.items as never,
      createdAt: now,
      expiresAt,
    },
  });
}
