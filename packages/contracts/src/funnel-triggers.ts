import * as z from "zod";
import {
  AccountStageSchema,
  InteractionChannelSchema,
  InteractionOriginSchema,
} from "./accounts.js";
import { Id, IsoDate } from "./ids.js";
import {
  LinkedinKindSchema,
  SEQUENCE_STEP_BODY_MAX_LENGTH,
  SequenceChannelSchema,
} from "./sequences.js";

/**
 * Canonical funnel events in the Revenue OS.
 *
 * Emitted right where each fact is persisted so routines can react without
 * maintaining a parallel account queue.
 *
 * Reserved for upcoming layers:
 * - `form_submitted` (forms layer)
 */
export const FUNNEL_EVENT_TYPES = [
  "account_stage_changed",
  "signal_added",
  "sequence_no_reply",
  "inbound_reply",
  "meeting_logged",
  "meeting_booked",
  "meeting_cancelled",
  "meeting_no_show",
  "form_submitted",
] as const;
export const FunnelEventTypeSchema = z.enum(FUNNEL_EVENT_TYPES);
export type FunnelEventType = z.infer<typeof FunnelEventTypeSchema>;

export const FUNNEL_RESERVED_EVENT_TYPES: ReadonlySet<FunnelEventType> = new Set([]);

/** Default silence threshold (days) for `sequence_no_reply`, aligned with cadence spacing. */
export const FUNNEL_NO_REPLY_DEFAULT_DAYS = 3;
export const FUNNEL_NO_REPLY_MIN_DAYS = 1;
export const FUNNEL_NO_REPLY_MAX_DAYS = 60;

export const AccountStageChangedPayloadSchema = z.object({
  fromStage: AccountStageSchema,
  toStage: AccountStageSchema,
});
export type AccountStageChangedPayload = z.infer<typeof AccountStageChangedPayloadSchema>;

export const SignalAddedPayloadSchema = z.object({
  signalId: Id,
  typeId: z.string().trim().max(80).nullable().optional(),
  phrase: z.string().trim().min(1).max(300),
  source: z.string().trim().max(120).nullable().optional(),
  detector: z.string().trim().max(80).nullable().optional(),
});
export type SignalAddedPayload = z.infer<typeof SignalAddedPayloadSchema>;

export const SequenceNoReplyPayloadSchema = z.object({
  sequenceId: Id,
  stepId: Id,
  stepOrder: z.number().int().positive(),
  channel: SequenceChannelSchema,
  sentAt: IsoDate,
  silenceDays: z.number().int().min(FUNNEL_NO_REPLY_MIN_DAYS).max(FUNNEL_NO_REPLY_MAX_DAYS),
  contactId: Id.nullable().optional(),
});
export type SequenceNoReplyPayload = z.infer<typeof SequenceNoReplyPayloadSchema>;

export const InboundReplyPayloadSchema = z.object({
  interactionId: Id,
  interactionKind: z.enum(["email_received", "message_received", "call"]),
  channel: InteractionChannelSchema.nullable().optional(),
  contactId: Id.nullable().optional(),
  origin: InteractionOriginSchema.nullable().optional(),
  preview: z.string().max(300).nullable().optional(),
  linkedinKind: LinkedinKindSchema.optional(),
});
export type InboundReplyPayload = z.infer<typeof InboundReplyPayloadSchema>;

export const MeetingLoggedPayloadSchema = z.object({
  interactionId: Id,
  contactId: Id.nullable().optional(),
  channel: InteractionChannelSchema.nullable().optional(),
  occurredAt: IsoDate,
  note: z.string().max(300).nullable().optional(),
});
export type MeetingLoggedPayload = z.infer<typeof MeetingLoggedPayloadSchema>;

/** Reserved for the calendar layer (layer 2). */
export const MeetingBookedPayloadSchema = z.object({
  bookingId: z.string().trim().min(1).max(200),
  contactId: Id.nullable().optional(),
  startsAt: IsoDate,
  endsAt: IsoDate.nullable().optional(),
  title: z.string().trim().max(200).nullable().optional(),
  calendarProvider: z.string().trim().max(80).nullable().optional(),
});
export type MeetingBookedPayload = z.infer<typeof MeetingBookedPayloadSchema>;

