import { describe, expect, it, vi } from "vitest";
import { sequenceList, sequencePropose } from "./sequence-tools.js";

const NOW = new Date("2026-10-31T12:00:00.000Z");
const creator = { createdByBotId: "bot-1", createdByUserId: "user-1" };

const sequenceRow = (overrides: Record<string, unknown> = {}) => ({
  id: "seq-1",
  spaceId: "ws",
  accountId: "acc-1",
  name: "Acme outreach",
  status: "proposed",
  pauseReason: null,
  endedBy: null,
  approvedByUserId: null,
  approvedAt: null,
  createdByBotId: "bot-1",
  createdByUserId: "user-1",
  createdAt: NOW,
  updatedAt: NOW,
  steps: [
    {
      id: "st-1",
      spaceId: "ws",
      sequenceId: "seq-1",
      contactId: null,
      order: 1,
      channel: "email",
      delayDays: 0,
      title: "Intro",
      subject: "Hello",
      body: "Hi there",
      status: "pending",
      sentAt: null,
    },
  ],
  account: { name: "Acme", archivedAt: null },
  createdByBot: { name: "Chief" },
  createdByUser: null,
  ...overrides,
});

function deps(prisma: Record<string, unknown>) {
  const onAccountChange = vi.fn(async () => {});
  return { deps: { prisma, onAccountChange } as never, onAccountChange };
}

const steps = [{ channel: "email", title: "Intro", subject: "Hello", body: "Hi there" }];

describe("sequencePropose", () => {
  it("proposes a sequence for the user to approve, never activating it", async () => {
    const create = vi.fn(async () => sequenceRow());
    const { deps: d, onAccountChange } = deps({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: null })) },
      targetSequence: { findFirst: vi.fn(async () => null), create },
    });
    const result = await sequencePropose(d, {
      spaceId: "ws",
      accountId: "acc-1",
      name: "Acme outreach",
      steps,
      ...creator,
    });
    expect(result).toMatchObject({ sequence: { id: "seq-1", status: "proposed" } });
    const args = create.mock.calls[0] as unknown as [
      { data: { status: string; createdByBotId: string } },
    ];
    expect(args[0].data).toMatchObject({ status: "proposed", createdByBotId: "bot-1" });
    expect(onAccountChange).toHaveBeenCalledTimes(1);
  });

  it("refuses a bad step list", async () => {
    const { deps: d } = deps({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: null })) },
      targetSequence: { findFirst: vi.fn(async () => ({ id: "seq-0" })), create: vi.fn() },
    });
    expect(
      await sequencePropose(d, {
        spaceId: "ws",
        accountId: "acc-1",
        name: "x",
        steps: [],
        ...creator,
      }),
    ).toEqual({ error: expect.stringContaining("steps") });
  });

  it("proposes another sequence for an account that already has one", async () => {
    const create = vi.fn(async () => sequenceRow());
    const { deps: d } = deps({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: null })) },
      targetSequence: { findFirst: vi.fn(async () => ({ id: "seq-0" })), create },
    });
    const result = await sequencePropose(d, {
      spaceId: "ws",
      accountId: "acc-1",
      name: "Second",
      steps,
      ...creator,
    });
    expect(result).not.toHaveProperty("error");
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe("sequenceList", () => {
  it("lists an account's sequences", async () => {
    const findMany = vi.fn(async () => [sequenceRow()]);
    const { deps: d } = deps({
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1" })) },
      targetSequence: { findMany },
    });
    const result = (await sequenceList(d, { spaceId: "ws", accountId: "acc-1" })) as {
      sequences: { id: string }[];
    };
    expect(result.sequences.map((sequence) => sequence.id)).toEqual(["seq-1"]);
    expect(await sequenceList(d, { spaceId: "ws", accountId: " " })).toEqual({
      error: "accountId is required.",
    });
  });
});
