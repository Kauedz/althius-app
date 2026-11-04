import { ORPCError } from "@orpc/server";
import { describe, expect, it } from "vitest";
import { refuseMainBot } from "./routes/bots.js";

describe("refuseMainBot", () => {
  it("refuses the bot onboarding created, whatever its name", () => {
    expect(() => refuseMainBot({ spawnKey: "onboarding:first" })).toThrow(ORPCError);
    try {
      refuseMainBot({ spawnKey: "onboarding:first" });
    } catch (error) {
      expect(error).toMatchObject({
        code: "BAD_REQUEST",
        message: "The main bot cannot be archived or deleted.",
      });
    }
  });

  it("lets any other bot be archived or deleted", () => {
    expect(() => refuseMainBot({ spawnKey: null })).not.toThrow();
    expect(() => refuseMainBot({ spawnKey: "x:spawn_bot:1" })).not.toThrow();
    expect(() => refuseMainBot({})).not.toThrow();
  });
});