/** Reserved for the calendar layer (layer 2). */
export const MeetingCancelledPayloadSchema = z.object({
  bookingId: z.string().trim().min(1).max(200),
  contactId: Id.nullable().optional(),
  startsAt: IsoDate.nullable().optional(),
  reason: z.string().trim().max(300).nullable().optional(),
});
export type MeetingCancelledPayload = z.infer<typeof MeetingCancelledPayloadSchema>;

/** Reserved for the calendar layer (layer 2). */
export const MeetingNoShowPayloadSchema = z.object({
  bookingId: z.string().trim().min(1).max(200),
  contactId: Id.nullable().optional(),
  startsAt: IsoDate.nullable().optional(),
});
export type MeetingNoShowPayload = z.infer<typeof MeetingNoShowPayloadSchema>;

/** Reserved for the forms layer (layer 6). */
export const FormSubmittedPayloadSchema = z.object({
  submissionId: z.string().trim().min(1).max(200),
  formId: z.string().trim().min(1).max(200),
  formName: z.string().trim().max(200).nullable().optional(),
  contactId: Id.nullable().optional(),
  summary: z.string().trim().max(500).nullable().optional(),
});
export type FormSubmittedPayload = z.infer<typeof FormSubmittedPayloadSchema>;

const BaseFunnelEventFields = {
  spaceId: Id,
  accountId: Id,
  /** Stable identifier of the originating fact (signal id, interaction id, step id, booking id, etc.). */
  factId: z.string().trim().min(1).max(240),
  occurredAt: IsoDate.optional(),
};

export const EmitFunnelEventInputSchema = z.discriminatedUnion("eventType", [
  z.object({
    ...BaseFunnelEventFields,
    eventType: z.literal("account_stage_changed"),
    payload: AccountStageChangedPayloadSchema,
  }),
  z.object({
    ...BaseFunnelEventFields,
    eventType: z.literal("signal_added"),
    payload: SignalAddedPayloadSchema,
  }),
  z.object({
    ...BaseFunnelEventFields,
    eventType: z.literal("sequence_no_reply"),
    payload: SequenceNoReplyPayloadSchema,
  }),
  z.object({
    ...BaseFunnelEventFields,
    eventType: z.literal("inbound_reply"),
    payload: InboundReplyPayloadSchema,
  }),
  z.object({
    ...BaseFunnelEventFields,
    eventType: z.literal("meeting_logged"),
    payload: MeetingLoggedPayloadSchema,
  }),
  z.object({
    ...BaseFunnelEventFields,
    eventType: z.literal("meeting_booked"),
    payload: MeetingBookedPayloadSchema,
  }),
  z.object({
    ...BaseFunnelEventFields,
    eventType: z.literal("meeting_cancelled"),
    payload: MeetingCancelledPayloadSchema,
  }),
  z.object({
    ...BaseFunnelEventFields,
    eventType: z.literal("meeting_no_show"),
    payload: MeetingNoShowPayloadSchema,
  }),
  z.object({
    ...BaseFunnelEventFields,
    eventType: z.literal("form_submitted"),
    payload: FormSubmittedPayloadSchema,
  }),
]);
export type EmitFunnelEventInput = z.infer<typeof EmitFunnelEventInputSchema>;

/** Stable idempotency key per canonical event type + fact id, preventing double dispatch. */
export function funnelEventIdempotencyKey(eventType: FunnelEventType, factId: string): string {
  return `${eventType}:${factId.trim()}`;
}

export const FUNNEL_PLAYBOOK_IDS = [
  "propose_sequence_on_stage",
  "signal_touch_draft",
  "sequence_no_reply_nudge",
  "inbound_reply_draft",
  "meeting_followup_note",
  "form_submitted_first_touch",
  "custom",
] as const;
export const FunnelPlaybookIdSchema = z.enum(FUNNEL_PLAYBOOK_IDS);
export type FunnelPlaybookId = z.infer<typeof FunnelPlaybookIdSchema>;

