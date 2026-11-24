import { describe, expect, it, vi } from "vitest";
import { flipBridgedInteraction, toInteractionDto } from "./accounts-interactions.js";

const at = new Date("2026-11-01T10:00:00.000Z");
const row = (overrides: Record<string, unknown> = {}) => ({
  id: "i-1",
  spaceId: "ws",
  accountId: "acc-1",
  contactId: "c-1",
  kind: "message_received",
  channel: "whatsapp",
  occurredAt: at,
  note: "Oi",
  address: null,
  origin: "bridge",
  createdByBotId: null,
  createdByUserId: null,
  createdAt: at,
  ...overrides,
});

function fake(current: ReturnType<typeof row> | null) {
  const update = vi.fn(async ({ data }: { data: { kind: string } }) => ({
    ...(current as object),
    ...data,
  }));
  return {
    update,
    prisma: { targetInteraction: { findFirst: vi.fn(async () => current), update } } as never,
  };
}

describe("flipBridgedInteraction", () => {
  it("moves a bridged message to the other side, both ways", async () => {
    const received = fake(row());
    const first = await flipBridgedInteraction(received.prisma, "ws", "i-1", "u-1");
    expect(first.ok && first.value.kind).toBe("message_sent");

    const sent = fake(row({ kind: "message_sent" }));
    const second = await flipBridgedInteraction(sent.prisma, "ws", "i-1", "u-1");
    expect(second.ok && second.value.kind).toBe("message_received");
  });

  it("leaves alone what a person or a bot wrote down, and what is no message", async () => {
    for (const other of [
      row({ origin: "manual" }),
      row({ origin: "bot", kind: "message_sent" }),
      row({ kind: "call" }),
      row({ kind: "email_received" }),
    ]) {
      const { prisma, update } = fake(other);
      const result = await flipBridgedInteraction(prisma, "ws", "i-1", "u-1");
      expect(result.ok).toBe(false);
      expect(update).not.toHaveBeenCalled();
    }
  });

  it("looks only among what the person may read", async () => {
    const { prisma } = fake(row());
    await flipBridgedInteraction(prisma, "ws", "i-1", "u-2");
    const findFirst = (
      prisma as unknown as { targetInteraction: { findFirst: ReturnType<typeof vi.fn> } }
    ).targetInteraction.findFirst;
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        id: "i-1",
        spaceId: "ws",
        OR: [{ viaUserId: null }, { viaUserId: "u-2" }, { account: { assignedUserId: "u-2" } }],
      },
    });
  });

  it("does not find an interaction of another workspace", async () => {
    const { prisma } = fake(null);
    expect(await flipBridgedInteraction(prisma, "ws", "nope", "u-1")).toEqual({
      ok: false,
      error: "Interaction not found.",
    });
  });
});

describe("who an interaction shows as written by", () => {
  it("names the bot, or the person of the workspace, when there is one", () => {
    expect(toInteractionDto(row({ createdByBot: { name: "Sofia" } }) as never).author).toEqual({
      kind: "bot",
      name: "Sofia",
    });
    expect(toInteractionDto(row({ createdByUser: { name: "Ana" } }) as never).author).toEqual({
      kind: "user",
      name: "Ana",
    });
    expect(toInteractionDto(row() as never).author).toBeNull();
  });
});
