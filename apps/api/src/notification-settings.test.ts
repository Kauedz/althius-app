import { describe, expect, it, vi } from "vitest";
import {
  loadNotificationSettings,
  muteNotifications,
  setBotNotificationLevel,
} from "./notification-settings.js";

const actor = { spaceId: "s1", userId: "u1" };

function fakePrisma(preference: Record<string, unknown> | null, updated = 1) {
  return {
    notificationPreference: {
      findUnique: vi.fn(async () => preference),
      upsert: vi.fn(async () => ({})),
    },
    bot: {
      findMany: vi.fn(async () => [
        {
          id: "b1",
          name: "Ana",
          color: "#123",
          avatarSet: "organic",
          notificationLevel: "needs-me",
        },
        { id: "b2", name: "Rui", color: "#456", avatarSet: "althius", notificationLevel: "bogus" },
      ]),
      updateMany: vi.fn(async () => ({ count: updated })),
    },
  };
}

describe("notification settings", () => {
  it("defaults to all, not muted, and reads only this person's bots in this space", async () => {
    const prisma = fakePrisma(null);
    const result = await loadNotificationSettings(prisma as never, actor);
    expect(result).toMatchObject({ level: "all", muted: false, mutedUntil: null });
    expect(result.bots.map((bot) => bot.level)).toEqual(["needs-me", null]);
    expect(prisma.bot.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { spaceId: "s1", userId: "u1", archivedAt: null } }),
    );
  });

  it("reads a timed mute that already ended as not muted", async () => {
    const now = new Date("2026-12-03T12:00:00.000Z");
    const prisma = fakePrisma({
      level: "nothing",
      muted: true,
      mutedUntil: new Date("2026-12-03T11:00:00.000Z"),
    });
    expect(await loadNotificationSettings(prisma as never, actor, now)).toMatchObject({
      level: "nothing",
      muted: false,
      mutedUntil: null,
    });
  });

  it("mutes for a capped duration on the person's own row", async () => {
    const now = new Date("2026-12-03T12:00:00.000Z");
    const prisma = fakePrisma(null);
    await muteNotifications(prisma as never, actor, 60 * 60_000, now);
    expect(prisma.notificationPreference.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { spaceId_userId: { spaceId: "s1", userId: "u1" } },
        update: { muted: true, mutedUntil: new Date("2026-12-03T13:00:00.000Z") },
      }),
    );
  });

  it("refuses a bot that is not the person's in this space", async () => {
    const prisma = fakePrisma(null, 0);
    await expect(setBotNotificationLevel(prisma as never, actor, "other", "all")).rejects.toThrow();
    expect(prisma.bot.updateMany).toHaveBeenCalledWith({
      where: { id: "other", spaceId: "s1", userId: "u1" },
      data: { notificationLevel: "all" },
    });
  });
});
