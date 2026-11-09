import { describe, expect, it, vi } from "vitest";
import { createSignal } from "./accounts.js";
import {
  claimProbeForSend,
  formatProbeWait,
  markProbeNoWhatsApp,
  probeLimitFor,
  probeMetrics,
  proposeProbe,
  scoreProbe,
  toProbeDto,
} from "./signal-probes.js";

const NOW = new Date("2026-11-05T15:00:00.000Z");

describe("hidden-customer limits", () => {
  it("stops at ten tests a month in the workspace", async () => {
    const prisma = {
      signalProbe: { count: vi.fn(async () => 10), findFirst: vi.fn(async () => null) },
    } as never;
    expect(await probeLimitFor(prisma, "ws", "acc-1", NOW)).toBe("monthly_limit");
  });

  it("tests the same account once in 90 days", async () => {
    const findFirst = vi.fn(async () => ({ id: "old" }));
    const prisma = { signalProbe: { count: vi.fn(async () => 3), findFirst } } as never;
    expect(await probeLimitFor(prisma, "ws", "acc-1", NOW)).toBe("account_cooldown");
    const where = (findFirst.mock.calls[0] as unknown as [{ where: { sentAt: { gte: Date } } }])[0]
      .where;
    expect(NOW.getTime() - where.sentAt.gte.getTime()).toBe(90 * 24 * 60 * 60 * 1000);
  });

  it("lets a test go when both limits allow", async () => {
    const prisma = {
      signalProbe: { count: vi.fn(async () => 9), findFirst: vi.fn(async () => null) },
    } as never;
    expect(await probeLimitFor(prisma, "ws", "acc-1", NOW)).toBeNull();
  });
});

describe("sending an approved test", () => {
  it("claims a proposed test once, with the message the person approved", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const prisma = { signalProbe: { updateMany } } as never;
    expect(
      await claimProbeForSend(
        prisma,
        { spaceId: "ws", id: "pr-1", userId: "u1", message: "Oi" },
        NOW,
      ),
    ).toBe(true);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "pr-1", spaceId: "ws", status: { in: ["proposed", "no_whatsapp"] } },
      data: expect.objectContaining({ status: "sent", message: "Oi", approvedByUserId: "u1" }),
    });
  });

  it("sends a test set aside for having no WhatsApp to the other number the person gave", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const prisma = { signalProbe: { updateMany } } as never;
    await claimProbeForSend(
      prisma,
      { spaceId: "ws", id: "pr-1", userId: "u1", message: "Oi", toPhone: "5511912345678" },
      NOW,
    );
    expect(updateMany).toHaveBeenCalledWith({
      where: expect.anything(),
      data: expect.objectContaining({ status: "sent", toPhone: "5511912345678" }),
    });
  });

  it("keeps the number checked and the edited text when it has no WhatsApp", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    await markProbeNoWhatsApp({ signalProbe: { updateMany } } as never, {
      spaceId: "ws",
      id: "pr-1",
      toPhone: "551133334444",
      message: "Oi, editado",
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "pr-1", spaceId: "ws", status: { in: ["proposed", "no_whatsapp"] } },
      data: { status: "no_whatsapp", toPhone: "551133334444", message: "Oi, editado" },
    });
  });
});

describe("drafting a test", () => {
  const prismaFor = (create: ReturnType<typeof vi.fn>) =>
    ({
      targetAccount: { findFirst: vi.fn(async () => ({ name: "Loja X" })) },
      signalProbe: { count: vi.fn(async () => 0), findFirst: vi.fn(async () => null), create },
    }) as never;
  const draft = {
    spaceId: "ws",
    accountId: "acc-1",
    toPhone: "551133334444",
    message: "Oi",
    userId: "u1",
  };
  const row = (data: Record<string, unknown>) => ({
    id: "pr-1",
    createdAt: NOW,
    sentAt: null,
    firstReplyAt: null,
    replies: [],
    score: null,
    summary: null,
    signalId: null,
    ...data,
  });

  it("sets aside a number the bridge says has no WhatsApp", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => row(data));
    const result = await proposeProbe(prismaFor(create), { ...draft, onWhatsApp: false }, NOW);
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: "no_whatsapp" }),
    });
    expect(result.ok && result.probe.status).toBe("no_whatsapp");
  });

  it("drafts it for approval when the number has WhatsApp or could not be checked", async () => {
    for (const onWhatsApp of [true, null]) {
      const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => row(data));
      await proposeProbe(prismaFor(create), { ...draft, onWhatsApp }, NOW);
      expect(create).toHaveBeenCalledWith({
        data: expect.objectContaining({ status: "proposed" }),
      });
    }
  });
});

