import { randomUUID } from "node:crypto";
import type { SenderAccount, SequenceChannel } from "@rakazo/contracts";
import type { PrismaClient } from "./client.js";

type SenderDb = Pick<PrismaClient, "senderAccount" | "targetSequence">;

/** What a person's active sequences cannot do without this channel's account: they wait. */
export function pauseSequencesNeeding(
  prisma: Pick<PrismaClient, "targetSequence">,
  spaceId: string,
  userId: string,
  channel: SequenceChannel,
) {
  return prisma.targetSequence.updateMany({
    where: {
      spaceId,
      approvedByUserId: userId,
      status: "active",
      steps: { some: { channel, status: "pending" } },
    },
    data: { status: "paused", pauseReason: "sender_lost" },
  });
}

/**
 * Opens an attempt: a pending row whose `attemptId` is the `state` of Unipile's hosted link, which comes back in the
 * webhook. An earlier attempt that never finished is dropped. With `reconnect` the account the person already has
 * gets a new state instead of a new row, and its Unipile id is handed back for the reconnection link.
 */
export async function startSenderAttempt(
  prisma: Pick<PrismaClient, "senderAccount">,
  spaceId: string,
  userId: string,
  channel: SequenceChannel,
  reconnect = false,
): Promise<{ attemptId: string; reconnectAccountId: string | null }> {
  const attemptId = randomUUID();
  if (reconnect) {
    const existing = await prisma.senderAccount.findFirst({
      where: { spaceId, userId, channel, unipileAccountId: { not: null } },
      select: { id: true, unipileAccountId: true },
    });
    if (existing) {
      await prisma.senderAccount.update({ where: { id: existing.id }, data: { attemptId } });
      return { attemptId, reconnectAccountId: existing.unipileAccountId };
    }
  }
  await prisma.senderAccount.deleteMany({
    where: { spaceId, userId, channel, unipileAccountId: null },
  });
  await prisma.senderAccount.create({
    data: { spaceId, userId, channel, status: "pending", attemptId },
  });
  return { attemptId, reconnectAccountId: null };
}

/**
 * Links the Unipile account to the attempt that opened it, replacing the person's earlier one for the channel. It
 * is connected at once unless it is not ready yet (WhatsApp waits for its first sync); a status event finishes it.
 */
export async function completeSenderAttempt(
  prisma: Pick<PrismaClient, "senderAccount">,
  input: { attemptId: string; unipileAccountId: string; ready?: boolean },
  now: Date = new Date(),
): Promise<"completed" | "ignored"> {
  const row = await prisma.senderAccount.findFirst({ where: { attemptId: input.attemptId } });
  if (!row) return "ignored";
  await prisma.senderAccount.deleteMany({
    where: { spaceId: row.spaceId, userId: row.userId, channel: row.channel, id: { not: row.id } },
  });
  await prisma.senderAccount.update({
    where: { id: row.id },
    data: {
      unipileAccountId: input.unipileAccountId,
      status: input.ready === false ? "pending" : "connected",
      connectedAt: now,
    },
  });
  return "completed";
}

/** A Unipile status event for an account we connected; one that dropped pauses what depended on it. */
export async function applySenderStatus(
  prisma: SenderDb,
  unipileAccountId: string,
  status: "connected" | "attention",
): Promise<{ changed: boolean; lost: boolean }> {
  const row = await prisma.senderAccount.findFirst({ where: { unipileAccountId } });
  if (!row) return { changed: false, lost: false };
  await prisma.senderAccount.update({ where: { id: row.id }, data: { status } });
  if (status === "attention") {
    await pauseSequencesNeeding(prisma, row.spaceId, row.userId, row.channel as SequenceChannel);
  }
  return { changed: true, lost: status === "attention" };
}

/** The Unipile account to send from: the person's connected one for the channel, or null. */
export async function senderAccountFor(
  prisma: Pick<PrismaClient, "senderAccount">,
  spaceId: string,
  userId: string,
  channel: SequenceChannel,
): Promise<string | null> {
  const row = await prisma.senderAccount.findFirst({
    where: { spaceId, userId, channel, status: "connected", unipileAccountId: { not: null } },
    select: { unipileAccountId: true },
  });
  return row?.unipileAccountId ?? null;
}

/** The newest account of each channel the person has, for the screen. */
export async function listSenderAccounts(
  prisma: Pick<PrismaClient, "senderAccount">,
  spaceId: string,
  userId: string,
): Promise<SenderAccount[]> {
  const rows = await prisma.senderAccount.findMany({
    where: { spaceId, userId },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
  });
  const seen = new Set<string>();
  const accounts: SenderAccount[] = [];
  for (const row of rows) {
    if (seen.has(row.channel)) continue;
    seen.add(row.channel);
    accounts.push({
      channel: row.channel as SequenceChannel,
      status: row.status as SenderAccount["status"],
      connectedAt: row.connectedAt ? row.connectedAt.toISOString() : null,
    });
  }
  return accounts;
}

/** Removes the person's rows for the channel and pauses what depended on them; returns the Unipile ids to delete. */
export async function removeSenderAccount(
  prisma: SenderDb,
  spaceId: string,
  userId: string,
  channel: SequenceChannel,
): Promise<string[]> {
  const rows = await prisma.senderAccount.findMany({
    where: { spaceId, userId, channel },
    select: { unipileAccountId: true },
  });
  await prisma.senderAccount.deleteMany({ where: { spaceId, userId, channel } });
  await pauseSequencesNeeding(prisma, spaceId, userId, channel);
  return rows.flatMap((row) => (row.unipileAccountId ? [row.unipileAccountId] : []));
}