export const FUNNEL_ACTION_KINDS = ["propose_sequence", "draft_message", "internal_note"] as const;
export const FunnelActionKindSchema = z.enum(FUNNEL_ACTION_KINDS);
export type FunnelActionKind = z.infer<typeof FunnelActionKindSchema>;

export const FunnelTriggerFilterSchema = z.object({
  /** Stages that match (for `account_stage_changed`, matches `toStage`; otherwise matches current stage). */
  stages: z.array(AccountStageSchema).max(10).optional(),
  /** Previous stages that match (used with `account_stage_changed`). */
  fromStages: z.array(AccountStageSchema).max(10).optional(),
  /** Account segment terms matched case- and accent-insensitively. */
  segments: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  /** Signal catalog `typeId` values to match (used with `signal_added`). */
  signalTypeIds: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  /** Communication channels to match (used with `inbound_reply` and `sequence_no_reply`). */
  channels: z.array(InteractionChannelSchema).max(10).optional(),
  /** Skip when the account already has a proposed, active, or paused sequence. */
  requireNoLiveSequence: z.boolean().optional(),
  /** Allow running for accounts already sent to an external system (`in_crm`). Off by default. */
  allowInCrm: z.boolean().optional(),
  /** Days without an inbound reply after a sent step before `sequence_no_reply` fires. */
  silenceDays: z
    .number()
    .int()
    .min(FUNNEL_NO_REPLY_MIN_DAYS)
    .max(FUNNEL_NO_REPLY_MAX_DAYS)
    .optional(),
});
export type FunnelTriggerFilter = z.infer<typeof FunnelTriggerFilterSchema>;

export const PROSPECT_REPLY_MODES = ["off", "suggest", "autopilot"] as const;
export const ProspectReplyModeSchema = z.enum(PROSPECT_REPLY_MODES);
export type ProspectReplyMode = z.infer<typeof ProspectReplyModeSchema>;

/** Per-playbook mode override; always capped by the space's `prospectReplyMode` ceiling. */
export const PROSPECT_PLAYBOOK_MODES = ["inherit", "off", "suggest", "autopilot"] as const;
export const ProspectPlaybookModeSchema = z.enum(PROSPECT_PLAYBOOK_MODES);
export type ProspectPlaybookMode = z.infer<typeof ProspectPlaybookModeSchema>;

/** Events eligible to draft a prospect reply when enabled in space configuration. */
export const PROSPECT_DRAFTABLE_EVENTS = [
  "inbound_reply",
  "signal_added",
  "sequence_no_reply",
  "form_submitted",
  "meeting_cancelled",
  "meeting_no_show",
] as const;

export const DEFAULT_PROSPECT_REPLY_EVENTS: readonly FunnelEventType[] = [
  ...PROSPECT_DRAFTABLE_EVENTS,
];

/**
 * Only non-cold events with an ongoing thread or prior touch may ever send automatically
 * when the space explicitly opts into autopilot. Cold first touches stay in Approvals.
 */
export const AUTOPILOT_ALLOWED_EVENTS: readonly FunnelEventType[] = [
  "inbound_reply",
  "sequence_no_reply",
];

/**
 * Funnel event trigger attached directly to an existing Routine (sibling to `watch`).
 * Routines stay editable prompts + event + filters, never a visual node graph.
 */
export const FunnelTriggerConfigSchema = z.object({
  event: FunnelEventTypeSchema,
  /** Optional extra events handled by the same routine (e.g. `meeting_logged` + `meeting_booked`). */
  additionalEvents: z.array(FunnelEventTypeSchema).max(4).optional(),
  playbookId: FunnelPlaybookIdSchema.default("custom"),
  action: FunnelActionKindSchema.default("draft_message"),
  /** Optional playbook-level reply mode override (never escalates above space config). */
  replyMode: ProspectPlaybookModeSchema.optional(),
  filters: FunnelTriggerFilterSchema.default({}),
});
export type FunnelTriggerConfig = z.infer<typeof FunnelTriggerConfigSchema>;
export type FunnelTriggerConfigInput = z.input<typeof FunnelTriggerConfigSchema>;

