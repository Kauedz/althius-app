import { describe, expect, it, vi } from "vitest";
import { replanAfterChange } from "./sequence-replan.js";

const NOW = new Date("2026-11-09T13:00:00.000Z");
const deps = { prisma: {} as never };

describe("replanAfterChange", () => {
  it("plans again for the person who approved the sequence, in its space, as of now", async () => {
    const replan = vi.fn(async () => ({ limitHits: [] }));
    await replanAfterChange(deps, "ws", { approvedByUserId: "u1" }, { now: NOW, replan });
    expect(replan).toHaveBeenCalledWith(deps.prisma, {
      spaceId: "ws",
      userId: "u1",
      now: NOW,
      hasAccount: expect.any(Function),
    });
  });

  it("leaves a sequence nobody approved without an agenda", async () => {
    const replan = vi.fn(async () => ({ limitHits: [] }));
    await replanAfterChange(deps, "ws", { approvedByUserId: null }, { now: NOW, replan });
    expect(replan).not.toHaveBeenCalled();
  });

  it("asks the app which accounts the person connected, when it knows", async () => {
    const senderAvailability = vi.fn(async () => false);
    const replan = vi.fn(
      async (
        _prisma: unknown,
        input: {
          hasAccount: (spaceId: string, userId: string, channel: string) => Promise<boolean>;
        },
      ) => {
        expect(await input.hasAccount("ws", "u1", "whatsapp")).toBe(false);
        return { limitHits: [] };
      },
    );
    await replanAfterChange(
      { ...deps, senderAvailability },
      "ws",
      { approvedByUserId: "u1" },
      { now: NOW, replan: replan as never },
    );
    expect(senderAvailability).toHaveBeenCalledWith("ws", "u1", "whatsapp");
  });
});
