import { randomUUID } from "node:crypto";
import type { SenderAccount, SenderPurpose, SequenceChannel } from "@althius/contracts";
import type { PrismaClient } from "./client.js";
import { runAsSystem } from "./row-security.js";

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

/**
 * Marks a connected bridge account as needing attention when the bridge itself reports no active session,
 * without deleting the record so the UI prompts the user to reconnect.
 */
export async function markMatrixAccountAttention(
  prisma: Pick<PrismaClient, "senderAccount">,
  spaceId: string,
  userId: string,
  channel: SequenceChannel,
  purpose: SenderPurpose = SEQUENCE,
): Promise<void> {
  await prisma.senderAccount.updateMany({
    where: { spaceId, userId, channel, purpose, status: "connected" },
    data: { status: "attention" },
  });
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
 * The e-mail account the person has when their Gmail or Outlook is connected through Composio, which is no sender
 * account row of its own: the connection is the account. Null when they have no such connection.
 */
export async function connectedMailbox(
  prisma: Pick<PrismaClient, "connection">,
  spaceId: string,
  userId: string,
): Promise<SenderAccount | null> {
  const row = await prisma.connection.findFirst({
    where: {
      spaceId,
      userId,
      connectorId: "composio",
      provider: { in: ["gmail", "outlook"] },
      status: "connected",
    },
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

/** Removes the person's rows for the channel and pauses what depended on them. */
export async function removeSenderAccount(
  prisma: SenderDb,
  spaceId: string,
  userId: string,
  channel: SequenceChannel,
): Promise<void> {
  await prisma.senderAccount.deleteMany({ where: { spaceId, userId, channel, purpose: SEQUENCE } });
  await pauseSequencesNeeding(prisma, spaceId, userId, channel);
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

/**
 * The deployment's WhatsApp line: the newest bridge login an admin connected for it, whichever workspace they were in.
 * Null when there is none.
 */
export async function whatsappLineLogin(
  prisma: Pick<PrismaClient, "senderAccount">,
): Promise<{ loginId: string } | null> {
  const row = await runAsSystem("find the deployment's WhatsApp line", () =>
    prisma.senderAccount.findFirst({
      where: {
        channel: "whatsapp",
        purpose: "bot_line",
        status: "connected",
        matrixLoginId: { not: null },
      },
      orderBy: { updatedAt: "desc" },
      select: { matrixLoginId: true },
    }),
  );
  return row?.matrixLoginId ? { loginId: row.matrixLoginId } : null;
}

/** Drops every row of the deployment's WhatsApp line; nothing depended on it but the conversations with the bots. */
export async function removeWhatsappLine(
  prisma: Pick<PrismaClient, "senderAccount">,
): Promise<string[]> {
  return runAsSystem("remove the deployment's WhatsApp line", async () => {
    const rows = await prisma.senderAccount.findMany({
      where: { channel: "whatsapp", purpose: "bot_line" },
      select: { matrixLoginId: true },
    });
    await prisma.senderAccount.deleteMany({ where: { channel: "whatsapp", purpose: "bot_line" } });
    return rows.flatMap((row) => (row.matrixLoginId ? [row.matrixLoginId] : []));
  });
}

/** Whether a WhatsApp bridge login is someone's own WhatsApp here: their sequence sender or their hidden-customer test. */
export async function personalWhatsappLogin(
  prisma: Pick<PrismaClient, "senderAccount">,
  loginId: string,
): Promise<boolean> {
  const row = await runAsSystem("check whether a WhatsApp is someone's own", () =>
    prisma.senderAccount.findFirst({
      where: {
        channel: "whatsapp",
        purpose: { in: ["sequence", "signal_probe"] },
        matrixLoginId: loginId,
      },
      select: { id: true },
    }),
  );
  return Boolean(row);
}
