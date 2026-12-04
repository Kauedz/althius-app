// W3a: connector store persistence (OpenBot connector store: several WhatsApp numbers, LinkedIn, e-mail).
// Copiado do OpenBot: src/backend/messaging/whatsapp/whatsapp-senders.ts (WhatsAppPairingRequests: 1 h, 3 pedidos)
// -> packages/db/src/connector-store.ts (os pedidos ficam na tabela connector_pairing_requests)
import { randomInt } from "node:crypto";
import type {
  ConnectorLink,
  ConnectorMode,
  ConnectorProvider,
  ConnectorTransport,
} from "@althius/contracts";
import type { PrismaClient } from "./client.js";

type ConnectorDb = Pick<
  PrismaClient,
  "connectorLink" | "connectorAllowedSender" | "connectorPairingRequest"
>;

const PAIRING_REQUEST_TTL_MS = 60 * 60 * 1000;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_PENDING_REQUESTS = 3;

function newCode(): string {
  return Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
}

type LinkRow = {
  id: string;
  provider: string;
  mode: string;
  transport: string;
  status: string;
  enabled: boolean;
  loginId: string | null;
  address: string | null;
  displayName: string | null;
  statusReactions: boolean;
  workingMessage: boolean;
  connectedAt: Date | null;
  allowedSenders: Array<{ senderId: string; kind: string; name: string; readOnly: boolean }>;
  pairingRequests: Array<{ code: string; senderId: string; name: string; expiresAt: Date }>;
};

function toLink(row: LinkRow, now: Date): ConnectorLink {
  return {
    id: row.id,
    provider: row.provider as ConnectorProvider,
    mode: row.mode as ConnectorMode,
    transport: row.transport as ConnectorTransport,
    status: row.status as ConnectorLink["status"],
    enabled: row.enabled,
    address: row.address,
    displayName: row.displayName,
    statusReactions: row.statusReactions,
    workingMessage: row.workingMessage,
    connectedAt: row.connectedAt ? row.connectedAt.toISOString() : null,
    allowedSenders: row.allowedSenders.map((sender) => ({
      id: sender.senderId,
      kind: sender.kind as "contact" | "group",
      name: sender.name,
      readOnly: sender.readOnly,
    })),
    pendingRequests: row.pairingRequests
      .filter((request) => request.expiresAt.getTime() > now.getTime())
      .map((request) => ({
        code: request.code,
        senderId: request.senderId,
        name: request.name,
        expiresAt: request.expiresAt.toISOString(),
      })),
  };
}

const withChildren = {
  allowedSenders: { orderBy: { createdAt: "asc" as const } },
  pairingRequests: { orderBy: { createdAt: "asc" as const } },
};

