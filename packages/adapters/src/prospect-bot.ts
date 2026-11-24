import type { AutoReviewProvider } from "@althius/adapter-kit";
import type {
  AccountStage,
  FunnelEventType,
  FunnelSpaceConfig,
  FunnelTriggerConfig,
  LinkedinKind,
  ProspectReplyMode,
  SequenceChannel,
} from "@althius/contracts";
import {
  AUTOPILOT_ALLOWED_EVENTS,
  INTERACTION_NOTE_MAX_LENGTH,
  SEQUENCE_CHANNELS,
  SEQUENCE_STEP_BODY_MAX_LENGTH,
} from "@althius/contracts";
import { escapePromptData } from "@althius/core";
import type { PrismaClient } from "@althius/db";
import { createInteraction, markInboxThreadRead, markMatrixAccountAttention } from "@althius/db";
import { resolveAutoReviewProviderKind } from "./auto-review.js";
import { createAutoReviewProvider } from "./auto-review-factory.js";
import type { SequenceSender } from "./sequence-dispatch.js";
import { SequenceSendRefused } from "./sequence-dispatch.js";

export const PROSPECT_MODEL_NOT_CONNECTED_REASON = "model_not_connected";
export const PROSPECT_MODEL_GENERATION_FAILED_REASON = "model_generation_failed";

export interface ProspectAccountContact {
  id: string;
  name: string;
  role: string | null;
  email: string | null;
  phone: string | null;
  linkedinUrl: string | null;
  committeeRole: string | null;
  handles?: Array<{ kind: string; value: string }>;
}

export interface ProspectAccountInteraction {
  id: string;
  kind: string;
  channel: string | null;
  contactId: string | null;
  note: string | null;
  origin?: string | null;
  occurredAt: Date;
}

export interface ProspectLiveSequenceSummary {
  id: string;
  name: string;
  status: string;
  sentStepsCount: number;
  latestChannel?: SequenceChannel | null;
  latestContactId?: string | null;
  latestStepTitle?: string | null;
  latestLinkedinKind?: LinkedinKind | null;
}

export interface ProspectBotAccountContext {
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
  contacts: ProspectAccountContact[];
  recentSignals: Array<{
    id: string;
    phrase: string;
    typeId: string | null;
    source: string | null;
    firedAt: Date;
  }>;
  recentInteractions: ProspectAccountInteraction[];
  liveSequences: ProspectLiveSequenceSummary[];
}

export interface ProspectReplyTarget {
  channel: SequenceChannel | null;
  linkedinKind: LinkedinKind;
  contact: ProspectAccountContact | null;
  recipientName: string | null;
  recipientAddress: string | null;
  hasSenderAccount: boolean;
  missingSenderNote: string | null;
  channelSource: "inbound" | "sequence" | "connected_fallback" | "none";
}

export interface ProspectDraftModelResult {
  subject: string | null;
  body: string;
  needsHumanApproval: boolean;
  missingDataNote: string | null;
}

export type AutopilotEligibility =
  | { allowed: true }
  | { allowed: false; reason: string; fallbackToDraft: boolean };

const AUTOPILOT_EVENT_SET = new Set<FunnelEventType>(AUTOPILOT_ALLOWED_EVENTS);

function isSequenceChannel(value: unknown): value is SequenceChannel {
  return typeof value === "string" && (SEQUENCE_CHANNELS as readonly string[]).includes(value);
}

function isInboundInteraction(item: ProspectAccountInteraction): boolean {
  return (
    item.kind === "email_received" ||
    item.kind === "message_received" ||
    (item.kind === "call" && item.origin === "bridge")
  );
}

function channelDisplayPtBr(channel: SequenceChannel): string {
  if (channel === "email") return "e-mail";
  if (channel === "whatsapp") return "WhatsApp";
  return "LinkedIn";
}

function addressOnContact(
  contact: ProspectAccountContact,
  channel: SequenceChannel,
): string | null {
  const primary =
    channel === "email"
      ? contact.email
      : channel === "whatsapp"
        ? contact.phone
        : contact.linkedinUrl;
  if (primary?.trim()) return primary.trim();
  const handleKind = channel === "email" ? "email" : channel === "whatsapp" ? "phone" : "linkedin";
  const extra = contact.handles?.find((h) => h.kind === handleKind && h.value.trim())?.value;
  return extra?.trim() || null;
}

