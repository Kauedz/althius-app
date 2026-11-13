import type { PrismaClient } from "./client.js";

export type WaitlistRow = { email: string; attempts: number; lastAttemptAt: Date };

/** The e-mails that asked to come in without being approved, the newest first. Capped, so a flood never loads whole. */
export async function listWaitlist(
  prisma: Pick<PrismaClient, "waitlistEntry">,
  limit = 500,
): Promise<WaitlistRow[]> {
  return prisma.waitlistEntry.findMany({
    orderBy: { lastAttemptAt: "desc" },
    take: limit,
    select: { email: true, attempts: true, lastAttemptAt: true },
  });
}

/** Takes an e-mail off the waiting line, whether it was approved or turned away. */
export async function removeFromWaitlist(
  prisma: Pick<PrismaClient, "waitlistEntry">,
  email: string,
): Promise<void> {
  await prisma.waitlistEntry.deleteMany({ where: { email: email.trim().toLowerCase() } });
}
