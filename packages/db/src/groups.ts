import type { Actor, Group, GroupMember, GroupPerson, SpaceGroup } from "@althius/contracts";
import {
  GROUP_MEMBER_MAX,
  GROUP_MEMBER_MIN,
  GROUP_PERSON_MAX,
  groupHasEnoughMembers,
  resolveBotAvatarSet,
} from "@althius/contracts";
import { displayName } from "@althius/core";
import { cancelRunsInTransaction } from "./cancel-runs.js";
import type { Prisma, PrismaClient } from "./client.js";
import { expireComputerExecutionLeases, restoreBotUnderComputerQuota } from "./computers.js";
import { transientRunEventsWhere } from "./events.js";
import { latestOfGroup } from "./group-latest.js";
import { withNewestThreadMessages } from "./preview-messages.js";
import { IsolationError } from "./scope.js";
import { lockSpaceForContentCreation } from "./spaces.js";
import {
  activeRunSelection,
  activeRunStatuses,
  previewFromBlocks,
  primaryActiveRun,
} from "./thread-listing.js";
import { withTransactionRetry } from "./transaction-retry.js";

type GroupRecord = {
  id: string;
  spaceId: string;
  userId: string;
  name: string;
  pinned: boolean;
  sectionId: string | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  thread: {
    id: string;
    unread: boolean;
    messages: Array<{ blocks: unknown; role?: string; authorUserId?: string | null }>;
  } | null;
  members: Array<{
    bot: {
      id: string;
      name: string;
      color: string;
      avatarSet?: string;
      runs: Array<{ status: string }>;
    };
  }>;
  /** The creator's name, loaded only for groups that have other people in them. */
  owner?: { name: string; image: string | null };
  /** The people the group was shared with; absent in records that never loaded them. */
  people?: Array<{
    userId: string;
    pinned?: boolean;
    sectionId?: string | null;
    unread?: boolean;
    user?: { name: string; image: string | null };
  }>;
};

type SpaceGroupRecord = Pick<
  GroupRecord,
  "id" | "spaceId" | "name" | "pinned" | "sectionId" | "updatedAt" | "members" | "people"
> & {
  thread: {
    unread: boolean;
    messages: Array<{ blocks: unknown }>;
  } | null;
};

function mapGroupMembers(members: GroupRecord["members"]): GroupMember[] {
  return members.map((member) => ({
    botId: member.bot.id,
    name: member.bot.name,
    color: member.bot.color,
    avatarSet: resolveBotAvatarSet(member.bot.avatarSet),
    status: primaryActiveRun(member.bot.runs)?.status ?? "idle",
  }));
}

/** Everyone sharing the group, its creator first; empty while the group is only the creator's. */
function mapGroupPeople(group: Pick<GroupRecord, "userId" | "people" | "owner">): GroupPerson[] {
  if (!group.people?.length) return [];
  return [
    { userId: group.userId, name: group.owner?.name ?? "", image: group.owner?.image ?? null },
    ...group.people.map((person) => ({
      userId: person.userId,
      name: person.user?.name ?? "",
      image: person.user?.image ?? null,
    })),
  ];
}

/** Names the creator of every group that has other people in it, in one query. */
async function withOwners<T extends { userId: string; people?: unknown[] }>(
  client: Pick<PrismaClient, "user">,
  groups: T[],
): Promise<Array<T & { owner?: { name: string; image: string | null } }>> {
  const ownerIds = [
    ...new Set(groups.filter((group) => group.people?.length).map((group) => group.userId)),
  ];
  if (ownerIds.length === 0) return groups;
  const owners = await client.user.findMany({
    where: { id: { in: ownerIds } },
    select: { id: true, name: true, image: true },
  });
  const byId = new Map(owners.map((owner) => [owner.id, owner]));
  return groups.map((group) => ({ ...group, owner: byId.get(group.userId) }));
}

/**
 * Pin, folder and unread dot are each person's own. The creator's live on the group and its
 * thread; a person the group was shared with has them on their own row, which is how the
 * creator is told apart (the creator never has one).
 */
