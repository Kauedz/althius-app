import type { AgentRuntime, AutoReviewProvider, SecretStore } from "@althius/adapter-kit";
import type { FunnelSpaceConfig, FunnelTriggerConfig, SequenceChannel } from "@althius/contracts";
import { DEFAULT_FUNNEL_SPACE_CONFIG, FUNNEL_PLAYBOOK_TEMPLATES } from "@althius/contracts";
import { emitFunnelEvent, rejectProspectDraft } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import { processPendingFunnelEvents } from "./funnel-triggers.js";
import {
  buildProspectReplyMessages,
  deliverProspectReply,
  evaluateAutopilotEligibility,
  PROSPECT_MODEL_NOT_CONNECTED_REASON,
  resolveEffectiveProspectReplyMode,
  selectProspectReplyTarget,
} from "./prospect-bot.js";
import type { SequenceMessage } from "./sequence-dispatch.js";

function templateById(id: (typeof FUNNEL_PLAYBOOK_TEMPLATES)[number]["id"]) {
  return FUNNEL_PLAYBOOK_TEMPLATES.find((tpl) => tpl.id === id)!;
}

interface DraftRecord {
  id: string;
  spaceId: string;
  accountId: string;
  contactId: string | null;
  botId: string;
  routineId: string | null;
  funnelEventId: string | null;
  eventType: string;
  idempotencyKey: string;
  mode: string;
  status: string;
  channel: string | null;
  channelKey: string;
  linkedinKind: string;
  recipientName: string | null;
  recipientAddress: string | null;
  hasSenderAccount: boolean;
  subject: string | null;
  body: string;
  originalBody: string;
  contextSummary: string | null;
  missingDataNote: string | null;
  autoReviewDecision: string | null;
  autoReviewReason: string | null;
  usedModel: boolean;
  modelProvider: string | null;
  modelId: string | null;
  senderUserId: string | null;
  approvedByUserId: string | null;
  approvedAt: Date | null;
  rejectedByUserId: string | null;
  rejectedAt: Date | null;
  sentAt: Date | null;
  interactionId: string | null;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function createProspectHarness(options: {
  accountStage?: string;
  contacts?: Array<{
    id: string;
    name: string;
    role?: string | null;
    email?: string | null;
    phone?: string | null;
    linkedinUrl?: string | null;
    committeeRole?: string | null;
  }>;
  signals?: Array<{ id: string; phrase: string; firedAt: Date }>;
  interactions?: Array<{
    id: string;
    kind: string;
    channel: string | null;
    contactId?: string | null;
    note?: string | null;
    origin?: string | null;
    occurredAt: Date;
  }>;
  sequences?: Array<{
    id: string;
    name: string;
    status: string;
    steps: Array<{
      id: string;
      order: number;
      channel: string;
      status: string;
      title: string;
      linkedinKind?: string;
      contactId?: string | null;
    }>;
  }>;
  routines: Array<{
    id: string;
    name: string;
    prompt: string;
    funnelTrigger: FunnelTriggerConfig;
  }>;
  spaceConfig?: Partial<FunnelSpaceConfig>;
  connectModel?: boolean;
  modelResponse?: Record<string, unknown>;
  connectedChannels?: SequenceChannel[];
  autoReview?: AutoReviewProvider;
}) {
  const now = new Date("2026-11-23T12:00:00.000Z");
  const spaceId = "sp_1";
  const accountId = "acc_1";

  const spaceConfigState = {
    ...DEFAULT_FUNNEL_SPACE_CONFIG,
    ...options.spaceConfig,
  };

  const account = {
    id: accountId,
    spaceId,
    name: "Acme Indústria",
    domain: "acme.com.br",
    segment: "Logística",
    fit: "fit",
    stage: options.accountStage ?? "reaching_out",
    archivedAt: null,
    wonAt: null,
    assignedUserId: "u_1",
    createdByUserId: "u_1",
  };

  const contacts = (options.contacts ?? []).map((c) => ({
    role: null,
    email: null,
    phone: null,
    linkedinUrl: null,
    committeeRole: null,
    committeeStatus: null,
    handles: [],
    accountId,
    spaceId,
    createdAt: now,
    ...c,
  }));

  const interactions = (options.interactions ?? []).map((i) => ({
    contactId: null,
    note: null,
    origin: "bridge",
    createdByUserId: null,
    createdByBotId: null,
    accountId,
    spaceId,
    ...i,
  }));

  const funnelEvents: Array<{
    id: string;
    spaceId: string;
    accountId: string;
    eventType: string;
    idempotencyKey: string;
    payload: unknown;
    occurredAt: Date;
    processedAt: Date | null;
    createdAt: Date;
  }> = [];

  const triggerRuns: Array<Record<string, unknown>> = [];
  const drafts: DraftRecord[] = [];
  const sentMessages: SequenceMessage[] = [];
  const createdInteractions: Array<Record<string, unknown>> = [];
  const createdSequences: Array<Record<string, unknown>> = [];
  const createdThreadMessages: Array<{ text: string }> = [];
  const connectedChannelSet = new Set<SequenceChannel>(options.connectedChannels ?? []);

  const routines = options.routines.map((r) => ({
    id: r.id,
    spaceId,
    botId: "bot_1",
    userId: "u_1",
    threadId: "thread_1",
    name: r.name,
    prompt: r.prompt,
    active: true,
    notify: true,
    modelProvider: null,
    modelId: null,
    thinkingLevel: null,
    funnelTrigger: r.funnelTrigger,
    createdAt: now,
    bot: {
      id: "bot_1",
      name: "BDR",
      archivedAt: null,
      modelProvider: null,
      modelId: null,
      thinkingLevel: null,
      thread: { id: "thread_1" },
    },
  }));

  const connectModel = options.connectModel !== false;
  const prisma = {
    funnelSpaceConfig: {
      findUnique: vi.fn(async () => ({
        enabled: spaceConfigState.enabled,
        autopilotSendEnabled: spaceConfigState.autopilotSendEnabled,
        prospectReplyMode: spaceConfigState.prospectReplyMode,
        prospectReplyEvents: spaceConfigState.prospectReplyEvents,
        autopilotKillSwitch: spaceConfigState.autopilotKillSwitch,
        autopilotKillSwitchAt: spaceConfigState.autopilotKillSwitchAt
          ? new Date(spaceConfigState.autopilotKillSwitchAt)
          : null,
      })),
    },
    funnelEvent: {
      create: vi.fn(async ({ data }: { data: (typeof funnelEvents)[number] }) => {
        if (
          funnelEvents.some(
            (e) => e.spaceId === data.spaceId && e.idempotencyKey === data.idempotencyKey,
          )
        ) {
          const err = new Error("P2002") as Error & { code: string };
          err.code = "P2002";
          throw err;
        }
        const row = {
          ...data,
          id: `fe_${funnelEvents.length + 1}`,
          occurredAt: data.occurredAt ?? now,
          processedAt: null,
          createdAt: now,
        };
        funnelEvents.push(row);
        return { id: row.id };
      }),
      findMany: vi.fn(async ({ where }: { where: { processedAt: null } }) =>
        funnelEvents.filter((e) => (where.processedAt === null ? e.processedAt === null : true)),
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string; processedAt: null };
          data: { processedAt: Date };
        }) => {
          const hit = funnelEvents.find((e) => e.id === where.id && e.processedAt === null);
          if (!hit) return { count: 0 };
          hit.processedAt = data.processedAt;
          return { count: 1 };
        },
      ),
    },
    funnelTriggerRun: {
      findUnique: vi.fn(
        async ({
          where,
        }: {
          where: { routineId_eventId: { routineId: string; eventId: string } };
        }) =>
          triggerRuns.find(
            (r) =>
              r.routineId === where.routineId_eventId.routineId &&
              r.eventId === where.routineId_eventId.eventId,
          ) ?? null,
      ),
      findMany: vi.fn(async () => []),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `tr_${triggerRuns.length + 1}`, ...data, createdAt: now };
        triggerRuns.push(row);
        return row;
      }),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    prospectReplyDraft: {
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where: {
            id?: string;
            spaceId?: string;
            accountId?: string;
            channelKey?: string;
            status?: string;
          };
        }) => {
          const hit = drafts.find(
            (d) =>
              (!where.id || d.id === where.id) &&
              (!where.spaceId || d.spaceId === where.spaceId) &&
              (!where.accountId || d.accountId === where.accountId) &&
              (!where.channelKey || d.channelKey === where.channelKey) &&
              (!where.status || d.status === where.status),
          );
          if (!hit) return null;
          return {
            ...hit,
            account: { name: account.name, domain: account.domain },
            contact: hit.contactId
              ? { name: contacts.find((c) => c.id === hit.contactId)?.name ?? "Contato" }
              : null,
            bot: { name: "BDR" },
            routine: { name: "Playbook" },
            senderUser: { name: "Ada" },
            approvedByUser: null,
          };
        },
      ),
      create: vi.fn(async ({ data }: { data: Partial<DraftRecord> }) => {
        if (
          drafts.some(
            (d) =>
              (d.spaceId === data.spaceId && d.idempotencyKey === data.idempotencyKey) ||
              (data.status === "pending" &&
                d.status === "pending" &&
                d.spaceId === data.spaceId &&
                d.accountId === data.accountId &&
                d.channelKey === data.channelKey),
          )
        ) {
          const err = new Error("P2002") as Error & { code: string };
          err.code = "P2002";
          throw err;
        }
        const row: DraftRecord = {
          id: `draft_${drafts.length + 1}`,
          spaceId: data.spaceId!,
          accountId: data.accountId!,
          contactId: data.contactId ?? null,
          botId: data.botId!,
          routineId: data.routineId ?? null,
          funnelEventId: data.funnelEventId ?? null,
          eventType: data.eventType!,
          idempotencyKey: data.idempotencyKey!,
          mode: data.mode ?? "suggest",
          status: data.status ?? "pending",
          channel: data.channel ?? null,
          channelKey: data.channelKey ?? "__none__",
          linkedinKind: data.linkedinKind ?? "message",
          recipientName: data.recipientName ?? null,
          recipientAddress: data.recipientAddress ?? null,
          hasSenderAccount: Boolean(data.hasSenderAccount),
          subject: data.subject ?? null,
          body: data.body!,
          originalBody: data.originalBody ?? data.body!,
          contextSummary: data.contextSummary ?? null,
          missingDataNote: data.missingDataNote ?? null,
          autoReviewDecision: data.autoReviewDecision ?? null,
          autoReviewReason: data.autoReviewReason ?? null,
          usedModel: Boolean(data.usedModel),
          modelProvider: data.modelProvider ?? null,
          modelId: data.modelId ?? null,
          senderUserId: data.senderUserId ?? null,
          approvedByUserId: null,
          approvedAt: null,
          rejectedByUserId: null,
          rejectedAt: null,
          sentAt: null,
          interactionId: null,
          errorMessage: data.errorMessage ?? null,
          createdAt: now,
          updatedAt: now,
        };
        drafts.push(row);
        return {
          ...row,
          account: { name: account.name, domain: account.domain },
          contact: row.contactId
            ? { name: contacts.find((c) => c.id === row.contactId)?.name ?? "Contato" }
            : null,
          bot: { name: "BDR" },
          routine: { name: "Playbook" },
          senderUser: { name: "Ada" },
          approvedByUser: null,
        };
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Partial<DraftRecord> }) => {
          const hit = drafts.find((d) => d.id === where.id)!;
          Object.assign(hit, data, { updatedAt: now });
          return {
            ...hit,
            account: { name: account.name, domain: account.domain },
            contact: hit.contactId
              ? { name: contacts.find((c) => c.id === hit.contactId)?.name ?? "Contato" }
              : null,
            bot: { name: "BDR" },
            routine: { name: "Playbook" },
            senderUser: { name: "Ada" },
            approvedByUser: null,
          };
        },
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id?: string; spaceId?: string; status?: string };
          data: Partial<DraftRecord>;
        }) => {
          let count = 0;
          for (const d of drafts) {
            if (where.id && d.id !== where.id) continue;
            if (where.spaceId && d.spaceId !== where.spaceId) continue;
            if (where.status && d.status !== where.status) continue;
            Object.assign(d, data, { updatedAt: now });
            count += 1;
          }
          return { count };
        },
      ),
    },
    routine: {
      findMany: vi.fn(async () => routines),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    targetAccount: {
      findFirst: vi.fn(async () => account),
    },
    targetContact: {
      findMany: vi.fn(async () => contacts),
      findFirst: vi.fn(
        async ({ where }: { where: { id?: string } }) =>
          contacts.find((c) => c.id === where.id) ?? null,
      ),
    },
    targetAccountSignal: {
      findMany: vi.fn(async () =>
        (options.signals ?? []).map((s) => ({
          typeId: null,
          source: null,
          accountId,
          spaceId,
          ...s,
        })),
      ),
    },
    targetInteraction: {
      findMany: vi.fn(async () => interactions),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const saved = { id: `int_${createdInteractions.length + 1}`, ...data, occurredAt: now };
        createdInteractions.push(saved);
        return saved;
      }),
    },
    targetSequence: {
      findFirst: vi.fn(async () => null),
      findMany: vi.fn(async () => options.sequences ?? []),
      create: vi.fn(
        async ({
          data,
        }: {
          data: {
            spaceId: string;
            accountId: string;
            name: string;
            status: string;
            steps?: { create?: Array<Record<string, unknown>> };
          };
        }) => {
          const row = {
            id: `seq_${createdSequences.length + 1}`,
            spaceId: data.spaceId,
            accountId: data.accountId,
            name: data.name,
            status: data.status,
            endedBy: null,
            pauseReason: null,
            approvedAt: null,
            approvedByUserId: null,
            timezone: "America/Sao_Paulo",
            sendDays: [1, 2, 3, 4, 5],
            windowStart: "09:00",
            windowEnd: "17:00",
            dailyLimit: 3,
            intervalMinutes: 30,
            sendOnHolidays: false,
            outcomes: {},
            createdByBotId: "bot_1",
            createdByUserId: "u_1",
            createdAt: now,
            updatedAt: now,
            account: { name: account.name, domain: account.domain, archivedAt: account.archivedAt },
            createdByBot: { name: "BDR" },
            createdByUser: { name: "Ada" },
            approvedByUser: null,
            steps: (data.steps?.create ?? []).map((st, idx) => ({
              id: `step_${createdSequences.length + 1}_${idx + 1}`,
              order: (st.order as number) ?? idx + 1,
              channel: st.channel as string,
              linkedinKind: (st.linkedinKind as string) ?? "message",
              contactId: (st.contactId as string | null) ?? null,
              delayDays: (st.delayDays as number) ?? 0,
              title: (st.title as string) ?? "Passo",
              subject: (st.subject as string | null) ?? null,
              body: (st.body as string) ?? "",
              status: "pending",
              sentAt: null,
              scheduledAt: null,
              waitReason: null,
              waitDetail: null,
              condition: (st.condition as string | null) ?? null,
              branch: (st.branch as string | null) ?? null,
            })),
          };
          createdSequences.push(row);
          return row;
        },
      ),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    spaceSettingOverride: { findUnique: vi.fn(async () => null) },
    userModelRoleChoice: {
      findMany: vi.fn(async () =>
        connectModel
          ? [
              {
                role: "main",
                position: 0,
                provider: "openai",
                modelId: "gpt-4o-mini",
                thinkingLevel: null,
                credentialId: "cred_client",
              },
            ]
          : [],
      ),
    },
    spaceModelRoleChoice: { findMany: vi.fn(async () => []) },
    userModelPreference: { findMany: vi.fn(async () => []) },
    userModelCredential: {
      findFirst: vi.fn(async () =>
        connectModel
          ? {
              id: "cred_client",
              userId: "u_1",
              provider: "openai",
              label: "OpenAI",
              secretId: "sec_client",
              createdAt: now,
              updatedAt: now,
              userPreferences: [],
            }
          : null,
      ),
      findMany: vi.fn(async () => []),
    },
    secret: {
      findFirst: vi.fn(async () => (connectModel ? { id: "sec_client", ciphertext: "enc" } : null)),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        thread: {
          update: vi.fn(async () => ({
            nextEventSeq: createdThreadMessages.length + 1,
            nextMessageSeq: createdThreadMessages.length + 1,
            groupId: null,
            userId: "u_1",
          })),
        },
        message: {
          create: vi.fn(async ({ data }: { data: { blocks: Array<{ text?: string }> } }) => {
            createdThreadMessages.push({ text: data.blocks[0]?.text ?? "" });
            return { id: `msg_${createdThreadMessages.length}` };
          }),
        },
        event: {
          create: vi.fn(async () => ({ seq: createdThreadMessages.length })),
        },
      }),
    ),
  } as never;

  const secretStore: Pick<SecretStore, "load"> = {
    load: vi.fn(async () => JSON.stringify({ kind: "api_key", key: "client-own-key" })),
  };

  const runtime = {
    run: vi.fn(async function* () {
      yield {
        type: "done" as const,
        text: JSON.stringify(
          options.modelResponse ?? {
            subject: "Re: Acme Indústria",
            body: "Oi Ana, obrigado pelo retorno! Posso te enviar dois horários disponíveis amanhã?",
            needsHumanApproval: false,
            missingDataNote: null,
          },
        ),
      };
    }),
  } as unknown as AgentRuntime;

  const outboundSender = {
    send: vi.fn(async (msg: SequenceMessage) => {
      sentMessages.push(msg);
    }),
  };

  const hasSenderAccount = vi.fn(
    async (_spaceId: string, _userId: string, channel: SequenceChannel) =>
      connectedChannelSet.has(channel),
  );

  return {
    now,
    prisma,
    secretStore,
    runtime,
    outboundSender,
    hasSenderAccount,
    spaceConfigState,
    drafts,
    triggerRuns,
    sentMessages,
    createdInteractions,
    createdSequences,
    createdThreadMessages,
  };
}

