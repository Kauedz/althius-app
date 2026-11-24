import { describe, expect, it, vi } from "vitest";
import { claimReplyNoticePushes, contactWatching, createReplyNotices } from "./reply-notices.js";

const reply = { id: "i-1", spaceId: "ws", accountId: "acc-1", contactId: "c-1" };

function setup({
  owner = "u-owner" as string | null,
  watches = [] as Array<{ userId: string; watching: boolean }>,
  members = ["u-owner", "u-fan"],
} = {}) {
  const createMany = vi.fn(async ({ data }: { data: unknown[] }) => ({ count: data.length }));
  const prisma = {
    targetAccount: {
      findFirst: vi.fn(async () => ({ assignedUserId: owner, createdByUserId: null })),
    },
    contactWatch: { findMany: vi.fn(async () => watches) },
    spaceMember: {
      findMany: vi.fn(async ({ where }: { where: { userId: { in: string[] } } }) =>
        where.userId.in.filter((id) => members.includes(id)).map((userId) => ({ userId })),
      ),
    },
    replyNotice: { createMany },
  };
  return { prisma: prisma as never, createMany };
}

const told = (createMany: ReturnType<typeof vi.fn>) =>
  (createMany.mock.calls[0]?.[0] as { data: Array<{ userId: string }> } | undefined)?.data.map(
    (row) => row.userId,
  ) ?? [];

describe("createReplyNotices", () => {
  it("tells the account's owner by default", async () => {
    const { prisma, createMany } = setup();
    expect(await createReplyNotices(prisma, reply)).toBe(1);
    expect(told(createMany)).toEqual(["u-owner"]);
  });

  it("leaves out an owner who muted the contact, and tells whoever chose to follow it", async () => {
    const { prisma, createMany } = setup({
      watches: [
        { userId: "u-owner", watching: false },
        { userId: "u-fan", watching: true },
      ],
    });
    await createReplyNotices(prisma, reply);
    expect(told(createMany)).toEqual(["u-fan"]);
  });

  it("tells no one who left the space", async () => {
    const { prisma, createMany } = setup({
      watches: [{ userId: "u-gone", watching: true }],
      members: ["u-owner"],
    });
    await createReplyNotices(prisma, reply);
    expect(told(createMany)).toEqual(["u-owner"]);
  });

  it("tells a follower nothing of a reply through someone else's own account", async () => {
    const { prisma, createMany } = setup({
      watches: [
        { userId: "u-fan", watching: true },
        { userId: "u-mailbox", watching: true },
      ],
      members: ["u-owner", "u-fan", "u-mailbox"],
    });
    await createReplyNotices(prisma, { ...reply, viaUserId: "u-mailbox" });
    expect(told(createMany).sort()).toEqual(["u-mailbox", "u-owner"]);
  });

  it("tells no one when the account has no owner and nobody follows the contact", async () => {
    const { prisma, createMany } = setup({ owner: null });
    expect(await createReplyNotices(prisma, reply)).toBe(0);
    expect(createMany).not.toHaveBeenCalled();
  });
});

describe("contactWatching", () => {
  it("follows every contact of an account the person owns unless they muted one", async () => {
    const prisma = {
      targetAccount: {
        findFirst: vi.fn(async () => ({ assignedUserId: "u-owner", createdByUserId: null })),
      },
      targetContact: { findMany: vi.fn(async () => [{ id: "c-1" }, { id: "c-2" }]) },
      contactWatch: { findMany: vi.fn(async () => [{ contactId: "c-2", watching: false }]) },
    } as never;
    expect(await contactWatching(prisma, { userId: "u-owner", spaceId: "ws" }, "acc-1")).toEqual([
      { contactId: "c-1", watching: true },
      { contactId: "c-2", watching: false },
    ]);
    expect(await contactWatching(prisma, { userId: "u-other", spaceId: "ws" }, "acc-1")).toEqual([
      { contactId: "c-1", watching: false },
      { contactId: "c-2", watching: false },
    ]);
  });
});

describe("claimReplyNoticePushes", () => {
  it("keeps only the notices this instance took, so another one pushes the rest", async () => {
    const updateMany = vi.fn(async ({ where }: { where: { id: string } }) => ({
      count: where.id === "n-1" ? 1 : 0,
    }));
    const prisma = {
      replyNotice: {
        findMany: vi.fn(async () => [{ id: "n-1" }, { id: "n-2" }]),
        updateMany,
      },
    } as never;
    const claimed = await claimReplyNoticePushes(prisma);
    expect(claimed.map((notice: { id: string }) => notice.id)).toEqual(["n-1"]);
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "n-2", pushedAt: null } }),
    );
  });
});