export interface FunnelPlaybookTemplate {
  id: Exclude<FunnelPlaybookId, "custom">;
  defaultName: string;
  event: FunnelEventType;
  additionalEvents?: readonly FunnelEventType[];
  action: FunnelActionKind;
  defaultFilters: FunnelTriggerFilter;
  defaultPrompt: string;
  /** True when the originating event is reserved for a later layer and stays idle until emitted. */
  reserved?: boolean;
}

/** Ready-to-use, fully editable funnel playbooks. Outbound actions always land in approvals by default. */
export const FUNNEL_PLAYBOOK_TEMPLATES: readonly FunnelPlaybookTemplate[] = [
  {
    id: "propose_sequence_on_stage",
    defaultName: "Propor sequência ao iniciar abordagem",
    event: "account_stage_changed",
    action: "propose_sequence",
    defaultFilters: {
      stages: ["reaching_out"],
      requireNoLiveSequence: true,
    },
    defaultPrompt:
      "Quando a conta entrar em Abordagem sem sequência viva, proponha uma cadência multicanal personalizada para o segmento e sinais recentes da conta. Envie sempre como proposta para aprovação humana.",
  },
  {
    id: "signal_touch_draft",
    defaultName: "Redigir toque ao receber novo sinal",
    event: "signal_added",
    action: "draft_message",
    defaultFilters: {
      stages: ["fit", "hot", "reaching_out"],
    },
    defaultPrompt:
      "Quando um sinal relevante for registrado em uma conta qualificada ou em abordagem, redija um toque curto, direto e consultivo citando o sinal como gancho. Deixe em rascunho na fila de aprovações.",
  },
  {
    id: "sequence_no_reply_nudge",
    defaultName: "Nudge após silêncio na sequência",
    event: "sequence_no_reply",
    action: "draft_message",
    defaultFilters: {
      silenceDays: FUNNEL_NO_REPLY_DEFAULT_DAYS,
    },
    defaultPrompt:
      "Após 3 dias sem resposta a um passo enviado da sequência (sem interação inbound depois do envio), redija um follow-up leve de retomada ou sugira pausar a cadência se já houve vários toques sem retorno. Sempre em rascunho para aprovação.",
  },
  {
    id: "inbound_reply_draft",
    defaultName: "Preparar resposta para retorno inbound",
    event: "inbound_reply",
    action: "draft_message",
    defaultFilters: {
      allowInCrm: true,
    },
    defaultPrompt:
      "Quando chegar uma resposta inbound do prospect, sugira mover a conta para Respondido (se ainda não estiver) e redija uma resposta objetiva no mesmo canal para aprovação humana.",
  },
  {
    id: "meeting_followup_note",
    defaultName: "Lembrete interno de reunião",
    event: "meeting_logged",
    additionalEvents: ["meeting_booked"],
    action: "internal_note",
    defaultFilters: {},
    defaultPrompt:
      "Quando uma reunião for registrada ou agendada, sugira atualizar a etapa para Reunião e publique um lembrete interno no fio do assistente com o contexto dos contatos e sinais recentes. Não enviar e-mail frio ao prospect.",
  },
  {
    id: "form_submitted_first_touch",
    defaultName: "Primeiro toque após formulário",
    event: "form_submitted",
    action: "draft_message",
    defaultFilters: {},
    defaultPrompt:
      "Quando um formulário for enviado por uma conta, proponha o primeiro toque personalizado para aprovação humana e sugira avançar a etapa para Quente ou Abordagem.",
  },
] as const;

export const FUNNEL_TRIGGER_RUN_STATUSES = [
  "succeeded",
  "awaiting_approval",
  "ignored_filter",
  "ignored_duplicate",
  "failed",
] as const;
export const FunnelTriggerRunStatusSchema = z.enum(FUNNEL_TRIGGER_RUN_STATUSES);
export type FunnelTriggerRunStatus = z.infer<typeof FunnelTriggerRunStatusSchema>;

