import { SequenceSendRefused } from "@althius/adapters";
import type { Actor } from "@althius/contracts";
import { call } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import { approvalsRoutes } from "./approvals.js";
import { createRouterContext } from "./context.js";

const actorA: Actor = {
  userId: "user-1",
  spaceId: "space-a",
  email: "ada@example.com",
  isDeploymentOwner: false,
};

function makeDraftRow(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-11-22T15:00:00.000Z");
  return {
    id: "draft-1",
    spaceId: "space-a",
    accountId: "acc-1",
    contactId: "c-1",
    botId: "bot-1",
    routineId: "rt-1",
    funnelEventId: "ev-1",
    eventType: "inbound_reply",
    idempotencyKey: "draft:rt-1:ev-1",
    mode: "suggest",
    status: "pending",
    channel: "whatsapp",
    channelKey: "whatsapp",
    linkedinKind: "message",
    recipientName: "Ana Silva",
    recipientAddress: "+5511999990000",
    hasSenderAccount: true,
    subject: null,
    body: "Olá Ana, tudo bem? Posso te enviar dois horários amanhã?",
    originalBody: "Olá Ana, tudo bem? Posso te enviar dois horários amanhã?",
    contextSummary: "Resposta inbound de Acme Indústria.",
    missingDataNote: null,
    autoReviewDecision: null,
    autoReviewReason: null,
    usedModel: true,
    modelProvider: "openai",
    modelId: "gpt-4o-mini",
    senderUserId: "user-1",
    approvedByUserId: null,
    approvedAt: null,
    rejectedByUserId: null,
    rejectedAt: null,
    sentAt: null,
    interactionId: null,
    errorMessage: null,
    createdAt: now,
    updatedAt: now,
    account: { name: "Acme Indústria", domain: "acme.com.br" },
    contact: { name: "Ana Silva" },
    bot: { name: "BDR" },
    routine: { name: "Preparar resposta" },
    senderUser: { name: "Ada" },
    approvedByUser: null,
    ...overrides,
  };
}

function baseEnv() {
  return {
    automationsPageEnabled: true,
    agentRuntime: "scripted",
    defaultProvider: "openai",
    defaultModel: "gpt-4o",
    webOrigin: "http://localhost:5173",
    screenProxySecret: "secret",
    sandboxProvider: "fake",
  };
}

