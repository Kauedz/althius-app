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

const record = (
  kind: "email_received" | "email_sent" | "call" | "meeting" | "message_sent" | "note",
) => ({ accountId: "acc-1", kind }) as const;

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

  it.each(["email_sent", "call", "message_sent", "note"] as const)(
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

describe("the address an interaction used", () => {
  const contact = {
    id: "c-1",
    email: "ana@acme.com.br",
    phone: "+55 (11) 98765-4321",
    linkedinUrl: "https://www.linkedin.com/in/ana",
    handles: [{ kind: "phone", value: "(11) 3333-4444" }],
  };

  function withContact() {
    const base = prismaWith();
    const handleCreate = vi.fn(async () => ({}));
    const prisma = {
      ...(base.prisma as object),
      targetContact: { findFirst: vi.fn(async () => contact) },
      targetContactHandle: { create: handleCreate },
    } as never;
    return { prisma, handleCreate };
  }

  const message = (address: string, extra: Record<string, unknown> = {}) =>
    ({
      accountId: "acc-1",
      contactId: "c-1",
      kind: "message_sent",
      channel: "whatsapp",
      address,
      ...extra,
    }) as const;

  it("keeps the contact's own way of writing a number typed differently", async () => {
    const { prisma } = withContact();
    const result = await createInteraction(prisma, "ws", message("11987654321"), {});
    expect(result.ok && result.value.address).toBe("+55 (11) 98765-4321");
  });

  it("finds one of the contact's other numbers", async () => {
    const { prisma } = withContact();
    const result = await createInteraction(prisma, "ws", message("+55 11 3333-4444"), {});
    expect(result.ok && result.value.address).toBe("(11) 3333-4444");
  });

  it("refuses an address the contact does not have", async () => {
    const { prisma, handleCreate } = withContact();
    const result = await createInteraction(prisma, "ws", message("(21) 99999-0000"), {});
    expect(result).toEqual({ ok: false, error: "That address is not one of the contact's." });
    expect(handleCreate).not.toHaveBeenCalled();
  });

  it("keeps a new address as one more of the contact's when asked to", async () => {
    const { prisma, handleCreate } = withContact();
    const result = await createInteraction(
      prisma,
      "ws",
      message("(21) 99999-0000", { rememberAddress: true }),
      {},
    );
    expect(result.ok && result.value.address).toBe("(21) 99999-0000");
    expect(handleCreate).toHaveBeenCalledWith({
      data: {
        spaceId: "ws",
        contactId: "c-1",
        kind: "phone",
        value: "(21) 99999-0000",
        label: null,
        position: 1,
      },
    });
  });

  it("does not keep something that is no address", async () => {
    const { prisma, handleCreate } = withContact();
    const result = await createInteraction(
      prisma,
      "ws",
      message("123", { rememberAddress: true }),
      {},
    );
    expect(result.ok).toBe(false);
    expect(handleCreate).not.toHaveBeenCalled();
  });

  it("keeps where a message really went, for a send or a bridged chat", async () => {
    const { prisma, handleCreate } = withContact();
    const result = await createInteraction(prisma, "ws", message("(21) 99999-0000"), {
      trustAddress: true,
    });
    expect(result.ok && result.value.address).toBe("(21) 99999-0000");
    expect(handleCreate).not.toHaveBeenCalled();
  });

  it("checks an e-mail against the contact's e-mails, ignoring case", async () => {
    const { prisma } = withContact();
    const result = await createInteraction(
      prisma,
      "ws",
      { accountId: "acc-1", contactId: "c-1", kind: "email_received", address: "Ana@Acme.com.br" },
      {},
    );
    expect(result.ok && result.value.address).toBe("ana@acme.com.br");
  });

  it("refuses an address without the contact it belongs to", async () => {
    const { prisma } = withContact();
    const result = await createInteraction(
      prisma,
      "ws",
      { accountId: "acc-1", kind: "message_sent", address: "11987654321" },
      {},
    );
    expect(result.ok).toBe(false);
  });

  it("marks who wrote it down", async () => {
    const { prisma } = withContact();
    const result = await createInteraction(prisma, "ws", record("call"), { origin: "manual" });
    expect(result.ok && result.value.origin).toBe("manual");
    expect(result.ok && toInteractionDto(result.value).origin).toBe("manual");
  });

  it("answers null for an origin it does not know and for no address", () => {
    const dto = toInteractionDto({
      id: "i-1",
      accountId: "acc-1",
      contactId: null,
      kind: "note",
      channel: null,
      occurredAt: NOW,
      note: "Conversamos no evento",
      address: null,
      origin: "pigeon",
    } as never);
    expect(dto.origin).toBeNull();
    expect(dto.address).toBeNull();
  });

  it("resolves replied=yes and skips no steps when an active sequence has pending replied branches", async () => {
    const seqUpdateMany = vi.fn(async () => ({ count: 1 }));
    const stepUpdateMany = vi.fn(async () => ({ count: 1 }));
    const prisma = {
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: null })) },
      targetContact: { findFirst: vi.fn(async () => ({ id: "c-1" })) },
      targetInteraction: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          id: "i-1",
          createdAt: NOW,
          ...data,
        })),
      },
      targetSequence: {
        findMany: vi.fn(async () => [
          {
            id: "seq-branch",
            outcomes: {},
            steps: [
              { status: "sent", condition: null, branch: null },
              { status: "pending", condition: "replied", branch: "yes" },
              { status: "pending", condition: "replied", branch: "no" },
            ],
          },
          {
            id: "seq-linear",
            outcomes: {},
            steps: [{ status: "pending", condition: null, branch: null }],
          },
        ]),
        updateMany: seqUpdateMany,
      },
      targetSequenceStep: { updateMany: stepUpdateMany },
    } as never;

    const result = await createInteraction(
      prisma,
      "ws",
      { accountId: "acc-1", kind: "message_received", channel: "whatsapp" },
      {},
    );
    expect(result.ok).toBe(true);
    expect(stepUpdateMany).toHaveBeenCalledWith({
      where: {
        sequenceId: "seq-branch",
        spaceId: "ws",
        status: "pending",
        condition: "replied",
        branch: "no",
      },
      data: { status: "skipped", scheduledAt: null, waitReason: null, waitDetail: null },
    });
    expect(seqUpdateMany).toHaveBeenCalledWith({
      where: { id: "seq-branch", spaceId: "ws", status: "active" },
      data: { outcomes: { replied: "yes" } },
    });
    expect(seqUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["seq-linear"] }, accountId: "acc-1", spaceId: "ws", status: "active" },
      data: { status: "paused", pauseReason: "replied" },
    });
  });
});
