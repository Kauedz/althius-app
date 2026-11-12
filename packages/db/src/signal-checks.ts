import type { PrismaClient } from "./client.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The last paid check of this company for this source within the last `days` days, or null. A check that found nothing
 * counts: it answers the same for a while, and asking again is paying again.
 */
export async function recentSignalCheck(
  prisma: Pick<PrismaClient, "signalCheck">,
  input: { spaceId: string; cnpj: string; sourceId: string; days: number; now?: Date },
): Promise<{ checkedAt: Date; found: number } | null> {
  const since = new Date((input.now ?? new Date()).getTime() - input.days * DAY_MS);
  const row = await prisma.signalCheck.findFirst({
    where: {
      spaceId: input.spaceId,
      cnpj: input.cnpj,
      sourceId: input.sourceId,
      createdAt: { gte: since },
    },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, found: true },
  });
  return row ? { checkedAt: row.createdAt, found: row.found } : null;
}

/** Writes down that a company was checked for a source, and how many items the check found. */
export async function recordSignalCheck(
  prisma: Pick<PrismaClient, "signalCheck">,
  input: { spaceId: string; cnpj: string; sourceId: string; found: number },
): Promise<void> {
  await prisma.signalCheck.create({
    data: {
      spaceId: input.spaceId,
      cnpj: input.cnpj,
      sourceId: input.sourceId,
      found: Math.max(0, Math.floor(input.found)),
    },
  });
}
