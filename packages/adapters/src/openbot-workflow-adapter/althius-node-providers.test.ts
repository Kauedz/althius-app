import { describe, expect, it } from "vitest";
import { createAlthiusNodeProviders } from "./althius-node-providers.js";

function sequencePrisma() {
  const sequence = {
    id: "seq-1",
    accountId: "account-1",
    status: "active",
    approvedByUserId: "user-1",
    outcomes: { connection_accepted: "yes" },
    steps: [
      {
        id: "invite",
        order: 1,
        channel: "linkedin",
        linkedinKind: "connection",
        status: "pending",
        scheduledAt: null,
        condition: null,
        branch: null,
        title: "Convite",
      },
      {
        id: "message",
        order: 2,
        channel: "linkedin",
        linkedinKind: "message",
        status: "pending",
        scheduledAt: null,
        condition: "connection_accepted",
        branch: "yes",
        title: "Mensagem depois do aceite",
      },
    ],
  };
  return {
    targetSequence: {
      findFirst: async () => sequence,
      findMany: async () => [sequence],
    },
    targetSequenceStep: {
      findFirst: async () => null,
      updateMany: async () => ({ count: 1 }),
    },
  } as never;
}

describe("provedor de passo da cadência", () => {
  it("seleciona a mensagem LinkedIn depois do aceite, não o convite", async () => {
    const providers = createAlthiusNodeProviders({ prisma: sequencePrisma() });
    const result = await providers.runAccountAction({
      spaceId: "space-1",
      action: "cadence_step",
      config: {
        channel: "linkedin",
        linkedinKind: "message",
        condition: "connection_accepted",
        branch: "yes",
      },
      upstream: { accountId: "account-1" },
    });

    expect(result.json).toMatchObject({ stepId: "message", prepared: true });
    expect(result.text).toContain("Mensagem depois do aceite");
  });
});
