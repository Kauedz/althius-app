import type { AgentRuntime, SecretStore } from "@althius/adapter-kit";
import type { FunnelTriggerConfig } from "@althius/contracts";
import { FUNNEL_PLAYBOOK_TEMPLATES } from "@althius/contracts";
import { emitFunnelEvent } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import type { FunnelAccountContext } from "./funnel-triggers.js";
import {
  evaluateFunnelTriggerFilter,
  processPendingFunnelEvents,
  reconcileFunnelTriggers,
  resolveClientConnectedModel,
  scanSequenceNoReplyEvents,
} from "./funnel-triggers.js";

/** In-memory Prisma harness for deterministic offline end-to-end funnel trigger testing. */
function createFunnelHarness(options: {
  account?: Partial<{
    id: string;
    spaceId: string;
    name: string;
    domain: string | null;
    segment: string | null;
    fit: string | null;
    stage: string;
    archivedAt: Date | null;
    wonAt: Date | null;
    assignedUserId: string | null;
    createdByUserId: string | null;
  }>;
  contacts?: Array<{
    id: string;
    name: string;
    role?: string | null;
    email?: string | null;
    phone?: string | null;
    linkedinUrl?: string | null;
    committeeRole?: string | null;
    committeeStatus?: string | null;
  }>;
  signals?: Array<{
    id: string;
    phrase: string;
    typeId?: string | null;
    source?: string | null;
    firedAt: Date;
  }>;
  interactions?: Array<{
    id: string;
    kind: string;
    channel?: string | null;
    contactId?: string | null;
    note?: string | null;
    origin?: string | null;
    createdByUserId?: string | null;
    createdByBotId?: string | null;
    occurredAt: Date;
  }>;
  sequences?: Array<{
    id: string;
    accountId: string;
    name: string;
    status: string;
    endedBy?: string | null;
    steps: Array<{
      id: string;
      order: number;
      channel: string;
      status: string;
      sentAt: Date | null;
      contactId?: string | null;
    }>;
  }>;
  routines: Array<{
    id: string;
    name: string;
    prompt: string;
    active?: boolean;
    notify?: boolean;
    funnelTrigger: FunnelTriggerConfig;
  }>;
  spaceConfig?: { enabled: boolean; autopilotSendEnabled: boolean } | null;
}) {
  const spaceId = options.account?.spaceId ?? "sp_1";
  const accountId = options.account?.id ?? "acc_1";
  const now = new Date("2026-11-22T15:00:00.000Z");

  const account = {
    id: accountId,
    spaceId,
    name: "Acme Indústria",
    domain: "acme.com.br",
    segment: "Indústria",
    fit: "fit",
    stage: "reaching_out",
    archivedAt: null,
    wonAt: null,
    assignedUserId: "u_1",
    createdByUserId: "u_1",
    ...options.account,
  };

  const contacts = (options.contacts ?? []).map((c) => ({
    role: null,
    email: null,
    phone: null,
    linkedinUrl: null,
    committeeRole: null,
    committeeStatus: null,
    accountId,
    spaceId,
    createdAt: now,
    ...c,
  }));

  const signals = (options.signals ?? []).map((s) => ({
    typeId: null,
    source: null,
    accountId,
    spaceId,
    ...s,
  }));

  const interactions = (options.interactions ?? []).map((i) => ({
    channel: null,
    contactId: null,
    note: null,
    origin: "manual",
    createdByUserId: null,
    createdByBotId: null,
    accountId,
    spaceId,
    ...i,
  }));

  const sequences = (options.sequences ?? []).map((s) => ({
    spaceId,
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
    createdByUser: { name: "Alex" },
    approvedByUser: null,
    ...s,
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

  const triggerRuns: Array<{
    id: string;
    spaceId: string;
    routineId: string;
    eventId: string;
    accountId: string;
    eventType: string;
    playbookId: string;
    status: string;
    generatedApproval: boolean;
    usedModel: boolean;
    approvalKind: string | null;
    sequenceId: string | null;
    runId: string | null;
    messageId: string | null;
    summary: string | null;
    reason: string | null;
    createdAt: Date;
  }> = [];

  const createdTasks: Array<Record<string, unknown>> = [];
  const createdRuns: Array<{ id: string; spaceId: string; status: string; trigger: string }> = [];
  const createdEffects: Array<{
    id: string;
    kind: string;
    status: string;
    request: Record<string, unknown>;
  }> = [];
  const createdDrafts: Array<{
    id: string;
    spaceId: string;
    accountId: string;
    channel: string | null;
    channelKey: string;
    idempotencyKey: string;
    status: string;
    mode: string;
    subject: string | null;
    body: string;
  }> = [];
  const createdMessages: Array<{
    id: string;
    threadId: string;
    runId: string | null;
    role: string;
    blocks: unknown[];
  }> = [];
  const createdThreadEvents: Array<{ seq: number; type: string; payload: unknown }> = [];
  let seqCounter = 0;

  const routines = options.routines.map((r) => ({
    id: r.id,
    spaceId,
    botId: "bot_1",
    userId: "u_1",
    threadId: "thread_1",
    name: r.name,
    prompt: r.prompt,
    active: r.active ?? true,
    notify: r.notify ?? true,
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

  const prisma = {
    funnelSpaceConfig: {
      findUnique: vi.fn(async () => options.spaceConfig ?? null),
    },
    funnelEvent: {
      create: vi.fn(
        async ({
          data,
        }: {
          data: {
            spaceId: string;
            accountId: string;
            eventType: string;
            idempotencyKey: string;
            payload: unknown;
            occurredAt?: Date;
          };
        }) => {
          if (
            funnelEvents.some(
              (e) => e.spaceId === data.spaceId && e.idempotencyKey === data.idempotencyKey,
            )
          ) {
            const err = new Error("Unique") as Error & { code: string };
            err.code = "P2002";
            throw err;
          }
          const row = {
            id: `fe_${funnelEvents.length + 1}`,
            spaceId: data.spaceId,
            accountId: data.accountId,
            eventType: data.eventType,
            idempotencyKey: data.idempotencyKey,
            payload: data.payload,
            occurredAt: data.occurredAt ?? now,
            processedAt: null,
            createdAt: now,
          };
          funnelEvents.push(row);
          return { id: row.id };
        },
      ),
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
      findMany: vi.fn(
        async ({
          where,
        }: {
          where: { spaceId: string; accountId: string; playbookId: string; status: string };
        }) =>
          triggerRuns.filter(
            (r) =>
              r.spaceId === where.spaceId &&
              r.accountId === where.accountId &&
              r.playbookId === where.playbookId &&
              r.status === where.status,
          ),
      ),
      create: vi.fn(async ({ data }: { data: (typeof triggerRuns)[number] }) => {
        if (triggerRuns.some((r) => r.routineId === data.routineId && r.eventId === data.eventId)) {
          const err = new Error("Unique") as Error & { code: string };
          err.code = "P2002";
          throw err;
        }
        const row = { ...data, id: `tr_${triggerRuns.length + 1}`, createdAt: now };
        triggerRuns.push(row);
        return row;
      }),
    },
    routine: {
      findMany: vi.fn(async ({ where }: { where: { spaceId?: string; active?: boolean } }) =>
        routines.filter(
          (r) =>
            (where.spaceId ? r.spaceId === where.spaceId : true) &&
            (where.active !== undefined ? r.active === where.active : true),
        ),
      ),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    targetAccount: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; spaceId: string } }) =>
        where.id === account.id && where.spaceId === account.spaceId ? account : null,
      ),
    },
    targetContact: {
      findMany: vi.fn(async ({ where }: { where: { id?: { in: string[] } } }) => {
        if (where.id?.in) return contacts.filter((c) => where.id!.in.includes(c.id));
        return contacts;
      }),
    },
    targetAccountSignal: {
      findMany: vi.fn(async () => signals),
    },
    targetInteraction: {
      findMany: vi.fn(async () => interactions),
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where: {
            accountId: string;
            occurredAt?: { gt: Date };
            OR?: Array<{ kind: { in?: string[] } | string; origin?: string }>;
          };
        }) => {
          return (
            interactions.find((i) => {
              if (i.accountId !== where.accountId) return false;
              if (
                where.occurredAt?.gt &&
                !(i.occurredAt.getTime() > where.occurredAt.gt.getTime())
              ) {
                return false;
              }
              return (
                i.kind === "email_received" ||
                i.kind === "message_received" ||
                (i.kind === "call" &&
                  i.origin === "bridge" &&
                  i.createdByUserId === null &&
                  i.createdByBotId === null)
              );
            }) ?? null
          );
        },
      ),
    },
    targetSequence: {
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where: { id?: { in: string[] }; accountId?: string; status?: string };
        }) =>
          sequences.find(
            (s) =>
              (!where.id?.in || where.id.in.includes(s.id)) &&
              (!where.accountId || s.accountId === where.accountId) &&
              (!where.status || s.status === where.status),
          ) ?? null,
      ),
      findMany: vi.fn(
        async ({
          where,
        }: {
          where: {
            accountId?: string;
            status?: { in: string[] };
            OR?: Array<{ status: string; endedBy?: string }>;
            account?: { archivedAt?: null; stage?: { notIn: string[] } };
            steps?: { some?: { status?: string; sentAt?: { lte?: Date; gte?: Date } } };
          };
        }) => {
          return sequences
            .filter((s) => {
              if (where.accountId && s.accountId !== where.accountId) return false;
              if (where.status?.in && !where.status.in.includes(s.status)) return false;
              if (where.OR) {
                const ok = where.OR.some(
                  (clause) =>
                    s.status === clause.status &&
                    (clause.endedBy === undefined || s.endedBy === clause.endedBy),
                );
                if (!ok) return false;
              }
              if (where.account?.archivedAt === null && account.archivedAt !== null) return false;
              if (where.account?.stage?.notIn?.includes(account.stage)) return false;
              if (where.steps?.some?.sentAt?.lte) {
                const lte = where.steps.some.sentAt.lte;
                const gte = where.steps.some.sentAt.gte;
                const matchStep = s.steps.some(
                  (st) =>
                    st.status === "sent" &&
                    st.sentAt !== null &&
                    st.sentAt.getTime() <= lte.getTime() &&
                    (!gte || st.sentAt.getTime() >= gte.getTime()),
                );
                if (!matchStep) return false;
              }
              return true;
            })
            .map((s) => ({
              ...s,
              steps: s.steps
                .filter((st) => st.status === "sent" && st.sentAt !== null)
                .sort((a, b) => (b.sentAt?.getTime() ?? 0) - (a.sentAt?.getTime() ?? 0)),
            }));
        },
      ),
      create: vi.fn(
        async ({
          data,
        }: {
          data: {
            spaceId: string;
            accountId: string;
            name: string;
            status: string;
            steps: { create: Array<Record<string, unknown>> };
          };
        }) => {
          const row = {
            id: `seq_${sequences.length + 1}`,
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
            createdByUser: { name: "Alex" },
            approvedByUser: null,
            steps: data.steps.create.map((st, idx) => ({
              id: `step_${sequences.length + 1}_${idx + 1}`,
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
          sequences.push(row);
          return row;
        },
      ),
    },
    run: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const hit = createdRuns.find((r) => r.id === where.id);
        return hit
          ? {
              ...hit,
              startedAt: null,
              firstResponseAt: null,
              userId: "u_1",
              leaseOwner: null,
              leaseFence: 0,
            }
          : null;
      }),
      findFirst: vi.fn(
        async ({ where }: { where: { id?: { in: string[] }; status?: { in: string[] } } }) =>
          createdRuns.find(
            (r) =>
              (!where.id?.in || where.id.in.includes(r.id)) &&
              (!where.status?.in || where.status.in.includes(r.status)),
          ) ?? null,
      ),
      create: vi.fn(
        async ({ data }: { data: { spaceId: string; status: string; trigger: string } }) => {
          const row = { id: `run_${createdRuns.length + 1}`, ...data };
          createdRuns.push(row);
          return row;
        },
      ),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    task: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `task_${createdTasks.length + 1}`, ...data };
        createdTasks.push(row);
        return row;
      }),
    },
    externalEffect: {
      create: vi.fn(
        async ({
          data,
        }: {
          data: { kind: string; status: string; request: Record<string, unknown> };
        }) => {
          const row = { id: `eff_${createdEffects.length + 1}`, ...data };
          createdEffects.push(row);
          return row;
        },
      ),
    },
    thread: {
      update: vi.fn(async () => ({
        nextEventSeq: ++seqCounter,
        nextMessageSeq: seqCounter,
        groupId: null,
        userId: "u_1",
      })),
    },
    message: {
      create: vi.fn(
        async ({
          data,
        }: {
          data: { threadId: string; runId?: string | null; role: string; blocks: unknown[] };
        }) => {
          const row = {
            id: `msg_${createdMessages.length + 1}`,
            threadId: data.threadId,
            runId: data.runId ?? null,
            role: data.role,
            blocks: data.blocks,
          };
          createdMessages.push(row);
          return row;
        },
      ),
    },
    event: {
      create: vi.fn(async ({ data }: { data: { seq: number; type: string; payload: unknown } }) => {
        const row = { ...data, createdAt: now };
        createdThreadEvents.push(row);
        return row;
      }),
    },
    prospectReplyDraft: {
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where: {
            spaceId?: string;
            accountId?: string;
            channelKey?: string;
            status?: string | { in?: string[] };
          };
        }) =>
          createdDrafts.find(
            (d) =>
              (!where.spaceId || d.spaceId === where.spaceId) &&
              (!where.accountId || d.accountId === where.accountId) &&
              (!where.channelKey || d.channelKey === where.channelKey) &&
              (!where.status ||
                (typeof where.status === "string"
                  ? d.status === where.status
                  : (where.status.in?.includes(d.status) ?? true))),
          ) ?? null,
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          id: `draft_${createdDrafts.length + 1}`,
          spaceId: String(data.spaceId),
          accountId: String(data.accountId),
          channel: (data.channel as string | null) ?? null,
          channelKey: String(data.channelKey ?? "__none__"),
          idempotencyKey: String(data.idempotencyKey),
          status: String(data.status ?? "pending"),
          mode: String(data.mode ?? "suggest"),
          subject: (data.subject as string | null) ?? null,
          body: String(data.body ?? ""),
        };
        createdDrafts.push(row);
        return {
          ...row,
          contactId: (data.contactId as string | null) ?? null,
          botId: String(data.botId ?? "bot_1"),
          routineId: (data.routineId as string | null) ?? null,
          funnelEventId: (data.funnelEventId as string | null) ?? null,
          eventType: String(data.eventType ?? "inbound_reply"),
          linkedinKind: String(data.linkedinKind ?? "message"),
          recipientName: (data.recipientName as string | null) ?? null,
          recipientAddress: (data.recipientAddress as string | null) ?? null,
          hasSenderAccount: Boolean(data.hasSenderAccount),
          originalBody: row.body,
          contextSummary: (data.contextSummary as string | null) ?? null,
          missingDataNote: (data.missingDataNote as string | null) ?? null,
          autoReviewDecision: null,
          autoReviewReason: null,
          usedModel: Boolean(data.usedModel),
          modelProvider: (data.modelProvider as string | null) ?? null,
          modelId: (data.modelId as string | null) ?? null,
          senderUserId: (data.senderUserId as string | null) ?? null,
          approvedByUserId: null,
          approvedAt: null,
          rejectedByUserId: null,
          rejectedAt: null,
          sentAt: null,
          interactionId: null,
          errorMessage: null,
          createdAt: now,
          updatedAt: now,
          account: { name: account.name, domain: account.domain },
          contact: null,
          bot: { name: "BDR" },
          routine: { name: "Playbook" },
          senderUser: null,
          approvedByUser: null,
        };
      }),
    },
    senderAccount: {
      findMany: vi.fn(async () => [{ channel: "whatsapp" }, { channel: "linkedin" }]),
    },
    connection: {
      findFirst: vi.fn(async () => ({ id: "conn_gmail" })),
    },
    spaceSettingOverride: { findUnique: vi.fn(async () => null) },
    userModelRoleChoice: {
      findMany: vi.fn(async () => [
        {
          role: "main",
          position: 0,
          provider: "openai",
          modelId: "gpt-4o-mini",
          thinkingLevel: null,
          credentialId: "cred_default",
        },
      ]),
    },
    spaceModelRoleChoice: { findMany: vi.fn(async () => []) },
    userModelPreference: { findMany: vi.fn(async () => []) },
    userModelCredential: {
      findFirst: vi.fn(async () => ({
        id: "cred_default",
        userId: "u_1",
        provider: "openai",
        label: "OpenAI",
        secretId: "sec_default",
        createdAt: now,
        updatedAt: now,
        userPreferences: [],
      })),
      findMany: vi.fn(async () => []),
    },
    secret: {
      findFirst: vi.fn(async () => ({ id: "sec_default", ciphertext: "enc" })),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
  };

  const secretStore: Pick<SecretStore, "load"> = {
    load: vi.fn(async () => JSON.stringify({ kind: "api_key", key: "client-default-key" })),
  };
  const runtime = {
    run: vi.fn(async function* (req: { prompt?: string }) {
      const prompt = req.prompt ?? "";
      const body = prompt.includes("Abriu nova fábrica em Campinas")
        ? "Oi João, sobre: Abriu nova fábrica em Campinas — vale 15 min?"
        : prompt.includes("Diagnóstico B2B")
          ? "Oi Lucas, recebemos seu envio no Diagnóstico B2B! Podemos conversar amanhã?"
          : "Oi, tudo bem? Retomando nosso contato sobre a Acme Indústria.";
      yield {
        type: "done" as const,
        text: JSON.stringify({
          subject: "Acme Indústria",
          body,
          needsHumanApproval: false,
          missingDataNote: null,
        }),
      };
    }),
  } as unknown as AgentRuntime;

  return {
    prisma: prisma as never,
    secretStore,
    runtime,
    funnelEvents,
    triggerRuns,
    sequences,
    createdRuns,
    createdEffects,
    createdDrafts,
    createdMessages,
    now,
  };
}