function viewerState(
  group: {
    pinned: boolean;
    sectionId: string | null;
    people?: GroupRecord["people"];
    thread: { unread: boolean } | null;
  },
  viewerUserId: string | undefined,
) {
  const mine = viewerUserId
    ? group.people?.find((person) => person.userId === viewerUserId)
    : undefined;
  if (!mine) {
    return {
      pinned: group.pinned,
      sectionId: group.sectionId,
      unread: group.thread?.unread ?? false,
    };
  }
  return {
    pinned: mine.pinned ?? false,
    sectionId: mine.sectionId ?? null,
    unread: mine.unread ?? false,
  };
}

/** `viewerUserId` is who is looking; it decides whose pin, folder and unread dot show. */
function mapGroup(group: GroupRecord, viewerUserId?: string): Group {
  if (!group.thread) throw new IsolationError("Group is missing its thread");
  const preview = previewFromBlocks(group.thread.messages[0]?.blocks);
  const people = mapGroupPeople(group);
  const state = viewerState(group, viewerUserId);
  const latest = latestOfGroup(group.thread.messages[0], people, viewerUserId);
  return {
    id: group.id,
    spaceId: group.spaceId,
    name: group.name,
    pinned: state.pinned,
    sectionId: state.sectionId,
    archivedAt: group.archivedAt?.toISOString() ?? null,
    members: mapGroupMembers(group.members),
    ...(people.length ? { people } : {}),
    ...(viewerUserId ? { canManage: group.userId === viewerUserId } : {}),
    threadId: group.thread.id,
    preview,
    ...(latest ? { latest } : {}),
    unread: state.unread,
    updatedAt: group.updatedAt.toISOString(),
    createdAt: group.createdAt.toISOString(),
  };
}

function mapSpaceGroup(group: SpaceGroupRecord, viewerUserId?: string): SpaceGroup {
  if (!group.thread) throw new IsolationError("Group is missing its thread");
  const state = viewerState(group, viewerUserId);
  return {
    id: group.id,
    spaceId: group.spaceId,
    name: group.name,
    pinned: state.pinned,
    sectionId: state.sectionId,
    members: mapGroupMembers(group.members),
    preview: previewFromBlocks(group.thread.messages[0]?.blocks),
    unread: state.unread,
    updatedAt: group.updatedAt.toISOString(),
  };
}

/** A person's pinned groups come first, newest first within each half (the query sorts by update). */
function pinnedFirst<T extends { pinned: boolean }>(groups: T[]): T[] {
  return [...groups.filter((group) => group.pinned), ...groups.filter((group) => !group.pinned)];
}

function hasMinimumActiveMembers(
  members: readonly unknown[],
  people: readonly unknown[] | undefined,
) {
  return groupHasEnoughMembers(members.length, people?.length ?? 0);
}

/**
 * The groups an actor can open: the ones they created and the ones shared with them as a person.
 * Everything that reads or writes inside a group goes through this filter; administering the
 * group (name, people, archive, delete) stays with the creator through `lockOwnedGroup`.
 */
export function groupAccessWhere(
  actor: Pick<Actor, "userId"> & { spaceId: string | { in: string[] } },
): Prisma.ChatGroupWhereInput {
  return {
    spaceId: actor.spaceId,
    OR: [{ userId: actor.userId }, { people: { some: { userId: actor.userId } } }],
  };
}

async function assertOwnedBots(
  prisma: PrismaClient,
  actor: Actor,
  botIds: string[],
  /** Bots already in the group stay allowed even when another person owns them. */
  alreadyInGroup: ReadonlySet<string> = new Set(),
): Promise<GroupMember[]> {
  const unique = [...new Set(botIds)];
  if (unique.length < 1 || unique.length > GROUP_MEMBER_MAX) {
    throw new IsolationError(`Groups require 1 to ${GROUP_MEMBER_MAX} distinct bots`);
  }
  const bots = await prisma.bot.findMany({
    where: {
      id: { in: unique },
      spaceId: actor.spaceId,
      OR: [
        { userId: actor.userId },
        ...(alreadyInGroup.size ? [{ id: { in: [...alreadyInGroup] } }] : []),
      ],
      archivedAt: null,
    },
    select: { id: true, name: true, color: true, avatarSet: true },
  });
  if (bots.length !== unique.length) throw new IsolationError();
  const botsById = new Map(bots.map((bot) => [bot.id, bot]));
  return unique.map((botId) => {
    const bot = botsById.get(botId);
    if (!bot) throw new IsolationError();
    return {
      botId: bot.id,
      name: bot.name,
      color: bot.color,
      avatarSet: resolveBotAvatarSet(bot.avatarSet),
    };
  });
}

