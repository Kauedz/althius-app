import type { AgentRunModel, AgentRuntime, SecretStore } from "@althius/adapter-kit";
import type {
  AccountStage,
  FunnelActionKind,
  FunnelEventType,
  FunnelPlaybookId,
  FunnelTriggerConfig,
  FunnelTriggerRunStatus,
  InteractionChannel,
  SequenceChannel,
  SequenceStepInput,
} from "@althius/contracts";
import {
  CRM_STAGE,
  cadenceFor,
  FUNNEL_NO_REPLY_DEFAULT_DAYS,
  FunnelTriggerConfigSchema,
  isSignalValid,
  LINKEDIN_NOTE_MAX_LENGTH,
  SEQUENCE_STEP_BODY_MAX_LENGTH,
  unpackRoutinePrompt,
} from "@althius/contracts";
import { escapePromptData } from "@althius/core";
import { approvalEffectKey } from "@althius/core/node/approval-effect-key";
import type { PrismaClient, ThreadEvents } from "@althius/db";
import {
  appendEventInTransaction,
  appliedModelRole,
  createSequence,
  createThreadMessageInTransaction,
  emitFunnelEvent,
  getFunnelSpaceConfig,
  hasOpenFunnelDraft,
  runAsTenant,
} from "@althius/db";
import { getLogger } from "@althius/logging";
import { buildApprovalAskBlock } from "./approval-ask.js";
import { findConnectedModelCredential } from "./model-selection.js";
import { assertAllowedOpenAiCompatibleUrl } from "./openai-compatible-url.js";
import { parseModelSecret, resolveModelAuth } from "./pi-oauth.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const EVENT_BATCH_SIZE = 40;
const MODEL_DRAFT_TIMEOUT_MS = 25_000;
const PROMPT_REWRITE_TIMEOUT_MS = 20_000;
const NO_REPLY_SCAN_LOOKBACK_DAYS = 90;

