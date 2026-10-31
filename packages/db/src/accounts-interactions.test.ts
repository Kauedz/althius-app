import { describe, expect, it, vi } from "vitest";
import { createInteraction } from "./accounts-interactions.js";

const NOW = new Date("2026-10-31T12:00:00.000Z");

function prismaWith(sequenceUpdate = vi.fn(async () => ({ count: 1 }))) {
  return {
    sequenceUpdate,
    prisma: {
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: null })) },
      targetContact: { findFirst: vi.fn(async () => ({ id: "c-1" })) },
      targetInteraction: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          id: "i-1",
          createdAt: NOW,
          ...data,
        })),
      },
      targetSequence: { updateMany: sequenceUpdate },
    } as never,
  };
}

const record = (kind: "email_received" | "email_sent" | "call" | "meeting" | "message_sent") =>
  ({ accountId: "acc-1", kind }) as const;

describe("what an interaction does to the account's sequence", () => {
  it("pauses the active sequence when an e-mail is received", async () => {
    const { prisma, sequenceUpdate } = prismaWith();
    const result = await createInteraction(prisma, "ws", record("email_received"), {});
    expect(result.ok).toBe(true);
    expect(sequenceUpdate).toHaveBeenCalledWith({
      where: { accountId: "acc-1", spaceId: "ws", status: "active" },
      data: { status: "paused", pauseReason: "replied" },
    });
  });

  it("ends the sequence that is still going when a meeting is recorded", async () => {
    const { prisma, sequenceUpdate } = prismaWith();
    await createInteraction(prisma, "ws", record("meeting"), {});
    expect(sequenceUpdate).toHaveBeenCalledWith({
      where: { accountId: "acc-1", spaceId: "ws", status: { in: ["active", "paused"] } },
      data: { status: "ended", endedBy: "meeting" },
    });
  });

  it.each(["email_sent", "call", "message_sent"] as const)(
    "leaves the sequence alone for %s",
    async (kind) => {
      const { prisma, sequenceUpdate } = prismaWith();
      await createInteraction(prisma, "ws", record(kind), {});
      expect(sequenceUpdate).not.toHaveBeenCalled();
    },
  );

  it("does not touch a sequence when the interaction is refused", async () => {
    const { sequenceUpdate } = prismaWith();
    const prisma = {
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: NOW })) },
      targetSequence: { updateMany: sequenceUpdate },
    } as never;
    const result = await createInteraction(prisma, "ws", record("email_received"), {});
    expect(result.ok).toBe(false);
    expect(sequenceUpdate).not.toHaveBeenCalled();
  });
});