/** A group needs 2 bots, or 1 bot and another person. */
function assertEnoughMembers(botCount: number, personCount: number) {
  if (!groupHasEnoughMembers(botCount, personCount)) {
    throw new IsolationError(
      `Groups require ${GROUP_MEMBER_MIN} to ${GROUP_MEMBER_MAX} distinct bots, or 1 bot and another person`,
    );
  }
}

/** The other people of a group: distinct members of the actor's workspace, never the actor. */
async function assertWorkspacePeople(
  prisma: Pick<PrismaClient, "spaceMember">,
  actor: Pick<Actor, "spaceId" | "userId">,
  personIds: string[],
): Promise<string[]> {
  const unique = [...new Set(personIds)];
  if (unique.length > GROUP_PERSON_MAX || unique.includes(actor.userId)) throw new IsolationError();
  if (unique.length === 0) return unique;
  const found = await prisma.spaceMember.findMany({
    where: { spaceId: actor.spaceId, userId: { in: unique } },
    select: { userId: true },
  });
  if (found.length !== unique.length) throw new IsolationError();
  return unique;
}

function personRowsInOrder(groupId: string, userIds: string[], base = Date.now()) {
  return userIds.map((userId, index) => ({ groupId, userId, createdAt: new Date(base + index) }));
}

const groupPeopleInclude = {
  orderBy: { createdAt: "asc" as const },
  select: {
    userId: true,
    pinned: true,
    sectionId: true,
    unread: true,
    user: { select: { name: true, image: true } },
  },
} as const;

/**
 * Members enter a group in the order the caller lists them, and a group send without a
 * mention wakes the first one. `createMany` stamps every row with the transaction's
 * timestamp, so ties would come back in whatever order Postgres happens to return them:
 * one millisecond per member keeps the caller's order authoritative.
 */
function memberRowsInOrder(groupId: string, botIds: string[], base = Date.now()) {
  return botIds.map((botId, index) => ({
    groupId,
    botId,
    createdAt: new Date(base + index),
  }));
}

const groupMemberOrder = [{ createdAt: "asc" as const }, { botId: "asc" as const }];

const groupInclude = {
  thread: true,
  people: groupPeopleInclude,
  members: {
    where: { bot: { archivedAt: null } },
    include: {
      bot: {
        select: {
          id: true,
          name: true,
          color: true,
          avatarSet: true,
          runs: activeRunSelection,
        },
      },
    },
    orderBy: groupMemberOrder,
  },
} as const;

// Every member, archived bots included, so a group that can't be opened still names its bots.
const archivedGroupInclude = {
  thread: groupInclude.thread,
  people: groupPeopleInclude,
  members: {
    include: {
      bot: { select: { ...groupInclude.members.include.bot.select, archivedAt: true } },
    },
    orderBy: groupMemberOrder,
  },
} as const;

const groupTargetInclude = {
  thread: { select: { id: true } },
  people: { select: { userId: true } },
  members: {
    where: { bot: { archivedAt: null } },
    include: {
      bot: {
        select: {
          id: true,
          name: true,
          color: true,
          avatarSet: true,
          runs: activeRunSelection,
        },
      },
    },
    orderBy: groupMemberOrder,
  },
} as const;

type RunTeardownTarget = {
  id: string;
  homeKey: string;
  kind: string;
  providerRef: string | null;
  botId: string;
  runId: string;
  fence: number;
};