function pickContactForChannel(
  contacts: ProspectAccountContact[],
  channel: SequenceChannel | null,
  preferredContactIds: Array<string | null | undefined>,
): ProspectAccountContact | null {
  if (contacts.length === 0) return null;
  const preferred = preferredContactIds.filter((id): id is string => Boolean(id));
  if (channel) {
    for (const id of preferred) {
      const exact = contacts.find((c) => c.id === id && Boolean(addressOnContact(c, channel)));
      if (exact) return exact;
    }
    const reachable = contacts.find((c) => Boolean(addressOnContact(c, channel)));
    if (reachable) return reachable;
  }
  for (const id of preferred) {
    const exact = contacts.find((c) => c.id === id);
    if (exact) return exact;
  }
  return contacts[0] ?? null;
}

/**
 * Resolves the effective reply mode for a trigger routine, always capped by the space config.
 * A playbook can make itself stricter (`off` or `suggest`), never more permissive than the space.
 */
export function resolveEffectiveProspectReplyMode(
  spaceConfig: Pick<
    FunnelSpaceConfig,
    "enabled" | "prospectReplyMode" | "autopilotSendEnabled" | "autopilotKillSwitch"
  >,
  triggerConfig?: Pick<FunnelTriggerConfig, "replyMode"> | null,
): ProspectReplyMode {
  if (!spaceConfig.enabled || spaceConfig.prospectReplyMode === "off") return "off";

  const spaceCeiling: ProspectReplyMode =
    spaceConfig.prospectReplyMode === "autopilot" &&
    spaceConfig.autopilotSendEnabled &&
    !spaceConfig.autopilotKillSwitch
      ? "autopilot"
      : "suggest";

  const requested = triggerConfig?.replyMode ?? "inherit";
  if (requested === "off") return "off";
  if (requested === "suggest") return "suggest";
  return spaceCeiling;
}

export function isEventEnabledForProspectBot(
  spaceConfig: Pick<FunnelSpaceConfig, "prospectReplyEvents">,
  eventType: FunnelEventType,
): boolean {
  return spaceConfig.prospectReplyEvents.includes(eventType);
}

/**
 * Selects the channel and contact for a prospect reply draft:
 * 1. Channel of the triggering inbound reply or latest inbound interaction.
 * 2. Otherwise, channel of the live sequence (or `sequence_no_reply` step).
 * 3. Otherwise, only a channel that actually has a connected sender and reachable contact.
 * Never invents a channel when no sender is connected — returns a text-only draft target asking to connect a sender.
 */