export function parseFunnelTriggerConfig(value: unknown): FunnelTriggerConfig | null {
  if (value == null) return null;
  const parsed = FunnelTriggerConfigSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function foldText(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

export interface FunnelAccountContext {
  account: {
    id: string;
    spaceId: string;
    name: string;
    domain: string | null;
    segment: string | null;
    fit: string | null;
    stage: AccountStage;
    archivedAt: Date | null;
    wonAt: Date | null;
    assignedUserId: string | null;
    createdByUserId: string | null;
  };
  contacts: Array<{
    id: string;
    name: string;
    role: string | null;
    email: string | null;
    phone: string | null;
    linkedinUrl: string | null;
    committeeRole: string | null;
  }>;
  recentSignals: Array<{
    id: string;
    phrase: string;
    typeId: string | null;
    source: string | null;
    firedAt: Date;
  }>;
  recentInteractions: Array<{
    id: string;
    kind: string;
    channel: string | null;
    contactId: string | null;
    note: string | null;
    occurredAt: Date;
  }>;
  liveSequences: Array<{
    id: string;
    name: string;
    status: string;
    sentStepsCount: number;
  }>;
}

export interface StoredFunnelEvent {
  id: string;
  spaceId: string;
  accountId: string;
  eventType: FunnelEventType;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  occurredAt: Date;
}

export type FilterEvaluation = { matched: true } | { matched: false; reason: string };

/**
 * Pure filter evaluator shared by the worker runner and tests.
 * Always protects `archived` and `discarded` accounts, and protects `in_crm` accounts
 * unless the trigger explicitly opted into `allowInCrm` (e.g. inbound reply handling).
 */
export function evaluateFunnelTriggerFilter(
  config: FunnelTriggerConfig,
  event: Pick<StoredFunnelEvent, "eventType" | "payload">,
  context: FunnelAccountContext,
): FilterEvaluation {
  const handlesEvent =
    config.event === event.eventType || Boolean(config.additionalEvents?.includes(event.eventType));
  if (!handlesEvent) {
    return { matched: false, reason: "event_mismatch" };
  }
  if (context.account.archivedAt) {
    return { matched: false, reason: "account_archived" };
  }
  if (context.account.stage === "discarded") {
    return { matched: false, reason: "account_discarded" };
  }
  if (context.account.stage === CRM_STAGE && config.filters.allowInCrm !== true) {
    return { matched: false, reason: "account_in_crm" };
  }

  const { filters } = config;
  const payload = event.payload ?? {};

  if (event.eventType === "account_stage_changed") {
    const toStage = typeof payload.toStage === "string" ? (payload.toStage as AccountStage) : null;
    const fromStage =
      typeof payload.fromStage === "string" ? (payload.fromStage as AccountStage) : null;
    if (toStage === "discarded") {
      return { matched: false, reason: "account_discarded" };
    }
    if (toStage === CRM_STAGE && filters.allowInCrm !== true) {
      return { matched: false, reason: "account_in_crm" };
    }
    if (filters.stages?.length && (!toStage || !filters.stages.includes(toStage))) {
      return { matched: false, reason: "stage_mismatch" };
    }
    if (filters.fromStages?.length && (!fromStage || !filters.fromStages.includes(fromStage))) {
      return { matched: false, reason: "from_stage_mismatch" };
    }
  } else if (filters.stages?.length && !filters.stages.includes(context.account.stage)) {
    return { matched: false, reason: "stage_mismatch" };
  }

  if (filters.segments?.length) {
    const hay = foldText([context.account.segment, context.account.name].filter(Boolean).join(" "));
    const ok = filters.segments.some((term) => hay.includes(foldText(term)));
    if (!ok) return { matched: false, reason: "segment_mismatch" };
  }

  if (event.eventType === "signal_added" && filters.signalTypeIds?.length) {
    const typeId = typeof payload.typeId === "string" ? payload.typeId : null;
    if (!typeId || !filters.signalTypeIds.includes(typeId)) {
      return { matched: false, reason: "signal_type_mismatch" };
    }
  }

  if (
    (event.eventType === "inbound_reply" || event.eventType === "sequence_no_reply") &&
    filters.channels?.length
  ) {
    const channel =
      typeof payload.channel === "string" ? (payload.channel as InteractionChannel) : null;
    if (!channel || !filters.channels.includes(channel)) {
      return { matched: false, reason: "channel_mismatch" };
    }
  }

  if (event.eventType === "sequence_no_reply" && filters.silenceDays !== undefined) {
    const eventDays = typeof payload.silenceDays === "number" ? payload.silenceDays : null;
    if (eventDays !== null && eventDays < filters.silenceDays) {
      return { matched: false, reason: "silence_days_not_reached" };
    }
  }

  if (filters.requireNoLiveSequence && context.liveSequences.length > 0) {
    return { matched: false, reason: "live_sequence_exists" };
  }

  return { matched: true };
}

const COMMITTEE_PRIORITY: Record<string, number> = {
  decision_maker: 0,
  champion: 1,
  influencer: 2,
};

/** Loads account context from existing Revenue OS tables without introducing a parallel account store. */
export async function loadFunnelAccountContext(
  prisma: PrismaClient,
  spaceId: string,
  accountId: string,
  now: Date = new Date(),
): Promise<FunnelAccountContext | null> {
  const account = await prisma.targetAccount.findFirst({
    where: { id: accountId, spaceId },
    select: {
      id: true,
      spaceId: true,
      name: true,
      domain: true,
      segment: true,
      fit: true,
      stage: true,
      archivedAt: true,
      wonAt: true,
      assignedUserId: true,
      createdByUserId: true,
    },
  });
  if (!account) return null;

  const [contacts, signals, interactions, sequences] = await Promise.all([
    prisma.targetContact.findMany({
      where: {
        spaceId,
        accountId,
        OR: [{ committeeStatus: null }, { committeeStatus: { not: "discarded" } }],
      },
      select: {
        id: true,
        name: true,
        role: true,
        email: true,
        phone: true,
        linkedinUrl: true,
        committeeRole: true,
      },
      orderBy: [{ createdAt: "asc" }],
      take: 15,
    }),
    prisma.targetAccountSignal.findMany({
      where: { spaceId, accountId },
      select: { id: true, phrase: true, typeId: true, source: true, firedAt: true },
      orderBy: [{ firedAt: "desc" }],
      take: 10,
    }),
    prisma.targetInteraction.findMany({
      where: { spaceId, accountId },
      select: {
        id: true,
        kind: true,
        channel: true,
        contactId: true,
        note: true,
        occurredAt: true,
      },
      orderBy: [{ occurredAt: "desc" }],
      take: 8,
    }),
    prisma.targetSequence.findMany({
      where: { spaceId, accountId, status: { in: ["proposed", "active", "paused"] } },
      select: {
        id: true,
        name: true,
        status: true,
        steps: { where: { status: "sent" }, select: { id: true } },
      },
      orderBy: [{ createdAt: "desc" }],
      take: 5,
    }),
  ]);

  const sortedContacts = [...contacts].sort((a, b) => {
    const pa = a.committeeRole ? (COMMITTEE_PRIORITY[a.committeeRole] ?? 3) : 3;
    const pb = b.committeeRole ? (COMMITTEE_PRIORITY[b.committeeRole] ?? 3) : 3;
    return pa - pb;
  });

  const validSignals = signals
    .filter((s) => isSignalValid(s.firedAt.toISOString(), now))
    .slice(0, 5);

  return {
    account: {
      ...account,
      stage: account.stage as AccountStage,
    },
    contacts: sortedContacts,
    recentSignals: validSignals,
    recentInteractions: interactions,
    liveSequences: sequences.map((seq) => ({
      id: seq.id,
      name: seq.name,
      status: seq.status,
      sentStepsCount: seq.steps.length,
    })),
  };
}

export interface ClientConnectedModelDeps {
  prisma: PrismaClient;
  secretStore?: Pick<SecretStore, "load"> | undefined;
  mcpAllowPrivateEndpoint?: boolean | undefined;
}

/**
 * Resolves ONLY a model credential connected by the client in Settings → Models
 * (`findConnectedModelCredential` / `appliedModelRole`).
 * Never uses deployment/platform API keys or LLM environment variables.
 */
export async function resolveClientConnectedModel(
  deps: ClientConnectedModelDeps,
  scope: { userId: string; spaceId: string },
  options: {
    routineModel?: {
      modelProvider: string | null;
      modelId: string | null;
      thinkingLevel: string | null;
    } | null;
    botModel?: {
      modelProvider: string | null;
      modelId: string | null;
      thinkingLevel: string | null;
    } | null;
    preferredRoles?: ReadonlyArray<"fast" | "main">;
  } = {},
): Promise<AgentRunModel | null> {
  if (!deps.secretStore) return null;

  const candidates: Array<{
    provider: string;
    modelId: string;
    thinkingLevel: string | null;
    credentialId?: string | null;
  }> = [];

  if (options.routineModel?.modelProvider && options.routineModel.modelId) {
    candidates.push({
      provider: options.routineModel.modelProvider,
      modelId: options.routineModel.modelId,
      thinkingLevel: options.routineModel.thinkingLevel,
    });
  }
  if (options.botModel?.modelProvider && options.botModel.modelId) {
    candidates.push({
      provider: options.botModel.modelProvider,
      modelId: options.botModel.modelId,
      thinkingLevel: options.botModel.thinkingLevel,
    });
  }

  const roles = options.preferredRoles ?? ["main"];
  for (const role of roles) {
    const chosen = await appliedModelRole(deps.prisma, scope, role).catch(() => null);
    if (chosen?.primary) {
      candidates.push({
        provider: chosen.primary.provider,
        modelId: chosen.primary.modelId,
        thinkingLevel: chosen.primary.thinkingLevel ?? null,
        credentialId: chosen.primary.credentialId ?? null,
      });
    }
  }

  for (const candidate of candidates) {
    const credential = await findConnectedModelCredential(
      deps.prisma,
      deps.secretStore,
      scope,
      candidate.provider,
      candidate.modelId,
      candidate.credentialId ? { credentialId: candidate.credentialId } : {},
    ).catch(() => null);
    if (!credential) continue;

    const secretRow = await deps.prisma.secret
      .findFirst({
        where: { id: credential.secretId, userId: scope.userId, spaceId: null },
        select: { id: true, ciphertext: true },
      })
      .catch(() => null);
    if (!secretRow) continue;

    try {
      const plaintext = await deps.secretStore.load(secretRow.ciphertext, secretRow.id);
      const parsedSecret = parseModelSecret(plaintext);
      const resolved = await resolveModelAuth(plaintext, credential.provider, {
        persist: async () => undefined,
        retire: async () => undefined,
      });
      const baseUrl =
        resolved.secret.kind === "openai_compatible" ? resolved.secret.baseUrl : undefined;
      const allowPrivateEndpoint = baseUrl ? deps.mcpAllowPrivateEndpoint === true : undefined;
      if (baseUrl) {
        assertAllowedOpenAiCompatibleUrl(baseUrl, {
          allowPublic: true,
          allowPrivate: allowPrivateEndpoint,
        });
      }
      if (!resolved.apiKey && resolved.secret.kind !== "oauth" && !baseUrl) continue;

      return {
        provider: candidate.provider,
        id: candidate.modelId,
        apiKey: resolved.secret.kind === "oauth" ? undefined : resolved.apiKey,
        accountId: resolved.secret.kind === "api_key" ? resolved.secret.accountId : undefined,
        gatewayId: resolved.secret.kind === "api_key" ? resolved.secret.gatewayId : undefined,
        baseUrl,
        apiProtocol:
          resolved.secret.kind === "openai_compatible" ? resolved.secret.apiProtocol : undefined,
        headers: resolved.secret.kind === "openai_compatible" ? resolved.secret.headers : undefined,
        allowPrivateEndpoint,
        maxTokens: parsedSecret.maxTokens,
        thinkingLevel: (candidate.thinkingLevel as AgentRunModel["thinkingLevel"]) ?? null,
        oauth:
          resolved.secret.kind === "oauth"
            ? {
                credential: resolved.secret.credential,
                persist: async () => undefined,
                retire: async () => undefined,
              }
            : undefined,
      };
    } catch {}
  }

  return null;
}

async function runSingleClientCompletion(input: {
  runtime: AgentRuntime;
  model: AgentRunModel;
  spaceId: string;
  userId: string;
  botId: string;
  threadId: string;
  operationId: string;
  instructions: string;
  prompt: string;
  timeoutMs: number;
}): Promise<string | null> {
  let finalText = "";
  const signal = AbortSignal.timeout(input.timeoutMs);
  try {
    for await (const event of input.runtime.run(
      {
        botId: input.botId,
        threadId: input.threadId,
        runId: input.operationId,
        usageOperationKind: "setup",
        prompt: input.prompt,
        instructions: input.instructions,
        history: [],
        tools: [],
        model: input.model,
      },
      {
        operationId: input.operationId,
        traceId: input.operationId,
        spaceId: input.spaceId,
        userId: input.userId,
        signal,
      },
    )) {
      if (event.type === "done" && event.text) {
        finalText = event.text.trim();
      } else if (event.type === "text" && event.text) {
        finalText += event.text;
      }
    }
  } catch {
    return null;
  }
  const trimmed = finalText.trim();
  if (!trimmed || /^(?:I hit a problem:|Unknown model )/i.test(trimmed)) return null;
  return trimmed;
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1] ?? text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Natural-language helper to turn a short user goal into a clean routine prompt using ONLY the client's model. */
export async function rewriteFunnelPromptWithClientModel(
  deps: ClientConnectedModelDeps & { runtime?: AgentRuntime | undefined },
  scope: { userId: string; spaceId: string },
  input: { description: string; event: FunnelEventType; playbookId?: FunnelPlaybookId | undefined },
): Promise<{ prompt: string; usedModel: boolean }> {
  const fallback = `${input.description.trim()} Sempre preparar em rascunho para aprovação humana antes de qualquer envio ao prospect.`;
  if (!deps.runtime || !deps.secretStore) {
    return { prompt: fallback, usedModel: false };
  }
  const model = await resolveClientConnectedModel(deps, scope, {
    preferredRoles: ["fast", "main"],
  });
  if (!model) {
    return { prompt: fallback, usedModel: false };
  }
  const text = await runSingleClientCompletion({
    runtime: deps.runtime,
    model,
    spaceId: scope.spaceId,
    userId: scope.userId,
    botId: "funnel-prompt-helper",
    threadId: "funnel-prompt-helper",
    operationId: `funnel-rewrite:${scope.spaceId}:${Date.now()}`,
    instructions:
      "Reescreva o pedido do usuário como uma instrução curta, clara e objetiva em português (2 a 4 frases) para uma rotina de prospecção B2B em um Revenue OS (nunca use a palavra CRM). Toda mensagem ou cadência para prospect deve ficar em rascunho para aprovação humana. Responda apenas com o texto final da instrução.",
    prompt: [
      `Evento do funil: ${input.event}`,
      input.playbookId ? `Modelo base: ${input.playbookId}` : "",
      `<pedido>\n${escapePromptData(input.description)}\n</pedido>`,
    ]
      .filter(Boolean)
      .join("\n"),
    timeoutMs: PROMPT_REWRITE_TIMEOUT_MS,
  });
  return text
    ? { prompt: text.slice(0, 2000), usedModel: true }
    : { prompt: fallback, usedModel: false };
}

function summarizeContextForModel(context: FunnelAccountContext, event: StoredFunnelEvent): string {
  const contacts = context.contacts.slice(0, 3).map((c) => {
    const channels = [
      c.email ? "email" : null,
      c.phone ? "whatsapp" : null,
      c.linkedinUrl ? "linkedin" : null,
    ]
      .filter(Boolean)
      .join("/");
    return `${c.name}${c.role ? ` (${c.role})` : ""}${channels ? ` [${channels}]` : ""}`;
  });
  const signals = context.recentSignals.slice(0, 3).map((s) => s.phrase);
  const interactions = context.recentInteractions
    .slice(0, 3)
    .map((i) => `${i.kind}${i.channel ? `/${i.channel}` : ""}: ${(i.note ?? "").slice(0, 120)}`);
  return [
    `Conta: ${context.account.name}`,
    context.account.segment ? `Segmento: ${context.account.segment}` : null,
    `Etapa atual: ${context.account.stage}`,
    `Evento: ${event.eventType}`,
    `Dados do evento: ${JSON.stringify(event.payload).slice(0, 400)}`,
    contacts.length ? `Contatos: ${contacts.join("; ")}` : "Contatos: nenhum cadastrado",
    signals.length ? `Sinais recentes: ${signals.join(" | ")}` : "Sinais recentes: nenhum",
    interactions.length
      ? `Interações recentes: ${interactions.join(" | ")}`
      : "Interações recentes: nenhuma",
    `Sequências vivas: ${context.liveSequences.length}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function pickContactForChannel(
  contacts: FunnelAccountContext["contacts"],
  channel: SequenceChannel,
  preferredContactId?: string | null,
) {
  const hasAddress = (c: FunnelAccountContext["contacts"][number]) =>
    channel === "email"
      ? Boolean(c.email)
      : channel === "whatsapp"
        ? Boolean(c.phone)
        : Boolean(c.linkedinUrl);
  if (preferredContactId) {
    const exact = contacts.find((c) => c.id === preferredContactId && hasAddress(c));
    if (exact) return exact;
  }
  return contacts.find(hasAddress) ?? null;
}

function addressForChannel(
  contact: FunnelAccountContext["contacts"][number],
  channel: SequenceChannel,
): string | null {
  if (channel === "email") return contact.email;
  if (channel === "whatsapp") return contact.phone;
  return contact.linkedinUrl;
}

function pickBestTargetForMessage(
  context: FunnelAccountContext,
  event: StoredFunnelEvent,
): {
  channel: SequenceChannel;
  contact: FunnelAccountContext["contacts"][number];
  to: string;
} | null {
  const payload = event.payload ?? {};
  const preferredContactId = typeof payload.contactId === "string" ? payload.contactId : null;
  const preferredChannel =
    payload.channel === "email" || payload.channel === "whatsapp" || payload.channel === "linkedin"
      ? (payload.channel as SequenceChannel)
      : null;

  const channelOrder: SequenceChannel[] = preferredChannel
    ? [
        preferredChannel,
        ...(["whatsapp", "email", "linkedin"] as const).filter((ch) => ch !== preferredChannel),
      ]
    : ["whatsapp", "email", "linkedin"];

  for (const channel of channelOrder) {
    const contact = pickContactForChannel(context.contacts, channel, preferredContactId);
    if (!contact) continue;
    const to = addressForChannel(contact, channel);
    if (to) return { channel, contact, to };
  }
  return null;
}

function defaultSequenceDraft(
  context: FunnelAccountContext,
  event: StoredFunnelEvent,
): { name: string; steps: SequenceStepInput[] } {
  const usable = {
    email: context.contacts.some((c) => Boolean(c.email)),
    whatsapp: context.contacts.some((c) => Boolean(c.phone)),
    linkedin: context.contacts.some((c) => Boolean(c.linkedinUrl)),
  };
  const plan = cadenceFor({
    segment: context.account.segment,
    name: context.account.name,
    usable,
  });
  const topSignal = context.recentSignals[0]?.phrase;
  const hook = topSignal
    ? `Vi o sinal recente (${topSignal}) e queria trocar uma ideia rápida.`
    : `Acompanhamos o momento da ${context.account.name} e vimos uma oportunidade relevante para conversar.`;

  const steps: SequenceStepInput[] = plan.steps.map((step, index) => {
    const contact = pickContactForChannel(context.contacts, step.channel);
    const greeting = contact
      ? `Olá ${contact.name.split(/\s+/)[0]},`
      : `Olá time da ${context.account.name},`;
    const isConnectionNote = step.channel === "linkedin" && step.linkedinKind === "connection_note";
    const bodyBase =
      index === 0
        ? `${greeting} ${hook} Faz sentido agendarmos 15 minutos nesta semana?`
        : index === plan.steps.length - 1
          ? `${greeting} passando uma última vez sobre nossa conversa para a ${context.account.name}. Se agora não for prioridade, sem problema — fico à disposição.`
          : `${greeting} retomando meu contato sobre a ${context.account.name} (${step.purpose}). Posso enviar um resumo prático para vocês avaliarem?`;
    const body = isConnectionNote
      ? bodyBase.slice(0, LINKEDIN_NOTE_MAX_LENGTH)
      : bodyBase.slice(0, SEQUENCE_STEP_BODY_MAX_LENGTH);

    return {
      channel: step.channel,
      ...(step.channel === "linkedin" ? { linkedinKind: step.linkedinKind ?? "message" } : {}),
      ...(contact ? { contactId: contact.id } : {}),
      delayDays: step.delayDays,
      title: `Passo ${index + 1} · ${step.channel}`,
      ...(step.channel === "email"
        ? { subject: `${context.account.name} — próximo passo (${index + 1})` }
        : {}),
      body,
      ...(step.condition ? { condition: step.condition, branch: step.branch ?? "yes" } : {}),
    };
  });

  const stageNote =
    event.eventType === "account_stage_changed" && typeof event.payload.toStage === "string"
      ? event.payload.toStage
      : context.account.stage;
  return {
    name: `Cadência ${context.account.name} (${stageNote})`.slice(0, 120),
    steps,
  };
}

function defaultMessageDraft(
  config: FunnelTriggerConfig,
  context: FunnelAccountContext,
  event: StoredFunnelEvent,
  channel: SequenceChannel,
  contactName: string | null,
): { subject: string | null; body: string; contextNote: string; summary: string } {
  const firstName = contactName ? contactName.split(/\s+/)[0] : null;
  const greeting = firstName ? `Olá ${firstName},` : `Olá time da ${context.account.name},`;
  const payload = event.payload ?? {};

  if (config.playbookId === "signal_touch_draft" || event.eventType === "signal_added") {
    const phrase =
      typeof payload.phrase === "string" && payload.phrase.trim()
        ? payload.phrase.trim()
        : (context.recentSignals[0]?.phrase ?? "novidade recente na empresa");
    const body = `${greeting} acompanhamos um movimento recente da ${context.account.name} (${phrase}). Faz sentido trocarmos uma ideia rápida de 15 minutos sobre como podemos apoiar esse momento?`;
    return {
      subject:
        channel === "email" ? `Sobre ${phrase.slice(0, 80)} — ${context.account.name}` : null,
      body,
      contextNote: `Rascunho de toque gerado a partir do sinal em **${context.account.name}**: “${phrase}”. Revise e aprove antes de enviar.`,
      summary: `Toque sobre sinal para ${context.account.name}`,
    };
  }

  if (config.playbookId === "sequence_no_reply_nudge" || event.eventType === "sequence_no_reply") {
    const days =
      typeof payload.silenceDays === "number" ? payload.silenceDays : FUNNEL_NO_REPLY_DEFAULT_DAYS;
    const sentTotal = context.liveSequences.reduce((sum, s) => sum + s.sentStepsCount, 0);
    const pauseHint =
      sentTotal >= 3
        ? " Como já houve 3 ou mais passos enviados sem retorno, avalie também pausar a sequência."
        : "";
    const body = `${greeting} só passando rapidamente para saber se chegou a ver minha última mensagem sobre a ${context.account.name}. Se preferir retomarmos em outro momento, me avise por aqui.`;
    return {
      subject: channel === "email" ? `Re: ${context.account.name} — retomando contato` : null,
      body,
      contextNote: `Sem retorno inbound há ${days} dias em **${context.account.name}**.${pauseHint} Aprove o nudge abaixo ou rejeite para manter pausado.`,
      summary: `Nudge após ${days}d sem resposta (${context.account.name})`,
    };
  }

  if (config.playbookId === "inbound_reply_draft" || event.eventType === "inbound_reply") {
    const preview =
      typeof payload.preview === "string" && payload.preview.trim() ? payload.preview.trim() : null;
    const needsStage =
      context.account.stage !== "replied" &&
      context.account.stage !== "meeting" &&
      context.account.stage !== CRM_STAGE;
    const stageSuggestion = needsStage
      ? " Sugestão: atualizar etapa da conta para **Respondido** (`replied`)."
      : "";
    const body = `${greeting} obrigado pelo retorno! Posso te enviar dois horários disponíveis nesta semana para conversarmos rapidamente sobre a ${context.account.name}?`;
    return {
      subject: channel === "email" ? `Re: ${context.account.name}` : null,
      body,
      contextNote: `Resposta inbound recebida de **${context.account.name}**${preview ? ` (“${preview.slice(0, 120)}”)` : ""}.${stageSuggestion} Revise o rascunho antes de enviar.`,
      summary: needsStage
        ? `Resposta em rascunho + sugerir etapa Respondido (${context.account.name})`
        : `Resposta em rascunho para ${context.account.name}`,
    };
  }

  if (event.eventType === "meeting_no_show") {
    const body = `${greeting} não conseguimos nos conectar no horário combinado para a ${context.account.name}. Sem problema — imprevistos acontecem. Posso te enviar novamente o link da agenda para escolhermos um novo horário?`;
    return {
      subject:
        channel === "email" ? `Vamos remarcar nossa conversa? — ${context.account.name}` : null,
      body,
      contextNote: `Não comparecimento registrado para **${context.account.name}**. Revise e aprove o rascunho de remarcação antes de enviar.`,
      summary: `Rascunho de remarcação após no-show (${context.account.name})`,
    };
  }

  if (event.eventType === "meeting_cancelled") {
    const reason =
      typeof payload.reason === "string" && payload.reason.trim() ? payload.reason.trim() : null;
    const body = `${greeting} vi que precisamos cancelar a reunião com a ${context.account.name}. Quando fizer sentido retomarmos, posso te mandar um novo link de horários disponíveis.`;
    return {
      subject: channel === "email" ? `Sobre nossa reunião — ${context.account.name}` : null,
      body,
      contextNote: `Reunião cancelada para **${context.account.name}**${reason ? ` (${reason})` : ""}. Revise e aprove o rascunho antes de enviar.`,
      summary: `Rascunho pós-cancelamento (${context.account.name})`,
    };
  }

  if (config.playbookId === "form_submitted_first_touch" || event.eventType === "form_submitted") {
    const formName =
      typeof payload.formName === "string" && payload.formName.trim()
        ? payload.formName.trim()
        : "formulário";
    const needsStage = context.account.stage === "discovery" || context.account.stage === "fit";
    const stageSuggestion = needsStage
      ? " Sugestão: mover a conta para **Quente** (`hot`) ou **Abordagem** (`reaching_out`)."
      : "";
    const body = `${greeting} recebemos o envio da ${context.account.name} no ${formName}. Obrigado pelo contato! Qual o melhor horário nos próximos dias para fazermos um alinhamento rápido?`;
    return {
      subject: channel === "email" ? `Recebemos seu contato — ${context.account.name}` : null,
      body,
      contextNote: `Formulário recebido de **${context.account.name}** (${formName}).${stageSuggestion} Aprove o primeiro toque antes de enviar.`,
      summary: `Primeiro toque pós-formulário (${context.account.name})`,
    };
  }

  const body = `${greeting} tudo bem? Passando para alinhar o próximo passo com a ${context.account.name}. Quando fica melhor para falarmos?`;
  return {
    subject: channel === "email" ? `Próximo passo — ${context.account.name}` : null,
    body,
    contextNote: `Rascunho de mensagem preparado para **${context.account.name}**. Revise e aprove antes de enviar.`,
    summary: `Rascunho de mensagem para ${context.account.name}`,
  };
}

function defaultInternalMeetingNote(
  context: FunnelAccountContext,
  event: StoredFunnelEvent,
): { text: string; summary: string } {
  const payload = event.payload ?? {};
  const needsStage = context.account.stage !== "meeting" && context.account.stage !== CRM_STAGE;
  const stageLine = needsStage
    ? "Sugestão de funil: mover a conta para a etapa **Reunião** (`meeting`)."
    : "A conta já está na etapa **Reunião**.";
  const isBooked = event.eventType === "meeting_booked";
  const isCancelled = event.eventType === "meeting_cancelled";
  const isNoShow = event.eventType === "meeting_no_show";
  const headingKind = isNoShow
    ? "Não comparecimento em reunião"
    : isCancelled
      ? "Reunião cancelada"
      : isBooked
        ? "Reunião agendada"
        : "Reunião registrada";
  const title =
    typeof payload.title === "string" && payload.title.trim() ? payload.title.trim() : null;
  const note = typeof payload.note === "string" && payload.note.trim() ? payload.note.trim() : null;
  const reason =
    typeof payload.reason === "string" && payload.reason.trim() ? payload.reason.trim() : null;
  const startsAt =
    typeof payload.startsAt === "string"
      ? payload.startsAt
      : typeof payload.occurredAt === "string"
        ? payload.occurredAt
        : null;
  const contacts = context.contacts
    .slice(0, 3)
    .map((c) => `${c.name}${c.role ? ` (${c.role})` : ""}`)
    .join(", ");
  const topSignal = context.recentSignals[0]?.phrase;

  const lines = [
    `Lembrete interno · ${headingKind} com **${context.account.name}**`,
    !isCancelled && !isNoShow ? stageLine : null,
    title ? `Pauta: ${title}` : null,
    startsAt ? `Data: ${startsAt}` : null,
    reason ? `Motivo: ${reason}` : null,
    note ? `Resumo: ${note}` : null,
    contacts ? `Contatos principais: ${contacts}` : null,
    topSignal ? `Sinal recente: ${topSignal}` : null,
    "Nenhum envio externo foi disparado ao prospect.",
  ].filter(Boolean);

  return {
    text: lines.join("\n"),
    summary: needsStage
      ? `Lembrete de reunião + sugerir etapa Reunião (${context.account.name})`
      : `Lembrete interno de reunião (${context.account.name})`,
  };
}

async function postBotThreadMessage(
  deps: { prisma: PrismaClient; events?: ThreadEvents | undefined },
  input: { spaceId: string; threadId: string; botId: string; text: string },
): Promise<string | null> {
  const blocks = [{ kind: "text" as const, text: input.text }];
  const saved = await deps.prisma.$transaction(async (tx) => {
    const message = await createThreadMessageInTransaction(tx, {
      threadId: input.threadId,
      botId: input.botId,
      role: "bot",
      blocks,
    });
    const event = await appendEventInTransaction(tx, {
      spaceId: input.spaceId,
      threadId: input.threadId,
      botId: input.botId,
      type: "thread.message.created",
      payload: { messageId: message.id, role: "bot", blocks },
    });
    return { messageId: message.id, seq: event.seq };
  });
  await deps.events?.notify(input.threadId, saved.seq).catch(() => undefined);
  return saved.messageId;
}

/**
 * Creates a paused approval card (`waiting_input` run + intended `message_send` effect + AskCard)
 * that appears natively in `/app/aprovacoes` and in the bot's chat, without sending anything.
 */
async function createMessageApprovalCard(
  deps: { prisma: PrismaClient; events?: ThreadEvents | undefined },
  input: {
    spaceId: string;
    userId: string;
    botId: string;
    threadId: string;
    routineId: string;
    taskPrompt: string;
    contextNote: string;
    messageArgs: {
      channel: SequenceChannel;
      to: string;
      subject?: string;
      body: string;
      contactId?: string;
    };
  },
): Promise<{ runId: string; messageId: string }> {
  const saved = await deps.prisma.$transaction(async (tx) => {
    const task = await tx.task.create({
      data: {
        spaceId: input.spaceId,
        botId: input.botId,
        threadId: input.threadId,
        userId: input.userId,
        prompt: input.taskPrompt,
        status: "running",
      },
    });
    const run = await tx.run.create({
      data: {
        spaceId: input.spaceId,
        botId: input.botId,
        threadId: input.threadId,
        taskId: task.id,
        userId: input.userId,
        status: "waiting_input",
        trigger: "routine",
        routineId: input.routineId,
      },
    });
    const effectKey = approvalEffectKey(run.id, "message_send", input.messageArgs);
    const effect = await tx.externalEffect.create({
      data: {
        spaceId: input.spaceId,
        runId: run.id,
        kind: "message_send",
        idempotencyKey: effectKey,
        status: "intended",
        request: input.messageArgs as never,
      },
    });
    const askBlock = buildApprovalAskBlock(effect.id, "message_send", input.messageArgs, []);
    const blocks = [{ kind: "text" as const, text: input.contextNote }, askBlock];
    const message = await createThreadMessageInTransaction(tx, {
      threadId: input.threadId,
      botId: input.botId,
      runId: run.id,
      role: "bot",
      blocks,
    });
    const event = await appendEventInTransaction(tx, {
      spaceId: input.spaceId,
      threadId: input.threadId,
      botId: input.botId,
      runId: run.id,
      type: "thread.message.created",
      payload: { messageId: message.id, role: "bot", blocks },
    });
    return { runId: run.id, messageId: message.id, seq: event.seq };
  });
  await deps.events?.notify(input.threadId, saved.seq).catch(() => undefined);
  return { runId: saved.runId, messageId: saved.messageId };
}

export interface FunnelTriggerRunnerDeps {
  prisma: PrismaClient;
  events?: ThreadEvents | undefined;
  runtime?: AgentRuntime | undefined;
  secretStore?: Pick<SecretStore, "load"> | undefined;
  mcpAllowPrivateEndpoint?: boolean | undefined;
  onAccountChange?: ((spaceId: string) => Promise<void>) | undefined;
}

type RoutineWithBot = {
  id: string;
  spaceId: string;
  botId: string;
  userId: string;
  threadId: string | null;
  name: string;
  prompt: string;
  notify: boolean;
  modelProvider: string | null;
  modelId: string | null;
  thinkingLevel: string | null;
  funnelTrigger: unknown;
  bot: {
    id: string;
    name: string;
    archivedAt: Date | null;
    modelProvider: string | null;
    modelId: string | null;
    thinkingLevel: string | null;
    thread: { id: string } | null;
  };
};

async function recordTriggerRun(
  prisma: PrismaClient,
  data: {
    spaceId: string;
    routineId: string;
    eventId: string;
    accountId: string;
    eventType: FunnelEventType;
    playbookId: FunnelPlaybookId;
    status: FunnelTriggerRunStatus;
    generatedApproval: boolean;
    usedModel: boolean;
    approvalKind?: "sequence" | "chat" | null;
    sequenceId?: string | null;
    runId?: string | null;
    messageId?: string | null;
    summary?: string | null;
    reason?: string | null;
  },
): Promise<boolean> {
  try {
    await prisma.funnelTriggerRun.create({
      data: {
        spaceId: data.spaceId,
        routineId: data.routineId,
        eventId: data.eventId,
        accountId: data.accountId,
        eventType: data.eventType,
        playbookId: data.playbookId,
        status: data.status,
        generatedApproval: data.generatedApproval,
        usedModel: data.usedModel,
        approvalKind: data.approvalKind ?? null,
        sequenceId: data.sequenceId ?? null,
        runId: data.runId ?? null,
        messageId: data.messageId ?? null,
        summary: data.summary ?? null,
        reason: data.reason ?? null,
      },
    });
    // Structured observability log: no secrets, no raw prompt, no full prospect PII.
    getLogger().info("funnel_trigger.evaluated", {
      "space.id": data.spaceId,
      "account.id": data.accountId,
      "routine.id": data.routineId,
      "funnel.event_type": data.eventType,
      "funnel.playbook_id": data.playbookId,
      "funnel.status": data.status,
      "funnel.generated_approval": data.generatedApproval,
      "funnel.used_model": data.usedModel,
      ...(data.reason ? { "funnel.reason": data.reason } : {}),
    });
    return true;
  } catch (error) {
    if ((error as { code?: string } | null)?.code === "P2002") return false;
    throw error;
  }
}

async function executeOneRoutineForEvent(
  deps: FunnelTriggerRunnerDeps,
  routine: RoutineWithBot,
  config: FunnelTriggerConfig,
  event: StoredFunnelEvent,
  context: FunnelAccountContext,
  now: Date,
): Promise<{ status: FunnelTriggerRunStatus; generatedApproval: boolean; usedModel: boolean }> {
  const already = await deps.prisma.funnelTriggerRun.findUnique({
    where: { routineId_eventId: { routineId: routine.id, eventId: event.id } },
    select: { id: true },
  });
  if (already) {
    return { status: "ignored_duplicate", generatedApproval: false, usedModel: false };
  }

  const filterCheck = evaluateFunnelTriggerFilter(config, event, context);
  if (!filterCheck.matched) {
    // Only record filter skips for routines that actually subscribe to this event type.
    if (filterCheck.reason !== "event_mismatch") {
      await recordTriggerRun(deps.prisma, {
        spaceId: event.spaceId,
        routineId: routine.id,
        eventId: event.id,
        accountId: event.accountId,
        eventType: event.eventType,
        playbookId: config.playbookId,
        status: "ignored_filter",
        generatedApproval: false,
        usedModel: false,
        reason: filterCheck.reason,
      });
    }
    return { status: "ignored_filter", generatedApproval: false, usedModel: false };
  }

  const action: FunnelActionKind = config.action;

  // Repeat cutoff: at most one open draft/approval of the same playbook for the same account.
  if (action === "propose_sequence" || action === "draft_message") {
    const openExists = await hasOpenFunnelDraft(deps.prisma, {
      spaceId: event.spaceId,
      accountId: event.accountId,
      playbookId: config.playbookId,
      action,
    });
    if (openExists) {
      await recordTriggerRun(deps.prisma, {
        spaceId: event.spaceId,
        routineId: routine.id,
        eventId: event.id,
        accountId: event.accountId,
        eventType: event.eventType,
        playbookId: config.playbookId,
        status: "ignored_duplicate",
        generatedApproval: false,
        usedModel: false,
        reason: "open_draft_exists",
      });
      return { status: "ignored_duplicate", generatedApproval: false, usedModel: false };
    }
  }

  const threadId = routine.threadId ?? routine.bot.thread?.id ?? null;
  const userPromptText = unpackRoutinePrompt(routine.prompt).text;
  const clientModel =
    deps.runtime && deps.secretStore
      ? await resolveClientConnectedModel(
          deps,
          { userId: routine.userId, spaceId: routine.spaceId },
          {
            routineModel: {
              modelProvider: routine.modelProvider,
              modelId: routine.modelId,
              thinkingLevel: routine.thinkingLevel,
            },
            botModel: {
              modelProvider: routine.bot.modelProvider,
              modelId: routine.bot.modelId,
              thinkingLevel: routine.bot.thinkingLevel,
            },
            preferredRoles: ["main"],
          },
        )
      : null;

  let usedModel = false;

  try {
    if (action === "propose_sequence") {
      const draft = defaultSequenceDraft(context, event);
      if (clientModel && deps.runtime && threadId) {
        const modelRaw = await runSingleClientCompletion({
          runtime: deps.runtime,
          model: clientModel,
          spaceId: routine.spaceId,
          userId: routine.userId,
          botId: routine.botId,
          threadId,
          operationId: `funnel-seq:${routine.id}:${event.id}`,
          instructions:
            'Você prepara propostas de cadência B2B em português no Revenue OS (nunca use a palavra CRM). Retorne JSON estrito: {"name":"...","steps":[{"subject":"...","body":"..."}]} com exatamente o mesmo número de passos da estrutura informada, curtos e consultivos.',
          prompt: [
            `Instrução do gatilho:\n${userPromptText}`,
            `\nContexto da conta:\n${summarizeContextForModel(context, event)}`,
            `\nPassos planejados (${draft.steps.length}):`,
            ...draft.steps.map(
              (s, i) => `${i + 1}. canal=${s.channel}, delayDays=${s.delayDays}, titulo=${s.title}`,
            ),
          ].join("\n"),
          timeoutMs: MODEL_DRAFT_TIMEOUT_MS,
        });
        const parsed = modelRaw ? extractJsonObject(modelRaw) : null;
        if (parsed) {
          usedModel = true;
          if (typeof parsed.name === "string" && parsed.name.trim()) {
            draft.name = parsed.name.trim().slice(0, 120);
          }
          const modelSteps = Array.isArray(parsed.steps) ? parsed.steps : null;
          if (modelSteps) {
            draft.steps = draft.steps.map((step, idx) => {
              const item = modelSteps[idx] as { subject?: unknown; body?: unknown } | undefined;
              const nextBody =
                typeof item?.body === "string" && item.body.trim() ? item.body.trim() : step.body;
              const maxLen =
                step.channel === "linkedin" && step.linkedinKind === "connection_note"
                  ? LINKEDIN_NOTE_MAX_LENGTH
                  : SEQUENCE_STEP_BODY_MAX_LENGTH;
              return {
                ...step,
                ...(step.channel === "email" &&
                typeof item?.subject === "string" &&
                item.subject.trim()
                  ? { subject: item.subject.trim().slice(0, 200) }
                  : {}),
                body: nextBody.slice(0, maxLen),
              };
            });
          }
        }
      }

      const ownerUserId =
        context.account.assignedUserId ?? context.account.createdByUserId ?? routine.userId;
      const created = await createSequence(
        deps.prisma,
        routine.spaceId,
        { accountId: context.account.id, name: draft.name, steps: draft.steps },
        { createdByBotId: routine.botId, createdByUserId: ownerUserId },
      );
      if (!created.ok) {
        throw new Error(created.error);
      }
      const summary = `Sequência proposta (${draft.steps.length} passos) para ${context.account.name}`;
      let messageId: string | null = null;
      if (routine.notify && threadId) {
        messageId = await postBotThreadMessage(deps, {
          spaceId: routine.spaceId,
          threadId,
          botId: routine.botId,
          text: `Proposta de sequência **${created.value.name}** criada para **${context.account.name}** (${draft.steps.length} passos). Revise e aprove em Aprovações antes de iniciar envios.`,
        });
      }
      await deps.prisma.routine.updateMany({
        where: { id: routine.id },
        data: { lastRunAt: now },
      });
      await recordTriggerRun(deps.prisma, {
        spaceId: event.spaceId,
        routineId: routine.id,
        eventId: event.id,
        accountId: event.accountId,
        eventType: event.eventType,
        playbookId: config.playbookId,
        status: "awaiting_approval",
        generatedApproval: true,
        usedModel,
        approvalKind: "sequence",
        sequenceId: created.value.id,
        messageId,
        summary,
      });
      await deps.onAccountChange?.(event.spaceId).catch(() => undefined);
      return { status: "awaiting_approval", generatedApproval: true, usedModel };
    }

    if (action === "draft_message") {
      const target = pickBestTargetForMessage(context, event);
      const channel: SequenceChannel = target?.channel ?? "email";
      const draft = defaultMessageDraft(
        config,
        context,
        event,
        channel,
        target?.contact.name ?? null,
      );

      if (clientModel && deps.runtime && threadId) {
        const modelRaw = await runSingleClientCompletion({
          runtime: deps.runtime,
          model: clientModel,
          spaceId: routine.spaceId,
          userId: routine.userId,
          botId: routine.botId,
          threadId,
          operationId: `funnel-msg:${routine.id}:${event.id}`,
          instructions:
            'Você redige rascunhos curtos e naturais de prospecção/follow-up B2B em português no Revenue OS (nunca use a palavra CRM). Retorne JSON estrito: {"subject":"...","body":"..."} (subject opcional se não for e-mail). Nunca diga que já enviou.',
          prompt: [
            `Instrução do gatilho:\n${userPromptText}`,
            `Canal alvo: ${channel}`,
            `\nContexto da conta:\n${summarizeContextForModel(context, event)}`,
          ].join("\n"),
          timeoutMs: MODEL_DRAFT_TIMEOUT_MS,
        });
        const parsed = modelRaw ? extractJsonObject(modelRaw) : null;
        if (parsed && typeof parsed.body === "string" && parsed.body.trim()) {
          usedModel = true;
          draft.body = parsed.body.trim().slice(0, SEQUENCE_STEP_BODY_MAX_LENGTH);
          if (channel === "email" && typeof parsed.subject === "string" && parsed.subject.trim()) {
            draft.subject = parsed.subject.trim().slice(0, 200);
          }
        }
      }

      if (target && threadId) {
        const messageArgs = {
          channel: target.channel,
          to: target.to,
          ...(target.channel === "email"
            ? { subject: draft.subject ?? `Contato — ${context.account.name}` }
            : {}),
          body: draft.body,
          contactId: target.contact.id,
        };
        const card = await createMessageApprovalCard(deps, {
          spaceId: routine.spaceId,
          userId: routine.userId,
          botId: routine.botId,
          threadId,
          routineId: routine.id,
          taskPrompt: [
            userPromptText,
            "",
            `[Gatilho de funil: ${event.eventType} · conta ${context.account.name}]`,
            "Se a aprovação do envio abaixo for concedida, chame `message_send` com exatamente estes argumentos aprovados; se for negada, não envie nada e apenas confirme que o rascunho foi descartado:",
            JSON.stringify(messageArgs),
          ].join("\n"),
          contextNote: draft.contextNote,
          messageArgs,
        });
        await deps.prisma.routine.updateMany({
          where: { id: routine.id },
          data: { lastRunAt: now },
        });
        await recordTriggerRun(deps.prisma, {
          spaceId: event.spaceId,
          routineId: routine.id,
          eventId: event.id,
          accountId: event.accountId,
          eventType: event.eventType,
          playbookId: config.playbookId,
          status: "awaiting_approval",
          generatedApproval: true,
          usedModel,
          approvalKind: "chat",
          runId: card.runId,
          messageId: card.messageId,
          summary: draft.summary,
        });
        await deps.onAccountChange?.(event.spaceId).catch(() => undefined);
        return { status: "awaiting_approval", generatedApproval: true, usedModel };
      }

      // Account has no contact address yet: still land a 1-step proposed draft in /app/aprovacoes.
      const ownerUserId =
        context.account.assignedUserId ?? context.account.createdByUserId ?? routine.userId;
      const created = await createSequence(
        deps.prisma,
        routine.spaceId,
        {
          accountId: context.account.id,
          name: draft.summary.slice(0, 120),
          steps: [
            {
              channel: "email",
              delayDays: 0,
              title: "Rascunho de toque",
              subject: draft.subject ?? `Contato — ${context.account.name}`,
              body: draft.body,
            },
          ],
        },
        { createdByBotId: routine.botId, createdByUserId: ownerUserId },
      );
      if (!created.ok) {
        throw new Error(created.error);
      }
      let messageId: string | null = null;
      if (routine.notify && threadId) {
        messageId = await postBotThreadMessage(deps, {
          spaceId: routine.spaceId,
          threadId,
          botId: routine.botId,
          text: `${draft.contextNote}\n\nSem endereço de contato cadastrado ainda — salvo como rascunho em Aprovações para definir o destinatário e aprovar.`,
        });
      }
      await deps.prisma.routine.updateMany({
        where: { id: routine.id },
        data: { lastRunAt: now },
      });
      await recordTriggerRun(deps.prisma, {
        spaceId: event.spaceId,
        routineId: routine.id,
        eventId: event.id,
        accountId: event.accountId,
        eventType: event.eventType,
        playbookId: config.playbookId,
        status: "awaiting_approval",
        generatedApproval: true,
        usedModel,
        approvalKind: "sequence",
        sequenceId: created.value.id,
        messageId,
        summary: draft.summary,
      });
      await deps.onAccountChange?.(event.spaceId).catch(() => undefined);
      return { status: "awaiting_approval", generatedApproval: true, usedModel };
    }

    // action === "internal_note" (e.g. meeting_logged / meeting_booked): internal thread reminder, no cold outbound.
    const note = defaultInternalMeetingNote(context, event);
    if (clientModel && deps.runtime && threadId) {
      const modelText = await runSingleClientCompletion({
        runtime: deps.runtime,
        model: clientModel,
        spaceId: routine.spaceId,
        userId: routine.userId,
        botId: routine.botId,
        threadId,
        operationId: `funnel-note:${routine.id}:${event.id}`,
        instructions:
          "Você escreve lembretes internos curtos (3 a 5 linhas) em português para o vendedor no Revenue OS (nunca use a palavra CRM). Não redija e-mail frio nem envie nada ao prospect.",
        prompt: [
          `Instrução do gatilho:\n${userPromptText}`,
          `\nContexto da conta:\n${summarizeContextForModel(context, event)}`,
        ].join("\n"),
        timeoutMs: MODEL_DRAFT_TIMEOUT_MS,
      });
      if (modelText) {
        usedModel = true;
        const stageHint =
          context.account.stage !== "meeting" && context.account.stage !== CRM_STAGE
            ? "\nSugestão: atualizar etapa da conta para Reunião (`meeting`)."
            : "";
        note.text = `${modelText}${stageHint}`;
      }
    }

    const messageId = threadId
      ? await postBotThreadMessage(deps, {
          spaceId: routine.spaceId,
          threadId,
          botId: routine.botId,
          text: note.text,
        })
      : null;
    await deps.prisma.routine.updateMany({
      where: { id: routine.id },
      data: { lastRunAt: now },
    });
    await recordTriggerRun(deps.prisma, {
      spaceId: event.spaceId,
      routineId: routine.id,
      eventId: event.id,
      accountId: event.accountId,
      eventType: event.eventType,
      playbookId: config.playbookId,
      status: "succeeded",
      generatedApproval: false,
      usedModel,
      messageId,
      summary: note.summary,
    });
    return { status: "succeeded", generatedApproval: false, usedModel };
  } catch (error) {
    const reason = error instanceof Error ? error.message.slice(0, 180) : "trigger_execution_error";
    await recordTriggerRun(deps.prisma, {
      spaceId: event.spaceId,
      routineId: routine.id,
      eventId: event.id,
      accountId: event.accountId,
      eventType: event.eventType,
      playbookId: config.playbookId,
      status: "failed",
      generatedApproval: false,
      usedModel,
      reason,
    });
    return { status: "failed", generatedApproval: false, usedModel };
  }
}

/**
 * Periodic checker for `sequence_no_reply`: scans active (or completed-ended) sequences whose
 * latest sent step has been silent for at least the configured `silenceDays` with no inbound
 * interaction after `sentAt`, and emits idempotent canonical `sequence_no_reply` events.
 */
export async function scanSequenceNoReplyEvents(
  prisma: PrismaClient,
  now: Date = new Date(),
): Promise<{ scanned: number; emitted: number }> {
  const routines = await prisma.routine.findMany({
    where: {
      active: true,
      funnelTrigger: { not: null as never },
      bot: { archivedAt: null },
    },
    select: { spaceId: true, funnelTrigger: true },
  });

  const thresholdsBySpace = new Map<string, Set<number>>();
  for (const routine of routines) {
    const config = parseFunnelTriggerConfig(routine.funnelTrigger);
    if (!config) continue;
    const handles =
      config.event === "sequence_no_reply" ||
      Boolean(config.additionalEvents?.includes("sequence_no_reply"));
    if (!handles) continue;
    const days = config.filters.silenceDays ?? FUNNEL_NO_REPLY_DEFAULT_DAYS;
    const set = thresholdsBySpace.get(routine.spaceId) ?? new Set<number>();
    set.add(days);
    thresholdsBySpace.set(routine.spaceId, set);
  }

  let scanned = 0;
  let emitted = 0;
  const oldestAllowed = new Date(now.getTime() - NO_REPLY_SCAN_LOOKBACK_DAYS * DAY_MS);

  for (const [spaceId, thresholds] of thresholdsBySpace) {
    const spaceConfig = await getFunnelSpaceConfig(prisma, spaceId);
    if (!spaceConfig.enabled) continue;

    const minDays = Math.min(...thresholds);
    const maxCutoff = new Date(now.getTime() - minDays * DAY_MS);

    const sequences = await prisma.targetSequence.findMany({
      where: {
        spaceId,
        OR: [{ status: "active" }, { status: "ended", endedBy: "completed" }],
        account: {
          archivedAt: null,
          stage: { notIn: ["discarded", CRM_STAGE, "replied", "meeting"] },
        },
        steps: {
          some: {
            status: "sent",
            sentAt: { not: null, lte: maxCutoff, gte: oldestAllowed },
          },
        },
      },
      select: {
        id: true,
        accountId: true,
        steps: {
          where: { status: "sent", sentAt: { not: null } },
          orderBy: [{ sentAt: "desc" }, { order: "desc" }],
          take: 1,
          select: { id: true, order: true, channel: true, sentAt: true, contactId: true },
        },
      },
      take: 200,
    });

    for (const seq of sequences) {
      const latestStep = seq.steps[0];
      if (!latestStep?.sentAt) continue;
      scanned += 1;

      const elapsedDays = (now.getTime() - latestStep.sentAt.getTime()) / DAY_MS;
      const reachedThresholds = [...thresholds]
        .filter((days) => elapsedDays >= days)
        .sort((a, b) => a - b);
      if (reachedThresholds.length === 0) continue;

      // Never emit if ANY inbound reply (email_received, message_received, or bridged inbound call) landed after sentAt.
      const inbound = await prisma.targetInteraction.findFirst({
        where: {
          spaceId,
          accountId: seq.accountId,
          occurredAt: { gt: latestStep.sentAt },
          OR: [
            { kind: { in: ["email_received", "message_received"] } },
            { kind: "call", origin: "bridge", createdByUserId: null, createdByBotId: null },
          ],
        },
        select: { id: true },
      });
      if (inbound) continue;

      for (const silenceDays of reachedThresholds) {
        const result = await emitFunnelEvent(prisma, {
          spaceId,
          accountId: seq.accountId,
          eventType: "sequence_no_reply",
          factId: `${latestStep.id}:${silenceDays}d`,
          payload: {
            sequenceId: seq.id,
            stepId: latestStep.id,
            stepOrder: latestStep.order,
            channel: latestStep.channel as SequenceChannel,
            sentAt: latestStep.sentAt.toISOString(),
            silenceDays,
            contactId: latestStep.contactId,
          },
          occurredAt: now.toISOString(),
        });
        if (result.emitted) emitted += 1;
      }
    }
  }

  return { scanned, emitted };
}

/**
 * Processes pending canonical funnel events across spaces, evaluating matching funnel routines
 * in each routine owner's tenant context. Outbound actions ALWAYS create approvals in layer 1.
 */
export async function processPendingFunnelEvents(
  deps: FunnelTriggerRunnerDeps,
  now: Date = new Date(),
): Promise<{
  processed: number;
  approvals: number;
  succeeded: number;
  ignored: number;
  failed: number;
}> {
  const pendingEvents = await deps.prisma.funnelEvent.findMany({
    where: { processedAt: null },
    orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
    take: EVENT_BATCH_SIZE,
  });

  let processed = 0;
  let approvals = 0;
  let succeeded = 0;
  let ignored = 0;
  let failed = 0;

  for (const row of pendingEvents) {
    // Claim the event once across concurrent worker instances.
    const claimed = await deps.prisma.funnelEvent.updateMany({
      where: { id: row.id, processedAt: null },
      data: { processedAt: now },
    });
    if (claimed.count !== 1) continue;
    processed += 1;

    const spaceConfig = await getFunnelSpaceConfig(deps.prisma, row.spaceId);
    if (!spaceConfig.enabled) continue;

    const routines = await deps.prisma.routine.findMany({
      where: {
        spaceId: row.spaceId,
        active: true,
        funnelTrigger: { not: null as never },
        bot: { archivedAt: null },
      },
      include: {
        bot: {
          select: {
            id: true,
            name: true,
            archivedAt: true,
            modelProvider: true,
            modelId: true,
            thinkingLevel: true,
            thread: { select: { id: true } },
          },
        },
      },
      orderBy: [{ createdAt: "asc" }],
    });
    if (routines.length === 0) continue;

    const context = await loadFunnelAccountContext(deps.prisma, row.spaceId, row.accountId, now);
    if (!context) continue;

    const storedEvent: StoredFunnelEvent = {
      id: row.id,
      spaceId: row.spaceId,
      accountId: row.accountId,
      eventType: row.eventType as FunnelEventType,
      idempotencyKey: row.idempotencyKey,
      payload:
        row.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
          ? (row.payload as Record<string, unknown>)
          : {},
      occurredAt: row.occurredAt,
    };

    for (const routine of routines) {
      const config = parseFunnelTriggerConfig(routine.funnelTrigger);
      if (!config) continue;

      const outcome = await runAsTenant({ spaceId: routine.spaceId, userId: routine.userId }, () =>
        executeOneRoutineForEvent(deps, routine, config, storedEvent, context, now),
      );

      if (outcome.status === "awaiting_approval") approvals += 1;
      else if (outcome.status === "succeeded") succeeded += 1;
      else if (outcome.status === "failed") failed += 1;
      else ignored += 1;
    }
  }

  return { processed, approvals, succeeded, ignored, failed };
}

/** Combined periodic pass for the worker reconciler: check sequence silence, then process events. */
export async function reconcileFunnelTriggers(
  deps: FunnelTriggerRunnerDeps,
  now: Date = new Date(),
) {
  const silence = await scanSequenceNoReplyEvents(deps.prisma, now);
  const events = await processPendingFunnelEvents(deps, now);
  return { silence, events };
}