/** `expiresAfter` keeps leases newer than that instant. Resume passes the cleanup epoch. */
async function snapshotRunTeardownTargets(
  tx: Prisma.TransactionClient,
  runIds: string[],
  expiresAfter?: Date,
  ignoreStaleLegacy = false,
): Promise<{ leasedRunIds: string[]; targets: RunTeardownTarget[] }> {
  if (runIds.length === 0) return { leasedRunIds: [], targets: [] };
  const leases = await tx.computerExecutionLease.findMany({
    where: {
      runId: { in: runIds },
      ...(expiresAfter ? { expiresAt: { gt: expiresAfter } } : {}),
    },
    select: { computerId: true, botId: true, runId: true, fence: true },
  });
  const leasedRunIds = [...new Set(leases.map((lease) => lease.runId))];
  // Reclaim rewrites the lease runId. Resume must not follow a leftover executionRunId.
  const legacyRunIds = ignoreStaleLegacy ? leasedRunIds : runIds;
  if (legacyRunIds.length === 0) return { leasedRunIds, targets: [] };

  const leaseComputerIds = [...new Set(leases.map((lease) => lease.computerId))];
  const computers = await tx.computer.findMany({
    where: leaseComputerIds.length
      ? { OR: [{ id: { in: leaseComputerIds } }, { executionRunId: { in: legacyRunIds } }] }
      : { executionRunId: { in: legacyRunIds } },
    select: {
      id: true,
      homeKey: true,
      kind: true,
      providerRef: true,
      executionBotId: true,
      executionRunId: true,
    },
  });
  const computerById = new Map(computers.map((computer) => [computer.id, computer]));
  const targets: RunTeardownTarget[] = [];
  const seen = new Set<string>();
  const addTarget = (computerId: string, botId: string, runId: string, fence: number) => {
    const computer = computerById.get(computerId);
    if (!computer || seen.has(`${computerId}:${runId}`)) return;
    seen.add(`${computerId}:${runId}`);
    const { id, homeKey, kind, providerRef } = computer;
    targets.push({ id, homeKey, kind, providerRef, botId, runId, fence });
  };
  for (const lease of leases) addTarget(lease.computerId, lease.botId, lease.runId, lease.fence);
  for (const computer of computers) {
    if (!computer.executionBotId || !computer.executionRunId) continue;
    if (!legacyRunIds.includes(computer.executionRunId)) continue;
    addTarget(computer.id, computer.executionBotId, computer.executionRunId, 0);
  }
  return { leasedRunIds, targets };
}

async function resumeArchivedGroupTeardown(tx: Prisma.TransactionClient, threadId: string) {
  const cancelled = await tx.run.findMany({
    where: { threadId, status: "cancelled" },
    select: { id: true },
  });
  // Cleanup sets expiresAt to epoch and leaves runId. A TTL lapse is still after that.
  const { leasedRunIds, targets } = await snapshotRunTeardownTargets(
    tx,
    cancelled.map((run) => run.id),
    new Date(0),
    true,
  );
  if (leasedRunIds.length === 0) throw new IsolationError();
  return { cancelledRunIds: leasedRunIds, computers: targets };
}

/**
 * Newest message for one group's preview. A top-level `take` is sent as LIMIT;
 * the content-encryption extension decrypts the row, so this read has no `select`.
 */
async function attachNewestGroupMessage<T extends { thread: { id: string } | null }>(
  client: PrismaClient | Prisma.TransactionClient,
  group: T,
) {
  if (!group.thread) return group;
  const messages = await client.message.findMany({
    where: { threadId: group.thread.id },
    orderBy: { seq: "desc" },
    take: 1,
  });
  return { ...group, thread: { ...group.thread, messages } };
}