function templateById(id: (typeof FUNNEL_PLAYBOOK_TEMPLATES)[number]["id"]) {
  return FUNNEL_PLAYBOOK_TEMPLATES.find((t) => t.id === id)!;
}

describe("funnel-triggers runner & playbooks", () => {
  it("proposes at most one sequence on stage fit -> reaching_out, never sends, and enforces repeat cutoff", async () => {
    const tpl = templateById("propose_sequence_on_stage");
    const harness = createFunnelHarness({
      account: { stage: "reaching_out" },
      contacts: [
        { id: "c_1", name: "Maria Silva", email: "maria@acme.com.br", phone: "5511999990000" },
      ],
      routines: [
        {
          id: "rt_seq",
          name: tpl.defaultName,
          prompt: tpl.defaultPrompt,
          funnelTrigger: {
            event: tpl.event,
            playbookId: tpl.id,
            action: tpl.action,
            filters: tpl.defaultFilters,
          },
        },
      ],
    });

    // Emit the same transition twice: idempotency ensures only 1 event row is created.
    const firstEmit = await emitFunnelEvent(harness.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "account_stage_changed",
      factId: "acc_1:fit->reaching_out:2026-11-22T15:00:00.000Z",
      payload: { fromStage: "fit", toStage: "reaching_out" },
    });
    const dupEmit = await emitFunnelEvent(harness.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "account_stage_changed",
      factId: "acc_1:fit->reaching_out:2026-11-22T15:00:00.000Z",
      payload: { fromStage: "fit", toStage: "reaching_out" },
    });
    expect(firstEmit.emitted).toBe(true);
    expect(dupEmit.emitted).toBe(false);

    const pass1 = await processPendingFunnelEvents({ prisma: harness.prisma }, harness.now);
    expect(pass1.approvals).toBe(1);
    expect(harness.sequences).toHaveLength(1);
    // Must stay proposed for human approval — never active, never sent.
    expect(harness.sequences[0]?.status).toBe("proposed");
    expect(harness.sequences[0]?.approvedAt).toBeNull();
    expect(harness.createdEffects).toHaveLength(0);

    // A second distinct stage event while the proposal is open must NOT create a second proposal.
    await emitFunnelEvent(harness.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "account_stage_changed",
      factId: "acc_1:hot->reaching_out:2026-11-22T16:00:00.000Z",
      payload: { fromStage: "hot", toStage: "reaching_out" },
    });
    const pass2 = await processPendingFunnelEvents({ prisma: harness.prisma }, harness.now);
    expect(pass2.approvals).toBe(0);
    expect(pass2.ignored).toBe(1);
    expect(harness.sequences).toHaveLength(1);
    expect(harness.triggerRuns[1]?.status).toBe("ignored_filter");
    expect(harness.triggerRuns[1]?.reason).toBe("live_sequence_exists");
  });

  it("creates a touch draft approval card on signal_added for a hot account and never sends", async () => {
    const tpl = templateById("signal_touch_draft");
    const harness = createFunnelHarness({
      account: { stage: "hot" },
      contacts: [
        { id: "c_1", name: "João Souza", phone: "5511988887777", email: "joao@acme.com.br" },
      ],
      routines: [
        {
          id: "rt_sig",
          name: tpl.defaultName,
          prompt: tpl.defaultPrompt,
          funnelTrigger: {
            event: tpl.event,
            playbookId: tpl.id,
            action: tpl.action,
            filters: tpl.defaultFilters,
          },
        },
      ],
    });

    await emitFunnelEvent(harness.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "signal_added",
      factId: "sig_1",
      payload: { signalId: "sig_1", phrase: "Abriu nova fábrica em Campinas", typeId: "expansao" },
    });

    const res = await processPendingFunnelEvents(
      { prisma: harness.prisma, runtime: harness.runtime, secretStore: harness.secretStore },
      harness.now,
    );
    expect(res.approvals).toBe(1);
    expect(harness.createdDrafts).toHaveLength(1);
    expect(harness.createdDrafts[0]?.status).toBe("pending");
    expect(harness.createdDrafts[0]?.mode).toBe("suggest");
    expect(String(harness.createdDrafts[0]?.body)).toContain("Abriu nova fábrica em Campinas");

    // Second signal while first touch draft is still awaiting approval is cut off (max 1 open draft per account+channel).
    await emitFunnelEvent(harness.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "signal_added",
      factId: "sig_2",
      payload: { signalId: "sig_2", phrase: "Contratou VP de operações" },
    });
    const res2 = await processPendingFunnelEvents(
      { prisma: harness.prisma, runtime: harness.runtime, secretStore: harness.secretStore },
      harness.now,
    );
    expect(res2.approvals).toBe(0);
    expect(harness.createdDrafts).toHaveLength(1);
    expect(harness.triggerRuns[1]?.status).toBe("ignored_duplicate");
    expect(harness.triggerRuns[1]?.reason).toBe("open_draft_exists");
  });

  it("emits sequence_no_reply and creates at most one nudge when silent; suppresses nudge if inbound arrived", async () => {
    const tpl = templateById("sequence_no_reply_nudge");
    const fourDaysAgo = new Date("2026-11-18T12:00:00.000Z");

    // Case A: 4 days silent, NO inbound -> emits once and creates 1 nudge approval.
    const silentHarness = createFunnelHarness({
      account: { stage: "reaching_out" },
      contacts: [{ id: "c_1", name: "Ana Lima", email: "ana@acme.com.br" }],
      sequences: [
        {
          id: "seq_active",
          accountId: "acc_1",
          name: "Cadência Q4",
          status: "active",
          steps: [
            {
              id: "step_1",
              order: 1,
              channel: "email",
              status: "sent",
              sentAt: fourDaysAgo,
              contactId: "c_1",
            },
          ],
        },
      ],
      routines: [
        {
          id: "rt_nudge",
          name: tpl.defaultName,
          prompt: tpl.defaultPrompt,
          funnelTrigger: {
            event: tpl.event,
            playbookId: tpl.id,
            action: tpl.action,
            filters: { silenceDays: 3 },
          },
        },
      ],
    });

    const pass1 = await reconcileFunnelTriggers(
      {
        prisma: silentHarness.prisma,
        runtime: silentHarness.runtime,
        secretStore: silentHarness.secretStore,
      },
      silentHarness.now,
    );
    expect(pass1.silence.emitted).toBe(1);
    expect(pass1.events.approvals).toBe(1);
    expect(silentHarness.createdDrafts).toHaveLength(1);
    expect(silentHarness.createdDrafts[0]?.status).toBe("pending");

    // Running scanner again is idempotent: no second event and no second nudge.
    const pass2 = await reconcileFunnelTriggers(
      {
        prisma: silentHarness.prisma,
        runtime: silentHarness.runtime,
        secretStore: silentHarness.secretStore,
      },
      silentHarness.now,
    );
    expect(pass2.silence.emitted).toBe(0);
    expect(pass2.events.approvals).toBe(0);
    expect(silentHarness.createdDrafts).toHaveLength(1);

    // Case B: inbound email_received arrived after sentAt -> NO silence event, NO nudge.
    const repliedHarness = createFunnelHarness({
      account: { stage: "reaching_out" },
      contacts: [{ id: "c_1", name: "Ana Lima", email: "ana@acme.com.br" }],
      interactions: [
        {
          id: "int_in",
          kind: "email_received",
          channel: "email",
          note: "Recebi seu email, podemos falar",
          occurredAt: new Date("2026-11-19T10:00:00.000Z"),
        },
      ],
      sequences: [
        {
          id: "seq_active",
          accountId: "acc_1",
          name: "Cadência Q4",
          status: "active",
          steps: [
            {
              id: "step_1",
              order: 1,
              channel: "email",
              status: "sent",
              sentAt: fourDaysAgo,
              contactId: "c_1",
            },
          ],
        },
      ],
      routines: [
        {
          id: "rt_nudge",
          name: tpl.defaultName,
          prompt: tpl.defaultPrompt,
          funnelTrigger: {
            event: tpl.event,
            playbookId: tpl.id,
            action: tpl.action,
            filters: { silenceDays: 3 },
          },
        },
      ],
    });

    const scanReplied = await scanSequenceNoReplyEvents(repliedHarness.prisma, repliedHarness.now);
    expect(scanReplied.emitted).toBe(0);
    expect(repliedHarness.funnelEvents).toHaveLength(0);
  });

  it("handles inbound_reply by suggesting replied stage and drafting response for approval, even for in_crm accounts", async () => {
    const tpl = templateById("inbound_reply_draft");
    const harness = createFunnelHarness({
      account: { stage: "reaching_out" },
      contacts: [{ id: "c_1", name: "Carlos", phone: "5511977776666" }],
      routines: [
        {
          id: "rt_in",
          name: tpl.defaultName,
          prompt: tpl.defaultPrompt,
          funnelTrigger: {
            event: tpl.event,
            playbookId: tpl.id,
            action: tpl.action,
            filters: tpl.defaultFilters,
          },
        },
      ],
    });

    await emitFunnelEvent(harness.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "inbound_reply",
      factId: "int_reply_1",
      payload: {
        interactionId: "int_reply_1",
        interactionKind: "message_received",
        channel: "whatsapp",
        contactId: "c_1",
        preview: "Quero entender melhor os planos",
      },
    });

    const res = await processPendingFunnelEvents(
      { prisma: harness.prisma, runtime: harness.runtime, secretStore: harness.secretStore },
      harness.now,
    );
    expect(res.approvals).toBe(1);
    expect(harness.createdDrafts[0]?.status).toBe("pending");
    expect(harness.triggerRuns[0]?.summary).toContain("Respondido");
  });

  it("handles meeting_logged and reserved meeting_booked with internal reminder only (no cold email)", async () => {
    const tpl = templateById("meeting_followup_note");
    const harness = createFunnelHarness({
      account: { stage: "replied" },
      contacts: [{ id: "c_1", name: "Beatriz", email: "bia@acme.com.br" }],
      routines: [
        {
          id: "rt_mtg",
          name: tpl.defaultName,
          prompt: tpl.defaultPrompt,
          funnelTrigger: {
            event: tpl.event,
            additionalEvents: [...(tpl.additionalEvents ?? [])],
            playbookId: tpl.id,
            action: tpl.action,
            filters: tpl.defaultFilters,
          },
        },
      ],
    });

    await emitFunnelEvent(harness.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "meeting_logged",
      factId: "int_mtg_1",
      payload: {
        interactionId: "int_mtg_1",
        occurredAt: "2026-11-22T14:00:00.000Z",
        note: "Demo com diretoria",
      },
    });
    await emitFunnelEvent(harness.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "meeting_booked",
      factId: "booking_77",
      payload: {
        bookingId: "booking_77",
        startsAt: "2026-11-25T16:00:00.000Z",
        title: "Alinhamento técnico",
      },
    });

    const res = await processPendingFunnelEvents({ prisma: harness.prisma }, harness.now);
    expect(res.succeeded).toBe(2);
    expect(res.approvals).toBe(0);
    // No outbound message_send effect and no proposed cold sequence!
    expect(harness.createdEffects).toHaveLength(0);
    expect(harness.sequences).toHaveLength(0);
    expect(harness.createdMessages).toHaveLength(2);
    const firstText =
      (harness.createdMessages[0]?.blocks[0] as { text?: string } | undefined)?.text ?? "";
    const secondText =
      (harness.createdMessages[1]?.blocks[0] as { text?: string } | undefined)?.text ?? "";
    expect(firstText).toContain("Reunião");
    expect(secondText).toContain("Alinhamento técnico");
  });

  it("runs form_submitted_first_touch when reserved form_submitted event is emitted, and stays no-op when unemitted", async () => {
    const tpl = templateById("form_submitted_first_touch");
    const harness = createFunnelHarness({
      account: { stage: "discovery" },
      contacts: [{ id: "c_1", name: "Lucas", email: "lucas@acme.com.br" }],
      routines: [
        {
          id: "rt_form",
          name: tpl.defaultName,
          prompt: tpl.defaultPrompt,
          funnelTrigger: {
            event: tpl.event,
            playbookId: tpl.id,
            action: tpl.action,
            filters: tpl.defaultFilters,
          },
        },
      ],
    });

    // No form_submitted emitted yet -> clean no-op
    const emptyPass = await processPendingFunnelEvents({ prisma: harness.prisma }, harness.now);
    expect(emptyPass.processed).toBe(0);

    // Emit reserved form_submitted event -> playbook runs and creates human approval draft
    await emitFunnelEvent(harness.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "form_submitted",
      factId: "sub_101",
      payload: {
        submissionId: "sub_101",
        formId: "form_diagnostico",
        formName: "Diagnóstico B2B",
      },
    });
    const activePass = await processPendingFunnelEvents(
      { prisma: harness.prisma, runtime: harness.runtime, secretStore: harness.secretStore },
      harness.now,
    );
    expect(activePass.approvals).toBe(1);
    expect(harness.createdDrafts).toHaveLength(1);
    expect(harness.createdDrafts[0]?.status).toBe("pending");
    expect(String(harness.createdDrafts[0]?.body)).toContain("Diagnóstico B2B");
  });

  it("blocks discarded and in_crm accounts from cold outreach while allowing inbound_reply on in_crm", () => {
    const baseCtx: FunnelAccountContext = {
      account: {
        id: "acc_1",
        spaceId: "sp_1",
        name: "Acme",
        domain: "acme.com.br",
        segment: "Tecnologia",
        fit: "fit",
        stage: "discarded",
        archivedAt: null,
        wonAt: null,
        assignedUserId: "u_1",
        createdByUserId: "u_1",
      },
      contacts: [],
      recentSignals: [],
      recentInteractions: [],
      liveSequences: [],
    };
    const coldConfig: FunnelTriggerConfig = {
      event: "signal_added",
      playbookId: "signal_touch_draft",
      action: "draft_message",
      filters: { stages: ["fit", "hot", "reaching_out"] },
    };
    expect(
      evaluateFunnelTriggerFilter(
        coldConfig,
        { eventType: "signal_added", payload: { signalId: "s1", phrase: "Nova rodada" } },
        baseCtx,
      ),
    ).toEqual({ matched: false, reason: "account_discarded" });

    const inCrmCtx: FunnelAccountContext = {
      ...baseCtx,
      account: { ...baseCtx.account, stage: "in_crm" },
    };
    expect(
      evaluateFunnelTriggerFilter(
        coldConfig,
        { eventType: "signal_added", payload: { signalId: "s1", phrase: "Nova rodada" } },
        inCrmCtx,
      ),
    ).toEqual({ matched: false, reason: "account_in_crm" });

    const inboundConfig: FunnelTriggerConfig = {
      event: "inbound_reply",
      playbookId: "inbound_reply_draft",
      action: "draft_message",
      filters: { allowInCrm: true },
    };
    expect(
      evaluateFunnelTriggerFilter(
        inboundConfig,
        {
          eventType: "inbound_reply",
          payload: { interactionId: "i1", interactionKind: "email_received", channel: "email" },
        },
        inCrmCtx,
      ),
    ).toEqual({ matched: true });
  });

  it("never falls back to platform env keys and uses only the client's connected model", async () => {
    const prevKey = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = "sk-platform-should-never-be-used";
    try {
      const prismaWithoutCred = {
        spaceSettingOverride: { findUnique: vi.fn(async () => null) },
        userModelRoleChoice: { findMany: vi.fn(async () => []) },
        spaceModelRoleChoice: { findMany: vi.fn(async () => []) },
        userModelPreference: { findMany: vi.fn(async () => []) },
        userModelCredential: { findMany: vi.fn(async () => []) },
        secret: { findFirst: vi.fn(async () => null) },
      } as never;
      const secretStore: Pick<SecretStore, "load"> = { load: vi.fn(async () => "") };
      const model = await resolveClientConnectedModel(
        { prisma: prismaWithoutCred, secretStore },
        { userId: "u_1", spaceId: "sp_1" },
      );
      expect(model).toBeNull();
    } finally {
      if (prevKey === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = prevKey;
    }

    // With a client-connected model + runtime, draft personalization runs with usedModel = true.
    const tpl = templateById("signal_touch_draft");
    const harness = createFunnelHarness({
      account: { stage: "hot" },
      contacts: [{ id: "c_1", name: "Fernanda", email: "fer@acme.com.br" }],
      routines: [
        {
          id: "rt_sig_llm",
          name: tpl.defaultName,
          prompt: tpl.defaultPrompt,
          funnelTrigger: {
            event: tpl.event,
            playbookId: tpl.id,
            action: tpl.action,
            filters: tpl.defaultFilters,
          },
        },
      ],
    });
    Object.assign(harness.prisma, {
      spaceSettingOverride: { findUnique: vi.fn(async () => null) },
      userModelRoleChoice: {
        findMany: vi.fn(async () => [
          {
            role: "main",
            position: 0,
            provider: "openai",
            modelId: "gpt-4o-mini",
            thinkingLevel: null,
            credentialId: "cred_client",
          },
        ]),
      },
      userModelCredential: {
        findFirst: vi.fn(async () => ({
          id: "cred_client",
          userId: "u_1",
          provider: "openai",
          label: "OpenAI",
          secretId: "sec_client",
          createdAt: harness.now,
          updatedAt: harness.now,
          userPreferences: [],
        })),
      },
      secret: {
        findFirst: vi.fn(async () => ({ id: "sec_client", ciphertext: "enc" })),
      },
    });
    const secretStore: Pick<SecretStore, "load"> = {
      load: vi.fn(async () => JSON.stringify({ kind: "api_key", key: "client-own-key" })),
    };
    const runtime = {
      run: vi.fn(async function* () {
        yield {
          type: "done" as const,
          text: JSON.stringify({
            subject: "Expansão da Acme",
            body: "Oi Fernanda, vimos a expansão em Campinas — vale 10 min esta semana?",
          }),
        };
      }),
    } as unknown as AgentRuntime;

    await emitFunnelEvent(harness.prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "signal_added",
      factId: "sig_llm_1",
      payload: { signalId: "sig_llm_1", phrase: "Expansão em Campinas" },
    });

    const res = await processPendingFunnelEvents(
      { prisma: harness.prisma, runtime, secretStore },
      harness.now,
    );
    expect(res.approvals).toBe(1);
    expect(harness.triggerRuns[0]?.usedModel).toBe(true);
    expect(harness.createdDrafts[0]?.body).toBe(
      "Oi Fernanda, vimos a expansão em Campinas — vale 10 min esta semana?",
    );
    expect(harness.createdDrafts[0]?.status).toBe("pending");
  });
});

