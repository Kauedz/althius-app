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

function crmPrisma(options: { sequenceStatus?: string; outcomes?: Record<string, string> } = {}) {
  const signalQueries: unknown[] = [];
  const scheduled: string[] = [];
  const sequence = {
    id: "seq-1",
    accountId: "account-1",
    status: options.sequenceStatus ?? "active",
    approvedByUserId: options.sequenceStatus === "proposed" ? null : "user-1",
    outcomes: options.outcomes ?? {},
    steps: [
      {
        id: "email-1",
        order: 1,
        channel: "email",
        linkedinKind: "message",
        status: "pending",
        scheduledAt: null,
        condition: null,
        branch: null,
        title: "Primeiro e-mail",
      },
      {
        id: "after-reply",
        order: 2,
        channel: "whatsapp",
        linkedinKind: "message",
        status: "pending",
        scheduledAt: null,
        condition: "replied",
        branch: "yes",
        title: "WhatsApp depois da resposta",
      },
    ],
  };
  const prisma = {
    targetAccountSignal: {
      findMany: async (query: unknown) => {
        signalQueries.push(query);
        return [
          {
            id: "sig-1",
            accountId: "account-1",
            phrase: "Abriu vaga de importação",
            snippet: null,
            account: { name: "Acme" },
          },
        ];
      },
    },
    targetAccount: {
      findMany: async () => [{ id: "account-1" }],
      findFirst: async () => ({
        id: "account-1",
        name: "Acme",
        domain: "acme.com.br",
        stage: "prospect",
      }),
    },
    targetContact: {
      findFirst: async () => ({
        id: "contact-1",
        name: "Ana",
        role: "Compras",
        email: null,
        phone: null,
        linkedinUrl: null,
      }),
    },
    targetSequence: {
      findFirst: async () => sequence,
      findMany: async () => [sequence],
    },
    targetSequenceStep: {
      findFirst: async () => null,
      updateMany: async (query: { where: { id: string } }) => {
        scheduled.push(query.where.id);
        return { count: 1 };
      },
    },
  } as never;
  return { prisma, signalQueries, scheduled };
}

describe("nós do Althius no motor de fluxos", () => {
  it("Sinal filtra pelo tipo escolhido e pela conta", async () => {
    const db = crmPrisma();
    const providers = createAlthiusNodeProviders({ prisma: db.prisma });
    const result = await providers.runAccountAction({
      spaceId: "space-1",
      action: "signal",
      config: { scope: "type", signalTypeId: "vaga-importacao" },
      upstream: { trigger: { accountId: "account-1" } },
    });
    expect(db.signalQueries[0]).toMatchObject({
      where: { spaceId: "space-1", accountId: "account-1", typeId: "vaga-importacao" },
    });
    expect(result.text).toContain("Acme: Abriu vaga de importação");
  });

  it("Sinal com qualquer tipo não filtra por tipo", async () => {
    const db = crmPrisma();
    const providers = createAlthiusNodeProviders({ prisma: db.prisma });
    await providers.runAccountAction({
      spaceId: "space-1",
      action: "signal",
      config: { scope: "all" },
      upstream: {},
    });
    expect((db.signalQueries[0] as { where: Record<string, unknown> }).where).toEqual({
      spaceId: "space-1",
    });
  });

  it("Conta ou contato usa a única conta do espaço e passa os ids adiante", async () => {
    const db = crmPrisma();
    const providers = createAlthiusNodeProviders({ prisma: db.prisma });
    const result = await providers.runAccountAction({
      spaceId: "space-1",
      action: "account",
      config: { contactId: "contact-1" },
      upstream: {},
    });
    expect(result.json).toMatchObject({
      accountId: "account-1",
      contactId: "contact-1",
      sequenceId: "seq-1",
    });
    expect(result.text).toContain('"sequenceId":"seq-1"');
  });

  it("Passo da cadência não prepara nada com a cadência só proposta", async () => {
    const db = crmPrisma({ sequenceStatus: "proposed" });
    const providers = createAlthiusNodeProviders({ prisma: db.prisma });
    const result = await providers.runAccountAction({
      spaceId: "space-1",
      action: "cadence_step",
      config: { channel: "email" },
      upstream: { accountId: "account-1" },
    });
    expect(result.json).toMatchObject({ prepared: false, sequenceStatus: "proposed" });
    expect(db.scheduled).toEqual([]);
  });

  it("Passo da cadência ativa e aprovada fica pronto para o envio de sequências", async () => {
    const db = crmPrisma();
    const providers = createAlthiusNodeProviders({
      prisma: db.prisma,
      now: () => new Date("2026-12-04T12:00:00Z"),
    });
    const result = await providers.runAccountAction({
      spaceId: "space-1",
      action: "cadence_step",
      config: { channel: "email" },
      upstream: { accountId: "account-1" },
    });
    expect(result.json).toMatchObject({ stepId: "email-1", prepared: true });
    expect(db.scheduled).toEqual(["email-1"]);
  });

  it("Passo depois da pergunta espera a resposta", async () => {
    const db = crmPrisma();
    const providers = createAlthiusNodeProviders({ prisma: db.prisma });
    const result = await providers.runAccountAction({
      spaceId: "space-1",
      action: "cadence_step",
      config: { stepId: "after-reply" },
      upstream: { accountId: "account-1" },
    });
    expect(result.json).toMatchObject({ stepId: "after-reply", prepared: false });
    expect(db.scheduled).toEqual([]);
  });

  it("Pergunta da cadência lê a resposta guardada a partir do texto do nó Conta", async () => {
    const answered = createAlthiusNodeProviders({
      prisma: crmPrisma({ outcomes: { replied: "yes" } }).prisma,
    });
    const silent = createAlthiusNodeProviders({
      prisma: crmPrisma({ outcomes: { replied: "no" } }).prisma,
    });
    const upstream = 'Conta: Acme\n{"accountId":"account-1","sequenceId":"seq-1"}';
    await expect(
      answered.evaluateCadenceCheck({
        spaceId: "space-1",
        condition: "replied",
        config: {},
        upstream,
      }),
    ).resolves.toBe(true);
    await expect(
      silent.evaluateCadenceCheck({
        spaceId: "space-1",
        condition: "replied",
        config: {},
        upstream,
      }),
    ).resolves.toBe(false);
  });
});
