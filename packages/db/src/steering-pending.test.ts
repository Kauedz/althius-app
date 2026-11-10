import { describe, expect, it, vi } from "vitest";
import { hasPendingSteering } from "./events.js";

function prismaWith(row: { id: string } | null) {
  const findFirst = vi.fn(async () => row);
  return { prisma: { steeringMessage: { findFirst } } as never, findFirst };
}

describe("hasPendingSteering", () => {
  it("is true when a message addressed to the run is still unclaimed", async () => {
    const { prisma, findFirst } = prismaWith({ id: "s1" });
    await expect(hasPendingSteering(prisma, { runId: "run-1", botId: "bot-1" })).resolves.toBe(
      true,
    );
    expect(findFirst).toHaveBeenCalledWith({
      where: { runId: "run-1", botId: "bot-1", claimedAt: null },
      select: { id: true },
    });
  });

  it("is false when nothing is waiting", async () => {
    const { prisma } = prismaWith(null);
    await expect(hasPendingSteering(prisma, { runId: "run-1", botId: "bot-1" })).resolves.toBe(
      false,
    );
  });
});