export const FunnelTriggerRunSchema = z.object({
  id: Id,
  routineId: Id,
  routineName: z.string(),
  botId: Id,
  botName: z.string(),
  eventId: Id,
  eventType: FunnelEventTypeSchema,
  accountId: Id,
  accountName: z.string(),
  accountDomain: z.string().nullable(),
  playbookId: FunnelPlaybookIdSchema,
  status: FunnelTriggerRunStatusSchema,
  generatedApproval: z.boolean(),
  usedModel: z.boolean(),
  approvalKind: z.enum(["sequence", "chat", "prospect_draft"]).nullable(),
  sequenceId: Id.nullable(),
  runId: Id.nullable(),
  messageId: Id.nullable(),
  prospectDraftId: Id.nullable().optional(),
  summary: z.string().nullable(),
  reason: z.string().nullable(),
  createdAt: IsoDate,
});
export type FunnelTriggerRun = z.infer<typeof FunnelTriggerRunSchema>;

/**
 * Per-space feature flags for funnel triggers and prospect conversation replies (avoids adding new `.env` flags).
 * Default mode is `suggest` (draft in Approvals). Outbound autopilot is explicitly opt-in and OFF by default.
 */
export const FunnelSpaceConfigSchema = z.object({
  enabled: z.boolean().default(true),
  autopilotSendEnabled: z.boolean().default(false),
  prospectReplyMode: ProspectReplyModeSchema.default("suggest"),
  prospectReplyEvents: z
    .array(FunnelEventTypeSchema)
    .default(() => [...DEFAULT_PROSPECT_REPLY_EVENTS]),
  autopilotKillSwitch: z.boolean().default(false),
  autopilotKillSwitchAt: IsoDate.nullable().optional(),
});
export type FunnelSpaceConfig = z.infer<typeof FunnelSpaceConfigSchema>;

export const DEFAULT_FUNNEL_SPACE_CONFIG: FunnelSpaceConfig = {
  enabled: true,
  autopilotSendEnabled: false,
  prospectReplyMode: "suggest",
  prospectReplyEvents: [...DEFAULT_PROSPECT_REPLY_EVENTS],
  autopilotKillSwitch: false,
  autopilotKillSwitchAt: null,
};

export const UpdateFunnelSpaceConfigInput = z.object({
  enabled: z.boolean().optional(),
  autopilotSendEnabled: z.boolean().optional(),
  prospectReplyMode: ProspectReplyModeSchema.optional(),
  prospectReplyEvents: z.array(FunnelEventTypeSchema).max(FUNNEL_EVENT_TYPES.length).optional(),
  autopilotKillSwitch: z.boolean().optional(),
});
export type UpdateFunnelSpaceConfigInput = z.infer<typeof UpdateFunnelSpaceConfigInput>;