export function createGroupRepos(prisma: PrismaClient) {
  async function listSpaceGroupsForSpaces(actor: Actor, spaceIds: string[]): Promise<SpaceGroup[]> {
    if (spaceIds.length === 0) return [];
    const groups = await withNewestThreadMessages(
      prisma,
      await prisma.chatGroup.findMany({
        where: {
          ...groupAccessWhere({ spaceId: { in: spaceIds }, userId: actor.userId }),
          archivedAt: null,
        },
        select: {
          id: true,
          spaceId: true,
          name: true,
          pinned: true,
          sectionId: true,
          updatedAt: true,
          thread: {
            select: {
              id: true,
              unread: true,
            },
          },
          members: groupInclude.members,
          people: { select: { userId: true, pinned: true, sectionId: true, unread: true } },
        },
        orderBy: [{ pinned: "desc" }, { updatedAt: "desc" }],
      }),
      1,
    );
    return pinnedFirst(
      groups
        .filter((group) => hasMinimumActiveMembers(group.members, group.people))
        .map((group) => mapSpaceGroup(group, actor.userId)),
    );
  }

  /**
   * Archived groups, and groups left with too few active bots to open, whatever their member
   * count: this is the only list they appear in, so it's where they're restored.
   */
  async function listArchivedGroups(actor: Actor): Promise<Group[]> {
    const groups = await withNewestThreadMessages(
      prisma,
      await prisma.chatGroup.findMany({
        where: {
          spaceId: actor.spaceId,
          userId: actor.userId,
          OR: [
            { archivedAt: { not: null } },
            { members: { some: { bot: { archivedAt: { not: null } } } } },
          ],
        },
        include: archivedGroupInclude,
        orderBy: [{ pinned: "desc" }, { updatedAt: "desc" }],
      }),
      1,
    );
    return (await withOwners(prisma, groups))
      .filter(
        (group) =>
          group.archivedAt !== null ||
          !hasMinimumActiveMembers(
            group.members.filter((member) => !member.bot.archivedAt),
            group.people,
          ),
      )
      .map((group) => mapGroup(group as GroupRecord, actor.userId));
  }

  return {
    async listGroups(actor: Actor, options: { archived?: boolean } = {}): Promise<Group[]> {
      if (options.archived) return listArchivedGroups(actor);
      const groups = await withNewestThreadMessages(
        prisma,
        await prisma.chatGroup.findMany({
          where: { ...groupAccessWhere(actor), archivedAt: null },
          include: groupInclude,
          orderBy: [{ pinned: "desc" }, { updatedAt: "desc" }],
        }),
        1,
      );
      return pinnedFirst(
        (await withOwners(prisma, groups))
          .filter((group) => hasMinimumActiveMembers(group.members, group.people))
          .map((group) => mapGroup(group as GroupRecord, actor.userId)),
      );
    },

    listSpaceGroupsForSpaces,

    async getGroup(actor: Actor, groupId: string, options: { includeArchived?: boolean } = {}) {
      const group = await prisma.chatGroup.findFirst({
        where: {
          ...groupAccessWhere(actor),
          id: groupId,
          ...(options.includeArchived ? {} : { archivedAt: null }),
        },
        include: groupInclude,
      });
      if (!group || !hasMinimumActiveMembers(group.members, group.people)) {
        throw new IsolationError();
      }
      const [named] = await withOwners(prisma, [group]);
      return (await attachNewestGroupMessage(prisma, named!)) as GroupRecord;
    },

    async getGroupTarget(actor: Actor, groupId: string) {
      const group = await prisma.chatGroup.findFirst({
        where: { ...groupAccessWhere(actor), id: groupId, archivedAt: null },
        include: groupTargetInclude,
      });
      if (!group || !hasMinimumActiveMembers(group.members, group.people)) {
        throw new IsolationError();
      }
      return group;
    },

    async createGroup(
      actor: Actor,
      input: { name: string; botIds: string[]; personIds?: string[] },
    ): Promise<Group> {
      const members = await assertOwnedBots(prisma, actor, input.botIds);
      const personIds = await assertWorkspacePeople(prisma, actor, input.personIds ?? []);
      assertEnoughMembers(members.length, personIds.length);
      const created = await prisma.$transaction(async (tx) => {
        await lockSpaceForContentCreation(tx, {
          spaceId: actor.spaceId,
          userId: actor.userId,
        });
        const group = await tx.chatGroup.create({
          data: {
            spaceId: actor.spaceId,
            userId: actor.userId,
            name: displayName(input.name, ""),
          },
        });
        await tx.chatGroupMember.createMany({
          data: memberRowsInOrder(
            group.id,
            members.map((member) => member.botId),
          ),
        });
        if (personIds.length) {
          await tx.chatGroupPerson.createMany({ data: personRowsInOrder(group.id, personIds) });
        }
        await tx.thread.create({
          data: {
            spaceId: actor.spaceId,
            groupId: group.id,
            userId: actor.userId,
          },
        });
        const loaded = await tx.chatGroup.findFirstOrThrow({
          where: { id: group.id },
          include: groupInclude,
        });
        const [named] = await withOwners(tx, [loaded]);
        return attachNewestGroupMessage(tx, named!);
      });
      return mapGroup(created as GroupRecord, actor.userId);
    },

    async updateGroup(
      actor: Actor,
      input: {
        groupId: string;
        name?: string;
        botIds?: string[];
        personIds?: string[];
        expectedBotIds?: string[];
        pinned?: boolean;
        sectionId?: string | null;
      },
    ): Promise<{ group: Group; cancelledRunIds: string[]; computers: RunTeardownTarget[] }> {
      const members = input.botIds
        ? await assertOwnedBots(
            prisma,
            actor,
            input.botIds,
            // Only a group's creator reaches this with a roster; its bots may include a former creator's.
            new Set(
              (
                await prisma.chatGroupMember.findMany({
                  where: { groupId: input.groupId, group: { userId: actor.userId } },
                  select: { botId: true },
                })
              ).map((member) => member.botId),
            ),
          )
        : undefined;
      const requestedPersonIds = input.personIds
        ? await assertWorkspacePeople(prisma, actor, input.personIds)
        : undefined;
      const updated = await prisma.$transaction(async (tx) => {
        await lockGroupForPerson(tx, actor, input.groupId);
        const current = await tx.chatGroup.findFirst({
          where: { ...groupAccessWhere(actor), id: input.groupId, archivedAt: null },
          include: {
            members: { select: { botId: true, bot: { select: { archivedAt: true } } } },
            people: { select: { userId: true } },
            thread: { select: { id: true } },
          },
        });
        if (!current?.thread) throw new IsolationError();
        if (current.userId !== actor.userId) {
          // A person the group was shared with only arranges their own copy of it.
          const mine = { pinned: input.pinned, sectionId: input.sectionId };
          if (
            input.name !== undefined ||
            members ||
            requestedPersonIds ||
            input.expectedBotIds ||
            (mine.sectionId &&
              !(await tx.botSection.findFirst({
                where: { id: mine.sectionId, spaceId: actor.spaceId, userId: actor.userId },
                select: { id: true },
              })))
          ) {
            throw new IsolationError();
          }
          await tx.chatGroupPerson.update({
            where: { groupId_userId: { groupId: input.groupId, userId: actor.userId } },
            data: mine,
          });
          const loadedForPerson = await tx.chatGroup.findFirstOrThrow({
            where: { id: input.groupId },
            include: groupInclude,
          });
          const [namedForPerson] = await withOwners(tx, [loadedForPerson]);
          return {
            group: await attachNewestGroupMessage(tx, namedForPerson!),
            cancelledRunIds: [] as string[],
            computers: [] as RunTeardownTarget[],
          };
        }
        if (input.expectedBotIds) {
          const expected = new Set(input.expectedBotIds);
          const active = current.members.filter((member) => member.bot.archivedAt === null);
          if (
            expected.size !== active.length ||
            active.some((member) => !expected.has(member.botId))
          ) {
            throw new IsolationError("Group members changed. Refresh and try again.");
          }
        }
        const nextPersonIds = requestedPersonIds ?? current.people.map((person) => person.userId);
        const nextActiveBotCount =
          members?.length ??
          current.members.filter((member) => member.bot.archivedAt === null).length;
        if (!groupHasEnoughMembers(nextActiveBotCount, nextPersonIds.length)) {
          throw new IsolationError();
        }
        const nextBotIds = new Set(
          members?.map((member) => member.botId) ?? current.members.map((member) => member.botId),
        );
        const removedBotIds = current.members
          .map((member) => member.botId)
          .filter((botId) => !nextBotIds.has(botId));
        const activeRuns = removedBotIds.length
          ? await tx.run.findMany({
              where: {
                threadId: current.thread.id,
                botId: { in: removedBotIds },
                status: {
                  in: ["queued", "leased", "running", "waiting_input", "waiting_takeover"],
                },
              },
              select: { id: true, taskId: true, userId: true, spaceId: true },
            })
          : [];
        const runIds = activeRuns.map((run) => run.id);
        if (activeRuns.length) {
          const now = new Date();
          await cancelRunsInTransaction(tx, activeRuns, now);
        }
        // After cancelling: its row locks keep these runs from acquiring a computer, so every
        // lease they hold is in the snapshot.
        const { targets } = await snapshotRunTeardownTargets(tx, runIds);
        if (input.name !== undefined) {
          await tx.chatGroup.update({
            where: { id: input.groupId },
            data: { name: displayName(input.name, "") },
          });
        }
        if (members) {
          await tx.chatGroupMember.deleteMany({ where: { groupId: input.groupId } });
          await tx.chatGroupMember.createMany({
            data: memberRowsInOrder(
              input.groupId,
              members.map((member) => member.botId),
            ),
          });
        }
        if (requestedPersonIds) {
          // Whoever stays keeps their own pin, folder and unread state.
          const kept = new Set(requestedPersonIds);
          const present = new Set(current.people.map((person) => person.userId));
          const leaving = current.people.filter((person) => !kept.has(person.userId));
          const joining = requestedPersonIds.filter((userId) => !present.has(userId));
          if (leaving.length) {
            await tx.chatGroupPerson.deleteMany({
              where: { groupId: input.groupId, userId: { in: leaving.map((p) => p.userId) } },
            });
          }
          if (joining.length) {
            await tx.chatGroupPerson.createMany({
              data: personRowsInOrder(input.groupId, joining),
            });
          }
        }
        await tx.chatGroup.update({
          where: { id: input.groupId },
          data: {
            updatedAt: new Date(),
            pinned: input.pinned,
            sectionId: input.sectionId,
          },
        });
        const loaded = await tx.chatGroup.findFirstOrThrow({
          where: { id: input.groupId },
          include: groupInclude,
        });
        const [named] = await withOwners(tx, [loaded]);
        return {
          group: await attachNewestGroupMessage(tx, named!),
          cancelledRunIds: runIds,
          computers: targets,
        };
      });
      if (!updated.group.thread) throw new IsolationError();
      return {
        group: mapGroup(updated.group as GroupRecord, actor.userId),
        cancelledRunIds: updated.cancelledRunIds,
        computers: updated.computers,
      };
    },

    async archiveGroup(actor: Actor, groupId: string) {
      return prisma.$transaction(async (tx) => {
        await lockOwnedGroup(tx, actor, groupId);
        const current = await tx.chatGroup.findFirst({
          where: {
            id: groupId,
            spaceId: actor.spaceId,
            userId: actor.userId,
          },
          select: { archivedAt: true, thread: { select: { id: true } } },
        });
        if (!current?.thread) throw new IsolationError();
        if (current.archivedAt) return resumeArchivedGroupTeardown(tx, current.thread.id);

        const activeRuns = await tx.run.findMany({
          where: {
            threadId: current.thread.id,
            status: { in: activeRunStatuses },
          },
          select: { id: true, taskId: true, userId: true, spaceId: true },
        });
        const runIds = activeRuns.map((run) => run.id);
        const now = new Date();
        if (runIds.length) {
          await cancelRunsInTransaction(tx, activeRuns, now);
          await tx.event.deleteMany({
            where: { ...transientRunEventsWhere(), runId: { in: runIds } },
          });
        }
        // Snapshot after cancelling, before commit: the run row locks keep these runs from
        // acquiring a computer, and an expired lease not yet reclaimed still names a screen.
        const { targets } = await snapshotRunTeardownTargets(tx, runIds);

        await tx.chatGroup.update({
          where: { id: groupId },
          data: { archivedAt: now, pinned: false },
        });

        return { cancelledRunIds: runIds, computers: targets };
      });
    },

    /** After teardown: expire the cancelled runs' leases and legacy columns. */
    async releaseArchivedRunLeases(runIds: string[]) {
      if (runIds.length === 0) return;
      await expireComputerExecutionLeases(prisma, { runId: { in: runIds } });
      await prisma.computer.updateMany({
        where: { executionRunId: { in: runIds } },
        data: {
          executionRunId: null,
          executionBotId: null,
          executionLeaseExpiresAt: null,
        },
      });
    },

    /**
     * A group needs its bots to open, so its archived bots come back with it, each within its
     * computer's quota and all in one transaction: one that doesn't fit leaves everything archived.
     */
    async restoreGroup(actor: Actor, groupId: string) {
      await withTransactionRetry(() =>
        prisma.$transaction(async (tx) => {
          await lockOwnedGroup(tx, actor, groupId);
          const archived = await tx.chatGroupMember.findMany({
            where: { groupId, bot: { archivedAt: { not: null } } },
            select: { bot: { select: { id: true, computerId: true } } },
            orderBy: groupMemberOrder,
          });
          for (const { bot } of archived) {
            if (bot.computerId) {
              await restoreBotUnderComputerQuota(tx, {
                userId: actor.userId,
                botId: bot.id,
                computerId: bot.computerId,
              });
            } else {
              await tx.bot.update({ where: { id: bot.id }, data: { archivedAt: null } });
            }
          }
          await tx.chatGroup.update({ where: { id: groupId }, data: { archivedAt: null } });
        }),
      );
    },

    async removeGroup(actor: Actor, groupId: string) {
      return prisma.$transaction(async (tx) => {
        await lockOwnedGroup(tx, actor, groupId);
        const group = await tx.chatGroup.findUnique({
          where: { id: groupId },
          select: {
            artifacts: { select: { storageKey: true } },
            members: { orderBy: groupMemberOrder, take: 1, select: { botId: true } },
          },
        });
        const contextBotId = group?.members[0]?.botId;
        if (!contextBotId) throw new IsolationError();
        await tx.chatGroup.delete({ where: { id: groupId } });
        return {
          contextBotId,
          artifactStorageKeys: group.artifacts.map((artifact) => artifact.storageKey),
        };
      });
    },

    mapGroup,
  };
}