describe("approvals.prospectDrafts routes", () => {
  it("lists pending prospect drafts, allows editing before approve, sends via outboundSender, and logs bot interaction", async () => {
    let row = makeDraftRow();
    const sentMessages: unknown[] = [];
    const createdInteractions: Array<Record<string, unknown>> = [];

    const ctx = createRouterContext({
      prisma: {
        prospectReplyDraft: {
          findMany: vi.fn(async () => [row]),
          findFirst: vi.fn(async ({ where }: { where: { id: string; spaceId: string } }) =>
            where.id === row.id && where.spaceId === row.spaceId ? row : null,
          ),
          update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
            row = { ...row, ...data } as typeof row;
            return row;
          }),
          updateMany: vi.fn(
            async ({
              where,
              data,
            }: {
              where: { id: string; status?: string };
              data: Record<string, unknown>;
            }) => {
              if (where.id !== row.id || (where.status && row.status !== where.status)) {
                return { count: 0 };
              }
              row = { ...row, ...data } as typeof row;
              return { count: 1 };
            },
          ),
        },
        targetAccount: {
          findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: null })),
        },
        targetContact: {
          findFirst: vi.fn(async () => ({
            id: "c-1",
            email: null,
            phone: "+5511999990000",
            linkedinUrl: null,
            handles: [],
          })),
        },
        targetInteraction: {
          create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
            const saved = { id: "int-bot-1", ...data, occurredAt: new Date() };
            createdInteractions.push(saved);
            return saved;
          }),
        },
        targetSequence: {
          findMany: vi.fn(async () => []),
          updateMany: vi.fn(async () => ({ count: 0 })),
        },
        funnelTriggerRun: {
          updateMany: vi.fn(async () => ({ count: 1 })),
        },
      } as never,
      outboundSender: {
        send: vi.fn(async (msg) => {
          sentMessages.push(msg);
        }),
      },
      accountEvents: { notify: vi.fn(async () => undefined) } as never,
      env: baseEnv(),
    } as never);

    const routes = approvalsRoutes(ctx);

    const list = await call(
      routes.approvals.prospectDrafts.list,
      { status: "pending" },
      { context: { actor: actorA } as never },
    );
    expect(list).toHaveLength(1);
    expect(list[0]?.accountName).toBe("Acme Indústria");

    const edited = await call(
      routes.approvals.prospectDrafts.update,
      { id: "draft-1", body: "Oi Ana! Tenho terça às 10h ou quarta às 15h. Qual prefere?" },
      { context: { actor: actorA } as never },
    );
    expect(edited.body).toContain("terça às 10h");
    expect(sentMessages).toHaveLength(0);

    const approved = await call(
      routes.approvals.prospectDrafts.approve,
      { id: "draft-1", body: "Oi Ana! Tenho terça às 10h. Fica bom?" },
      { context: { actor: actorA } as never },
    );
    expect(approved.status).toBe("sent");
    expect(approved.interactionId).toBe("int-bot-1");
    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0]).toMatchObject({
      channel: "whatsapp",
      senderUserId: "user-1",
      body: "Oi Ana! Tenho terça às 10h. Fica bom?",
    });
    expect(createdInteractions).toHaveLength(1);
    expect(createdInteractions[0]).toMatchObject({
      kind: "message_sent",
      channel: "whatsapp",
      origin: "bot",
      createdByBotId: "bot-1",
      createdByUserId: "user-1",
    });

    // Approving an already-sent draft again must be refused cleanly.
    await expect(
      call(
        routes.approvals.prospectDrafts.approve,
        { id: "draft-1" },
        { context: { actor: actorA } as never },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(sentMessages).toHaveLength(1);
  });

  it("reverts draft to pending without recording interaction when sender account is missing", async () => {
    let row = makeDraftRow({
      channel: "email",
      recipientAddress: "ana@acme.com.br",
      subject: "Re: Acme",
    });
    const interactionCreate = vi.fn();

    const ctx = createRouterContext({
      prisma: {
        prospectReplyDraft: {
          findFirst: vi.fn(async () => row),
          updateMany: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
            row = { ...row, ...data } as typeof row;
            return { count: 1 };
          }),
        },
        targetInteraction: { create: interactionCreate },
      } as never,
      outboundSender: {
        send: vi.fn(async () => {
          throw new SequenceSendRefused("no_sender_account");
        }),
      },
      accountEvents: { notify: vi.fn(async () => undefined) } as never,
      env: baseEnv(),
    } as never);

    const routes = approvalsRoutes(ctx);
    await expect(
      call(
        routes.approvals.prospectDrafts.approve,
        { id: "draft-1", body: "Oi Ana, tenho dois horários amanhã." },
        { context: { actor: actorA } as never },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    expect(row.status).toBe("pending");
    expect(row.hasSenderAccount).toBe(false);
    expect(interactionCreate).not.toHaveBeenCalled();
  });

  it("rejects a pending draft cleanly without sending", async () => {
    let row = makeDraftRow();
    const send = vi.fn();

    const ctx = createRouterContext({
      prisma: {
        prospectReplyDraft: {
          findFirst: vi.fn(async () => row),
          updateMany: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
            row = { ...row, ...data } as typeof row;
            return { count: 1 };
          }),
        },
        funnelTriggerRun: { updateMany: vi.fn(async () => ({ count: 1 })) },
      } as never,
      outboundSender: { send },
      accountEvents: { notify: vi.fn(async () => undefined) } as never,
      env: baseEnv(),
    } as never);

    const routes = approvalsRoutes(ctx);
    const rejected = await call(
      routes.approvals.prospectDrafts.reject,
      { id: "draft-1", reason: "Prefiro ligar antes" },
      { context: { actor: actorA } as never },
    );
    expect(rejected.status).toBe("rejected");
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses to approve a draft whose body still matches the original bot text", async () => {
    const row = makeDraftRow();
    const send = vi.fn();

    const ctx = createRouterContext({
      prisma: {
        prospectReplyDraft: { findFirst: vi.fn(async () => row) },
      } as never,
      outboundSender: { send },
      accountEvents: { notify: vi.fn(async () => undefined) } as never,
      env: baseEnv(),
    } as never);

    const routes = approvalsRoutes(ctx);
    await expect(
      call(
        routes.approvals.prospectDrafts.approve,
        { id: "draft-1" },
        { context: { actor: actorA } as never },
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("original"),
    });
    expect(send).not.toHaveBeenCalled();
  });

  it("blocks approving LinkedIn connection requests directly via prospectDrafts", async () => {
    const row = makeDraftRow({
      channel: "linkedin",
      linkedinKind: "connection_note",
      recipientAddress: "https://linkedin.com/in/ana",
    });
    const send = vi.fn();

    const ctx = createRouterContext({
      prisma: {
        prospectReplyDraft: { findFirst: vi.fn(async () => row) },
      } as never,
      outboundSender: { send },
      accountEvents: { notify: vi.fn(async () => undefined) } as never,
      env: baseEnv(),
    } as never);

    const routes = approvalsRoutes(ctx);
    await expect(
      call(
        routes.approvals.prospectDrafts.approve,
        { id: "draft-1" },
        { context: { actor: actorA } as never },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(send).not.toHaveBeenCalled();
  });
});