describe("scoring a test", () => {
  const sentAt = new Date("2026-11-04T12:00:00.000Z");
  const firstReplyAt = new Date("2026-11-04T12:42:00.000Z");
  const row = {
    id: "pr-1",
    spaceId: "ws",
    accountId: "acc-1",
    status: "replied",
    sentAt,
    firstReplyAt,
    replies: [
      { at: firstReplyAt.toISOString(), text: "Olá! Temos sim, posso te mandar a tabela?" },
      { at: "2026-11-04T13:00:00.000Z", text: "Conseguiu ver?" },
    ],
  };

  it("measures the first answer from the timestamps", () => {
    expect(probeMetrics(row as never)).toEqual({ firstReplyMinutes: 42, replies: 2 });
  });

  it("records the result as a lead-oculto signal with the exchange as evidence", async () => {
    const signalCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "sig-1",
      ...data,
    }));
    const probeUpdate = vi.fn(async () => ({}));
    const prisma = {
      signalProbe: { findFirst: vi.fn(async () => row), update: probeUpdate },
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1" })) },
      targetAccountSignal: { findFirst: vi.fn(async () => null), create: signalCreate },
    } as never;
    const result = await scoreProbe(prisma, {
      spaceId: "ws",
      id: "pr-1",
      quality: 4,
      followedUp: true,
      summary: "Respondeu rápido e ofereceu a tabela.",
      personalized: true,
      createdByBotId: "bot-1",
    });
    expect(result).toEqual({
      ok: true,
      score: {
        firstReplyMinutes: 42,
        replies: 2,
        quality: 4,
        followedUp: true,
        firstAutoReplySeconds: null,
        firstHumanReplySeconds: 42 * 60,
        automated: false,
        automaticReplies: [],
        verdict: "good",
        conversive: true,
        personalized: true,
        automationEvidence: null,
      },
    });
    expect(signalCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        typeId: "lead-oculto",
        detector: "active-probe",
        dedupeKey: "probe:pr-1",
        snippet: "Olá! Temos sim, posso te mandar a tabela?",
        publishedAt: sentAt,
        confidence: 1,
      }),
    });
    expect(probeUpdate).toHaveBeenCalledWith({
      where: { id: "pr-1" },
      data: expect.objectContaining({ status: "scored", signalId: "sig-1" }),
    });
  });

  it("scores a test nobody answered without a quality", async () => {
    const prisma = {
      signalProbe: {
        findFirst: vi.fn(async () => ({ ...row, status: "sent", firstReplyAt: null, replies: [] })),
        update: vi.fn(async () => ({})),
      },
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1" })) },
      targetAccountSignal: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(async () => ({ id: "sig-2" })),
      },
    } as never;
    const result = await scoreProbe(prisma, {
      spaceId: "ws",
      id: "pr-1",
      quality: 5,
      followedUp: true,
      summary: "Sem resposta.",
    });
    expect(result).toEqual({
      ok: true,
      score: {
        firstReplyMinutes: null,
        replies: 0,
        quality: null,
        followedUp: false,
        firstAutoReplySeconds: null,
        firstHumanReplySeconds: null,
        automated: false,
        automaticReplies: [],
        verdict: null,
        conversive: false,
        personalized: false,
        automationEvidence: null,
      },
    });
  });

  describe("when a bot answers first", () => {
    const message = "Oi! Vocês têm o modelo X200 em estoque? Qual o prazo de entrega?";
    const botAt = new Date(sentAt.getTime() + 3_000);
    const humanAt = new Date(sentAt.getTime() + (2 * 60 + 10) * 60_000);
    const botRow = {
      ...row,
      message,
      firstReplyAt: botAt,
      replies: [
        {
          at: botAt.toISOString(),
          text: "Olá! Seja bem-vindo à Loja X 😊\n1 - Vendas\n2 - Suporte\nDigite 1 para falar com vendas.",
        },
        { at: humanAt.toISOString(), text: "Oi, tudo bem? Como posso ajudar?" },
      ],
    };
    const prismaWith = (probe: unknown, create = vi.fn(async () => ({ id: "sig-3" }))) => ({
      prisma: {
        signalProbe: { findFirst: vi.fn(async () => probe), update: vi.fn(async () => ({})) },
        targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1" })) },
        targetAccountSignal: { findFirst: vi.fn(async () => null), create },
      } as never,
      create,
    });

    it("flags the automated service, times the person apart and costs points", async () => {
      const { prisma, create } = prismaWith(botRow);
      const result = await scoreProbe(prisma, {
        spaceId: "ws",
        id: "pr-1",
        quality: 4,
        followedUp: false,
        summary: "Menu automático e humano genérico depois de 2 h.",
      });
      expect(result).toEqual({
        ok: true,
        score: expect.objectContaining({
          automated: true,
          firstAutoReplySeconds: 3,
          firstHumanReplySeconds: 7800,
          personalized: false,
          automationEvidence: expect.stringContaining("menu"),
          // 4, minus one for the bot, and no more than 3 when nothing used the question.
          quality: 3,
        }),
      });
      expect(create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          phrase:
            "Atendimento automatizado: bot respondeu em 3 s · humano em 2 h 10 min · sem personalização · regular · simples, sem conversão",
        }),
      });
    });

    it("takes the bot's word over the hints and keeps its evidence", async () => {
      const { prisma } = prismaWith(botRow);
      const result = await scoreProbe(prisma, {
        spaceId: "ws",
        id: "pr-1",
        quality: 5,
        followedUp: false,
        summary: "Resumo.",
        automaticReplies: [0],
        personalized: true,
        automationEvidence: "menu digite 1 em 3 s",
      });
      expect(result.ok && result.score).toMatchObject({
        automated: true,
        personalized: true,
        automationEvidence: "menu digite 1 em 3 s",
        quality: 4,
      });
    });

    it("scores at most 2 when no person answered within the window", async () => {
      const { prisma, create } = prismaWith({ ...botRow, replies: [botRow.replies[0]] });
      const result = await scoreProbe(prisma, {
        spaceId: "ws",
        id: "pr-1",
        quality: 5,
        followedUp: false,
        summary: "Só o bot.",
      });
      expect(result.ok && result.score).toMatchObject({
        automated: true,
        firstHumanReplySeconds: null,
        quality: 2,
      });
      expect(create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          phrase:
            "Atendimento automatizado: bot respondeu em 3 s · nenhum humano em 24 h · sem personalização · ruim · simples, sem conversão",
        }),
      });
    });

    it("says whether the answer converts apart from whether they wrote again, and keeps which replies were the bot's", async () => {
      const { prisma, create } = prismaWith(botRow);
      const result = await scoreProbe(prisma, {
        spaceId: "ws",
        id: "pr-1",
        quality: 5,
        followedUp: false,
        conversive: true,
        summary: "Menu e depois ofereceu orçamento.",
        automaticReplies: [0],
        personalized: true,
      });
      expect(result.ok && result.score).toMatchObject({
        automaticReplies: [0],
        verdict: "good",
        conversive: true,
        followedUp: false,
      });
      expect(create).toHaveBeenCalledWith({
        data: expect.objectContaining({ phrase: expect.stringContaining("bom · conversivo") }),
      });
    });
  });

  describe("the test as the screen reads it", () => {
    it("lists the company's replies with how long each took and which ones were the bot's", () => {
      const sent = new Date("2026-11-05T12:00:00.000Z");
      const dto = toProbeDto({
        id: "pr-1",
        accountId: "acc-1",
        toPhone: "5511999990000",
        message: "Oi",
        status: "scored",
        createdAt: sent,
        sentAt: sent,
        firstReplyAt: new Date(sent.getTime() + 3_000),
        replies: [
          { at: new Date(sent.getTime() + 3_000).toISOString(), text: "Menu" },
          { at: new Date(sent.getTime() + 600_000).toISOString(), text: "Posso ajudar?" },
        ],
        score: { replies: 2, automaticReplies: [0] },
        summary: null,
        account: { name: "Acme" },
      } as never);
      expect(dto.replies).toEqual([
        { at: expect.any(String), text: "Menu", secondsAfter: 3, automatic: true },
        { at: expect.any(String), text: "Posso ajudar?", secondsAfter: 600, automatic: false },
      ]);
    });
  });

  it("writes waits as people read them", () => {
    expect([3, 59, 60, 12 * 60, 3600, 7800].map(formatProbeWait)).toEqual([
      "3 s",
      "59 s",
      "1 min",
      "12 min",
      "1 h",
      "2 h 10 min",
    ]);
  });
});

describe("a signal found again", () => {
  it("is the same signal, not a second one", async () => {
    const existing = { id: "sig-1", accountId: "acc-1", dedupeKey: "news:abc" };
    const create = vi.fn();
    const prisma = {
      targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1" })) },
      targetAccountSignal: { findFirst: vi.fn(async () => existing), create },
    } as never;
    const result = await createSignal(
      prisma,
      "ws",
      { accountId: "acc-1", phrase: "Rodada série A", dedupeKey: "news:abc" },
      { createdByBotId: "bot-1" },
    );
    expect(result).toEqual({ ok: true, value: existing, duplicate: true });
    expect(create).not.toHaveBeenCalled();
  });
});