export async function lockOwnedGroup(
  prisma: Pick<Prisma.TransactionClient, "$queryRaw">,
  actor: Pick<Actor, "spaceId" | "userId">,
  groupId: string,
) {
  const locked = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id
    FROM chat_groups
    WHERE id = ${groupId}
      AND "spaceId" = ${actor.spaceId}
      AND "userId" = ${actor.userId}
    FOR UPDATE
  `;
  if (locked.length !== 1) throw new IsolationError();
}

/**
 * A person leaves a space (removed by its managers): they stop sharing every group of it, and a
 * group they created that others still share passes to the person who joined it first, who keeps
 * their own pin, folder and read position as the creator's. The leaving person's bots leave the
 * group too, unless it would then be too small to open: then they stay as guests (see `guestRun`
 * in the executor), so the people left keep their conversation.
 */
export async function removePersonFromSpaceGroups(
  tx: Prisma.TransactionClient,
  input: { spaceId: string; userId: string },
) {
  await tx.chatGroupPerson.deleteMany({
    where: { userId: input.userId, group: { spaceId: input.spaceId } },
  });
  const created = await tx.chatGroup.findMany({
    where: { spaceId: input.spaceId, userId: input.userId, people: { some: {} } },
    select: {
      id: true,
      thread: { select: { id: true } },
      people: {
        orderBy: [{ createdAt: "asc" }, { userId: "asc" }],
        select: { userId: true, unread: true, lastReadSeq: true },
      },
      members: { select: { botId: true, bot: { select: { userId: true, archivedAt: true } } } },
    },
  });
  for (const group of created) {
    const [heir, ...others] = group.people;
    if (!heir) continue;
    await tx.chatGroupPerson.delete({
      where: { groupId_userId: { groupId: group.id, userId: heir.userId } },
    });
    await tx.chatGroup.update({
      where: { id: group.id },
      data: { userId: heir.userId, pinned: false, sectionId: null },
    });
    if (group.thread) {
      await tx.thread.update({
        where: { id: group.thread.id },
        data: { userId: heir.userId, unread: heir.unread, lastReadSeq: heir.lastReadSeq },
      });
    }
    const leaving = group.members.filter((member) => member.bot.userId === input.userId);
    const staying = group.members.filter(
      (member) => member.bot.userId !== input.userId && member.bot.archivedAt === null,
    );
    if (leaving.length && groupHasEnoughMembers(staying.length, others.length)) {
      await tx.chatGroupMember.deleteMany({
        where: { groupId: group.id, botId: { in: leaving.map((member) => member.botId) } },
      });
    }
  }
}

/** Locks a group for anyone who can open it: its creator or a person it was shared with. */
export async function lockGroupForPerson(
  prisma: Pick<Prisma.TransactionClient, "$queryRaw">,
  actor: Pick<Actor, "spaceId" | "userId">,
  groupId: string,
) {
  const locked = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id
    FROM chat_groups
    WHERE id = ${groupId}
      AND "spaceId" = ${actor.spaceId}
      AND (
        "userId" = ${actor.userId}
        OR EXISTS (
          SELECT 1 FROM chat_group_people
          WHERE chat_group_people."groupId" = chat_groups.id
            AND chat_group_people."userId" = ${actor.userId}
        )
      )
    FOR UPDATE
  `;
  if (locked.length !== 1) throw new IsolationError();
}

export async function touchGroupUpdatedAt(
  prisma: Pick<Prisma.TransactionClient, "chatGroup">,
  groupId: string,
) {
  await prisma.chatGroup.update({
    where: { id: groupId },
    data: { updatedAt: new Date() },
  });
}
