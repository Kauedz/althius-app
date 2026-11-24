import type { InteractionChannel } from "@althius/contracts";
import type { PrismaClient } from "./client.js";
import { rememberMatrixChat, samePhoneDigits } from "./matrix-chats.js";

type PortalDb = Pick<
  PrismaClient,
  | "matrixPortal"
  | "matrixPerson"
  | "matrixChat"
  | "spaceMember"
  | "targetContact"
  | "targetContactHandle"
  | "targetAccount"
>;

/** A one-to-one chat a bridge opened for an Althius user without Althius asking. */
export interface MatrixPortalInput {
  roomId: string;
  userId: string;
  channel: "whatsapp" | "linkedin";
  personMxid: string | null;
  phone: string | null;
}

/** Remembers who a contact is on a network, when an invitation went out to them and no chat exists yet. */
export async function rememberMatrixPerson(
  prisma: Pick<PrismaClient, "matrixPerson">,
  person: {
    spaceId: string;
    userId: string;
    channel: "whatsapp" | "linkedin";
    personMxid: string;
    accountId: string;
    contactId: string | null;
    address: string | null;
  },
): Promise<void> {
  const { spaceId, userId, personMxid, ...rest } = person;
  await prisma.matrixPerson.upsert({
    where: { userId_personMxid: { userId, personMxid } },
    create: { spaceId, userId, personMxid, ...rest },
    update: { spaceId, ...rest },
  });
}

/** Keeps a chat the bridge opened, so a later message in it can be tied to the contact once they are known. */
export async function saveMatrixPortal(
  prisma: Pick<PrismaClient, "matrixPortal">,
  portal: MatrixPortalInput,
): Promise<void> {
  const { roomId, ...rest } = portal;
  await prisma.matrixPortal.upsert({ where: { roomId }, create: portal, update: rest });
}

/** The last digits a phone keeps together however it is written, enough to narrow the search. */
const tailOf = (phone: string) => phone.replace(/\D/g, "").slice(-4);

/**
 * The one contact a phone belongs to in the person's spaces: among their own accounts first, since the chat is on
 * their own WhatsApp. Two contacts that both fit are no answer, so nothing is guessed.
 */
async function contactForPhone(prisma: PortalDb, userId: string, phone: string) {
  const tail = tailOf(phone);
  if (tail.length < 4) return null;
  const spaces = (
    await prisma.spaceMember.findMany({ where: { userId }, select: { spaceId: true } })
  ).map((member) => member.spaceId);
  if (spaces.length === 0) return null;
  const live = { spaceId: { in: spaces }, account: { archivedAt: null } };
  const [byColumn, byHandle] = await Promise.all([
    prisma.targetContact.findMany({
      where: { ...live, phone: { contains: tail } },
      select: { id: true, spaceId: true, accountId: true, phone: true },
      take: 50,
    }),
    prisma.targetContactHandle.findMany({
      where: {
        spaceId: { in: spaces },
        kind: "phone",
        value: { contains: tail },
        contact: { account: { archivedAt: null } },
      },
      select: {
        value: true,
        contact: { select: { id: true, spaceId: true, accountId: true } },
      },
      take: 50,
    }),
  ]);
  const found = new Map<
    string,
    { id: string; spaceId: string; accountId: string; address: string }
  >();
  for (const row of byColumn) {
    if (row.phone && samePhoneDigits(row.phone, phone))
      found.set(row.id, { ...row, address: row.phone });
  }
  for (const row of byHandle) {
    if (samePhoneDigits(row.value, phone))
      found.set(row.contact.id, { ...row.contact, address: row.value });
  }
  const matches = [...found.values()];
  if (matches.length <= 1) return matches[0] ?? null;
  const own = await prisma.targetAccount.findMany({
    where: { id: { in: matches.map((m) => m.accountId) }, assignedUserId: userId },
    select: { id: true },
  });
  const ownIds = new Set(own.map((account) => account.id));
  const mine = matches.filter((m) => ownIds.has(m.accountId));
  return mine.length === 1 ? (mine[0] ?? null) : null;
}

/**
 * Ties a chat the bridge opened to its contact, when the contact can be told: the same person in another chat of the
 * user, the person a LinkedIn invitation went to, or the contact whose phone it is. The chat then counts as one
 * Althius opened, so its messages go on the account's history. Returns whether it was tied.
 */
export async function adoptMatrixPortal(
  prisma: PortalDb,
  roomId: string,
): Promise<"adopted" | "unknown"> {
  const portal = await prisma.matrixPortal.findUnique({ where: { roomId } });
  if (!portal) return "unknown";
  const channel = portal.channel as InteractionChannel;
  let target: {
    spaceId: string;
    accountId: string;
    contactId: string | null;
    address: string | null;
  } | null = null;
  if (portal.personMxid) {
    target =
      (await prisma.matrixChat.findFirst({
        where: { userId: portal.userId, personMxid: portal.personMxid, probeId: null },
        orderBy: { createdAt: "desc" },
        select: { spaceId: true, accountId: true, contactId: true, address: true },
      })) ??
      (await prisma.matrixPerson.findUnique({
        where: { userId_personMxid: { userId: portal.userId, personMxid: portal.personMxid } },
        select: { spaceId: true, accountId: true, contactId: true, address: true },
      }));
  }
  if (!target && portal.phone) {
    const contact = await contactForPhone(prisma, portal.userId, portal.phone);
    if (contact) {
      target = {
        spaceId: contact.spaceId,
        accountId: contact.accountId,
        contactId: contact.id,
        address: contact.address,
      };
    }
  }
  if (!target) return "unknown";
  await rememberMatrixChat(prisma, {
    ...target,
    userId: portal.userId,
    roomId,
    channel,
    ...(portal.personMxid ? { personMxid: portal.personMxid } : {}),
  });
  await prisma.matrixPortal.delete({ where: { roomId } }).catch(() => undefined);
  return "adopted";
}
