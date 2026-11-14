import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "./client.js";
import { createGroupRepos, groupAccessWhere, lockGroupForPerson } from "./groups.js";
import { IsolationError } from "./scope.js";

const space = "space-1";
const creator = {
  spaceId: space,
  userId: "user-creator",
  email: "creator@example.test",
  isDeploymentOwner: false,
};
const colleague = { ...creator, userId: "user-colleague", email: "colleague@example.test" };
const stranger = { ...creator, userId: "user-stranger", email: "stranger@example.test" };

const owners = {
  findMany: vi.fn(async () => [{ id: creator.userId, name: "Creator", image: null }]),
};

const bot = (id: string) => ({
  bot: { id, name: id, color: "#111", runs: [], archivedAt: null },
});

function groupRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "group-1",
    spaceId: space,
    userId: creator.userId,
    name: "Crew",
    pinned: true,
    sectionId: "creator-folder",
    archivedAt: null,
    createdAt: new Date("2026-11-01T00:00:00.000Z"),
    updatedAt: new Date("2026-11-02T00:00:00.000Z"),
    thread: { id: "thread-1", unread: true, messages: [] },
    members: [bot("bot-1")],
    people: [
      {
        userId: colleague.userId,
        pinned: false,
        sectionId: null,
        unread: false,
        user: { name: "Colleague", image: null },
      },
    ],
    ...overrides,
  };
}

describe("who can open a group", () => {
  it("is the creator or a person it was shared with, and nobody else", () => {
    expect(groupAccessWhere(stranger)).toEqual({
      spaceId: space,
      OR: [{ userId: stranger.userId }, { people: { some: { userId: stranger.userId } } }],
    });
  });

  it("refuses to lock a group the actor cannot open", async () => {
    const queryRaw = vi.fn(async () => []);
    await expect(
      lockGroupForPerson({ $queryRaw: queryRaw } as never, stranger, "group-1"),
    ).rejects.toBeInstanceOf(IsolationError);
  });

  it("does not open a group for someone outside it, even in the same space", async () => {
    const findFirst = vi.fn(async () => null);
    const repos = createGroupRepos({ chatGroup: { findFirst } } as unknown as PrismaClient);
    await expect(repos.getGroup(stranger, "group-1")).rejects.toBeInstanceOf(IsolationError);
    await expect(repos.getGroupTarget(stranger, "group-1")).rejects.toBeInstanceOf(IsolationError);
    for (const [query] of findFirst.mock.calls as unknown as Array<[{ where: unknown }]>) {
      expect(query.where).toMatchObject({
        spaceId: space,
        OR: [{ userId: stranger.userId }, { people: { some: { userId: stranger.userId } } }],
      });
    }
  });
});

describe("what each person sees of a shared group", () => {
  const listAs = async (actor: typeof creator) => {
    const repos = createGroupRepos({
      chatGroup: { findMany: vi.fn(async () => [groupRow()]) },
      user: owners,
      $queryRaw: vi.fn(async () => []),
    } as unknown as PrismaClient);
    return (await repos.listGroups(actor))[0]!;
  };

  it("gives the creator the group's own pin, folder and unread dot, and the controls", async () => {
    expect(await listAs(creator)).toMatchObject({
      pinned: true,
      sectionId: "creator-folder",
      unread: true,
      canManage: true,
    });
  });

  it("gives a shared person their own, without the creator's, and no controls", async () => {
    const seen = await listAs(colleague);
    expect(seen).toMatchObject({
      pinned: false,
      sectionId: null,
      unread: false,
      canManage: false,
    });
    expect(seen.people).toEqual([
      { userId: creator.userId, name: "Creator", image: null },
      { userId: colleague.userId, name: "Colleague", image: null },
    ]);
  });

  it("opens a group with one bot only while another person is in it", async () => {
    const lone = groupRow({ people: [] });
    const repos = createGroupRepos({
      chatGroup: { findMany: vi.fn(async () => [lone, groupRow()]) },
      user: owners,
      $queryRaw: vi.fn(async () => []),
    } as unknown as PrismaClient);
    const listed = await repos.listGroups(creator);
    expect(listed).toHaveLength(1);
    expect(listed[0]!.people).toHaveLength(2);
  });
});

