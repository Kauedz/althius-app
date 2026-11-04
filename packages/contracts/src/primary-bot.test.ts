import { describe, expect, it } from "vitest";
import { isPrimaryBot, PRIMARY_BOT_NAME, PRIMARY_BOT_SPAWN_KEY } from "./primary-bot.js";

describe("the main bot", () => {
  it("is called Orb", () => {
    expect(PRIMARY_BOT_NAME).toBe("Orb");
  });

  it("is the bot onboarding created, whatever it is named now", () => {
    expect(isPrimaryBot({ spawnKey: PRIMARY_BOT_SPAWN_KEY })).toBe(true);
  });

  it("is no other bot", () => {
    expect(isPrimaryBot({ spawnKey: null })).toBe(false);
    expect(isPrimaryBot({})).toBe(false);
    expect(isPrimaryBot({ spawnKey: "abc:spawn_bot:123" })).toBe(false);
  });
});
