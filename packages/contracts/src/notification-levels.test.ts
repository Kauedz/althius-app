import { describe, expect, it } from "vitest";
import {
  agentNotificationLevel,
  NOTIFICATION_MUTE_CHOICES,
  notificationLevelForEvent,
  notificationsMuted,
} from "./notification-levels.js";

const now = Date.parse("2026-12-03T12:00:00.000Z");

describe("agentNotificationLevel", () => {
  it("uses the space level when the space says nothing or there is no bot", () => {
    expect(agentNotificationLevel("nothing", new Map([["b", "all"]]), "b")).toBe("nothing");
    expect(agentNotificationLevel("needs-me", new Map([["b", "all"]]), null)).toBe("needs-me");
  });
  it("prefers the bot's own level, else the space level", () => {
    expect(agentNotificationLevel("all", new Map([["b", "needs-me"]]), "b")).toBe("needs-me");
    expect(agentNotificationLevel("all", new Map(), "b")).toBe("all");
  });
});

describe("notificationLevelForEvent", () => {
  const base = { level: "all", muted: false, mutedUntil: null } as const;
  it("lets everything through at all, only needs-user events at needs-me", () => {
    expect(notificationLevelForEvent(base, null, "b", false, now)).toBe("all");
    const needsMe = { ...base, level: "needs-me" } as const;
    expect(notificationLevelForEvent(needsMe, null, "b", false, now)).toBeNull();
    expect(notificationLevelForEvent(needsMe, null, "b", true, now)).toBe("needs-me");
  });
  it("stays quiet while muted, and again speaks once a timed mute ends", () => {
    expect(notificationLevelForEvent({ ...base, muted: true }, null, "b", true, now)).toBeNull();
    const ended = { ...base, muted: true, mutedUntil: "2026-12-03T11:00:00.000Z" };
    expect(notificationsMuted(ended, now)).toBe(false);
    expect(notificationLevelForEvent(ended, null, "b", false, now)).toBe("all");
  });
  it("lets a bot set to nothing stay quiet under a space set to all", () => {
    expect(notificationLevelForEvent(base, new Map([["b", "nothing"]]), "b", true, now)).toBeNull();
  });
});

it("offers OpenBot's mute lengths, the last until turned back on", () => {
  expect(NOTIFICATION_MUTE_CHOICES.map((choice) => choice.id)).toEqual([
    "15m",
    "1h",
    "3h",
    "8h",
    "24h",
    "untilTurnedOn",
  ]);
  expect(NOTIFICATION_MUTE_CHOICES.at(-1)?.durationMs).toBeUndefined();
});
