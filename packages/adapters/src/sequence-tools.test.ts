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
  account: { id: "acc-1", name: "Acme", domain: "acme.test", archivedAt: null },
  createdByBot: { name: "Chief" },
  createdByUser: null,
  ...overrides,
});

// An account with someone to reach, which a sequence needs; a test can give its own contacts.
const reachableContacts = {
  findMany: vi.fn(async () => [
    {
      id: "c-1",
      email: "ana@acme.test",
      phone: null,
      linkedinUrl: null,
      whatsappStatus: null,
      handles: [],
    },
  ]),
};

function deps(prisma: Record<string, unknown>) {
  const onAccountChange = vi.fn(async () => {});
  return {
    deps: { prisma: { targetContact: reachableContacts, ...prisma }, onAccountChange } as never,
    onAccountChange,
  };
}

const steps = Array.from({ length: 5 }, (_, i) => ({
  channel: "email",
  title: `Intro ${i + 1}`,
  subject: `Hello ${i + 1}`,
  body: `Hi there ${i + 1}`,
}));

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

  it("3 passos numa conta de 'Indústria de embalagens' é recusado com recommended", async () => {
    const threeSteps = Array.from({ length: 3 }, (_, i) => ({
      channel: "email",
      title: `Intro ${i + 1}`,
      subject: `Hello ${i + 1}`,
      body: `Hi ${i + 1}`,
    }));
    const { deps: d } = deps({
      targetAccount: {
        findFirst: vi.fn(async () => ({
          id: "acc-1",
          name: "Empresa Exemplo",
          segment: "Indústria de embalagens",
          archivedAt: null,
        })),
      },
      targetSequence: { findFirst: vi.fn(async () => null), create: vi.fn() },
    });
    const result = await sequencePropose(d, {
      spaceId: "ws",
      accountId: "acc-1",
      name: "Short proposal",
      steps: threeSteps,
      ...creator,
    });
    expect(result).toHaveProperty("error");
    expect(result.error).toContain("needs at least 6 steps");
    expect(result).toHaveProperty("recommended");
    expect((result as { recommended: unknown[] }).recommended).toHaveLength(7);
  });

  it("6 passos numa conta de 'Indústria de embalagens' é aceito", async () => {
    const sixSteps = Array.from({ length: 6 }, (_, i) => ({
      channel: "email",
      title: `Intro ${i + 1}`,
      subject: `Hello ${i + 1}`,
      body: `Hi ${i + 1}`,
    }));
    const create = vi.fn(async () => sequenceRow());
    const { deps: d } = deps({
      targetAccount: {
        findFirst: vi.fn(async () => ({
          id: "acc-1",
          name: "Empresa Exemplo",
          segment: "Indústria de embalagens",
          archivedAt: null,
        })),
      },
      targetSequence: { findFirst: vi.fn(async () => null), create },
    });
    const result = await sequencePropose(d, {
      spaceId: "ws",
      accountId: "acc-1",
      name: "Full proposal",
      steps: sixSteps,
      ...creator,
    });
    expect(result).not.toHaveProperty("error");
    expect(result).toMatchObject({ sequence: { id: "seq-1" } });
  });

  it("3 passos com shortOnPurpose: true é aceito", async () => {
    const threeSteps = Array.from({ length: 3 }, (_, i) => ({
      channel: "email",
      title: `Intro ${i + 1}`,
      subject: `Hello ${i + 1}`,
      body: `Hi ${i + 1}`,
    }));
    const create = vi.fn(async () => sequenceRow());
    const { deps: d } = deps({
      targetAccount: {
        findFirst: vi.fn(async () => ({
          id: "acc-1",
          name: "Empresa Exemplo",
          segment: "Indústria de embalagens",
          archivedAt: null,
        })),
      },
      targetSequence: { findFirst: vi.fn(async () => null), create },
    });
    const result = await sequencePropose(d, {
      spaceId: "ws",
      accountId: "acc-1",
      name: "Intentional short proposal",
      steps: threeSteps,
      shortOnPurpose: true,
      ...creator,
    });
    expect(result).not.toHaveProperty("error");
    expect(result).toMatchObject({ sequence: { id: "seq-1" } });
  });

  it("o resultado traz scheduleAdvice", async () => {
    const sixSteps = Array.from({ length: 6 }, (_, i) => ({
      channel: "email",
      title: `Intro ${i + 1}`,
      subject: `Hello ${i + 1}`,
      body: `Hi ${i + 1}`,
    }));
    const fullRow = sequenceRow({
      steps: sixSteps.map((s, i) => ({
        id: `st-${i + 1}`,
        order: i + 1,
        channel: s.channel,
        linkedinKind: "message",
        delayDays: i === 0 ? 0 : 2,
        subject: s.subject,
        body: s.body,
        status: "pending",
        sentAt: null,
        contact: null,
      })),
    });
    const create = vi.fn(async () => fullRow);
    const { deps: d } = deps({
      targetAccount: {
        findFirst: vi.fn(async () => ({
          id: "acc-1",
          name: "Empresa Exemplo",
          segment: "Indústria de embalagens",
          archivedAt: null,
        })),
      },
      targetSequence: {
        findFirst: vi.fn(async ({ where }: { where: { status?: string } }) => {
          if (where?.status === "proposed") return fullRow;
          return null;
        }),
        findMany: vi.fn(async () => []),
        create,
      },
      targetSequenceStep: {
        findMany: vi.fn(async () => []),
      },
    });
    const result = (await sequencePropose(d, {
      spaceId: "ws",
      accountId: "acc-1",
      name: "Advice proposal",
      steps: sixSteps,
      ...creator,
    })) as {
      scheduleAdvice?: { startsOn: string; guidance: string; pushesOtherSequences: number };
    };

    expect(result.scheduleAdvice).toBeDefined();
    expect(result.scheduleAdvice!.startsOn).toBeDefined();
    expect(result.scheduleAdvice!.guidance).toContain("Nothing to warn about");
    expect(result.scheduleAdvice!.pushesOtherSequences).toBe(0);
  });

  it("falha de previewApproval não derruba a proposta", async () => {
    const create = vi.fn(async () => sequenceRow());
    const { deps: d } = deps({
      targetAccount: {
        findFirst: vi.fn(async () => ({
          id: "acc-1",
          name: "Acme",
          archivedAt: null,
        })),
      },
      targetSequence: {
        findFirst: vi.fn(async ({ where }: { where: { status?: string } }) => {
          if (where?.status === "proposed") throw new Error("DB connection failure in preview");
          return null;
        }),
        create,
      },
    });
    const result = await sequencePropose(d, {
      spaceId: "ws",
      accountId: "acc-1",
      name: "Acme outreach",
      steps,
      ...creator,
    });
    expect(result).toMatchObject({ sequence: { id: "seq-1", status: "proposed" } });
    expect(result).not.toHaveProperty("scheduleAdvice");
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