describe("funnel event concurrency", () => {
  it("handles different accounts side by side, so a slow model call does not hold the others", async () => {
    const tpl = templateById("signal_touch_draft");
    const harness = createFunnelHarness({
      account: { stage: "hot" },
      contacts: [
        { id: "c_1", name: "João Souza", phone: "5511988887777", email: "joao@acme.com.br" },
      ],
      routines: [
        {
          id: "rt_sig",
          name: tpl.defaultName,
          prompt: tpl.defaultPrompt,
          funnelTrigger: {
            event: tpl.event,
            playbookId: tpl.id,
            action: tpl.action,
            filters: tpl.defaultFilters,
          },
        },
      ],
    });
    const prisma = harness.prisma as unknown as {
      targetAccount: { findFirst: (args: { where: { id: string } }) => Promise<unknown> };
    };
    const findAccount = prisma.targetAccount.findFirst;
    prisma.targetAccount.findFirst = async ({ where }) =>
      findAccount({ where: { ...where, id: "acc_1" } }).then((row) =>
        row ? { ...(row as object), id: where.id } : null,
      );

    // The first model call only finishes once a second one has started.
    let secondStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      secondStarted = resolve;
    });
    let calls = 0;
    const inner = harness.runtime;
    const runtime = {
      run: async function* (req: never) {
        calls += 1;
        if (calls === 1) {
          const waited = await Promise.race([
            started.then(() => true),
            new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1_000)),
          ]);
          if (!waited) throw new Error("accounts were handled one at a time");
        } else {
          secondStarted();
        }
        yield* (inner as unknown as { run: (r: never) => AsyncIterable<unknown> }).run(req);
      },
    } as unknown as AgentRuntime;

    for (const accountId of ["acc_1", "acc_2"]) {
      await emitFunnelEvent(harness.prisma, {
        spaceId: "sp_1",
        accountId,
        eventType: "signal_added",
        factId: `sig_${accountId}`,
        payload: { signalId: `sig_${accountId}`, phrase: "Abriu nova fábrica em Campinas" },
      });
    }

    const res = await processPendingFunnelEvents(
      { prisma: harness.prisma, runtime, secretStore: harness.secretStore },
      harness.now,
    );
    expect(calls).toBe(2);
    expect(res.processed).toBe(2);
    expect(res.approvals).toBe(2);
    expect(res.failed).toBe(0);
  });
});
