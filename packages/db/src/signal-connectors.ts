import type { SignalKeyConnector } from "@althius/contracts";
import type { PrismaClient } from "./client.js";

type ConnectorDb = Pick<PrismaClient, "signalConnector">;

/** The workspace's connectors with a saved key; the key itself stays encrypted and is never read here. */
export async function connectedSignalConnectors(
  prisma: ConnectorDb,
  spaceId: string,
): Promise<Set<SignalKeyConnector>> {
  const rows = await prisma.signalConnector.findMany({
    where: { spaceId },
    select: { connectorId: true },
  });
  return new Set(rows.map((row) => row.connectorId as SignalKeyConnector));
}

export async function signalConnectorCiphertext(
  prisma: ConnectorDb,
  spaceId: string,
  connectorId: SignalKeyConnector,
): Promise<string | null> {
  const row = await prisma.signalConnector.findUnique({
    where: { spaceId_connectorId: { spaceId, connectorId } },
    select: { ciphertext: true },
  });
  return row?.ciphertext ?? null;
}

export async function saveSignalConnector(
  prisma: ConnectorDb,
  input: { spaceId: string; connectorId: SignalKeyConnector; ciphertext: string; userId: string },
): Promise<void> {
  await prisma.signalConnector.upsert({
    where: { spaceId_connectorId: { spaceId: input.spaceId, connectorId: input.connectorId } },
    create: {
      spaceId: input.spaceId,
      connectorId: input.connectorId,
      ciphertext: input.ciphertext,
      createdByUserId: input.userId,
    },
    update: { ciphertext: input.ciphertext, createdByUserId: input.userId },
  });
}

export async function removeSignalConnector(
  prisma: ConnectorDb,
  spaceId: string,
  connectorId: SignalKeyConnector,
): Promise<void> {
  await prisma.signalConnector.deleteMany({ where: { spaceId, connectorId } });
}
