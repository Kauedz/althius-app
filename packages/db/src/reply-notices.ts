import { interactionVisibleTo } from "./accounts-interactions.js";
import type { PrismaClient } from "./client.js";

type Person = { userId: string; spaceId: string };

/** Most notices the list returns, newest first. */
export const REPLY_NOTICE_LIST_LIMIT = 30;
/** Most unread notices the bell reads; it groups them by person, so this is many people. */
const REPLY_NOTICE_UNREAD_LIMIT = 200;
/** A push is for news: a notice older than this is listed but no longer pushed. */
const PUSH_WINDOW_MS = 10 * 60_000;

type NoticeDb = Pick<
  PrismaClient,
  "replyNotice" | "contactWatch" | "targetAccount" | "spaceMember"
>;

/**
 * Tells the people who follow a contact that it replied: the account's owner unless they muted the contact, and
 * anyone who chose to follow it. Only people still in the space hear of it. A reply through someone's own WhatsApp,
 * LinkedIn or mailbox is told only to that person and the account's assignee, the ones who may read it. Returns how
 * many were told.
 */
export async function createReplyNotices(
  prisma: NoticeDb,
  reply: {
    id: string;
    spaceId: string;
    accountId: string;
    contactId: string | null;
    viaUserId?: string | null;
  },
): Promise<number> {
  const account = await prisma.targetAccount.findFirst({
    where: { id: reply.accountId, spaceId: reply.spaceId },
    select: { assignedUserId: true, createdByUserId: true },
  });
  if (!account) return 0;
  const owner = account.assignedUserId ?? account.createdByUserId;
  const watches = reply.contactId
    ? await prisma.contactWatch.findMany({
        where: { contactId: reply.contactId, spaceId: reply.spaceId },
        select: { userId: true, watching: true },
      })
    : [];
  const muted = new Set(watches.filter((w) => !w.watching).map((w) => w.userId));
  const wanted = new Set(watches.filter((w) => w.watching).map((w) => w.userId));
  if (owner && !muted.has(owner)) wanted.add(owner);
  if (reply.viaUserId) {
    for (const userId of wanted) {
      if (userId !== reply.viaUserId && userId !== account.assignedUserId) wanted.delete(userId);
    }
  }
  if (wanted.size === 0) return 0;
  const members = await prisma.spaceMember.findMany({
    where: { spaceId: reply.spaceId, userId: { in: [...wanted] } },
    select: { userId: true },
  });
  if (members.length === 0) return 0;
  const created = await prisma.replyNotice.createMany({
    data: members.map((member) => ({
      spaceId: reply.spaceId,
      userId: member.userId,
      accountId: reply.accountId,
      contactId: reply.contactId,
      interactionId: reply.id,
    })),
    skipDuplicates: true,
  });
  return created.count;
}

/**
 * A person's notices, newest first, with what they need to read them, and how many are still unread: only the unread
 * ones for the bell, or a page of all of them, before a date, for the history.
 */
export async function listReplyNotices(
  prisma: Pick<PrismaClient, "replyNotice">,
  person: Person,
  options: { unreadOnly?: boolean; before?: Date } = {},
) {
  // A notice made before the conversation's reader rule, or before the account changed hands, shows only when the person
  // may still read what it points to.
  const where = {
    userId: person.userId,
    spaceId: person.spaceId,
    interaction: interactionVisibleTo(person.userId),
  };
  const [items, unread] = await Promise.all([
    prisma.replyNotice.findMany({
      where: {
        ...where,
        ...(options.unreadOnly ? { readAt: null } : {}),
        ...(options.before ? { createdAt: { lt: options.before } } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: options.unreadOnly ? REPLY_NOTICE_UNREAD_LIMIT : REPLY_NOTICE_LIST_LIMIT,
      select: {
        id: true,
        accountId: true,
        contactId: true,
        createdAt: true,
        readAt: true,
        account: { select: { name: true } },
        contact: { select: { name: true } },
        interaction: { select: { kind: true, channel: true, note: true, mediaType: true } },
      },
    }),
    prisma.replyNotice.count({ where: { ...where, readAt: null } }),
  ]);
  return { items, unread };
}

/** Marks the given notices read, or all of the person's when none are given. */
export async function readReplyNotices(
  prisma: Pick<PrismaClient, "replyNotice">,
  person: Person,
  ids?: string[],
  now: Date = new Date(),
): Promise<void> {
  await prisma.replyNotice.updateMany({
    where: {
      userId: person.userId,
      spaceId: person.spaceId,
      readAt: null,
      ...(ids ? { id: { in: ids } } : {}),
    },
    data: { readAt: now },
  });
}

/**
 * Whether the person hears of each contact of an account: what they chose, or, when they chose nothing, yes for the
 * account they own.
 */
export async function contactWatching(
  prisma: Pick<PrismaClient, "targetAccount" | "targetContact" | "contactWatch">,
  person: Person,
  accountId: string,
): Promise<Array<{ contactId: string; watching: boolean }>> {
  const account = await prisma.targetAccount.findFirst({
    where: { id: accountId, spaceId: person.spaceId },
    select: { assignedUserId: true, createdByUserId: true },
  });
  if (!account) return [];
  const owns = (account.assignedUserId ?? account.createdByUserId) === person.userId;
  const contacts = await prisma.targetContact.findMany({
    where: { accountId, spaceId: person.spaceId },
    select: { id: true },
  });
  const chosen = await prisma.contactWatch.findMany({
    where: {
      userId: person.userId,
      spaceId: person.spaceId,
      contactId: { in: contacts.map((c) => c.id) },
    },
    select: { contactId: true, watching: true },
  });
  const byContact = new Map(chosen.map((c) => [c.contactId, c.watching]));
  return contacts.map((c) => ({ contactId: c.id, watching: byContact.get(c.id) ?? owns }));
}

/** Follows or mutes one contact for the person; false when the contact is not in their space. */
export async function setContactWatch(
  prisma: Pick<PrismaClient, "targetContact" | "contactWatch">,
  person: Person,
  contactId: string,
  watching: boolean,
): Promise<boolean> {
  const contact = await prisma.targetContact.findFirst({
    where: { id: contactId, spaceId: person.spaceId },
    select: { id: true },
  });
  if (!contact) return false;
  await prisma.contactWatch.upsert({
    where: { userId_contactId: { userId: person.userId, contactId } },
    create: { userId: person.userId, contactId, spaceId: person.spaceId, watching },
    update: { watching },
  });
  return true;
}

/**
 * Takes the recent notices nobody pushed yet, each one by a single instance, so a phone hears of a reply once however
 * many instances run. Returns what to push.
 */
export async function claimReplyNoticePushes(
  prisma: Pick<PrismaClient, "replyNotice">,
  now: Date = new Date(),
) {
  const pending = await prisma.replyNotice.findMany({
    where: { pushedAt: null, createdAt: { gte: new Date(now.getTime() - PUSH_WINDOW_MS) } },
    orderBy: { createdAt: "asc" },
    take: 50,
    select: {
      id: true,
      spaceId: true,
      userId: true,
      accountId: true,
      contactId: true,
      account: { select: { name: true } },
      contact: { select: { name: true } },
      interaction: { select: { kind: true, channel: true, note: true, mediaType: true } },
    },
  });
  const claimed: typeof pending = [];
  for (const notice of pending) {
    const taken = await prisma.replyNotice.updateMany({
      where: { id: notice.id, pushedAt: null },
      data: { pushedAt: now },
    });
    if (taken.count === 1) claimed.push(notice);
  }
  return claimed;
}
