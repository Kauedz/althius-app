import { randomUUID } from "node:crypto";
import type { SenderAccount, SenderPurpose, SequenceChannel } from "@althius/contracts";
import type { PrismaClient } from "./client.js";

type SenderDb = Pick<PrismaClient, "senderAccount" | "targetSequence">;

/**
 * A `signal_probe` account (the hidden-customer WhatsApp) only sends the tests a person approved; nothing here that
 * sends, lists or removes sequence senders ever sees it.
 */
const SEQUENCE: SenderPurpose = "sequence";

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
      where: { spaceId, userId, channel, purpose: SEQUENCE, unipileAccountId: { not: null } },
      select: { id: true, unipileAccountId: true },
    });
    if (existing) {
      await prisma.senderAccount.update({ where: { id: existing.id }, data: { attemptId } });
      return { attemptId, reconnectAccountId: existing.unipileAccountId };
    }
  }
  await prisma.senderAccount.deleteMany({
    where: { spaceId, userId, channel, purpose: SEQUENCE, unipileAccountId: null },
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
    where: {
      spaceId: row.spaceId,
      userId: row.userId,
      channel: row.channel,
      purpose: SEQUENCE,
      id: { not: row.id },
    },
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
    where: {
      spaceId,
      userId,
      channel,
      purpose: SEQUENCE,
      status: "connected",
      unipileAccountId: { not: null },
    },
    select: { unipileAccountId: true },
  });
  return row?.unipileAccountId ?? null;
}

/**
 * Records a login of a Matrix bridge as the person's account for the channel, replacing the ones they had, with the
 * moment they accepted the risk. It is connected at once: the bridge only finishes a login when it works.
 */
export async function saveMatrixAccount(
  prisma: Pick<PrismaClient, "senderAccount">,
  spaceId: string,
  userId: string,
  channel: SequenceChannel,
  matrixLoginId: string,
  now: Date = new Date(),
  purpose: SenderPurpose = SEQUENCE,
): Promise<void> {
  await prisma.senderAccount.deleteMany({ where: { spaceId, userId, channel, purpose } });
  await prisma.senderAccount.create({
    data: {
      spaceId,
      userId,
      channel,
      purpose,
      status: "connected",
      attemptId: randomUUID(),
      matrixLoginId,
      riskAcceptedAt: now,
      connectedAt: now,
    },
  });
}

/** The bridge login to send from: the person's connected one for the channel, or null. */
export async function matrixLoginFor(
  prisma: Pick<PrismaClient, "senderAccount">,
  spaceId: string,
  userId: string,
  channel: SequenceChannel,
  purpose: SenderPurpose = SEQUENCE,
): Promise<string | null> {
  const row = await prisma.senderAccount.findFirst({
    where: { spaceId, userId, channel, purpose, status: "connected", matrixLoginId: { not: null } },
    select: { matrixLoginId: true },
  });
  return row?.matrixLoginId ?? null;
}

/** The bridge logins the person has for the channel, to log them out of the bridge before the rows go. */
export async function senderMatrixLogins(
  prisma: Pick<PrismaClient, "senderAccount">,
  spaceId: string,
  userId: string,
  channel: SequenceChannel,
  purpose: SenderPurpose = SEQUENCE,
): Promise<string[]> {
  const rows = await prisma.senderAccount.findMany({
    where: { spaceId, userId, channel, purpose },
    select: { matrixLoginId: true },
  });
  return rows.flatMap((row) => (row.matrixLoginId ? [row.matrixLoginId] : []));
}

/**
 * The e-mail account the person has when their Gmail is connected through Composio, which is no sender account row
 * of its own: the connection is the account. Null when they have no such connection.
 */
export async function connectedMailbox(
  prisma: Pick<PrismaClient, "connection">,
  spaceId: string,
  userId: string,
): Promise<SenderAccount | null> {
  const row = await prisma.connection.findFirst({
    where: { spaceId, userId, connectorId: "composio", provider: "gmail", status: "connected" },
    select: { createdAt: true },
  });
  return row
    ? { channel: "email", status: "connected", connectedAt: row.createdAt.toISOString() }
    : null;
}

/** The newest account of each channel the person has, for the screen. */
export async function listSenderAccounts(
  prisma: Pick<PrismaClient, "senderAccount">,
  spaceId: string,
  userId: string,
): Promise<SenderAccount[]> {
  const rows = await prisma.senderAccount.findMany({
    where: { spaceId, userId, purpose: SEQUENCE },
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
    where: { spaceId, userId, channel, purpose: SEQUENCE },
    select: { unipileAccountId: true },
  });
  await prisma.senderAccount.deleteMany({ where: { spaceId, userId, channel, purpose: SEQUENCE } });
  await pauseSequencesNeeding(prisma, spaceId, userId, channel);
  return rows.flatMap((row) => (row.unipileAccountId ? [row.unipileAccountId] : []));
}

/**
 * The Unipile providers that make each channel, in the lowercase the v2 hosted link takes (a name it does not know
 * is refused with HTTP 400 before anything is stored). A listed account's provider is compared without its case.
 */
