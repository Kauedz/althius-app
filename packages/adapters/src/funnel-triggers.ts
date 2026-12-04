import type {
  AgentRunModel,
  AgentRuntime,
  AutoReviewProvider,
  SecretStore,
} from "@althius/adapter-kit";
import type {
  AccountStage,
  FunnelActionKind,
  FunnelEventType,
  FunnelPlaybookId,
  FunnelSpaceConfig,
  FunnelTriggerConfig,
  FunnelTriggerRunStatus,
  InteractionChannel,
  LinkedinKind,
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
import type { PrismaClient, ThreadEvents } from "@althius/db";
import {
  appendEventInTransaction,
  appliedModelRole,
  claimProspectDraftForSend,
  completeProspectDraftSend,
  createProspectDraft,
  createSequence,
  createThreadMessageInTransaction,
  emitFunnelEvent,
  failProspectDraft,
  getFunnelSpaceConfig,
  hasOpenFunnelDraft,
  hasOpenProspectDraft,
  revertProspectDraftToPending,
  runAsTenant,
} from "@althius/db";
import { getLogger } from "@althius/logging";
import { findConnectedModelCredential } from "./model-selection.js";
import { assertAllowedOpenAiCompatibleUrl } from "./openai-compatible-url.js";
import { parseModelSecret, resolveModelAuth } from "./pi-oauth.js";
import {
  buildProspectReplyMessages,
  deliverProspectReply,
  evaluateAutopilotEligibility,
  isEventEnabledForProspectBot,
  PROSPECT_MODEL_GENERATION_FAILED_REASON,
  PROSPECT_MODEL_NOT_CONNECTED_REASON,
  parseProspectDraftModelOutput,
  resolveEffectiveProspectReplyMode,
  runOptionalProspectAutoReview,
  selectProspectReplyTarget,
} from "./prospect-bot.js";
import type { SequenceSender } from "./sequence-dispatch.js";
import { SequenceSendRefused } from "./sequence-dispatch.js";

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
    handles?: Array<{ kind: string; value: string }>;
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
    origin?: string | null;
    occurredAt: Date;
  }>;
  liveSequences: Array<{
    id: string;
    name: string;
    status: string;
    sentStepsCount: number;
    latestChannel?: SequenceChannel | null;
    latestContactId?: string | null;
    latestStepTitle?: string | null;
    latestLinkedinKind?: LinkedinKind | null;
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
        handles: {
          select: { kind: true, value: true },
          orderBy: { position: "asc" },
        },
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
        origin: true,
        occurredAt: true,
      },
      orderBy: [{ occurredAt: "desc" }],
      take: 12,
    }),
    prisma.targetSequence.findMany({
      where: { spaceId, accountId, status: { in: ["proposed", "active", "paused"] } },
      select: {
        id: true,
        name: true,
        status: true,
        steps: {
          orderBy: [{ order: "desc" }],
          select: {
            id: true,
            status: true,
            channel: true,
            contactId: true,
            title: true,
            linkedinKind: true,
          },
        },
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
    liveSequences: sequences.map((seq) => {
      const steps = Array.isArray(seq.steps) ? seq.steps : [];
      const sentSteps = steps.filter((s) => !s.status || s.status === "sent");
      const latestStep = sentSteps[0] ?? steps[0];
      const latestChannel =
        latestStep?.channel === "email" ||
        latestStep?.channel === "whatsapp" ||
        latestStep?.channel === "linkedin"
          ? (latestStep.channel as SequenceChannel)
          : null;
      const latestLinkedinKind =
        latestStep?.linkedinKind === "connection" ||
        latestStep?.linkedinKind === "connection_note" ||
        latestStep?.linkedinKind === "message"
          ? (latestStep.linkedinKind as LinkedinKind)
          : null;
      return {
        id: seq.id,
        name: seq.name,
        status: seq.status,
        sentStepsCount: sentSteps.length,
        latestChannel,
        latestContactId: latestStep?.contactId ?? null,
        latestStepTitle: latestStep?.title ?? null,
        latestLinkedinKind,
      };
    }),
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

function describeProspectDraftContext(
  config: FunnelTriggerConfig,
  context: FunnelAccountContext,
  event: StoredFunnelEvent,
): { contextSummary: string; summary: string } {
  const payload = event.payload ?? {};

  if (config.playbookId === "signal_touch_draft" || event.eventType === "signal_added") {
    const phrase =
      typeof payload.phrase === "string" && payload.phrase.trim()
        ? payload.phrase.trim()
        : (context.recentSignals[0]?.phrase ?? "novidade recente na empresa");
    return {
      contextSummary: `Sinal em ${context.account.name}: “${phrase.slice(0, 140)}”.`,
      summary: `Toque sobre sinal para ${context.account.name}`,
    };
  }

  if (config.playbookId === "sequence_no_reply_nudge" || event.eventType === "sequence_no_reply") {
    const days =
      typeof payload.silenceDays === "number" ? payload.silenceDays : FUNNEL_NO_REPLY_DEFAULT_DAYS;
    const sentTotal = context.liveSequences.reduce((sum, s) => sum + s.sentStepsCount, 0);
    const pauseHint =
      sentTotal >= 3 ? " Já houve 3+ passos sem retorno — avalie também pausar a sequência." : "";
    return {
      contextSummary: `Sem resposta há ${days} dias em ${context.account.name}.${pauseHint}`,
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
    const stageSuggestion = needsStage ? " Sugestão: atualizar etapa para Respondido." : "";
    return {
      contextSummary: `Resposta inbound de ${context.account.name}${preview ? ` (“${preview.slice(0, 120)}”)` : ""}.${stageSuggestion}`,
      summary: needsStage
        ? `Resposta em rascunho + sugerir etapa Respondido (${context.account.name})`
        : `Resposta em rascunho para ${context.account.name}`,
    };
  }

  if (event.eventType === "meeting_no_show") {
    return {
      contextSummary: `Não comparecimento registrado para ${context.account.name}.`,
      summary: `Rascunho de remarcação após no-show (${context.account.name})`,
    };
  }

  if (event.eventType === "meeting_cancelled") {
    const reason =
      typeof payload.reason === "string" && payload.reason.trim() ? payload.reason.trim() : null;
    return {
      contextSummary: `Reunião cancelada para ${context.account.name}${reason ? ` (${reason})` : ""}.`,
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
      ? " Sugestão: avançar a conta para Quente ou Abordagem."
      : "";
    return {
      contextSummary: `Formulário recebido de ${context.account.name} (${formName}).${stageSuggestion}`,
      summary: `Primeiro toque pós-formulário (${context.account.name})`,
    };
  }

  return {
    contextSummary: `Rascunho preparado para ${context.account.name}.`,
    summary: `Rascunho de mensagem para ${context.account.name}`,
  };
}

function channelNamePtBr(channel: SequenceChannel | null): string {
  if (channel === "email") return "e-mail";
  if (channel === "whatsapp") return "WhatsApp";
  if (channel === "linkedin") return "LinkedIn";
  return "texto";
}

async function resolveConnectedSenderChannels(
  deps: FunnelTriggerRunnerDeps,
  spaceId: string,
  senderUserId: string,
): Promise<Set<SequenceChannel>> {
  const connected = new Set<SequenceChannel>();
  const channels: readonly SequenceChannel[] = ["whatsapp", "email", "linkedin"];
  if (deps.hasSenderAccount) {
    await Promise.all(
      channels.map(async (channel) => {
        const ok = await deps.hasSenderAccount!(spaceId, senderUserId, channel).catch(() => false);
        if (ok) connected.add(channel);
      }),
    );
    return connected;
  }

  // Fallback check against Prisma rows when no live bridge availability callback was injected.
  if (typeof deps.prisma.senderAccount?.findMany === "function") {
    const rows = await deps.prisma.senderAccount
      .findMany({
        where: {
          spaceId,
          userId: senderUserId,
          purpose: "sequence",
          status: "connected",
          matrixLoginId: { not: null },
        },
        select: { channel: true },
      })
      .catch(() => []);
    for (const row of rows) {
      if (row.channel === "whatsapp" || row.channel === "linkedin" || row.channel === "email") {
        connected.add(row.channel);
      }
    }
  }
  if (typeof deps.prisma.connection?.findFirst === "function") {
    const gmail = await deps.prisma.connection
      .findFirst({
        where: {
          spaceId,
          userId: senderUserId,
          connectorId: "composio",
          provider: "gmail",
          status: "connected",
        },
        select: { id: true },
      })
      .catch(() => null);
    if (gmail) connected.add("email");
  }
  return connected;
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

export interface FunnelTriggerRunnerDeps {
  prisma: PrismaClient;
  events?: ThreadEvents | undefined;
  runtime?: AgentRuntime | undefined;
  secretStore?: Pick<SecretStore, "load"> | undefined;
  mcpAllowPrivateEndpoint?: boolean | undefined;
  outboundSender?: SequenceSender | undefined;
  hasSenderAccount?:
    | ((spaceId: string, userId: string, channel: SequenceChannel) => Promise<boolean>)
    | undefined;
  onAccountLost?:
    | ((spaceId: string, userId: string, channel: SequenceChannel) => Promise<void> | void)
    | undefined;
  autoReview?: AutoReviewProvider | undefined;
  onAccountChange?: ((spaceId: string) => Promise<void>) | undefined;
  /**
   * W2e: called once for each funnel event claimed by the worker, so workflow triggers (signal, WhatsApp, e-mail,
   * funnel event) of the workflow engine cloned from OpenBot can start their runs.
   */
  onFunnelEvent?:
    | ((event: {
        id: string;
        spaceId: string;
        accountId: string;
        eventType: string;
        payload: Record<string, unknown>;
        occurredAt: Date;
      }) => Promise<void>)
    | undefined;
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
    approvalKind?: "sequence" | "chat" | "prospect_draft" | null;
    sequenceId?: string | null;
    runId?: string | null;
    messageId?: string | null;
    prospectDraftId?: string | null;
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
        prospectDraftId: data.prospectDraftId ?? null,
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
  spaceConfig: FunnelSpaceConfig,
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

  // Repeat cutoff for sequence proposals: at most one open proposal per account/playbook.
  if (action === "propose_sequence") {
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

  // Space mode & event toggle check for prospect message drafting (off still permits sequences and internal notes).
  if (action === "draft_message") {
    const effectiveMode = resolveEffectiveProspectReplyMode(spaceConfig, config);
    if (effectiveMode === "off") {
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
        summary: `Bot na conversa do prospect desligado (${context.account.name})`,
        reason: "prospect_bot_off",
      });
      return { status: "ignored_filter", generatedApproval: false, usedModel: false };
    }
    if (!isEventEnabledForProspectBot(spaceConfig, event.eventType)) {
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
        reason: "event_disabled_for_prospect_bot",
      });
      return { status: "ignored_filter", generatedApproval: false, usedModel: false };
    }
  }

  const threadId = routine.threadId ?? routine.bot.thread?.id ?? null;
  const userPromptText = unpackRoutinePrompt(routine.prompt).text;
  const senderUserId =
    context.account.assignedUserId ?? context.account.createdByUserId ?? routine.userId;

  // For `draft_message`, check target channel + open draft cutoff BEFORE calling the customer's LLM.
  let prospectTarget: ReturnType<typeof selectProspectReplyTarget> | null = null;
  if (action === "draft_message") {
    const connectedChannels = await resolveConnectedSenderChannels(
      deps,
      event.spaceId,
      senderUserId,
    );
    prospectTarget = selectProspectReplyTarget({
      event,
      context,
      connectedChannels,
    });

    const openChannelDraft = await hasOpenProspectDraft(deps.prisma, {
      spaceId: event.spaceId,
      accountId: event.accountId,
      channel: prospectTarget.channel,
    });
    if (openChannelDraft) {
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

      const created = await createSequence(
        deps.prisma,
        routine.spaceId,
        { accountId: context.account.id, name: draft.name, steps: draft.steps },
        { createdByBotId: routine.botId, createdByUserId: senderUserId },
        { reach: "skip" },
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
      // Never fall back to platform keys or silent sends when the client has no model connected.
      if (!clientModel || !deps.runtime) {
        await recordTriggerRun(deps.prisma, {
          spaceId: event.spaceId,
          routineId: routine.id,
          eventId: event.id,
          accountId: event.accountId,
          eventType: event.eventType,
          playbookId: config.playbookId,
          status: "failed",
          generatedApproval: false,
          usedModel: false,
          summary: `Falhou: conecte um modelo em Configurações → Modelos (${context.account.name})`,
          reason: PROSPECT_MODEL_NOT_CONNECTED_REASON,
        });
        return { status: "failed", generatedApproval: false, usedModel: false };
      }

      const target = prospectTarget!;
      const { instructions, prompt } = buildProspectReplyMessages({
        routinePrompt: userPromptText,
        target,
        event,
        context,
      });
      const modelRaw = await runSingleClientCompletion({
        runtime: deps.runtime,
        model: clientModel,
        spaceId: routine.spaceId,
        userId: routine.userId,
        botId: routine.botId,
        threadId: threadId ?? `funnel-draft:${routine.botId}`,
        operationId: `funnel-msg:${routine.id}:${event.id}`,
        instructions,
        prompt,
        timeoutMs: MODEL_DRAFT_TIMEOUT_MS,
      });
      const generated = parseProspectDraftModelOutput(
        modelRaw,
        target.channel,
        context.account.name,
      );
      if (!generated) {
        await recordTriggerRun(deps.prisma, {
          spaceId: event.spaceId,
          routineId: routine.id,
          eventId: event.id,
          accountId: event.accountId,
          eventType: event.eventType,
          playbookId: config.playbookId,
          status: "failed",
          generatedApproval: false,
          usedModel: true,
          summary: `Falhou ao redigir mensagem com o modelo conectado (${context.account.name})`,
          reason: PROSPECT_MODEL_GENERATION_FAILED_REASON,
        });
        return { status: "failed", generatedApproval: false, usedModel: true };
      }
      usedModel = true;

      const meta = describeProspectDraftContext(config, context, event);
      const autoReview = await runOptionalProspectAutoReview({
        autoReview: deps.autoReview,
        spaceId: routine.spaceId,
        userId: routine.userId,
        operationId: `prospect-review:${routine.id}:${event.id}`,
        channel: target.channel,
        to: target.recipientAddress,
        subject: generated.subject,
        body: generated.body,
        userTask: userPromptText,
        botName: routine.bot.name,
      });

      let eligibility = evaluateAutopilotEligibility({
        spaceConfig,
        triggerConfig: config,
        event,
        context,
        target,
        linkedinKind: target.linkedinKind,
        needsHumanApproval: generated.needsHumanApproval,
        missingDataNote: generated.missingDataNote,
        autoReviewDecision: autoReview?.decision ?? null,
      });

      // Live kill-switch re-check immediately before any automatic send.
      let killSwitchTrippedNote: string | null = null;
      if (eligibility.allowed) {
        const liveSpaceConfig = await getFunnelSpaceConfig(deps.prisma, event.spaceId);
        const liveCheck = evaluateAutopilotEligibility({
          spaceConfig: liveSpaceConfig,
          triggerConfig: config,
          event,
          context,
          target,
          linkedinKind: target.linkedinKind,
          needsHumanApproval: generated.needsHumanApproval,
          missingDataNote: generated.missingDataNote,
          autoReviewDecision: autoReview?.decision ?? null,
        });
        if (!liveCheck.allowed) {
          eligibility = liveCheck;
          if (liveCheck.reason === "kill_switch_active") {
            killSwitchTrippedNote =
              "Autopilot interrompido pelo kill switch — salvo como rascunho para aprovação.";
          }
        }
      }

      const idempotencyKey = `draft:${routine.id}:${event.id}`;
      const recipientLabel = target.recipientName ?? context.account.name;
      const channelLabel = channelNamePtBr(target.channel);

      // Autopilot automatic send path (strictly opt-in + all guardrails passed + sender available).
      if (eligibility.allowed && target.channel && target.recipientAddress && deps.outboundSender) {
        const claimed = await createProspectDraft(deps.prisma, {
          spaceId: event.spaceId,
          accountId: event.accountId,
          contactId: target.contact?.id ?? null,
          botId: routine.botId,
          routineId: routine.id,
          funnelEventId: event.id,
          eventType: event.eventType,
          idempotencyKey,
          mode: "autopilot",
          status: "pending",
          channel: target.channel,
          linkedinKind: target.linkedinKind,
          recipientName: target.recipientName,
          recipientAddress: target.recipientAddress,
          hasSenderAccount: true,
          subject: generated.subject,
          body: generated.body,
          contextSummary: meta.contextSummary,
          missingDataNote: null,
          autoReviewDecision: autoReview?.decision ?? null,
          autoReviewReason: autoReview?.reason ?? null,
          usedModel: true,
          modelProvider: clientModel.provider,
          modelId: clientModel.id,
          senderUserId,
        });
        if (!claimed.created) {
          await recordTriggerRun(deps.prisma, {
            spaceId: event.spaceId,
            routineId: routine.id,
            eventId: event.id,
            accountId: event.accountId,
            eventType: event.eventType,
            playbookId: config.playbookId,
            status: "ignored_duplicate",
            generatedApproval: false,
            usedModel: true,
            reason: "open_draft_exists",
          });
          return { status: "ignored_duplicate", generatedApproval: false, usedModel: true };
        }

        const sendClaimed = await claimProspectDraftForSend(
          deps.prisma,
          event.spaceId,
          claimed.draft.id,
        );
        if (!sendClaimed) {
          await recordTriggerRun(deps.prisma, {
            spaceId: event.spaceId,
            routineId: routine.id,
            eventId: event.id,
            accountId: event.accountId,
            eventType: event.eventType,
            playbookId: config.playbookId,
            status: "ignored_duplicate",
            generatedApproval: false,
            usedModel: true,
            reason: "open_draft_exists",
          });
          return { status: "ignored_duplicate", generatedApproval: false, usedModel: true };
        }

        try {
          const delivered = await deliverProspectReply(
            {
              prisma: deps.prisma,
              outboundSender: deps.outboundSender,
              onAccountChange: deps.onAccountChange,
              onAccountLost: deps.onAccountLost,
            },
            {
              spaceId: event.spaceId,
              senderUserId,
              botId: routine.botId,
              accountId: event.accountId,
              accountName: context.account.name,
              contactId: target.contact?.id ?? null,
              recipientName: target.recipientName,
              recipientAddress: target.recipientAddress,
              channel: target.channel,
              linkedinKind: target.linkedinKind,
              subject: generated.subject,
              body: generated.body,
              now,
            },
          );
          await completeProspectDraftSend(deps.prisma, event.spaceId, claimed.draft.id, {
            senderUserId,
            sentAt: now,
            interactionId: delivered.interactionId,
          });
          let messageId: string | null = null;
          if (routine.notify && threadId) {
            messageId = await postBotThreadMessage(deps, {
              spaceId: routine.spaceId,
              threadId,
              botId: routine.botId,
              text: `Enviado no autopilot para **${recipientLabel}** (${context.account.name}), no ${channelLabel}.`,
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
            status: "succeeded",
            generatedApproval: false,
            usedModel: true,
            prospectDraftId: claimed.draft.id,
            messageId,
            summary: `Enviado no autopilot para ${recipientLabel} (${context.account.name}) via ${channelLabel}`,
          });
          return { status: "succeeded", generatedApproval: false, usedModel: true };
        } catch (error) {
          if (error instanceof SequenceSendRefused) {
            const refusedNote =
              error.reason === "no_sender_account"
                ? `Nenhum remetente de ${channelLabel} conectado. Conecte em Sequências para enviar.`
                : error.message;
            await revertProspectDraftToPending(deps.prisma, event.spaceId, claimed.draft.id, {
              errorMessage: refusedNote,
              mode: "suggest",
              ...(error.reason === "no_sender_account" ? { hasSenderAccount: false } : {}),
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
              usedModel: true,
              approvalKind: "prospect_draft",
              prospectDraftId: claimed.draft.id,
              summary: meta.summary,
              reason: error.reason,
            });
            await deps.onAccountChange?.(event.spaceId).catch(() => undefined);
            return { status: "awaiting_approval", generatedApproval: true, usedModel: true };
          }
          const failMsg = error instanceof Error ? error.message.slice(0, 180) : "send_failed";
          await failProspectDraft(deps.prisma, event.spaceId, claimed.draft.id, failMsg);
          await recordTriggerRun(deps.prisma, {
            spaceId: event.spaceId,
            routineId: routine.id,
            eventId: event.id,
            accountId: event.accountId,
            eventType: event.eventType,
            playbookId: config.playbookId,
            status: "failed",
            generatedApproval: false,
            usedModel: true,
            prospectDraftId: claimed.draft.id,
            reason: failMsg,
          });
          return { status: "failed", generatedApproval: false, usedModel: true };
        }
      }

      // Suggest mode (default) or autopilot guardrail fallback -> create editable pending draft in Approvals.
      const guardrailNote =
        !eligibility.allowed && eligibility.reason === "linkedin_connection_forbidden_in_autopilot"
          ? "Pedidos de conexão no LinkedIn exigem envio manual e nunca saem no autopilot."
          : !eligibility.allowed &&
              eligibility.reason === "first_cold_touch_blocked" &&
              spaceConfig.prospectReplyMode === "autopilot"
            ? "Primeiro toque ou gatilho frio exige aprovação humana — não sai no autopilot."
            : !eligibility.allowed && eligibility.reason === "kill_switch_active"
              ? (killSwitchTrippedNote ??
                "Autopilot pausado pelo kill switch — salvo como rascunho para aprovação.")
              : null;

      const missingNotes = [generated.missingDataNote, target.missingSenderNote, guardrailNote]
        .filter((item): item is string => Boolean(item?.trim()))
        .join(" ");

      const createdDraft = await createProspectDraft(deps.prisma, {
        spaceId: event.spaceId,
        accountId: event.accountId,
        contactId: target.contact?.id ?? null,
        botId: routine.botId,
        routineId: routine.id,
        funnelEventId: event.id,
        eventType: event.eventType,
        idempotencyKey,
        mode: "suggest",
        status: "pending",
        channel: target.channel,
        linkedinKind: target.linkedinKind,
        recipientName: target.recipientName,
        recipientAddress: target.recipientAddress,
        hasSenderAccount: target.hasSenderAccount,
        subject: generated.subject,
        body: generated.body,
        contextSummary: meta.contextSummary,
        missingDataNote: missingNotes || null,
        autoReviewDecision: autoReview?.decision ?? null,
        autoReviewReason: autoReview?.reason ?? null,
        usedModel: true,
        modelProvider: clientModel.provider,
        modelId: clientModel.id,
        senderUserId,
      });

      if (!createdDraft.created) {
        await recordTriggerRun(deps.prisma, {
          spaceId: event.spaceId,
          routineId: routine.id,
          eventId: event.id,
          accountId: event.accountId,
          eventType: event.eventType,
          playbookId: config.playbookId,
          status: "ignored_duplicate",
          generatedApproval: false,
          usedModel: true,
          reason: "open_draft_exists",
        });
        return { status: "ignored_duplicate", generatedApproval: false, usedModel: true };
      }

      let messageId: string | null = null;
      if (routine.notify && threadId) {
        const channelSuffix = target.channel ? `, no ${channelLabel}` : " (sem canal conectado)";
        messageId = await postBotThreadMessage(deps, {
          spaceId: routine.spaceId,
          threadId,
          botId: routine.botId,
          text: `Rascunho para **${recipientLabel}** da **${context.account.name}**${channelSuffix}. Edite e aprove em Aprovações antes de enviar.`,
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
        usedModel: true,
        approvalKind: "prospect_draft",
        prospectDraftId: createdDraft.draft.id,
        messageId,
        summary: meta.summary,
        reason:
          !eligibility.allowed && eligibility.reason !== "mode_suggest" ? eligibility.reason : null,
      });
      await deps.onAccountChange?.(event.spaceId).catch(() => undefined);
      return { status: "awaiting_approval", generatedApproval: true, usedModel: true };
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

  const totals = { processed: 0, approvals: 0, succeeded: 0, ignored: 0, failed: 0 };

  const processEvent = async (row: (typeof pendingEvents)[number]): Promise<void> => {
    // Claim the event once across concurrent worker instances.
    const claimed = await deps.prisma.funnelEvent.updateMany({
      where: { id: row.id, processedAt: null },
      data: { processedAt: now },
    });
    if (claimed.count !== 1) return;
    totals.processed += 1;

    if (deps.onFunnelEvent) {
      await deps
        .onFunnelEvent({
          id: row.id,
          spaceId: row.spaceId,
          accountId: row.accountId,
          eventType: row.eventType,
          payload:
            row.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
              ? (row.payload as Record<string, unknown>)
              : {},
          occurredAt: row.occurredAt,
        })
        .catch(() => undefined);
    }

    const spaceConfig = await getFunnelSpaceConfig(deps.prisma, row.spaceId);
    if (!spaceConfig.enabled) return;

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
    if (routines.length === 0) return;

    const context = await loadFunnelAccountContext(deps.prisma, row.spaceId, row.accountId, now);
    if (!context) return;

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
        executeOneRoutineForEvent(deps, spaceConfig, routine, config, storedEvent, context, now),
      );

      if (outcome.status === "awaiting_approval") totals.approvals += 1;
      else if (outcome.status === "succeeded") totals.succeeded += 1;
      else if (outcome.status === "failed") totals.failed += 1;
      else totals.ignored += 1;
    }
  };

  // Each event can wait on the client's model and on a send, so accounts run side by side;
  // only the events of one account keep their order.
  const byAccount = new Map<string, typeof pendingEvents>();
  for (const row of pendingEvents) {
    const key = `${row.spaceId}:${row.accountId}`;
    const rows = byAccount.get(key);
    if (rows) rows.push(row);
    else byAccount.set(key, [row]);
  }
  const results = await Promise.allSettled(
    [...byAccount.values()].map(async (rows) => {
      for (const row of rows) await processEvent(row);
    }),
  );
  const failure = results.find((result) => result.status === "rejected");
  if (failure) throw failure.reason;

  return totals;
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