describe("creating a group with people", () => {
  function setup(foundUserIds: string[] = [colleague.userId]) {
    const personCreateMany = vi.fn();
    const tx = {
      $queryRaw: vi.fn(),
      spaceMember: {
        findUnique: vi.fn(async () => ({ organizationId: "org-1", space: { deletingAt: null } })),
      },
      chatGroup: {
        create: vi.fn(async () => ({ id: "group-1" })),
        findFirstOrThrow: vi.fn(async () => groupRow()),
      },
      chatGroupMember: { createMany: vi.fn() },
      chatGroupPerson: { createMany: personCreateMany },
      user: owners,
      thread: { create: vi.fn() },
      message: { findMany: vi.fn(async () => []) },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
      bot: { findMany: vi.fn(async () => [{ id: "bot-1", name: "bot-1", color: "#111" }]) },
      spaceMember: {
        findMany: vi.fn(async () => foundUserIds.map((userId) => ({ userId }))),
      },
    } as unknown as PrismaClient;
    return { repos: createGroupRepos(prisma), personCreateMany, tx, prisma };
  }

  it("adds a workspace colleague in the order listed, next to one bot", async () => {
    const { repos, personCreateMany } = setup();
    const created = await repos.createGroup(creator, {
      name: "Crew",
      botIds: ["bot-1"],
      personIds: [colleague.userId],
    });
    const rows = personCreateMany.mock.calls[0]![0].data as Array<{ userId: string }>;
    expect(rows.map((row) => row.userId)).toEqual([colleague.userId]);
    expect(created.people?.map((person) => person.userId)).toEqual([
      creator.userId,
      colleague.userId,
    ]);
  });

  it("needs a second bot when nobody else is in the group", async () => {
    const { repos } = setup([]);
    await expect(
      repos.createGroup(creator, { name: "Solo", botIds: ["bot-1"] }),
    ).rejects.toBeInstanceOf(IsolationError);
  });

  it("refuses someone who is not in the workspace", async () => {
    const { repos } = setup([]);
    await expect(
      repos.createGroup(creator, { name: "Crew", botIds: ["bot-1"], personIds: ["outsider"] }),
    ).rejects.toBeInstanceOf(IsolationError);
  });

  it("refuses the creator listed as their own colleague", async () => {
    const { repos } = setup();
    await expect(
      repos.createGroup(creator, {
        name: "Crew",
        botIds: ["bot-1"],
        personIds: [creator.userId],
      }),
    ).rejects.toBeInstanceOf(IsolationError);
  });
});

describe("changing a shared group", () => {
  function setup() {
    const personUpdate = vi.fn();
    const tx = {
      $queryRaw: vi.fn(async () => [{ id: "group-1" }]),
      chatGroup: {
        findFirst: vi.fn(async () => ({
          id: "group-1",
          userId: creator.userId,
          members: [{ botId: "bot-1", bot: { archivedAt: null } }],
          people: [{ userId: colleague.userId }],
          thread: { id: "thread-1" },
        })),
        findFirstOrThrow: vi.fn(async () => groupRow()),
        update: vi.fn(),
      },
      chatGroupPerson: { update: personUpdate, deleteMany: vi.fn(), createMany: vi.fn() },
      botSection: { findFirst: vi.fn(async () => ({ id: "colleague-folder" })) },
      user: owners,
      message: { findMany: vi.fn(async () => []) },
      run: { findMany: vi.fn(async () => []) },
      computerExecutionLease: { findMany: vi.fn(async () => []) },
      computer: { findMany: vi.fn(async () => []) },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
      bot: { findMany: vi.fn(async () => []) },
      chatGroupMember: { findMany: vi.fn(async () => []) },
      spaceMember: { findMany: vi.fn(async () => []) },
    } as unknown as PrismaClient;
    return { repos: createGroupRepos(prisma), tx, personUpdate };
  }

  it("lets a shared person pin it and file it in their own folder, only for themselves", async () => {
    const { repos, tx, personUpdate } = setup();
    await repos.updateGroup(colleague, {
      groupId: "group-1",
      pinned: true,
      sectionId: "colleague-folder",
    });
    expect(personUpdate).toHaveBeenCalledWith({
      where: { groupId_userId: { groupId: "group-1", userId: colleague.userId } },
      data: { pinned: true, sectionId: "colleague-folder" },
    });
    expect(tx.chatGroup.update).not.toHaveBeenCalled();
  });

  it("refuses a shared person who renames it or changes who is in it", async () => {
    for (const change of [{ name: "Mine now" }, { botIds: ["bot-9"] }, { personIds: [] }]) {
      const { repos, tx, personUpdate } = setup();
      await expect(
        repos.updateGroup(colleague, { groupId: "group-1", ...change }),
      ).rejects.toBeInstanceOf(IsolationError);
      expect(tx.chatGroup.update).not.toHaveBeenCalled();
      expect(personUpdate).not.toHaveBeenCalled();
    }
  });

  it("refuses a folder that is not the person's own", async () => {
    const { repos, tx } = setup();
    tx.botSection.findFirst.mockResolvedValueOnce(null as never);
    await expect(
      repos.updateGroup(colleague, { groupId: "group-1", sectionId: "creator-folder" }),
    ).rejects.toBeInstanceOf(IsolationError);
  });
});