export const UNIPILE_PROVIDERS: Record<SequenceChannel, string[]> = {
  whatsapp: ["whatsapp"],
  linkedin: ["linkedin"],
  email: ["google", "outlook", "imap"],
};

/** An account as Unipile lists it. */
export interface ListedUnipileAccount {
  id: string;
  provider: string;
  state: "connected" | "attention" | "unknown";
  createdAt: string | null;
}

/** An account that appeared a little before its attempt was opened cannot be that attempt's. */
const CLOCK_SLACK_MS = 60_000;

/**
 * Finishes the attempts the webhook has not, for a deployment Unipile cannot call (local use). It claims an account
 * only when nothing is ambiguous: exactly one attempt waiting for the channel across the whole deployment, and
 * exactly one new account of that channel's providers that no row has. Run it with a client that sees every space.
 */
export async function reconcileSenderAccounts(
  prisma: Pick<PrismaClient, "senderAccount">,
  spaceId: string,
  userId: string,
  accounts: ListedUnipileAccount[],
  now: Date = new Date(),
): Promise<number> {
  const pending = await prisma.senderAccount.findMany({
    where: { unipileAccountId: null, purpose: SEQUENCE },
  });
  const mine = pending.filter((row) => row.spaceId === spaceId && row.userId === userId);
  if (mine.length === 0) return 0;
  const used = new Set(
    (
      await prisma.senderAccount.findMany({
        where: { unipileAccountId: { not: null } },
        select: { unipileAccountId: true },
      })
    ).map((row) => row.unipileAccountId),
  );
  let claimed = 0;
  for (const attempt of mine) {
    const channel = attempt.channel as SequenceChannel;
    if (pending.filter((row) => row.channel === channel).length !== 1) continue;
    const candidates = accounts.filter(
      (account) =>
        UNIPILE_PROVIDERS[channel]?.includes(account.provider.toLowerCase()) &&
        !used.has(account.id) &&
        (account.createdAt === null ||
          Date.parse(account.createdAt) >= attempt.createdAt.getTime() - CLOCK_SLACK_MS),
    );
    const [only] = candidates;
    if (candidates.length !== 1 || !only) continue;
    used.add(only.id);
    const done = await completeSenderAttempt(
      prisma,
      {
        attemptId: attempt.attemptId,
        unipileAccountId: only.id,
        ready: only.state === "connected",
      },
      now,
    );
    if (done === "completed") claimed += 1;
  }
  return claimed;
}

/** The Unipile ids behind the person's rows for the channel: what to delete at Unipile before the rows go. */
export async function senderUnipileIds(
  prisma: Pick<PrismaClient, "senderAccount">,
  spaceId: string,
  userId: string,
  channel: SequenceChannel,
): Promise<string[]> {
  const rows = await prisma.senderAccount.findMany({
    where: { spaceId, userId, channel, purpose: SEQUENCE },
    select: { unipileAccountId: true },
  });
  return rows.flatMap((row) => (row.unipileAccountId ? [row.unipileAccountId] : []));
}

/** The person's hidden-customer WhatsApp, for the signals screen: connected or not, and since when. */
export async function probeAccountOf(
  prisma: Pick<PrismaClient, "senderAccount">,
  spaceId: string,
  userId: string,
): Promise<{ connectedAt: string } | null> {
  const row = await prisma.senderAccount.findFirst({
    where: {
      spaceId,
      userId,
      channel: "whatsapp",
      purpose: "signal_probe",
      status: "connected",
      matrixLoginId: { not: null },
    },
    orderBy: { updatedAt: "desc" },
    select: { connectedAt: true, createdAt: true },
  });
  return row ? { connectedAt: (row.connectedAt ?? row.createdAt).toISOString() } : null;
}

/** Whether anyone in the workspace has connected a hidden-customer WhatsApp. */
export async function spaceHasProbeAccount(
  prisma: Pick<PrismaClient, "senderAccount">,
  spaceId: string,
): Promise<boolean> {
  const row = await prisma.senderAccount.findFirst({
    where: { spaceId, channel: "whatsapp", purpose: "signal_probe", status: "connected" },
    select: { id: true },
  });
  return Boolean(row);
}

/** Whose hidden-customer WhatsApp a bot's draft is checked through: someone in the workspace who connected one. */
export async function probeAccountUser(
  prisma: Pick<PrismaClient, "senderAccount">,
  spaceId: string,
): Promise<string | null> {
  const row = await prisma.senderAccount.findFirst({
    where: { spaceId, channel: "whatsapp", purpose: "signal_probe", status: "connected" },
    orderBy: { updatedAt: "desc" },
    select: { userId: true },
  });
  return row?.userId ?? null;
}

/** Drops the person's hidden-customer WhatsApp rows; sequences never depended on them, so nothing pauses. */
export async function removeProbeAccount(
  prisma: Pick<PrismaClient, "senderAccount">,
  spaceId: string,
  userId: string,
): Promise<void> {
  await prisma.senderAccount.deleteMany({
    where: { spaceId, userId, channel: "whatsapp", purpose: "signal_probe" },
  });
}