export function selectProspectReplyTarget(input: {
  event: { eventType: FunnelEventType; payload: Record<string, unknown> };
  context: ProspectBotAccountContext;
  connectedChannels: ReadonlySet<SequenceChannel>;
}): ProspectReplyTarget {
  const { event, context, connectedChannels } = input;
  const payload = event.payload ?? {};
  const payloadContactId = typeof payload.contactId === "string" ? payload.contactId : null;
  const payloadChannel = isSequenceChannel(payload.channel) ? payload.channel : null;
  const payloadLinkedinKind: LinkedinKind =
    payload.linkedinKind === "connection" || payload.linkedinKind === "connection_note"
      ? payload.linkedinKind
      : "message";

  const lastInbound = context.recentInteractions.find(
    (item) => isInboundInteraction(item) && isSequenceChannel(item.channel),
  );
  const lastInboundChannel = isSequenceChannel(lastInbound?.channel) ? lastInbound.channel : null;

  const liveSeqWithChannel = context.liveSequences.find((seq) =>
    isSequenceChannel(seq.latestChannel),
  );
  const liveSeqChannel = liveSeqWithChannel?.latestChannel ?? null;

  let channel: SequenceChannel | null = null;
  let channelSource: ProspectReplyTarget["channelSource"] = "none";

  if (event.eventType === "inbound_reply" && payloadChannel) {
    channel = payloadChannel;
    channelSource = "inbound";
  } else if (lastInboundChannel) {
    channel = lastInboundChannel;
    channelSource = "inbound";
  } else if (event.eventType === "sequence_no_reply" && payloadChannel) {
    channel = payloadChannel;
    channelSource = "sequence";
  } else if (liveSeqChannel) {
    channel = liveSeqChannel;
    channelSource = "sequence";
  } else {
    // Only fall back to a channel that the user actually connected and the contact can receive on.
    const preferredOrder: SequenceChannel[] = ["whatsapp", "email", "linkedin"];
    for (const candidate of preferredOrder) {
      if (!connectedChannels.has(candidate)) continue;
      const reachable = pickContactForChannel(context.contacts, candidate, [payloadContactId]);
      if (reachable && addressOnContact(reachable, candidate)) {
        channel = candidate;
        channelSource = "connected_fallback";
        break;
      }
    }
  }

  const contact = pickContactForChannel(context.contacts, channel, [
    payloadContactId,
    lastInbound?.contactId,
    liveSeqWithChannel?.latestContactId,
  ]);
  const recipientAddress = channel && contact ? addressOnContact(contact, channel) : null;
  const hasSenderAccount = channel !== null && connectedChannels.has(channel);

  const linkedinKind: LinkedinKind =
    channel === "linkedin"
      ? payloadLinkedinKind !== "message"
        ? payloadLinkedinKind
        : (liveSeqWithChannel?.latestLinkedinKind ?? "message")
      : "message";

  let missingSenderNote: string | null = null;
  if (!channel) {
    missingSenderNote =
      "Nenhum remetente conectado para este espaço. Conecte e-mail, WhatsApp ou LinkedIn em Sequências para enviar este rascunho.";
  } else if (!hasSenderAccount) {
    missingSenderNote = `Nenhum remetente de ${channelDisplayPtBr(channel)} conectado. Conecte o remetente em Sequências antes de enviar.`;
  } else if (!recipientAddress) {
    missingSenderNote = `Contato sem endereço de ${channelDisplayPtBr(channel)} cadastrado. Atualize o contato antes de enviar.`;
  }

  return {
    channel,
    linkedinKind,
    contact,
    recipientName: contact?.name ?? null,
    recipientAddress,
    hasSenderAccount,
    missingSenderNote,
    channelSource,
  };
}

/**
 * Hard-coded, non-bypassable autopilot guardrails.
 * LinkedIn connection requests (`connection` / `connection_note`), cold first touches,
 * `discarded`/archived accounts, active kill switch, missing senders, missing data,
 * and Laya `ask` flags are ALWAYS blocked from automatic sending.
 */
export function evaluateAutopilotEligibility(input: {
  spaceConfig: Pick<
    FunnelSpaceConfig,
    "enabled" | "prospectReplyMode" | "autopilotSendEnabled" | "autopilotKillSwitch"
  >;
  triggerConfig?: Pick<FunnelTriggerConfig, "replyMode"> | null;
  event: { eventType: FunnelEventType };
  context: ProspectBotAccountContext;
  target: ProspectReplyTarget;
  linkedinKind?: LinkedinKind;
  needsHumanApproval?: boolean;
  missingDataNote?: string | null;
  autoReviewDecision?: "pass" | "ask" | "error" | null;
}): AutopilotEligibility {
  const { spaceConfig, triggerConfig, event, context, target } = input;
  const linkedinKind = input.linkedinKind ?? target.linkedinKind;

  if (!spaceConfig.enabled) {
    return { allowed: false, reason: "space_disabled", fallbackToDraft: false };
  }
  if (context.account.archivedAt) {
    return { allowed: false, reason: "account_archived", fallbackToDraft: false };
  }
  if (context.account.stage === "discarded") {
    return { allowed: false, reason: "account_discarded", fallbackToDraft: false };
  }
  if (spaceConfig.autopilotKillSwitch) {
    return { allowed: false, reason: "kill_switch_active", fallbackToDraft: true };
  }
  const effectiveMode = resolveEffectiveProspectReplyMode(spaceConfig, triggerConfig);
  if (effectiveMode !== "autopilot") {
    return {
      allowed: false,
      reason: effectiveMode === "off" ? "mode_off" : "mode_suggest",
      fallbackToDraft: effectiveMode === "suggest",
    };
  }
  if (
    target.channel === "linkedin" &&
    (linkedinKind === "connection" || linkedinKind === "connection_note")
  ) {
    return {
      allowed: false,
      reason: "linkedin_connection_forbidden_in_autopilot",
      fallbackToDraft: true,
    };
  }
  if (!AUTOPILOT_EVENT_SET.has(event.eventType)) {
    return {
      allowed: false,
      reason: "first_cold_touch_blocked",
      fallbackToDraft: true,
    };
  }
  if (event.eventType !== "inbound_reply") {
    const hasPriorInteraction = context.recentInteractions.length > 0;
    const hasSentStep = context.liveSequences.some((seq) => seq.sentStepsCount > 0);
    if (!hasPriorInteraction && !hasSentStep) {
      return {
        allowed: false,
        reason: "first_cold_touch_blocked",
        fallbackToDraft: true,
      };
    }
  }
  if (!target.channel || !target.hasSenderAccount || !target.recipientAddress) {
    return {
      allowed: false,
      reason: "missing_sender_or_recipient",
      fallbackToDraft: true,
    };
  }
  if (input.needsHumanApproval || input.missingDataNote?.trim()) {
    return {
      allowed: false,
      reason: "missing_data_requires_human",
      fallbackToDraft: true,
    };
  }
  if (input.autoReviewDecision === "ask") {
    return {
      allowed: false,
      reason: "auto_review_requested_human",
      fallbackToDraft: true,
    };
  }
  return { allowed: true };
}

