import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "./client.js";
import { removePersonFromSpaceGroups } from "./groups.js";

const bot = (botId: string, userId: string, archivedAt: Date | null = null) => ({
  botId,
  bot: { userId, archivedAt },
});

function leaving(groups: unknown[]) {
  const tx = {
    chatGroupPerson: { deleteMany: vi.fn(), delete: vi.fn() },
    chatGroup: { findMany: vi.fn(async () => groups), update: vi.fn() },
    thread: { update: vi.fn() },
    chatGroupMember: { deleteMany: vi.fn() },
  };
  const run = () =>
    removePersonFromSpaceGroups(tx as unknown as Prisma.TransactionClient, {
      spaceId: "space-1",
      userId: "leaver",
    });
  return { tx, run };
}

const people = [
  { userId: "first", unread: true, lastReadSeq: 4 },
  { userId: "second", unread: false, lastReadSeq: 9 },
];

describe("a person leaving a space", () => {
  it("stops sharing every group of that space", async () => {
    const { tx, run } = leaving([]);
    await run();
    expect(tx.chatGroupPerson.deleteMany).toHaveBeenCalledWith({
      where: { userId: "leaver", group: { spaceId: "space-1" } },
    });
    expect(tx.chatGroup.update).not.toHaveBeenCalled();
  });

  it("hands a shared group they created to whoever joined it first, with that person's own state", async () => {
    const { tx, run } = leaving([
      {
        id: "group-1",
        thread: { id: "thread-1" },
        people,
        members: [bot("mine-1", "leaver"), bot("mine-2", "leaver"), bot("kept-1", "first")],
      },
    ]);
    await run();
    expect(tx.chatGroupPerson.delete).toHaveBeenCalledWith({
      where: { groupId_userId: { groupId: "group-1", userId: "first" } },
    });
    expect(tx.chatGroup.update).toHaveBeenCalledWith({
      where: { id: "group-1" },
      data: { userId: "first", pinned: false, sectionId: null },
    });
    expect(tx.thread.update).toHaveBeenCalledWith({
      where: { id: "thread-1" },
      data: { userId: "first", unread: true, lastReadSeq: 4 },
    });
  });

  it("takes their bots out when the group is still big enough without them", async () => {
    const { tx, run } = leaving([
      {
        id: "group-1",
        thread: { id: "thread-1" },
        people,
        members: [bot("mine-1", "leaver"), bot("kept-1", "first"), bot("kept-2", "first")],
      },
    ]);
    await run();
    expect(tx.chatGroupMember.deleteMany).toHaveBeenCalledWith({
      where: { groupId: "group-1", botId: { in: ["mine-1"] } },
    });
  });

  it("keeps their bots as guests when taking them out would leave the group too small to open", async () => {
    const { tx, run } = leaving([
      {
        id: "group-1",
        thread: { id: "thread-1" },
        people: [people[0]],
        members: [bot("mine-1", "leaver"), bot("mine-2", "leaver")],
      },
    ]);
    await run();
    expect(tx.chatGroupMember.deleteMany).not.toHaveBeenCalled();
    // The group still passes to the person who stays.
    expect(tx.chatGroup.update).toHaveBeenCalled();
  });
});