export const ListFunnelTriggerRunsInput = z.object({
  routineId: Id.optional(),
  accountId: Id.optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
export type ListFunnelTriggerRunsInput = z.infer<typeof ListFunnelTriggerRunsInput>;

/** Pending approval suggestion shown concisely on an account page. */
export const AccountPendingSuggestionSchema = z.object({
  id: Id,
  kind: z.enum(["sequence", "chat", "prospect_draft"]),
  title: z.string(),
  summary: z.string().nullable(),
  sequenceId: Id.nullable(),
  botId: Id.nullable(),
  runId: Id.nullable(),
  draftId: Id.nullable().optional(),
  playbookId: FunnelPlaybookIdSchema.nullable(),
  createdAt: IsoDate,
});
export type AccountPendingSuggestion = z.infer<typeof AccountPendingSuggestionSchema>;

export const PROSPECT_DRAFT_MODES = ["suggest", "autopilot"] as const;
export const ProspectDraftModeSchema = z.enum(PROSPECT_DRAFT_MODES);
export type ProspectDraftMode = z.infer<typeof ProspectDraftModeSchema>;

export const PROSPECT_DRAFT_STATUSES = [
  "pending",
  "sending",
  "sent",
  "rejected",
  "failed",
] as const;
export const ProspectDraftStatusSchema = z.enum(PROSPECT_DRAFT_STATUSES);
export type ProspectDraftStatus = z.infer<typeof ProspectDraftStatusSchema>;

export const ProspectReplyDraftSchema = z.object({
  id: Id,
  spaceId: Id,
  accountId: Id,
  accountName: z.string(),
  accountDomain: z.string().nullable(),
  contactId: Id.nullable(),
  contactName: z.string().nullable(),
  botId: Id,
  botName: z.string(),
  routineId: Id.nullable(),
  routineName: z.string().nullable(),
  funnelEventId: Id.nullable(),
  eventType: FunnelEventTypeSchema,
  mode: ProspectDraftModeSchema,
  status: ProspectDraftStatusSchema,
  channel: SequenceChannelSchema.nullable(),
  linkedinKind: LinkedinKindSchema,
  recipientName: z.string().nullable(),
  recipientAddress: z.string().nullable(),
  hasSenderAccount: z.boolean(),
  subject: z.string().nullable(),
  body: z.string(),
  originalBody: z.string(),
  contextSummary: z.string().nullable(),
  missingDataNote: z.string().nullable(),
  autoReviewDecision: z.enum(["pass", "ask", "error"]).nullable(),
  autoReviewReason: z.string().nullable(),
  usedModel: z.boolean(),
  modelProvider: z.string().nullable(),
  modelId: z.string().nullable(),
  senderUserId: Id.nullable(),
  senderUserName: z.string().nullable(),
  approvedByUserId: Id.nullable(),
  approvedByUserName: z.string().nullable(),
  approvedAt: IsoDate.nullable(),
  rejectedByUserId: Id.nullable(),
  rejectedAt: IsoDate.nullable(),
  sentAt: IsoDate.nullable(),
  interactionId: Id.nullable(),
  errorMessage: z.string().nullable(),
  createdAt: IsoDate,
  updatedAt: IsoDate,
});
export type ProspectReplyDraft = z.infer<typeof ProspectReplyDraftSchema>;

export const ListProspectDraftsInput = z.object({
  status: ProspectDraftStatusSchema.optional(),
  mode: ProspectDraftModeSchema.optional(),
  accountId: Id.optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
export type ListProspectDraftsInput = z.infer<typeof ListProspectDraftsInput>;

export const UpdateProspectDraftInput = z.object({
  id: Id,
  subject: z.string().trim().max(200).nullable().optional(),
  body: z.string().trim().min(1).max(SEQUENCE_STEP_BODY_MAX_LENGTH).optional(),
});
export type UpdateProspectDraftInput = z.infer<typeof UpdateProspectDraftInput>;

export const ApproveProspectDraftInput = z.object({
  id: Id,
  subject: z.string().trim().max(200).nullable().optional(),
  body: z.string().trim().min(1).max(SEQUENCE_STEP_BODY_MAX_LENGTH).optional(),
});
export type ApproveProspectDraftInput = z.infer<typeof ApproveProspectDraftInput>;

export const RejectProspectDraftInput = z.object({
  id: Id,
  reason: z.string().trim().max(500).optional(),
});
export type RejectProspectDraftInput = z.infer<typeof RejectProspectDraftInput>;

export const RewriteFunnelPromptInput = z.object({
  description: z.string().trim().min(5).max(1000),
  event: FunnelEventTypeSchema,
  playbookId: FunnelPlaybookIdSchema.optional(),
});
export type RewriteFunnelPromptInput = z.infer<typeof RewriteFunnelPromptInput>;

export const RewriteFunnelPromptOutput = z.object({
  prompt: z.string(),
  usedModel: z.boolean(),
});
export type RewriteFunnelPromptOutput = z.infer<typeof RewriteFunnelPromptOutput>;
