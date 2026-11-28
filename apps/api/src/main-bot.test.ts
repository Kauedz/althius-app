import { PRIMARY_BOT_SPAWN_KEY } from "@althius/contracts";
import { ORPCError } from "@orpc/server";
import { describe, expect, it } from "vitest";
import {
  refuseMainBot,
  refuseMainBotDuplicate,
  refuseMainBotInstructions,
  refuseReservedPrimaryBotName,
} from "./routes/bots.js";

describe("refuseMainBot", () => {
  it("refuses the bot onboarding created, whatever its name", () => {
    expect(() => refuseMainBot({ spawnKey: PRIMARY_BOT_SPAWN_KEY })).toThrow(ORPCError);
    try {
      refuseMainBot({ spawnKey: PRIMARY_BOT_SPAWN_KEY });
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

describe("refuseMainBotDuplicate", () => {
  it("refuses duplicating the primary orchestrator bot (Orbe)", () => {
    expect(() => refuseMainBotDuplicate({ spawnKey: PRIMARY_BOT_SPAWN_KEY })).toThrow(ORPCError);
    try {
      refuseMainBotDuplicate({ spawnKey: PRIMARY_BOT_SPAWN_KEY });
    } catch (error) {
      expect(error).toMatchObject({
        code: "BAD_REQUEST",
        message: "The main bot cannot be duplicated.",
      });
    }
  });

  it("allows duplicating specialist bots", () => {
    expect(() => refuseMainBotDuplicate({ spawnKey: null })).not.toThrow();
    expect(() => refuseMainBotDuplicate({ spawnKey: "x:spawn_bot:1" })).not.toThrow();
  });
});

describe("refuseReservedPrimaryBotName", () => {
  it("blocks creating a specialist bot named Orbe or Orb", () => {
    for (const name of ["Orbe", "orbe", "Orb", "  ORB  "]) {
      expect(() => refuseReservedPrimaryBotName({ name })).toThrow(ORPCError);
      expect(() => refuseReservedPrimaryBotName({ name, spawnKey: "abc:spawn_bot:1" })).toThrow(
        ORPCError,
      );
    }
  });

  it("allows onboarding to create the primary Orbe bot with PRIMARY_BOT_SPAWN_KEY", () => {
    expect(() =>
      refuseReservedPrimaryBotName({ name: "Orbe", spawnKey: PRIMARY_BOT_SPAWN_KEY }),
    ).not.toThrow();
  });

  it("allows specialist bots with non-reserved names", () => {
    expect(() => refuseReservedPrimaryBotName({ name: "SDR Outbound" })).not.toThrow();
    expect(() => refuseReservedPrimaryBotName({ name: "Scout" })).not.toThrow();
  });
});

describe("refuseMainBotInstructions", () => {
  it("refuses any change to the Orbe's instructions, even an empty one", () => {
    expect(() => refuseMainBotInstructions({ spawnKey: PRIMARY_BOT_SPAWN_KEY }, "x")).toThrow(
      ORPCError,
    );
    expect(() => refuseMainBotInstructions({ spawnKey: PRIMARY_BOT_SPAWN_KEY }, "")).toThrow(
      ORPCError,
    );
  });

  it("lets the Orbe's other settings change, and any other bot's instructions", () => {
    expect(() =>
      refuseMainBotInstructions({ spawnKey: PRIMARY_BOT_SPAWN_KEY }, undefined),
    ).not.toThrow();
    expect(() => refuseMainBotInstructions({ spawnKey: null }, "new")).not.toThrow();
  });
});