/**
 * Builds the short system instruction and minimal, bounded context prompt for drafting a prospect reply.
 * Includes only company, contact (known fields), stage, up to 5 valid signals, 5–10 interactions of that
 * channel, and the active sequence step when present. Never dumps the database into the prompt.
 */
export function buildProspectReplyMessages(input: {
  routinePrompt: string;
  target: ProspectReplyTarget;
  event: { eventType: FunnelEventType; payload: Record<string, unknown> };
  context: ProspectBotAccountContext;
}): { instructions: string; prompt: string } {
  const { routinePrompt, target, event, context } = input;
  const channel = target.channel;

  const instructions = [
    "Você redige mensagens profissionais para prospects B2B na Althius (um Revenue OS — nunca use a palavra CRM).",
    "Escreva em português do Brasil (pt-BR), ou no mesmo idioma da última mensagem inbound do prospect.",
    "Regras obrigatórias:",
    "- WhatsApp ou LinkedIn: máximo de 1 a 2 parágrafos curtos e diretos.",
    "- E-mail: inclua um assunto curto e claro no campo `subject`.",
    "- Nunca invente cargo, número, preço, prazo, link ou compromisso que não esteja explicitamente no contexto.",
    '- Se faltar algum dado essencial para responder com precisão, faça uma pergunta curta ao prospect OU defina `needsHumanApproval: true` com `missingDataNote` começando por "Faltou ...".',
    "- Nunca afirme que a mensagem já foi enviada.",
    'Responda APENAS com JSON estrito: {"subject": string|null, "body": string, "needsHumanApproval": boolean, "missingDataNote": string|null}',
  ].join("\n");

  const channelInteractions = channel
    ? context.recentInteractions.filter((item) => item.channel === channel).slice(0, 10)
    : [];
  const selectedInteractions = (
    channelInteractions.length > 0 ? channelInteractions : context.recentInteractions.slice(0, 5)
  ).slice(0, 10);

  const signalsBlock =
    context.recentSignals.length > 0
      ? context.recentSignals
          .slice(0, 5)
          .map((s) => `- ${escapePromptData(s.phrase.slice(0, 200))}`)
          .join("\n")
      : "- nenhum";

  const interactionsBlock =
    selectedInteractions.length > 0
      ? selectedInteractions
          .map((item) => {
            const side = isInboundInteraction(item) ? "prospect" : "equipe";
            const date = item.occurredAt.toISOString().slice(0, 10);
            const note = escapePromptData((item.note ?? "").trim().slice(0, 260));
            return `- [${date} · ${side} · ${item.kind}${item.channel ? `/${item.channel}` : ""}] ${note || "(sem texto)"}`;
          })
          .join("\n")
      : "- nenhuma";

  const liveSeq = context.liveSequences[0];
  const sequenceLine = liveSeq
    ? `${escapePromptData(liveSeq.name)} (${liveSeq.status}${liveSeq.latestStepTitle ? `, passo: ${escapePromptData(liveSeq.latestStepTitle)}` : ""})`
    : "nenhuma";

  const contactLine = target.contact
    ? `${escapePromptData(target.contact.name)}${target.contact.role ? ` — ${escapePromptData(target.contact.role)}` : ""}`
    : "não identificado";

  const payloadSummary = escapePromptData(JSON.stringify(event.payload ?? {}).slice(0, 350));

  const prompt = [
    `Instrução do playbook:\n${escapePromptData(routinePrompt.slice(0, 1000))}`,
    "",
    `Canal alvo: ${channel ? channelDisplayPtBr(channel) : "texto sem remetente conectado"}`,
    `Empresa: ${escapePromptData(context.account.name)}`,
    ...(context.account.segment ? [`Segmento: ${escapePromptData(context.account.segment)}`] : []),
    `Etapa atual: ${context.account.stage}`,
    `Pessoa: ${contactLine}`,
    `Evento: ${event.eventType}`,
    `Dados do evento: ${payloadSummary}`,
    `Sequência viva: ${sequenceLine}`,
    "",
    "<sinais_recentes>",
    signalsBlock,
    "</sinais_recentes>",
    "",
    "<interacoes_recentes>",
    interactionsBlock,
    "</interacoes_recentes>",
  ].join("\n");

  return { instructions, prompt };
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

export function parseProspectDraftModelOutput(
  rawText: string | null,
  channel: SequenceChannel | null,
  accountName: string,
): ProspectDraftModelResult | null {
  if (!rawText) return null;
  const parsed = extractJsonObject(rawText);
  if (!parsed) return null;
  const body =
    typeof parsed.body === "string"
      ? parsed.body.trim().slice(0, SEQUENCE_STEP_BODY_MAX_LENGTH)
      : "";
  if (!body) return null;

  const rawSubject =
    typeof parsed.subject === "string" && parsed.subject.trim()
      ? parsed.subject.trim().slice(0, 200)
      : null;
  const subject = channel === "email" ? (rawSubject ?? `Re: ${accountName}`) : null;
  const missingDataNote =
    typeof parsed.missingDataNote === "string" && parsed.missingDataNote.trim()
      ? parsed.missingDataNote.trim().slice(0, 300)
      : null;
  const needsHumanApproval = parsed.needsHumanApproval === true || Boolean(missingDataNote);

  return { subject, body, needsHumanApproval, missingDataNote };
}

/**
 * Optional Laya auto-review classification for a drafted prospect message.
 * Laya NEVER generates text; it only classifies risk via `/v1/systemone` when configured or injected.
 */
export async function runOptionalProspectAutoReview(input: {
  autoReview?: AutoReviewProvider | undefined;
  spaceId: string;
  userId: string;
  operationId: string;
  channel: SequenceChannel | null;
  to: string | null;
  subject: string | null;
  body: string;
  userTask: string;
  botName: string;
  env?: NodeJS.ProcessEnv;
}): Promise<{ decision: "pass" | "ask" | "error"; reason: string | null } | null> {
  const env = input.env ?? process.env;
  let provider = input.autoReview;
  if (!provider) {
    if (resolveAutoReviewProviderKind(env) !== "laya" || !env.ALTHIUS_LAYA_URL?.trim()) {
      return null;
    }
    provider = createAutoReviewProvider("laya", { env });
  }
  try {
    const result = await provider.review(
      {
        toolName: "message_send",
        connectorKind: "builtin",
        args: {
          channel: input.channel ?? "unassigned",
          to: input.to ?? "",
          ...(input.subject ? { subject: input.subject } : {}),
          body: input.body,
        },
        userTask: input.userTask,
        botDescription: input.botName,
        matchingRules: [],
      },
      {
        operationId: input.operationId,
        traceId: input.operationId,
        spaceId: input.spaceId,
        userId: input.userId,
        signal: new AbortController().signal,
      },
    );
    return {
      decision: result.decision,
      reason: result.reason ?? null,
    };
  } catch {
    return { decision: "error", reason: null };
  }
}

export interface DeliverProspectReplyDeps {
  prisma: Pick<
    PrismaClient,
    "targetAccount" | "targetContact" | "targetInteraction" | "targetSequence"
  > &
    Partial<
      Pick<
        PrismaClient,
        | "targetContactHandle"
        | "targetSequenceStep"
        | "funnelEvent"
        | "inboxThreadState"
        | "senderAccount"
      >
    >;
  outboundSender?: SequenceSender | undefined;
  onAccountChange?: ((spaceId: string) => Promise<void>) | undefined;
  onAccountLost?:
    | ((spaceId: string, userId: string, channel: SequenceChannel) => Promise<void> | void)
    | undefined;
}

/**
 * Sends a prospect reply through the exact same `SequenceSender` path used by sequences,
 * and records the `email_sent` / `message_sent` interaction with `origin: "bot"`.
 */
export async function deliverProspectReply(
  deps: DeliverProspectReplyDeps,
  input: {
    spaceId: string;
    senderUserId: string;
    botId: string;
    accountId: string;
    accountName: string;
    contactId: string | null;
    recipientName: string | null;
    recipientAddress: string;
    channel: SequenceChannel;
    linkedinKind?: LinkedinKind;
    subject: string | null;
    body: string;
    now?: Date;
  },
): Promise<{ interactionId: string | null }> {
  if (!deps.outboundSender) {
    throw new SequenceSendRefused("no_sender_account");
  }
  const now = input.now ?? new Date();
  const trimmedBody = input.body.trim();
  const trimmedSubject =
    input.channel === "email" ? input.subject?.trim() || `Re: ${input.accountName}` : null;

  try {
    await deps.outboundSender.send({
      channel: input.channel,
      ...(input.channel === "linkedin" && input.linkedinKind && input.linkedinKind !== "message"
        ? { linkedinKind: input.linkedinKind }
        : input.channel === "linkedin"
          ? { linkedinKind: "message" }
          : {}),
      spaceId: input.spaceId,
      senderUserId: input.senderUserId,
      accountId: input.accountId,
      contactId: input.contactId,
      to: {
        name: input.recipientName ?? input.accountName,
        email: input.channel === "email" ? input.recipientAddress : null,
        phone: input.channel === "whatsapp" ? input.recipientAddress : null,
        linkedinUrl: input.channel === "linkedin" ? input.recipientAddress : null,
      },
      subject: trimmedSubject,
      body: trimmedBody,
    });
  } catch (error) {
    if (error instanceof SequenceSendRefused && error.reason === "no_sender_account") {
      if (deps.onAccountLost) {
        await deps.onAccountLost(input.spaceId, input.senderUserId, input.channel);
      } else if (
        input.channel !== "email" &&
        typeof deps.prisma.senderAccount?.updateMany === "function"
      ) {
        await markMatrixAccountAttention(
          deps.prisma as Pick<PrismaClient, "senderAccount">,
          input.spaceId,
          input.senderUserId,
          input.channel,
        ).catch(() => undefined);
      }
    }
    throw error;
  }

  let interactionId: string | null = null;
  if (typeof deps.prisma.targetInteraction?.create === "function") {
    const created = await createInteraction(
      deps.prisma,
      input.spaceId,
      {
        accountId: input.accountId,
        ...(input.contactId ? { contactId: input.contactId, address: input.recipientAddress } : {}),
        kind: input.channel === "email" ? "email_sent" : "message_sent",
        channel: input.channel,
        occurredAt: now.toISOString(),
        note: trimmedBody.slice(0, INTERACTION_NOTE_MAX_LENGTH),
      },
      {
        createdByBotId: input.botId,
        createdByUserId: input.senderUserId,
        origin: "bot",
        trustAddress: true,
      },
    ).catch(() => ({ ok: false as const, error: "interaction_write_failed" }));
    if (created.ok) {
      interactionId = created.value.id;
    }
  }

  if (typeof deps.prisma.inboxThreadState?.upsert === "function") {
    await markInboxThreadRead(
      deps.prisma as Pick<PrismaClient, "inboxThreadState" | "targetAccount">,
      input.spaceId,
      input.senderUserId,
      {
        accountId: input.accountId,
        contactId: input.contactId,
        channel: input.channel,
        read: true,
      },
    ).catch(() => undefined);
  }

  await deps.onAccountChange?.(input.spaceId).catch(() => undefined);
  return { interactionId };
}