/** The person's links in the space, oldest first, each with who may write and the pending requests. */
export async function listConnectorLinks(
  prisma: ConnectorDb,
  spaceId: string,
  userId: string,
  now: Date = new Date(),
): Promise<ConnectorLink[]> {
  const rows = await prisma.connectorLink.findMany({
    where: { spaceId, userId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: withChildren,
  });
  return rows.map((row) => toLink(row as LinkRow, now));
}

/** A link of the person, or null when it is not theirs. */
export async function connectorLinkOf(
  prisma: ConnectorDb,
  spaceId: string,
  userId: string,
  linkId: string,
) {
  return prisma.connectorLink.findFirst({ where: { id: linkId, spaceId, userId } });
}

export async function createConnectorLink(
  prisma: ConnectorDb,
  input: {
    spaceId: string;
    userId: string;
    provider: ConnectorProvider;
    mode: ConnectorMode;
    transport: ConnectorTransport;
    status?: ConnectorLink["status"];
    riskAcceptedAt?: Date | null;
  },
) {
  return prisma.connectorLink.create({
    data: {
      spaceId: input.spaceId,
      userId: input.userId,
      provider: input.provider,
      mode: input.mode,
      transport: input.transport,
      status: input.status ?? "pending",
      riskAcceptedAt: input.riskAcceptedAt ?? null,
    },
  });
}

export async function updateConnectorLink(
  prisma: ConnectorDb,
  spaceId: string,
  linkId: string,
  data: {
    status?: ConnectorLink["status"];
    transport?: ConnectorTransport;
    mode?: ConnectorMode;
    enabled?: boolean;
    loginId?: string | null;
    address?: string | null;
    displayName?: string | null;
    statusReactions?: boolean;
    workingMessage?: boolean;
    connectedAt?: Date | null;
    lastError?: string | null;
  },
) {
  await prisma.connectorLink.updateMany({ where: { id: linkId, spaceId }, data });
}

export async function deleteConnectorLink(prisma: ConnectorDb, spaceId: string, linkId: string) {
  await prisma.connectorLink.deleteMany({ where: { id: linkId, spaceId } });
}

/** "Quem pode escrever": add or update a contact or group of a number. */
export async function upsertConnectorSender(
  prisma: ConnectorDb,
  input: {
    spaceId: string;
    linkId: string;
    senderId: string;
    kind: "contact" | "group";
    name: string;
    readOnly?: boolean;
  },
) {
  await prisma.connectorAllowedSender.upsert({
    where: { linkId_senderId: { linkId: input.linkId, senderId: input.senderId } },
    create: {
      spaceId: input.spaceId,
      linkId: input.linkId,
      senderId: input.senderId,
      kind: input.kind,
      name: input.name,
      readOnly: input.readOnly ?? false,
    },
    update: {
      kind: input.kind,
      name: input.name,
      ...(input.readOnly !== undefined ? { readOnly: input.readOnly } : {}),
    },
  });
}

export async function removeConnectorSender(
  prisma: ConnectorDb,
  spaceId: string,
  linkId: string,
  senderId: string,
) {
  await prisma.connectorAllowedSender.deleteMany({ where: { spaceId, linkId, senderId } });
}

/**
 * A person wrote to a bot-only number and is not allowed yet: keep a request with a 6-character code for an hour.
 * The same person asking again gets the same code. Past 3 live requests, nothing new is kept.
 */
export async function recordConnectorPairingRequest(
  prisma: ConnectorDb,
  input: { spaceId: string; linkId: string; senderId: string; name: string },
  now: Date = new Date(),
): Promise<{ code: string; created: boolean } | null> {
  await prisma.connectorPairingRequest.deleteMany({
    where: { linkId: input.linkId, expiresAt: { lte: now } },
  });
  const live = await prisma.connectorPairingRequest.findMany({
    where: { linkId: input.linkId },
    orderBy: { createdAt: "asc" },
  });
  const existing = live.find((request) => request.senderId === input.senderId);
  if (existing) return { code: existing.code, created: false };
  if (live.length >= MAX_PENDING_REQUESTS) return null;
  let code = newCode();
  while (live.some((request) => request.code === code)) code = newCode();
  await prisma.connectorPairingRequest.create({
    data: {
      spaceId: input.spaceId,
      linkId: input.linkId,
      code,
      senderId: input.senderId,
      name: input.name.slice(0, 256) || input.senderId,
      expiresAt: new Date(now.getTime() + PAIRING_REQUEST_TTL_MS),
    },
  });
  return { code, created: true };
}

/** Approve or deny a request. Approving lets the person write: they join "Quem pode escrever". */
export async function answerConnectorPairingRequest(
  prisma: ConnectorDb,
  input: { spaceId: string; linkId: string; code: string; approve: boolean },
  now: Date = new Date(),
): Promise<"approved" | "denied" | "missing"> {
  const request = await prisma.connectorPairingRequest.findFirst({
    where: {
      spaceId: input.spaceId,
      linkId: input.linkId,
      code: input.code.trim().toUpperCase(),
      expiresAt: { gt: now },
    },
  });
  if (!request) return "missing";
  await prisma.connectorPairingRequest.deleteMany({ where: { id: request.id } });
  if (!input.approve) return "denied";
  await upsertConnectorSender(prisma, {
    spaceId: input.spaceId,
    linkId: input.linkId,
    senderId: request.senderId,
    kind: "contact",
    name: request.name,
  });
  return "approved";
}
