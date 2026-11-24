import { describe, expect, it } from "vitest";
import {
  isPrimaryBot,
  isPrimaryBotName,
  isReservedPrimaryBotName,
  LEGACY_PRIMARY_BOT_NAMES,
  PRIMARY_BOT_NAME,
  PRIMARY_BOT_SPAWN_KEY,
} from "./primary-bot.js";

describe("the main bot", () => {
  it("is called Orbe", () => {
    expect(PRIMARY_BOT_NAME).toBe("Orbe");
    expect(LEGACY_PRIMARY_BOT_NAMES).toEqual(["Orb", "Chief"]);
  });

  it("is the bot onboarding created, whatever it is named now", () => {
    expect(isPrimaryBot({ spawnKey: PRIMARY_BOT_SPAWN_KEY })).toBe(true);
  });

  it("is no other bot", () => {
    expect(isPrimaryBot({ spawnKey: null })).toBe(false);
    expect(isPrimaryBot({})).toBe(false);
    expect(isPrimaryBot({ spawnKey: "abc:spawn_bot:123" })).toBe(false);
  });

  it("recognizes Orbe and legacy primary names case-insensitively", () => {
    expect(isPrimaryBotName("Orbe")).toBe(true);
    expect(isPrimaryBotName("  orbe  ")).toBe(true);
    expect(isPrimaryBotName("Orb")).toBe(true);
    expect(isPrimaryBotName("Chief")).toBe(true);
    expect(isPrimaryBotName("Scout")).toBe(false);
    expect(isPrimaryBotName("")).toBe(false);
    expect(isPrimaryBotName(null)).toBe(false);
  });

  it("reserves Orbe and Orb exclusively for the primary orchestrator", () => {
    expect(isReservedPrimaryBotName("Orbe")).toBe(true);
    expect(isReservedPrimaryBotName("ORBE")).toBe(true);
    expect(isReservedPrimaryBotName("Orb")).toBe(true);
    expect(isReservedPrimaryBotName("  orb ")).toBe(true);
    expect(isReservedPrimaryBotName("SDR Outbound")).toBe(false);
    expect(isReservedPrimaryBotName("Chief")).toBe(false);
    expect(isReservedPrimaryBotName("")).toBe(false);
  });
});
