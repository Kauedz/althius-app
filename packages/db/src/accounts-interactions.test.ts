import { describe, expect, it, vi } from "vitest";
import { createInteraction, toInteractionDto } from "./accounts-interactions.js";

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

describe("where an interaction happened", () => {
  it("keeps the channel it was recorded with", async () => {
    const { prisma } = prismaWith();
    const result = await createInteraction(
      prisma,
      "ws",
      { accountId: "acc-1", kind: "message_received", channel: "whatsapp" },
      {},
    );
    expect(result.ok && result.value.channel).toBe("whatsapp");
  });

  it("answers null for one recorded without a channel or with one it does not know", () => {
    const row = {
      id: "i-1",
      accountId: "acc-1",
      contactId: null,
      kind: "message_received",
      occurredAt: NOW,
      note: null,
    } as never;
    expect(toInteractionDto({ ...(row as object), channel: null } as never).channel).toBeNull();
    expect(toInteractionDto({ ...(row as object), channel: "pigeon" } as never).channel).toBeNull();
    expect(toInteractionDto({ ...(row as object), channel: "linkedin" } as never).channel).toBe(
      "linkedin",
    );
  });
});
