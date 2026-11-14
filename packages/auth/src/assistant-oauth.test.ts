import { describe, expect, it, vi } from "vitest";
import {
  assistantSpaceFor,
  hashAssistantToken,
  rememberAssistantSpace,
} from "./assistant-oauth.js";

const NOW = new Date("2026-11-01T12:00:00.000Z");

function fakePrisma(spaces: string[], choice?: { value: string; expiresAt: Date }) {
  return {
    spaceMember: {
      findFirst: vi.fn(async ({ where }: { where: { spaceId?: string } }) =>
        where.spaceId === undefined || spaces.includes(where.spaceId) ? { id: "member" } : null,
      ),
      findMany: vi.fn(async () => spaces.map((spaceId) => ({ spaceId })).slice(0, 2)),
    },
    verification: {
      deleteMany: vi.fn(async () => ({ count: 1 })),
      create: vi.fn(async () => ({})),
      findFirst: vi.fn(async ({ where }: { where: { expiresAt: { gt: Date } } }) =>
        choice && choice.expiresAt > where.expiresAt.gt ? choice : null,
      ),
    },
  };
}

describe("hashAssistantToken", () => {
  it("is the same for the same token and differs between tokens, and is not the token", () => {
    expect(hashAssistantToken("abc")).toBe(hashAssistantToken("abc"));
    expect(hashAssistantToken("abc")).not.toBe(hashAssistantToken("abd"));
    expect(hashAssistantToken("abc")).not.toContain("abc");
  });
});

describe("rememberAssistantSpace", () => {
  it("keeps the choice for ten minutes, replacing an earlier one", async () => {
    const prisma = fakePrisma(["space-1", "space-2"]);
    expect(await rememberAssistantSpace(prisma as never, "user-1", "space-2", NOW)).toBe(true);
    expect(prisma.verification.deleteMany).toHaveBeenCalledWith({
      where: { identifier: "assistant-space:user-1" },
    });
    expect(prisma.verification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        identifier: "assistant-space:user-1",
        value: "space-2",
        expiresAt: new Date(NOW.getTime() + 10 * 60_000),
      }),
    });
  });

  it("refuses a space the person does not belong to", async () => {
    const prisma = fakePrisma(["space-1"]);
    expect(await rememberAssistantSpace(prisma as never, "user-1", "space-9", NOW)).toBe(false);
    expect(prisma.verification.create).not.toHaveBeenCalled();
  });
});

describe("assistantSpaceFor", () => {
  it("uses the space just chosen", async () => {
    const prisma = fakePrisma(["space-1", "space-2"], {
      value: "space-2",
      expiresAt: new Date(NOW.getTime() + 60_000),
    });
    expect(await assistantSpaceFor(prisma as never, "user-1", NOW)).toBe("space-2");
  });

  it("ignores a choice that ran out, or whose space the person has since left", async () => {
    const old = fakePrisma(["space-1", "space-2"], {
      value: "space-2",
      expiresAt: new Date(NOW.getTime() - 1),
    });
    expect(await assistantSpaceFor(old as never, "user-1", NOW)).toBeNull();
    const left = fakePrisma(["space-1"], {
      value: "space-2",
      expiresAt: new Date(NOW.getTime() + 60_000),
    });
    expect(await assistantSpaceFor(left as never, "user-1", NOW)).toBeNull();
  });

  it("takes the only space of a person who has one, and guesses nothing for a person who has several", async () => {
    expect(await assistantSpaceFor(fakePrisma(["space-1"]) as never, "user-1", NOW)).toBe(
      "space-1",
    );
    expect(
      await assistantSpaceFor(fakePrisma(["space-1", "space-2"]) as never, "user-1", NOW),
    ).toBeNull();
    expect(await assistantSpaceFor(fakePrisma([]) as never, "user-1", NOW)).toBeNull();
  });
});