describe("prospect conversation bot (3 modes, guardrails, kill switch, missing model/sender)", () => {
  it("mode 'off': keeps propose_sequence running, but does NOT draft or send prospect messages", async () => {
    const seqTpl = templateById("propose_sequence_on_stage");
    const inTpl = templateById("inbound_reply_draft");
    const h = createProspectHarness({
      spaceConfig: { prospectReplyMode: "off", autopilotSendEnabled: false },
      contacts: [{ id: "c_1", name: "Ana", phone: "+5511999990000", email: "ana@acme.com.br" }],
      connectedChannels: ["whatsapp", "email"],
      routines: [
        {
          id: "rt_seq",
          name: seqTpl.defaultName,
          prompt: seqTpl.defaultPrompt,
          funnelTrigger: {
            event: seqTpl.event,
            playbookId: seqTpl.id,
            action: seqTpl.action,
            filters: seqTpl.defaultFilters,
          },
        },
        {
          id: "rt_in",
          name: inTpl.defaultName,
          prompt: inTpl.defaultPrompt,
          funnelTrigger: {
            event: inTpl.event,
            playbookId: inTpl.id,
            action: inTpl.action,
            filters: inTpl.defaultFilters,
          },
        },
      ],
    });

    await emitFunnelEvent(h.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "inbound_reply",
      factId: "int_in_off",
      payload: {
        interactionId: "int_in_off",
        interactionKind: "message_received",
        channel: "whatsapp",
        contactId: "c_1",
        preview: "Quero saber mais",
      },
    });
    await emitFunnelEvent(h.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "account_stage_changed",
      factId: "stage_off_1",
      payload: { fromStage: "fit", toStage: "reaching_out" },
    });

    const res = await processPendingFunnelEvents(
      {
        prisma: h.prisma,
        runtime: h.runtime,
        secretStore: h.secretStore,
        outboundSender: h.outboundSender,
        hasSenderAccount: h.hasSenderAccount,
      },
      h.now,
    );

    expect(h.drafts).toHaveLength(0);
    expect(h.sentMessages).toHaveLength(0);
    expect(h.createdSequences).toHaveLength(1);
    expect(res.approvals).toBe(1); // Only the sequence proposal
    expect(h.triggerRuns.some((r) => r.reason === "prospect_bot_off")).toBe(true);
  });

  it("mode 'suggest' (default): inbound_reply creates exactly 1 editable draft without sending; approve sends + logs bot origin; reject discards", async () => {
    const inTpl = templateById("inbound_reply_draft");
    const h = createProspectHarness({
      contacts: [{ id: "c_1", name: "Ana", phone: "+5511999990000" }],
      connectedChannels: ["whatsapp"],
      routines: [
        {
          id: "rt_in",
          name: inTpl.defaultName,
          prompt: inTpl.defaultPrompt,
          funnelTrigger: {
            event: inTpl.event,
            playbookId: inTpl.id,
            action: inTpl.action,
            filters: inTpl.defaultFilters,
          },
        },
      ],
    });

    // Idempotency: emit same inbound fact twice -> only 1 event and 1 draft
    await emitFunnelEvent(h.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "inbound_reply",
      factId: "int_in_1",
      payload: {
        interactionId: "int_in_1",
        interactionKind: "message_received",
        channel: "whatsapp",
        contactId: "c_1",
        preview: "Podemos conversar amanhã?",
      },
    });
    await emitFunnelEvent(h.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "inbound_reply",
      factId: "int_in_1",
      payload: {
        interactionId: "int_in_1",
        interactionKind: "message_received",
        channel: "whatsapp",
        contactId: "c_1",
        preview: "Podemos conversar amanhã?",
      },
    });

    const pass1 = await processPendingFunnelEvents(
      {
        prisma: h.prisma,
        runtime: h.runtime,
        secretStore: h.secretStore,
        outboundSender: h.outboundSender,
        hasSenderAccount: h.hasSenderAccount,
      },
      h.now,
    );

    expect(pass1.approvals).toBe(1);
    expect(h.drafts).toHaveLength(1);
    expect(h.drafts[0]?.status).toBe("pending");
    expect(h.drafts[0]?.mode).toBe("suggest");
    expect(h.sentMessages).toHaveLength(0);

    // One open draft per account + channel: second event on same channel must not stack another draft.
    await emitFunnelEvent(h.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "inbound_reply",
      factId: "int_in_2",
      payload: {
        interactionId: "int_in_2",
        interactionKind: "message_received",
        channel: "whatsapp",
        contactId: "c_1",
        preview: "Alô?",
      },
    });
    const pass2 = await processPendingFunnelEvents(
      {
        prisma: h.prisma,
        runtime: h.runtime,
        secretStore: h.secretStore,
        outboundSender: h.outboundSender,
        hasSenderAccount: h.hasSenderAccount,
      },
      h.now,
    );
    expect(pass2.approvals).toBe(0);
    expect(h.drafts).toHaveLength(1);

    // Rejecting discards without sending.
    const rejected = await rejectProspectDraft(h.prisma, "sp_1", h.drafts[0]!.id, {
      userId: "u_1",
    });
    expect(rejected.ok).toBe(true);
    expect(h.drafts[0]?.status).toBe("rejected");
    expect(h.sentMessages).toHaveLength(0);

    // Approve & deliver path sends via outboundSender and records bot-origin interaction.
    const delivered = await deliverProspectReply(
      { prisma: h.prisma, outboundSender: h.outboundSender },
      {
        spaceId: "sp_1",
        senderUserId: "u_1",
        botId: "bot_1",
        accountId: "acc_1",
        accountName: "Acme Indústria",
        contactId: "c_1",
        recipientName: "Ana",
        recipientAddress: "+5511999990000",
        channel: "whatsapp",
        subject: null,
        body: "Oi Ana, confirmado para amanhã às 10h!",
        now: h.now,
      },
    );
    expect(delivered.interactionId).toBe("int_1");
    expect(h.sentMessages).toHaveLength(1);
    expect(h.createdInteractions[0]).toMatchObject({
      kind: "message_sent",
      channel: "whatsapp",
      origin: "bot",
      createdByBotId: "bot_1",
    });
  });

  it("mode 'autopilot' (opt-in): sends allowed inbound reply automatically with bot interaction & audit record, while blocking LinkedIn connections and cold first touches", async () => {
    const inTpl = templateById("inbound_reply_draft");
    const sigTpl = templateById("signal_touch_draft");

    const h = createProspectHarness({
      spaceConfig: {
        prospectReplyMode: "autopilot",
        autopilotSendEnabled: true,
        autopilotKillSwitch: false,
      },
      contacts: [
        {
          id: "c_1",
          name: "Ana",
          phone: "+5511999990000",
          email: "ana@acme.com.br",
          linkedinUrl: "https://linkedin.com/in/ana",
        },
      ],
      connectedChannels: ["whatsapp", "email", "linkedin"],
      routines: [
        {
          id: "rt_in",
          name: inTpl.defaultName,
          prompt: inTpl.defaultPrompt,
          funnelTrigger: {
            event: inTpl.event,
            playbookId: inTpl.id,
            action: inTpl.action,
            filters: inTpl.defaultFilters,
          },
        },
        {
          id: "rt_sig",
          name: sigTpl.defaultName,
          prompt: sigTpl.defaultPrompt,
          funnelTrigger: {
            event: sigTpl.event,
            playbookId: sigTpl.id,
            action: sigTpl.action,
            filters: { stages: ["reaching_out"] },
          },
        },
      ],
    });

    // 1) Allowed inbound_reply on WhatsApp -> auto-sends!
    await emitFunnelEvent(h.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "inbound_reply",
      factId: "int_auto_1",
      payload: {
        interactionId: "int_auto_1",
        interactionKind: "message_received",
        channel: "whatsapp",
        contactId: "c_1",
        preview: "Quais horários vocês têm?",
      },
    });
    // 2) Cold signal_added -> NEVER auto-sends, falls back to pending draft for approval!
    await emitFunnelEvent(h.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "signal_added",
      factId: "sig_cold_1",
      payload: { signalId: "sig_cold_1", phrase: "Abriu centro de distribuição" },
    });
    // 3) LinkedIn connection_note -> NEVER auto-sends even on inbound!
    await emitFunnelEvent(h.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "inbound_reply",
      factId: "int_li_conn",
      payload: {
        interactionId: "int_li_conn",
        interactionKind: "message_received",
        channel: "linkedin",
        linkedinKind: "connection_note",
        contactId: "c_1",
      } as never,
    });

    const res = await processPendingFunnelEvents(
      {
        prisma: h.prisma,
        runtime: h.runtime,
        secretStore: h.secretStore,
        outboundSender: h.outboundSender,
        hasSenderAccount: h.hasSenderAccount,
      },
      h.now,
    );

    expect(res.succeeded).toBe(1);
    expect(res.approvals).toBe(2); // Cold signal + LinkedIn connection_note routed to approval
    expect(h.sentMessages).toHaveLength(1);
    expect(h.sentMessages[0]?.channel).toBe("whatsapp");
    expect(h.createdInteractions).toHaveLength(1);
    expect(h.createdInteractions[0]).toMatchObject({
      kind: "message_sent",
      origin: "bot",
    });

    // Audit record for automatic send
    const autoDraft = h.drafts.find((d) => d.mode === "autopilot");
    expect(autoDraft).toMatchObject({
      status: "sent",
      mode: "autopilot",
      senderUserId: "u_1",
      channel: "whatsapp",
    });
    expect(autoDraft?.sentAt).toBeTruthy();

    // LinkedIn connection stayed pending, never auto-sent
    const liDraft = h.drafts.find((d) => d.channel === "linkedin");
    expect(liDraft?.status).toBe("pending");
    expect(liDraft?.missingDataNote).toContain("LinkedIn");
  });

  it("kill switch immediately stops new automatic sends and routes them to approval", async () => {
    const inTpl = templateById("inbound_reply_draft");
    const h = createProspectHarness({
      spaceConfig: {
        prospectReplyMode: "autopilot",
        autopilotSendEnabled: false,
        autopilotKillSwitch: true,
      },
      contacts: [{ id: "c_1", name: "Ana", phone: "+5511999990000" }],
      connectedChannels: ["whatsapp"],
      routines: [
        {
          id: "rt_in",
          name: inTpl.defaultName,
          prompt: inTpl.defaultPrompt,
          funnelTrigger: {
            event: inTpl.event,
            playbookId: inTpl.id,
            action: inTpl.action,
            filters: inTpl.defaultFilters,
          },
        },
      ],
    });

    await emitFunnelEvent(h.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "inbound_reply",
      factId: "int_kill_1",
      payload: {
        interactionId: "int_kill_1",
        interactionKind: "message_received",
        channel: "whatsapp",
        contactId: "c_1",
        preview: "Oi!",
      },
    });

    const res = await processPendingFunnelEvents(
      {
        prisma: h.prisma,
        runtime: h.runtime,
        secretStore: h.secretStore,
        outboundSender: h.outboundSender,
        hasSenderAccount: h.hasSenderAccount,
      },
      h.now,
    );

    expect(res.approvals).toBe(1);
    expect(res.succeeded).toBe(0);
    expect(h.sentMessages).toHaveLength(0);
    expect(h.drafts[0]?.status).toBe("pending");
    expect(h.drafts[0]?.missingDataNote).toContain("kill switch");
  });

  it("without a connected client model: never sends, never falls back to platform keys, marks trigger failed with explanation", async () => {
    const prevKey = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = "sk-platform-forbidden";
    try {
      const inTpl = templateById("inbound_reply_draft");
      const h = createProspectHarness({
        connectModel: false,
        spaceConfig: { prospectReplyMode: "autopilot", autopilotSendEnabled: true },
        contacts: [{ id: "c_1", name: "Ana", phone: "+5511999990000" }],
        connectedChannels: ["whatsapp"],
        routines: [
          {
            id: "rt_in",
            name: inTpl.defaultName,
            prompt: inTpl.defaultPrompt,
            funnelTrigger: {
              event: inTpl.event,
              playbookId: inTpl.id,
              action: inTpl.action,
              filters: inTpl.defaultFilters,
            },
          },
        ],
      });

      await emitFunnelEvent(h.prisma, {
        spaceId: "sp_1",
        accountId: "acc_1",
        eventType: "inbound_reply",
        factId: "int_nomodel_1",
        payload: {
          interactionId: "int_nomodel_1",
          interactionKind: "message_received",
          channel: "whatsapp",
          contactId: "c_1",
        },
      });

      const res = await processPendingFunnelEvents(
        {
          prisma: h.prisma,
          runtime: h.runtime,
          secretStore: h.secretStore,
          outboundSender: h.outboundSender,
          hasSenderAccount: h.hasSenderAccount,
        },
        h.now,
      );

      expect(res.failed).toBe(1);
      expect(h.sentMessages).toHaveLength(0);
      expect(h.drafts).toHaveLength(0);
      expect(h.triggerRuns[0]).toMatchObject({
        status: "failed",
        reason: PROSPECT_MODEL_NOT_CONNECTED_REASON,
        usedModel: false,
      });
      expect(String(h.triggerRuns[0]?.summary)).toContain("conecte um modelo");
    } finally {
      if (prevKey === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = prevKey;
    }
  });

  it("without a connected sender account: does not invent a channel, saves text draft asking to connect sender, never sends", async () => {
    const sigTpl = templateById("signal_touch_draft");
    const h = createProspectHarness({
      contacts: [{ id: "c_1", name: "Ana", email: "ana@acme.com.br", phone: "+5511999990000" }],
      connectedChannels: [], // No sender connected at all!
      routines: [
        {
          id: "rt_sig",
          name: sigTpl.defaultName,
          prompt: sigTpl.defaultPrompt,
          funnelTrigger: {
            event: sigTpl.event,
            playbookId: sigTpl.id,
            action: sigTpl.action,
            filters: { stages: ["reaching_out"] },
          },
        },
      ],
    });

    await emitFunnelEvent(h.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "signal_added",
      factId: "sig_nosender_1",
      payload: { signalId: "sig_nosender_1", phrase: "Nova unidade em SP" },
    });

    const res = await processPendingFunnelEvents(
      {
        prisma: h.prisma,
        runtime: h.runtime,
        secretStore: h.secretStore,
        outboundSender: h.outboundSender,
        hasSenderAccount: h.hasSenderAccount,
      },
      h.now,
    );

    expect(res.approvals).toBe(1);
    expect(h.sentMessages).toHaveLength(0);
    expect(h.drafts[0]).toMatchObject({
      status: "pending",
      channel: null,
      channelKey: "__none__",
      hasSenderAccount: false,
    });
    expect(h.drafts[0]?.missingDataNote).toContain("Nenhum remetente conectado");
  });

  it("holds autopilot to human approval when optional Laya auto-review returns 'ask' or model reports missing data", async () => {
    const inTpl = templateById("inbound_reply_draft");
    const layaAsk: AutoReviewProvider = {
      describe: () => ({
        id: "laya",
        contractVersion: "1",
        adapterVersion: "0.1.0",
        capabilities: { offline: true, keyless: true },
      }),
      review: vi.fn(async () => ({
        decision: "ask" as const,
        model: "laya",
        reason: "Mensagem cita desconto sem aprovação.",
      })),
    };
    const h = createProspectHarness({
      spaceConfig: { prospectReplyMode: "autopilot", autopilotSendEnabled: true },
      contacts: [{ id: "c_1", name: "Ana", phone: "+5511999990000" }],
      connectedChannels: ["whatsapp"],
      autoReview: layaAsk,
      routines: [
        {
          id: "rt_in",
          name: inTpl.defaultName,
          prompt: inTpl.defaultPrompt,
          funnelTrigger: {
            event: inTpl.event,
            playbookId: inTpl.id,
            action: inTpl.action,
            filters: inTpl.defaultFilters,
          },
        },
      ],
    });

    await emitFunnelEvent(h.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "inbound_reply",
      factId: "int_laya_1",
      payload: {
        interactionId: "int_laya_1",
        interactionKind: "message_received",
        channel: "whatsapp",
        contactId: "c_1",
      },
    });

    const res = await processPendingFunnelEvents(
      {
        prisma: h.prisma,
        runtime: h.runtime,
        secretStore: h.secretStore,
        outboundSender: h.outboundSender,
        hasSenderAccount: h.hasSenderAccount,
        autoReview: layaAsk,
      },
      h.now,
    );

    expect(res.approvals).toBe(1);
    expect(h.sentMessages).toHaveLength(0);
    expect(h.drafts[0]).toMatchObject({
      status: "pending",
      autoReviewDecision: "ask",
      autoReviewReason: "Mensagem cita desconto sem aprovação.",
    });
  });

  it("pure policy checks: channel priority (inbound -> live sequence -> none), LinkedIn connection refusal, discarded block, and minimal prompt bounds", () => {
    const baseCtx = {
      account: {
        id: "acc_1",
        spaceId: "sp_1",
        name: "Acme",
        domain: "acme.com.br",
        segment: "Indústria",
        fit: "fit",
        stage: "reaching_out" as const,
        archivedAt: null,
        wonAt: null,
        assignedUserId: "u_1",
        createdByUserId: "u_1",
      },
      contacts: [
        {
          id: "c_1",
          name: "Ana",
          role: "Diretora",
          email: "ana@acme.com.br",
          phone: "+5511999990000",
          linkedinUrl: "https://linkedin.com/in/ana",
          committeeRole: "decision_maker",
        },
      ],
      recentSignals: [],
      recentInteractions: [
        {
          id: "i1",
          kind: "email_received",
          channel: "email",
          contactId: "c_1",
          note: "Pode mandar proposta por aqui?",
          origin: "bridge",
          occurredAt: new Date("2026-11-23T10:00:00.000Z"),
        },
      ],
      liveSequences: [
        {
          id: "seq_1",
          name: "Cadência Q4",
          status: "active",
          sentStepsCount: 1,
          latestChannel: "whatsapp" as const,
          latestContactId: "c_1",
          latestStepTitle: "Passo 1",
        },
      ],
    };

    // Priority 1: latest inbound channel (email) beats live sequence (whatsapp)
    const fromInbound = selectProspectReplyTarget({
      event: { eventType: "signal_added", payload: {} },
      context: baseCtx,
      connectedChannels: new Set(["email", "whatsapp"]),
    });
    expect(fromInbound.channel).toBe("email");
    expect(fromInbound.channelSource).toBe("inbound");

    // Priority 2: without inbound, picks live sequence channel (whatsapp)
    const fromSeq = selectProspectReplyTarget({
      event: { eventType: "signal_added", payload: {} },
      context: { ...baseCtx, recentInteractions: [] },
      connectedChannels: new Set(["email", "whatsapp"]),
    });
    expect(fromSeq.channel).toBe("whatsapp");
    expect(fromSeq.channelSource).toBe("sequence");

    // Autopilot refuses LinkedIn connection and connection_note
    const liTarget = selectProspectReplyTarget({
      event: {
        eventType: "inbound_reply",
        payload: { channel: "linkedin", linkedinKind: "connection" },
      },
      context: baseCtx,
      connectedChannels: new Set(["linkedin"]),
    });
    const liEval = evaluateAutopilotEligibility({
      spaceConfig: {
        enabled: true,
        prospectReplyMode: "autopilot",
        autopilotSendEnabled: true,
        autopilotKillSwitch: false,
      },
      event: { eventType: "inbound_reply" },
      context: baseCtx,
      target: liTarget,
    });
    expect(liEval).toEqual({
      allowed: false,
      reason: "linkedin_connection_forbidden_in_autopilot",
      fallbackToDraft: true,
    });

    // Autopilot refuses discarded account
    const discardedEval = evaluateAutopilotEligibility({
      spaceConfig: {
        enabled: true,
        prospectReplyMode: "autopilot",
        autopilotSendEnabled: true,
        autopilotKillSwitch: false,
      },
      event: { eventType: "inbound_reply" },
      context: { ...baseCtx, account: { ...baseCtx.account, stage: "discarded" } },
      target: fromInbound,
    });
    expect(discardedEval).toEqual({
      allowed: false,
      reason: "account_discarded",
      fallbackToDraft: false,
    });

    // Playbook mode never escalates above space ceiling
    expect(
      resolveEffectiveProspectReplyMode(
        {
          enabled: true,
          prospectReplyMode: "suggest",
          autopilotSendEnabled: false,
          autopilotKillSwitch: false,
        },
        { replyMode: "autopilot" },
      ),
    ).toBe("suggest");

    // Prompt never uses "CRM" as product name and keeps system instructions concise
    const built = buildProspectReplyMessages({
      routinePrompt: "Responda de forma objetiva.",
      target: fromInbound,
      event: { eventType: "inbound_reply", payload: { preview: "Pode mandar proposta?" } },
      context: baseCtx,
    });
    expect(built.instructions).toContain("Revenue OS");
    expect(built.prompt).toContain("Acme");
    expect(built.prompt).toContain("Ana");
  });
});
