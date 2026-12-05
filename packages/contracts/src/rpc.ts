import type {
  AnyContractProcedure,
  InferContractRouterInputs,
  InferContractRouterOutputs,
} from "@orpc/contract";
import { eventIterator, oc } from "@orpc/contract";
import * as z from "zod";
import { AccountLocationSchema } from "./account-location.js";
import {
  AcceptCallNoteInput,
  AccountDetailSchema,
  AccountEventSchema,
  AccountInteractionsInput,
  AccountSchema,
  AddContactHandleInput,
  ArchiveAccountInput,
  AssignInboxThreadInput,
  CallAnalysisSchema,
  ContactSchema,
  ContactWatchSchema,
  CreateAccountInput,
  CreateContactInput,
  CreateInteractionInput,
  DecideContactInput,
  DeleteContactsInput,
  DiscardCallNoteInput,
  FlipInteractionInput,
  ImportAccountsInput,
  ImportAccountsOutput,
  InboxThreadStateSchema,
  InteractionSchema,
  ListAccountsInput,
  ListContactsInput,
  ListInboxThreadStatesInput,
  ListInteractionsInput,
  ListReplyNoticesInput,
  ListSignalsInput,
  LookupLocationInput,
  MarkInboxThreadReadInput,
  MarkInCrmInput,
  MoveAccountInput,
  PreviewImportAccountsInput,
  PreviewImportAccountsOutput,
  QueueCallFollowUpInput,
  ReadReplyNoticesInput,
  RefreshRegistryInput,
  RemoveContactHandleInput,
  ReplyNoticesSchema,
  ReprocessCallAnalysisInput,
  SendInboxReplyInput,
  SetAccountNextStepInput,
  SetContactWatchInput,
  SetLocationInput,
  SignalSchema,
  TransferAccountInput,
  UpdateAccountInput,
  UpdateContactInput,
  WinAccountInput,
} from "./accounts.js";
import {
  AgentImportCreateInput,
  AgentImportPlanSchema,
  AgentImportPreviewInput,
} from "./agent-import.js";
import { AgentImportSetupStateInput, AgentImportSetupStateSchema } from "./agent-import-setup.js";
import { AiConsentQuerySchema, AiConsentStatusSchema } from "./ai-consent.js";
import { AnalyticsScreenInput } from "./analytics.js";
import {
  AnnouncementIdSchema,
  AnnouncementSchema,
  AnnouncementUpsertInputSchema,
} from "./announcements.js";
import { PendingApprovalSchema } from "./approvals.js";
import {
  AssistantAccessSchema,
  AssistantClientSchema,
  AssistantsInfoSchema,
} from "./assistant-access.js";
import {
  ARTIFACT_DESCRIPTION_MAX_LENGTH,
  ARTIFACT_NAME_MAX_LENGTH,
  ATTACHMENT_COUNT_CEILING,
} from "./attachments.js";
import {
  AutomationRunEventSchema,
  AutomationRunSchema,
  AutomationWorkflowSchema,
  CreateAutomationWorkflowInput,
  CreateCustomSignalInput,
  CustomSignalDefinitionSchema,
  ListAutomationRunsInput,
  TriggerAutomationRunInput,
  UpdateAutomationWorkflowInput,
  UpdateCustomSignalInput,
} from "./automations.js";
import {
  BoardEventSchema,
  BoardSchema,
  CommentTicketInput,
  CreateTicketInput,
  GetTicketInput,
  ListTicketsInput,
  ListTicketsOutput,
  MoveTicketInput,
  RenameBoardInput,
  TicketCommentSchema,
  TicketSchema,
  UpdateTicketInput,
} from "./board.js";
import {
  BookingCalendarSchema,
  CreateBookingCalendarInput,
  CreateInternalBookingInput,
  DeleteBookingCalendarInput,
  ListBookingsInput,
  ListExternalCalendarEventsInput,
  ListExternalCalendarEventsOutput,
  MeetingBookingSchema,
  UpdateBookingCalendarInput,
  UpdateBookingStatusInput,
} from "./bookings.js";
import {
  BotSecretMetadata,
  BotSecretPutInput,
  LOGIN_FIELD_LIMIT,
  LoginFieldInput,
  StoredBotSecretName,
  VaultPutInput,
  VaultRevealed,
  VaultRevealInput,
} from "./bot-secrets.js";
import { CommitteeEnrichmentRequestSchema } from "./committee-enrichment-request.js";
import { ComputerCostSummarySchema } from "./computer-cost.js";
import { CreditLedgerPageSchema } from "./credit-ledger.js";
import {
  AccountNoteSchema,
  CheckAccountCrmInput,
  CheckAccountCrmResultSchema,
  ConfirmAccountCrmInput,
  CreateAccountNoteInput,
  CrmDestinationSchema,
  DeleteAccountNoteInput,
  ImportFromCrmInput,
  ImportFromCrmResultSchema,
  ListAccountNotesInput,
  SendToCrmInput,
  SendToCrmResultSchema,
  SyncAccountNotesInput,
  UpdateAccountNoteInput,
} from "./crm.js";
import {
  DescobertaAddTagInput,
  DescobertaAddTagOutput,
  DescobertaAddToListInput,
  DescobertaAddToListOutput,
  DescobertaCatalogOutput,
  DescobertaCorridorInput,
  DescobertaCorridorOutput,
  DescobertaEnqueueEnrichmentInput,
  DescobertaEnqueueEnrichmentOutput,
  DescobertaGeoCoverageOutput,
  DescobertaListQuotaOutput,
  DescobertaMapAggregatesInput,
  DescobertaMapAggregatesOutput,
  DescobertaMapPointsInput,
  DescobertaMapPointsOutput,
  DescobertaOptionsInput,
  DescobertaOptionsOutput,
  DescobertaPeopleInput,
  DescobertaPeopleOutput,
  DescobertaRadarInput,
  DescobertaRadarOutput,
  DescobertaRemoveTagInput,
  DescobertaRemoveTagOutput,
  DescobertaSearchInput,
  DescobertaSearchOutput,
  DescobertaTaggedInput,
  DescobertaTaggedOutput,
  DescobertaTagListInput,
  DescobertaTagListOutput,
} from "./descoberta.js";
import {
  AcceptLgpdInput,
  AddCandidateInput,
  AddCandidateResultSchema,
  CandidateIdInput,
  CandidateSchema,
  ExclusionSchema,
  LgpdKindInput,
  LgpdStatusSchema,
  ListCandidatesInput,
  LocateCandidateInput,
} from "./discovery.js";
import {
  CreateRoundInput,
  RoundIdInput,
  RoundSchema,
  UpdateRoundInput,
} from "./discovery-rounds.js";
import {
  AccountItemSchema,
  ActionApprovalRuleSchema,
  ActionAutoReviewSettingsSchema,
  AgentSecretInputSchema,
  AgentSecretSchema,
  AgentSkillCatalogEntrySchema,
  AgentSkillSchema,
  AppBootstrapSchema,
  ApprovalModeSchema,
  ApprovalRulePreviewSchema,
  ArtifactSchema,
  ArtifactVersionSchema,
  ArtifactWithContentSchema,
  AvailabilityKindSchema,
  AvatarStyleSchema,
  BillingClientSchema,
  BillingStatusSchema,
  BotMcpServerSchema,
  BotSchema,
  BotSectionName,
  BotSectionSchema,
  CapabilityInstallSchema,
  CONNECTION_LABEL_MAX_LENGTH,
  ComputerModeSchema,
  ComputerReleaseReasonSchema,
  ComputerStatusSchema,
  ComputerUpdateSchema,
  ConnectionCatalogItemSchema,
  ConnectionSchema,
  CreateAgentSkillInput,
  CreateBotInput,
  CreateGroupInput,
  CreateRoutineInput,
  CreateScratchpadItemInput,
  DeploymentSettingsSchema,
  ExportManifestSchema,
  ExternalConversationPolicySchema,
  GroupDetailSchema,
  GroupSchema,
  IntegrationCatalogResultSchema,
  McpServerConfigInput,
  McpServerSchema,
  MemoryDocumentSchema,
  MemoryScopeSchema,
  MeSchema,
  MessagingAgentConnectionSchema,
  MessagingChannelMembershipSchema,
  MessagingInstallationsStatusSchema,
  MessagingLinkedIdentitySchema,
  MessagingStatusSchema,
  ModelBackupChoiceSchema,
  ModelBackupListSchema,
  ModelCatalogEntrySchema,
  ModelConnectInputSchema,
  ModelConnectionLabelSchema,
  ModelConnectionTargetSchema,
  ModelCredentialSchema,
  ModelCreditAmountSchema,
  ModelOAuthBeginSchema,
  OPENAI_COMPATIBLE_PROVIDER_ID,
  PlatformCreditsSummarySchema,
  PluginMarketplaceCatalogSchema,
  PluginPartSchema,
  PluginPreviewSchema,
  PluginSubmissionReviewSchema,
  PluginSubmissionSchema,
  PluginSubmissionStatusSchema,
  REPLY_QUOTE_MAX_LENGTH,
  ReorderBotsInput,
  ROUTINE_MENTION_BATCH_MAX,
  RoutineSchema,
  ScratchpadItemSchema,
  ScratchpadItemStatusSchema,
  ScratchpadPrioritySchema,
  ServerUpdateCheckSchema,
  ServerUpdateRequestSchema,
  ServerUpdateRunSchema,
  ServerUpdateStatusSchema,
  SignupSurveySchema,
  SkillPlaybookSchema,
  SpaceAvailabilitySchema,
  SpaceMemoryConfigSchema,
  SpaceNavigationSchema,
  SpaceRoutineSummarySchema,
  SpaceSchema,
  SpreadsheetPreviewSchema,
  TaughtSkillSchema,
  TeachRecordingEventSchema,
  ThinkingLevelSchema,
  ThreadMessagePageSchema,
  ThreadSnapshotSchema,
  TimeZoneSchema,
  TodaySummarySchema,
  UpdateAgentSkillInput,
  UpdateBotInput,
  UpdateExternalConversationPolicyInput,
  UpdateGroupInput,
  UsageRecordSchema,
  UsageSummarySchema,
  VoiceCatalogEntrySchema,
  VoiceCredentialSchema,
  VoiceInfoSchema,
  VoiceStatusSchema,
} from "./domain.js";
import { ComputerCommandSchema, ProductEventSchema } from "./events.js";
import {
  AccountPendingSuggestionSchema,
  ApproveProspectDraftInput,
  FunnelSpaceConfigSchema,
  FunnelTriggerConfigSchema,
  FunnelTriggerRunSchema,
  ListFunnelTriggerRunsInput,
  ListProspectDraftsInput,
  ProspectReplyDraftSchema,
  RejectProspectDraftInput,
  RewriteFunnelPromptInput,
  RewriteFunnelPromptOutput,
  UpdateFunnelSpaceConfigInput,
  UpdateProspectDraftInput,
} from "./funnel-triggers.js";
import {
  ActivateIcpInputSchema,
  GetIcpInputSchema,
  IcpProfileSchema,
  ListIcpsInputSchema,
  ListSignalDefinitionsInputSchema,
  PreviewIcpInputSchema,
  PreviewIcpOutputSchema,
  SignalDefinitionSchema,
  UpsertIcpInputSchema,
  UpsertSignalDefinitionInputSchema,
} from "./icp.js";
import { Id, IsoDate } from "./ids.js";
import {
  IntegrationProviderConfigSchema,
  IntegrationSetupStateSchema,
} from "./integration-settings.js";
import {
  AdAccountSchema,
  AdOverviewOutputSchema,
  ConnectMarketingChannelInput,
  ContentPostSchema,
  CreateContentPostInput,
  DuplicateContentPostInput,
  InstagramEngagementSummarySchema,
  InstagramUnmatchedHandleSchema,
  ListAdOverviewInput,
  ListContentPostsInput,
  MarketingChannelSchema,
  MarketingStatusOutputSchema,
  MarkPostPublishedInput,
  RunInstagramEngagementInput,
  RunInstagramEngagementOutputSchema,
  ScheduleContentPostInput,
  SelectAdAccountInput,
  SyncAdsInput,
  SyncAdsOutputSchema,
  UpdateContentPostInput,
} from "./marketing.js";
import { ModelHeadersSchema } from "./model-headers.js";
import { ModelRoleSchema, ModelRoleUpdateSchema, ModelRoleViewSchema } from "./model-roles.js";
import {
  MuteNotificationsInput,
  NotificationSettingsSchema,
  SetBotNotificationLevelInput,
  SetNotificationLevelInput,
} from "./notification-levels.js";
import { OnboardingStateSchema } from "./onboarding.js";
import { PaymentWalletStatusSchema } from "./payments.js";
import {
  CreatePublishedFormInput,
  PublishedFormSchema,
  PublishedFormSubmissionSchema,
  UpdatePublishedFormInput,
} from "./published-forms.js";
import { PublishedPageSummarySchema } from "./published-pages.js";
import { MessageReactionSchema } from "./reactions.js";
import { RoutineWatchSchema } from "./routine-watch.js";
import {
  ROUTINE_HISTORY_PAGE_SIZE,
  RoutineHistorySchema,
  RoutineRunCursorSchema,
  RunsListOutputSchema,
} from "./runs.js";
import { ScreensFramesInput, ScreensFramesOutputSchema } from "./screens.js";
import { SearchQueryOutputSchema } from "./search.js";
import { SecurityEventListInputSchema, SecurityEventSchema } from "./security-events.js";
import {
  ConnectorEmailConnectInput,
  ConnectorEmailDetectInput,
  ConnectorEmailDetectResultSchema,
  ConnectorGroupsSchema,
  ConnectorLinkCancelInput,
  ConnectorLinkIdInput,
  ConnectorLinkSettingsInput,
  ConnectorLinkStartInput,
  ConnectorLinkStateSchema,
  ConnectorLinkStepInput,
  ConnectorLinkSubmitInput,
  ConnectorRequestAnswerInput,
  ConnectorSenderAccessInput,
  ConnectorSenderAddInput,
  ConnectorSenderRemoveInput,
  ConnectorStoreOverviewSchema,
} from "./connector-store.js";
import {
  MatrixLoginCancelInput,
  MatrixLoginStartInput,
  MatrixLoginStateSchema,
  MatrixLoginSubmitInput,
  MatrixLoginWaitInput,
  SenderAccountSchema,
  SenderChannelInput,
  ValidateWhatsappInput,
  ValidateWhatsappResultSchema,
} from "./sender-accounts.js";
import {
  AnswerSequenceInput,
  CreateSequenceInput,
  ListSequencesInput,
  MarkStepSentInput,
  RetrySequenceStepInput,
  SequenceChannelSchema,
  SequenceIdInput,
  SequenceSchema,
  UpdateSequenceInput,
} from "./sequences.js";
import { SettingsScopeSchema, SpaceSettingSchema, settingsScopeInput } from "./settings-scope.js";
import { SignalConnectionsSchema } from "./signal-connectors.js";
import {
  ApproveProbeInput,
  PROBE_SEND_ERRORS,
  ProbeSetupSchema,
  RejectProbeInput,
} from "./signal-probes.js";
import {
  SpaceInvitationSummarySchema,
  SpaceMemberRoleSchema,
  SpaceMemberSummarySchema,
  SpaceMembersViewSchema,
} from "./space-members.js";
import {
  TeamMapBroadcastInput,
  TeamMapBroadcastOutputSchema,
  TeamMapListOutputSchema,
} from "./team-map.js";
import {
  BranchTopicInput,
  RenameTopicInput,
  StartTopicInput,
  TopicInput,
  TopicListInput,
  TopicListSchema,
  TopicSchema,
} from "./thread-topics.js";

const botId = z.object({ botId: Id });
const groupId = z.object({ groupId: Id });

const threadTarget = z
  .object({
    botId: Id.optional(),
    groupId: Id.optional(),
    /** One of the bot's topics instead of its main chat. */
    topicId: Id.optional(),
  })
  .superRefine((input, ctx) => {
    const hasBot = Boolean(input.botId);
    const hasGroup = Boolean(input.groupId);
    if (hasBot === hasGroup) {
      ctx.addIssue({
        code: "custom",
        message: "Provide exactly one of botId or groupId",
        path: ["botId"],
      });
    }
    if (input.topicId && !hasBot) {
      ctx.addIssue({
        code: "custom",
        message: "topicId requires botId",
        path: ["topicId"],
      });
    }
  });

const structuredMentionTarget = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("bot"), id: Id }),
  z.object({ kind: z.literal("group"), id: Id }),
  z.object({ kind: z.literal("routine"), id: Id }),
  z.object({ kind: z.literal("connector"), id: Id }),
]);

export const ThreadUiContextSchema = z.object({
  pathname: z.string().trim().max(300).optional(),
  activeModule: z.string().trim().max(60).optional(),
  selectedAccountId: Id.optional(),
  selectedAccountName: z.string().trim().max(200).optional(),
  descobertaFiltersSummary: z.string().trim().max(500).optional(),
});
export type ThreadUiContext = z.infer<typeof ThreadUiContextSchema>;

const threadSendFields = threadTarget.safeExtend({
  imageHandling: z.enum(["confirm", "file"]).optional(),
  text: z.string().optional(),
  /**
   * Private instructions for the model (ids, tool hints). Stored on the task prompt only —
   * never written into the chat bubble the person sees.
   */
  agentContext: z.string().max(20000).optional(),
  /** Lightweight UI state of what the person is currently viewing (tab, open account, active filters). */
  uiContext: ThreadUiContextSchema.optional(),
  enrichmentRequest: CommitteeEnrichmentRequestSchema.optional(),
  /**
   * The person clicked a button that spends credits, and what it showed. The server turns this into a one-time token
   * that goes to the model privately, so the gate can tell a real click from a flag the model wrote itself.
   */
  spendConfirmation: z
    .object({ kind: z.literal("discovery"), credits: z.number().int().min(1).max(10_000) })
    .optional(),
  artifactIds: z.array(Id).max(ATTACHMENT_COUNT_CEILING).optional(),
  /** Bare bot ids (legacy) or typed mention chips from the composer. */
  mentions: z
    .array(z.union([Id, structuredMentionTarget]))
    .max(64)
    .optional(),
  replyToMessageId: Id.optional(),
  replyQuote: z.string().trim().min(1).max(REPLY_QUOTE_MAX_LENGTH).optional(),
  clientNonce: z.string().min(1).max(200).optional(),
  /** Where the message was sent from: ordinary chat or a live voice call. */
  source: z.enum(["chat", "call"]).optional(),
});

const threadSendInput = threadSendFields.superRefine((input, ctx) => {
  const text = input.text?.trim() ?? "";
  const artifactIds = input.artifactIds ?? [];
  if (!text && artifactIds.length === 0) {
    ctx.addIssue({
      code: "custom",
      message: "Provide text or at least one attachment",
      path: ["text"],
    });
  }
  if (input.replyQuote && !input.replyToMessageId) {
    ctx.addIssue({
      code: "custom",
      message: "replyQuote requires replyToMessageId",
      path: ["replyQuote"],
    });
  }
});

const threadSendOutput = z.object({
  /** Absent when the message was for the people of a shared group and woke no bot. */
  taskId: Id.optional(),
  runId: Id.optional(),
  /** The stored message, so a client that showed it at once can tell when the real one arrives. */
  messageId: Id.optional(),
  seq: z.number().int(),
  runIds: z.array(Id).optional(),
});

/** Without text or attachments, only the routines run and no message is saved. */
const threadSendWithRoutinesInput = threadSendFields.safeExtend({
  clientNonce: z.string().min(1).max(200),
  routineIds: z.array(Id).min(1).max(64),
});

const spaceName = z.string().trim().min(1).max(60);

export const appContract = {
  analytics: { screen: oc.input(AnalyticsScreenInput).output(z.object({ ok: z.literal(true) })) },
  aiConsent: {
    status: oc.input(AiConsentQuerySchema).output(AiConsentStatusSchema),
    allow: oc
      .input(
        z.object({
          scope: z.string(),
          version: z.string(),
          keys: z.array(z.string()).min(1).max(200),
          /** The settings copy the reviewed recipients came from, as in `status`. */
          settingsScope: SettingsScopeSchema.optional(),
        }),
      )
      .output(AiConsentStatusSchema),
    revoke: oc.input(z.object({ key: z.string().nullable() })).output(AiConsentStatusSchema),
  },
  health: oc.output(z.object({ ok: z.literal(true), version: z.string() })),
  me: oc.output(MeSchema),
  billing: {
    status: oc.output(BillingStatusSchema),
    /** Re-reads the subscription from the provider, e.g. right after a mobile checkout. */
    refresh: oc.output(BillingStatusSchema),
    selectFunding: oc
      .input(z.object({ funding: z.enum(["byok", "credits"]), client: BillingClientSchema }))
      /** `url` is the checkout to pay for the own-key plan before it has access. */
      .output(z.object({ ok: z.literal(true), url: z.string().url().optional() })),
    purchaseCredits: oc
      .input(
        z.object({
          amountCents: ModelCreditAmountSchema,
          monthly: z.boolean(),
          client: BillingClientSchema,
        }),
      )
      .output(z.object({ url: z.string().url() })),
    setMonthlyCredits: oc
      .input(z.object({ amountCents: ModelCreditAmountSchema }))
      .output(z.object({ ok: z.literal(true) })),
    checkout: oc
      .input(z.object({ client: BillingClientSchema }).optional())
      .output(z.object({ url: z.string().url() })),
    portal: oc
      .input(z.object({ client: BillingClientSchema }).optional())
      .output(z.object({ url: z.string().url() })),
    /** Records who invited this organization; ignored once it has subscribed. */
    claimReferral: oc
      .input(z.object({ code: z.string().min(1).max(64) }))
      .output(z.object({ ok: z.literal(true) })),
  },
  preferences: {
    update: oc
      .input(
        z
          .object({
            avatarStyle: AvatarStyleSchema.optional(),
            timezone: TimeZoneSchema.nullable().optional(),
          })
          .refine((input) => input.avatarStyle !== undefined || input.timezone !== undefined, {
            message: "Nothing to update",
          }),
      )
      .output(MeSchema),
    /** Saves a detected timezone only while none is saved, so it never replaces a choice. */
    adoptTimezone: oc.input(z.object({ timezone: TimeZoneSchema })).output(MeSchema),
  },
  spaces: {
    list: oc.output(SpaceNavigationSchema),
    create: oc.input(z.object({ name: spaceName })).output(SpaceSchema),
    rename: oc
      .input(z.object({ spaceId: Id, name: spaceName }))
      .output(z.object({ id: Id, name: z.string() })),
    remove: oc
      .input(z.object({ spaceId: Id }))
      .output(z.object({ ok: z.literal(true), activeSpaceId: Id })),
    members: {
      list: oc.output(SpaceMembersViewSchema),
      invite: oc
        .input(
          z.object({
            email: z.string().trim().email().max(320),
            role: z.enum(["admin", "member", "viewer"]).default("member"),
            spaceId: Id.optional(),
          }),
        )
        .output(SpaceInvitationSummarySchema),
      cancelInvitation: oc
        .input(z.object({ invitationId: Id }))
        .output(z.object({ ok: z.literal(true) })),
      setRole: oc
        .input(z.object({ userId: Id, role: SpaceMemberRoleSchema }))
        .output(SpaceMemberSummarySchema),
      remove: oc.input(z.object({ userId: Id })).output(z.object({ ok: z.literal(true) })),
      setCreditLimit: oc
        .input(
          z.object({
            userId: Id,
            creditLimit: z.number().int().nonnegative().max(1_000_000).nullable(),
          }),
        )
        .output(z.object({ ok: z.literal(true) })),
      acceptInvitation: oc
        .input(z.object({ invitationId: Id }))
        .output(z.object({ ok: z.literal(true), spaceId: Id })),
    },
  },
  bootstrap: oc.input(z.object({ botId: Id.optional() })).output(AppBootstrapSchema),
  deployment: {
    get: oc.output(DeploymentSettingsSchema),
    update: oc
      .input(
        z.object({
          signupsEnabled: z.boolean().optional(),
          signupAllowlist: z.array(z.string()).optional(),
          computerHost: z.enum(["docker", "this-mac"]).nullable().optional(),
        }),
      )
      .output(DeploymentSettingsSchema),
  },
  /** Deployment-owner view of the append-only security event log, newest first. */
  security: {
    events: oc.input(SecurityEventListInputSchema).output(z.array(SecurityEventSchema)),
  },
  /**
   * Deployment-owner product updates. When the Compose updater sidecar is reachable, these proxy
   * to its `/state` `/plan` `/apply` contract. Rollback stays on the sidecar for ops only and is
   * not exposed here. Never git-fetch from the API process.
   */
  updater: {
    status: oc.output(ServerUpdateStatusSchema),
    check: oc.input(ServerUpdateRequestSchema).output(ServerUpdateCheckSchema),
    apply: oc.input(ServerUpdateRequestSchema).output(ServerUpdateRunSchema),
  },
  models: {
    forRole: oc
      .input(z.object({ role: ModelRoleSchema, expectedUserId: Id.optional() }))
      .output(z.array(ModelCatalogEntrySchema)),
    role: oc
      .input(
        z.object({
          role: ModelRoleSchema,
          expectedUserId: Id.optional(),
          scope: SettingsScopeSchema.optional(),
        }),
      )
      .output(ModelRoleViewSchema),
    setRole: oc
      .input(
        ModelRoleUpdateSchema.extend({
          role: ModelRoleSchema,
          expectedUserId: Id.optional(),
          scope: SettingsScopeSchema.optional(),
        }),
      )
      .output(ModelRoleViewSchema),
    list: oc.output(z.array(ModelCatalogEntrySchema)),
    credentials: oc.output(z.array(ModelCredentialSchema)),
    backups: oc.output(z.array(ModelBackupChoiceSchema)),
    setBackups: oc.input(ModelBackupListSchema).output(z.object({ ok: z.literal(true) })),
    connect: oc.input(ModelConnectInputSchema).output(ModelCredentialSchema),
    probeOpenAiCompatible: oc
      .input(
        z.object({
          baseUrl: z.string(),
          credentialId: z.string().optional(),
          headers: ModelHeadersSchema.optional(),
          apiKey: z.string().optional(),
        }),
      )
      .output(z.object({ models: z.array(z.string()) })),
    probeCatalog: oc
      .input(
        z.object({
          provider: z.string().trim().min(1),
          apiKey: z.string().trim().min(8),
        }),
      )
      .output(z.object({ models: z.array(z.string()) })),
    beginOAuth: oc
      .input(
        z.object({
          provider: z.string(),
          label: z.string().optional(),
          /** Signs an existing connection in again; null adds another, as connect does. */
          credentialId: ModelConnectionTargetSchema,
          modelId: z.string().optional(),
          thinkingLevel: ThinkingLevelSchema.nullable().optional(),
          makeDefault: z.boolean().optional(),
          scope: SettingsScopeSchema.optional(),
          /** No loopback listener (web, mobile): the provider shows a code to paste instead. */
          codePage: z.boolean().optional(),
        }),
      )
      .output(ModelOAuthBeginSchema),
    submitOAuthCode: oc
      .input(z.object({ loginId: z.string(), code: z.string().trim().min(1).max(8_192) }))
      .output(z.object({ ok: z.literal(true) })),
    completeOAuth: oc
      .input(z.object({ loginId: z.string() }))
      .output(
        z.discriminatedUnion("status", [
          z.object({ status: z.literal("pending") }),
          z.object({ status: z.literal("ready") }),
          z.object({ status: z.literal("error"), error: z.string() }),
        ]),
      ),
    finishOAuth: oc.input(z.object({ loginId: z.string() })).output(ModelCredentialSchema),
    cancelOAuth: oc
      .input(z.object({ loginId: z.string() }))
      .output(z.object({ ok: z.literal(true) })),
    setDefault: oc
      .input(
        z.object({
          provider: z.string(),
          modelId: z.string(),
          thinkingLevel: ThinkingLevelSchema.nullable().optional(),
        }),
      )
      .output(z.object({ ok: z.literal(true) })),
    rename: oc
      .input(z.object({ credentialId: Id, label: ModelConnectionLabelSchema }))
      .output(z.object({ ok: z.literal(true) })),
    /** Removes one connection, or every connection of the provider when older apps omit it. */
    disconnect: oc
      .input(z.object({ provider: z.string().trim().min(1), credentialId: Id.optional() }))
      .output(z.object({ ok: z.literal(true) })),
  },
  bots: {
    list: oc.output(z.array(BotSchema)),
    listArchived: oc.output(z.array(BotSchema)),
    get: oc.input(botId).output(BotSchema),
    create: oc.input(CreateBotInput).output(BotSchema),
    importPreview: oc.input(AgentImportPreviewInput).output(AgentImportPlanSchema),
    importCreate: oc.input(AgentImportCreateInput).output(BotSchema),
    importSetupState: oc.input(AgentImportSetupStateInput).output(AgentImportSetupStateSchema),
    duplicate: oc.input(botId).output(BotSchema),
    reorder: oc.input(ReorderBotsInput).output(z.object({ ok: z.literal(true) })),
    update: oc.input(UpdateBotInput).output(BotSchema),
    restoreInstructions: oc
      .input(
        z.object({
          botId: Id,
          versionId: Id,
          expectedInstructions: z.string(),
          undo: z.boolean().optional(),
        }),
      )
      .output(BotSchema),
    setComputer: oc.input(z.object({ botId: Id, mode: ComputerModeSchema })).output(BotSchema),
    archive: oc.input(botId).output(z.object({ ok: z.literal(true) })),
    restore: oc.input(botId).output(z.object({ ok: z.literal(true) })),
    remove: oc
      .input(z.object({ botId: Id, deleteMemories: z.boolean().default(false) }))
      .output(z.object({ ok: z.literal(true) })),
    rotateWebhookSecret: oc.input(botId).output(
      z.object({
        secret: z.string(),
        path: z.string(),
        webhookConfigured: z.literal(true),
      }),
    ),
  },
  groups: {
    create: oc.input(CreateGroupInput).output(GroupSchema),
    list: oc.output(z.array(GroupSchema)),
    listArchived: oc.output(z.array(GroupSchema)),
    get: oc.input(groupId).output(GroupDetailSchema),
    duplicate: oc.input(groupId).output(GroupSchema),
    update: oc.input(UpdateGroupInput).output(GroupSchema),
    archive: oc.input(groupId).output(z.object({ ok: z.literal(true) })),
    restore: oc.input(groupId).output(z.object({ ok: z.literal(true) })),
    remove: oc.input(groupId).output(z.object({ ok: z.literal(true) })),
  },
  botSections: {
    list: oc.output(z.array(BotSectionSchema)),
    create: oc.input(threadTarget.safeExtend({ name: BotSectionName })).output(BotSectionSchema),
    update: oc.input(z.object({ sectionId: Id, name: BotSectionName })).output(BotSectionSchema),
    remove: oc.input(z.object({ sectionId: Id })).output(
      z.object({
        id: Id,
        releasedBots: z.number().int().nonnegative(),
        releasedGroups: z.number().int().nonnegative(),
      }),
    ),
  },
  /** More conversations with one bot beside its main chat (OpenBot agent threads). */
  topics: {
    list: oc.input(TopicListInput).output(TopicListSchema),
    /** A new topic whose first message is `text`; also "run in a new topic". */
    start: oc.input(StartTopicInput).output(TopicSchema),
    rename: oc.input(RenameTopicInput).output(TopicSchema),
    archive: oc.input(TopicInput).output(TopicSchema),
    reopen: oc.input(TopicInput).output(TopicSchema),
    /** "Branch from here": a topic holding the chat up to a finished answer. */
    branch: oc.input(BranchTopicInput).output(TopicSchema),
  },
  threads: {
    head: oc.input(threadTarget).output(
      z.object({
        threadId: Id,
        cursor: z.number().int().min(-1),
      }),
    ),
    get: oc.input(threadTarget).output(ThreadSnapshotSchema),
    messages: oc
      .input(
        threadTarget.safeExtend({
          before: z.number().int().nonnegative().optional(),
          includePeerRuns: z.boolean().optional(),
          includePeerReceipts: z.boolean().optional(),
          around: z
            .object({
              messageId: Id.optional(),
              seq: z.number().int().nonnegative().optional(),
            })
            .optional(),
        }),
      )
      .output(ThreadMessagePageSchema),
    subscribe: oc
      .input(threadTarget.safeExtend({ cursor: z.number().int().min(-1) }))
      .output(eventIterator(ProductEventSchema)),
    send: oc.input(threadSendInput).output(threadSendOutput),
    /**
     * A send that also test-runs the mentioned routines: the message and every run commit
     * together, keyed by the nonce. A separate procedure, because an API without it must
     * reject the call rather than strip the routines and send only the text.
     */
    sendWithRoutines: oc
      .input(threadSendWithRoutinesInput)
      .output(z.object({ routineRunIds: z.array(Id), send: threadSendOutput.optional() })),
    react: oc
      .input(
        threadTarget.safeExtend({
          messageId: Id,
          reaction: MessageReactionSchema,
          clientNonce: z.string().min(1).max(200),
        }),
      )
      .output(z.object({ ok: z.literal(true), runIds: z.array(Id).optional() })),
    stop: oc.input(threadTarget).output(z.object({ ok: z.literal(true) })),
    followUp: oc
      .input(
        threadTarget.safeExtend({
          text: z.string().min(1),
          /** Carries the call id, so a turn taken mid-run stays in the call's card. */
          clientNonce: z.string().min(1).max(200).optional(),
          /** Where the follow-up was sent from: ordinary chat or a live voice call. */
          source: z.enum(["chat", "call"]).optional(),
        }),
      )
      .output(z.object({ ok: z.literal(true) })),
    /** The client hung up: close the call card and let the bot finish what was asked on it. */
    endCall: oc
      // ":" separates the call id from the nonce suffix, so it can never appear inside one.
      .input(
        botId.safeExtend({
          callId: z
            .string()
            .min(1)
            .max(200)
            .regex(/^[^:]+$/),
          /** How long the call was connected, measured from pickup on the caller's client. */
          durationSeconds: z
            .number()
            .int()
            .nonnegative()
            .max(7 * 24 * 60 * 60)
            .optional(),
        }),
      )
      .output(z.object({ ok: z.literal(true) })),
    /** The user picked up the bot's call: returns what the bot opens with. */
    answerCall: oc
      .input(
        botId.safeExtend({
          callId: z
            .string()
            .min(1)
            .max(200)
            .regex(/^[^:]+$/),
        }),
      )
      .output(z.object({ opening: z.string(), reason: z.string() })),
    /** The user turned the bot's call down, asked for it later, or it rang out. */
    declineCall: oc
      .input(
        botId.safeExtend({
          callId: z
            .string()
            .min(1)
            .max(200)
            .regex(/^[^:]+$/),
          outcome: z.enum(["declined", "missed"]),
        }),
      )
      .output(z.object({ ok: z.literal(true) })),
    clear: oc.input(threadTarget).output(z.object({ ok: z.literal(true) })),
    answer: oc
      .input(
        threadTarget
          .safeExtend({
            runId: Id,
            messageId: Id,
            answer: z.string(),
            /** Carries the call id for an answer spoken during a call. */
            clientNonce: z.string().min(1).max(200).optional(),
            /** A login card's answer, one per requested field; `answer` is then empty. */
            fields: z.array(LoginFieldInput).min(1).max(LOGIN_FIELD_LIMIT).optional(),
            /** A login card's answer from apps that predate `fields`; `answer` carries its password. */
            username: z.string().min(1).max(512).optional(),
            /** Only for a login card: use the login for this run only instead of saving it. */
            remember: z.literal(false).optional(),
            /** Turns down a pending secret request; `answer` is then empty. */
            dismiss: z.literal(true).optional(),
          })
          .refine(
            (input) => input.remember === undefined || Boolean(input.fields ?? input.username),
            {
              message: "Only a website login can be used without saving it",
              path: ["remember"],
            },
          )
          .refine(
            (input) =>
              input.dismiss
                ? input.answer === "" && !input.username && !input.fields && !input.clientNonce
                : input.fields
                  ? input.answer === "" && !input.username
                  : input.answer.length > 0,
            "Send either an answer or a dismissal",
          ),
      )
      .output(z.object({ ok: z.literal(true) })),
    /** `unreadAfterSeq`: the seq read up to before this call, null when nothing was unread. */
    markRead: oc
      .input(threadTarget)
      .output(z.object({ ok: z.literal(true), unreadAfterSeq: z.number().int().nullable() })),
    /** With `messageId`, the chat reads as unread from that message: the next open puts New above it. */
    markUnread: oc
      .input(threadTarget.and(z.object({ messageId: Id.optional() })))
      .output(z.object({ ok: z.literal(true) })),
  },
  computer: {
    status: oc.input(botId).output(ComputerStatusSchema),
    boot: oc.input(botId).output(ComputerStatusSchema),
    warm: oc
      .input(z.object({ botId: Id, reason: z.enum(["panel", "composer"]) }))
      .output(z.object({ warmed: z.boolean(), graphical: z.boolean() })),
    stop: oc.input(botId).output(ComputerStatusSchema),
    recover: oc.input(botId).output(ComputerUpdateSchema),
    reset: oc.input(botId).output(ComputerStatusSchema),
    update: oc.input(botId).output(ComputerUpdateSchema),
    updates: oc.output(z.array(ComputerUpdateSchema)),
    releaseInterrupted: oc
      .input(z.object({ id: Id, workersStopped: z.literal(true) }))
      .output(z.object({ ok: z.literal(true) })),
    dismissUpdate: oc.input(z.object({ id: Id })).output(z.object({ ok: z.literal(true) })),
    takeover: oc.input(botId).output(z.object({ leaseId: Id, expiresAt: z.string() })),
    release: oc
      .input(
        z.object({
          botId: Id,
          reason: ComputerReleaseReasonSchema.optional(),
        }),
      )
      .output(z.object({ ok: z.literal(true) })),
    input: oc
      .input(
        z.object({
          botId: Id,
          kind: z.enum(["key", "pointer", "clipboard", "scroll"]),
          payload: z.record(z.string(), z.unknown()),
        }),
      )
      .output(z.object({ ok: z.literal(true) })),
    files: oc
      .input(z.object({ botId: Id, path: z.string().default("/") }))
      .output(
        z.array(z.object({ path: z.string(), kind: z.enum(["file", "dir"]), size: z.number() })),
      ),
    readFile: oc
      .input(z.object({ botId: Id, path: z.string() }))
      .output(z.object({ path: z.string(), content: z.string() })),
    downloadFile: oc
      .input(z.object({ botId: Id, path: z.string().min(1) }))
      .output(z.object({ path: z.string(), contentBase64: z.string() })),
    uploadFile: oc
      .input(
        z.object({
          botId: Id,
          path: z.string().min(1),
          contentBase64: z.string(),
        }),
      )
      .output(z.object({ ok: z.literal(true) })),
    terminalUrl: oc.input(botId).output(z.object({ url: z.string().nullable() })),
    commands: oc
      .input(botId)
      .output(z.array(ComputerCommandSchema.extend({ createdAt: z.string() }))),
    screenUrl: oc.input(botId).output(z.object({ url: z.string().nullable() })),
    heartbeat: oc.input(botId).output(z.object({ ok: z.literal(true) })),
  },
  icp: {
    get: oc.input(GetIcpInputSchema.optional()).output(IcpProfileSchema.nullable()),
    list: oc.input(ListIcpsInputSchema.optional()).output(z.array(IcpProfileSchema)),
    upsert: oc.input(UpsertIcpInputSchema).output(IcpProfileSchema),
    activate: oc.input(ActivateIcpInputSchema).output(IcpProfileSchema),
    preview: oc.input(PreviewIcpInputSchema.optional()).output(PreviewIcpOutputSchema),
  },
  memory: {
    list: oc
      .input(z.object({ botId: Id.optional(), scope: z.enum(["bot", "user"]).optional() }))
      .output(z.array(MemoryDocumentSchema)),
    save: oc
      .input(
        z.object({
          documentId: Id.optional(),
          scope: z.enum(["bot", "user"]).default("user"),
          botId: Id.optional(),
          path: z.string().min(1),
          content: z.string(),
          expectedRevision: z.number().int().positive().optional(),
        }),
      )
      .output(MemoryDocumentSchema),
    update: oc
      .input(
        z.object({
          documentId: Id,
          content: z.string(),
          expectedRevision: z.number().int().positive().optional(),
        }),
      )
      .output(MemoryDocumentSchema),
    /** Moves a document into the vault, where it is always in the bot's memory, or back out. */
    setVault: oc
      .input(z.object({ documentId: Id, vault: z.boolean() }))
      .output(MemoryDocumentSchema),
    remove: oc.input(z.object({ documentId: Id })).output(z.object({ ok: z.literal(true) })),
    exportMarkdown: oc.input(z.object({ botId: Id.optional() })).output(z.string()),
    providerConfig: oc.output(SpaceMemoryConfigSchema.nullable()),
    connectProvider: oc
      .input(
        z.object({
          provider: z.string().min(1),
          settings: z.record(z.string(), z.string()),
          credentials: z.record(z.string(), z.string()),
          defaultMemoryScope: MemoryScopeSchema.default("isolated"),
        }),
      )
      .output(SpaceMemoryConfigSchema),
    setDefaultScope: oc
      .input(z.object({ defaultMemoryScope: MemoryScopeSchema }))
      .output(SpaceMemoryConfigSchema),
    disconnectProvider: oc.output(z.object({ ok: z.literal(true) })),
    /** Lists structured workspace-isolated Hermes memory facts saved by agents. */
    listFacts: oc
      .input(
        z
          .object({
            scope: z.enum(["workspace", "account", "user", "bot"]).optional(),
            query: z.string().max(200).optional(),
            limit: z.number().int().min(1).max(100).optional(),
          })
          .optional(),
      )
      .output(
        z.array(
          z.object({
            id: Id,
            scope: z.enum(["workspace", "account", "user", "bot"]),
            scopeId: z.string(),
            category: z.enum([
              "preference",
              "fact",
              "decision",
              "objection",
              "tech_stack",
              "contact_note",
              "rule",
            ]),
            key: z.string(),
            content: z.string(),
            source: z.string().nullable(),
            confidence: z.number(),
            updatedAt: z.string(),
          }),
        ),
      ),
    /** Deletes one structured memory fact in the current workspace. */
    deleteFact: oc.input(z.object({ id: Id })).output(z.object({ ok: z.literal(true) })),
  },
  routines: {
    listForMentions: oc
      .input(z.object({ botIds: z.array(Id).min(1).max(ROUTINE_MENTION_BATCH_MAX) }))
      .output(z.array(z.object({ botId: Id, routines: z.array(RoutineSchema) }))),
    listSpace: oc.output(z.array(SpaceRoutineSummarySchema)),
    list: oc.input(botId).output(z.array(RoutineSchema)),
    history: oc
      .input(
        z.object({
          routineId: Id,
          before: RoutineRunCursorSchema.optional(),
          limit: z.number().int().min(1).max(ROUTINE_HISTORY_PAGE_SIZE).optional(),
        }),
      )
      .output(RoutineHistorySchema),
    create: oc.input(CreateRoutineInput).output(RoutineSchema),
    update: oc
      .input(
        z
          .object({
            routineId: Id,
            name: z.string().optional(),
            prompt: z.string().optional(),
            agentContext: z.string().max(20000).nullable().optional(),
            crons: z.array(z.string().min(1)).optional(),
            timezone: TimeZoneSchema.optional(),
            active: z.boolean().optional(),
            notify: z.boolean().optional(),
            webhookEnabled: z.boolean().optional(),
            githubEnabled: z.boolean().optional(),
            messageProvider: z
              .string()
              .min(1)
              .max(50)
              .regex(/^[a-z0-9._-]+$/i)
              .nullable()
              .optional(),
            /** Null clears the routine's own model and runs it on the bot's. */
            modelProvider: z.string().trim().min(1).max(80).nullable().optional(),
            modelId: z.string().trim().min(1).max(200).nullable().optional(),
            thinkingLevel: ThinkingLevelSchema.nullable().optional(),
            /** ISO datetime to arm a never-run one-shot. */
            runAt: IsoDate.optional(),
            /** Null removes the change trigger. */
            watch: RoutineWatchSchema.nullable().optional(),
            /** Null removes the funnel event trigger. */
            funnelTrigger: FunnelTriggerConfigSchema.nullable().optional(),
          })
          .superRefine((value, ctx) => {
            if (
              value.crons &&
              value.crons.length === 0 &&
              value.webhookEnabled === false &&
              value.githubEnabled === false &&
              value.messageProvider === null &&
              value.watch === null &&
              value.funnelTrigger === null
            ) {
              ctx.addIssue({
                code: "custom",
                message: "Add a schedule, webhook, GitHub, message, change, or funnel trigger",
                path: ["crons"],
              });
            }
          }),
      )
      .output(RoutineSchema),
    remove: oc.input(z.object({ routineId: Id })).output(z.object({ ok: z.literal(true) })),
    testRun: oc
      .input(
        z.object({
          routineId: Id,
          clientNonce: z.string().min(1).max(200).optional(),
        }),
      )
      .output(z.object({ runId: Id })),
  },
  scratchpad: {
    list: oc
      .input(
        z.object({
          botId: Id,
          status: ScratchpadItemStatusSchema.optional(),
          includeDone: z.boolean().optional(),
        }),
      )
      .output(z.array(ScratchpadItemSchema)),
    create: oc.input(CreateScratchpadItemInput).output(ScratchpadItemSchema),
    update: oc
      .input(
        z.object({
          itemId: Id,
          title: z.string().min(1).max(200).optional(),
          status: ScratchpadItemStatusSchema.optional(),
          notes: z.string().max(4_000).optional(),
          dueAt: z.string().nullable().optional(),
          priority: ScratchpadPrioritySchema.optional(),
          accountId: Id.nullable().optional(),
        }),
      )
      .output(ScratchpadItemSchema),
    remove: oc.input(z.object({ itemId: Id })).output(z.object({ ok: z.literal(true) })),
  },
  boards: {
    list: oc.output(z.array(BoardSchema)),
    get: oc.output(BoardSchema),
    rename: oc.input(RenameBoardInput).output(BoardSchema),
    subscribe: oc.output(eventIterator(BoardEventSchema)),
  },
  tickets: {
    list: oc.input(ListTicketsInput).output(ListTicketsOutput),
    get: oc.input(GetTicketInput).output(TicketSchema),
    create: oc.input(CreateTicketInput).output(TicketSchema),
    update: oc.input(UpdateTicketInput).output(TicketSchema),
    move: oc.input(MoveTicketInput).output(TicketSchema),
    comment: oc.input(CommentTicketInput).output(TicketCommentSchema),
    comments: oc.input(z.object({ ticketId: Id })).output(z.array(TicketCommentSchema)),
  },
  accounts: {
    list: oc.input(ListAccountsInput).output(z.array(AccountSchema)),
    get: oc.input(ArchiveAccountInput).output(AccountDetailSchema),
    refreshRegistry: oc.input(RefreshRegistryInput).output(AccountDetailSchema),
    clearRegistry: oc.input(ArchiveAccountInput).output(AccountDetailSchema),
    setLocation: oc.input(SetLocationInput).output(AccountDetailSchema),
    lookupLocation: oc.input(LookupLocationInput).output(AccountLocationSchema.nullable()),
    markInCrm: oc.input(MarkInCrmInput).output(AccountDetailSchema),
    create: oc.input(CreateAccountInput).output(AccountSchema),
    transfer: oc.input(TransferAccountInput).output(AccountDetailSchema),
    update: oc.input(UpdateAccountInput).output(AccountSchema),
    move: oc.input(MoveAccountInput).output(AccountSchema),
    win: oc.input(WinAccountInput).output(AccountSchema),
    setNextStep: oc.input(SetAccountNextStepInput).output(AccountSchema),
    previewImport: oc.input(PreviewImportAccountsInput).output(PreviewImportAccountsOutput),
    import: oc.input(ImportAccountsInput).output(ImportAccountsOutput),
    archive: oc.input(ArchiveAccountInput).output(AccountSchema),
    restore: oc.input(ArchiveAccountInput).output(AccountSchema),
    subscribe: oc.output(eventIterator(AccountEventSchema)),
  },
  signals: {
    list: oc.input(ListSignalsInput).output(z.array(SignalSchema)),
    /** Removes a signal from an account in the current workspace (e.g. false-positive cleanup). */
    remove: oc.input(z.object({ id: Id })).output(z.object({ ok: z.literal(true) })),
    definitions: {
      list: oc
        .input(ListSignalDefinitionsInputSchema.optional())
        .output(z.array(SignalDefinitionSchema)),
      upsert: oc.input(UpsertSignalDefinitionInputSchema).output(SignalDefinitionSchema),
    },
  },
  /** W3a: the connector store (OpenBot connector store): WhatsApp with several numbers, LinkedIn and e-mail. */
  connectorStore: {
    overview: oc.output(ConnectorStoreOverviewSchema),
    linkStart: oc.input(ConnectorLinkStartInput).output(ConnectorLinkStateSchema),
    linkWait: oc.input(ConnectorLinkStepInput).output(ConnectorLinkStateSchema),
    linkSubmit: oc.input(ConnectorLinkSubmitInput).output(ConnectorLinkStateSchema),
    linkCancel: oc.input(ConnectorLinkCancelInput).output(z.object({ ok: z.literal(true) })),
    disconnect: oc.input(ConnectorLinkIdInput).output(z.object({ ok: z.literal(true) })),
    settings: oc.input(ConnectorLinkSettingsInput).output(z.object({ ok: z.literal(true) })),
    groups: oc.input(ConnectorLinkIdInput).output(ConnectorGroupsSchema),
    senderAdd: oc.input(ConnectorSenderAddInput).output(z.object({ ok: z.literal(true) })),
    senderRemove: oc.input(ConnectorSenderRemoveInput).output(z.object({ ok: z.literal(true) })),
    senderAccess: oc.input(ConnectorSenderAccessInput).output(z.object({ ok: z.literal(true) })),
    requestAnswer: oc.input(ConnectorRequestAnswerInput).output(z.object({ ok: z.literal(true) })),
    emailDetect: oc.input(ConnectorEmailDetectInput).output(ConnectorEmailDetectResultSchema),
    emailConnect: oc.input(ConnectorEmailConnectInput).output(z.object({ ok: z.literal(true) })),
  },
  senderAccounts: {
    list: oc.output(z.array(SenderAccountSchema)),
    refresh: oc.output(z.array(SenderAccountSchema)),
    disconnect: oc.input(SenderChannelInput).output(z.object({ ok: z.literal(true) })),
    /** Checks whether a phone number is reachable on WhatsApp before creating or sending a sequence. */
    validateWhatsapp: oc.input(ValidateWhatsappInput).output(ValidateWhatsappResultSchema),
    /** The channels this deployment connects through a bridge, with the person's acceptance of the risk. */
    bridged: oc.output(z.array(SequenceChannelSchema)),
    matrixStart: oc.input(MatrixLoginStartInput).output(MatrixLoginStateSchema),
    matrixWait: oc.input(MatrixLoginWaitInput).output(MatrixLoginStateSchema),
    matrixSubmit: oc.input(MatrixLoginSubmitInput).output(MatrixLoginStateSchema),
    matrixCancel: oc.input(MatrixLoginCancelInput).output(z.object({ ok: z.literal(true) })),
  },
  /** What the signals screen gates activation on: Apify through Composio and the hidden-customer WhatsApp. */
  signalConnectors: {
    get: oc.output(SignalConnectionsSchema),
  },
  /** The hidden-customer tests: their WhatsApp, the drafts waiting for approval and the results. */
  signalProbes: {
    setup: oc.output(ProbeSetupSchema),
    approve: oc
      .input(ApproveProbeInput)
      .output(z.object({ ok: z.boolean(), error: z.enum(PROBE_SEND_ERRORS).optional() })),
    reject: oc.input(RejectProbeInput).output(z.object({ ok: z.literal(true) })),
    disconnect: oc.output(z.object({ ok: z.literal(true) })),
  },
  /** The operator's enrichment key: saved by an admin, never read back. */
  enrichmentSetup: {
    get: oc.output(
      z.object({
        canConfigure: z.boolean(),
        configured: z.boolean(),
        /** Whether the key of the second data service is saved. */
        secondConfigured: z.boolean(),
      }),
    ),
    save: oc
      .input(z.object({ token: z.string().trim().min(1).max(500) }))
      .output(z.object({ ok: z.literal(true) })),
    saveSecond: oc
      .input(z.object({ token: z.string().trim().min(1).max(500) }))
      .output(z.object({ ok: z.literal(true) })),
    /** Takes a saved key out, so an admin can replace it or leave the service off. */
    remove: oc.output(z.object({ ok: z.literal(true) })),
    removeSecond: oc.output(z.object({ ok: z.literal(true) })),
    /** Workspace-scoped Treg.to API key connector (G28): isolated by spaceId, never returned. */
    workspaceTregStatus: oc.output(z.object({ configured: z.boolean() })),
    saveWorkspaceTreg: oc
      .input(z.object({ token: z.string().trim().min(1).max(500) }))
      .output(z.object({ ok: z.literal(true) })),
    removeWorkspaceTreg: oc.output(z.object({ ok: z.literal(true) })),
    /** Workspace-scoped BYOK committee connectors (G28 item 3: Treg.to, Kipflow, Speedio, Driva.io). */
    workspaceCommitteeProvidersStatus: oc.output(
      z.object({
        treg: z.boolean(),
        kipflow: z.boolean(),
        speedio: z.boolean(),
        driva: z.boolean(),
        /** Direct connections with the workspace's own keys (not through Composio). */
        lusha: z.boolean().optional(),
        tomba: z.boolean().optional(),
        /** Providers whose saved key the service turned away since it was saved: they need connecting again. */
        rejected: z.record(z.string(), z.boolean()).optional(),
      }),
    ),
    saveWorkspaceCommitteeProvider: oc
      .input(
        z.discriminatedUnion("provider", [
          z.object({ provider: z.literal("treg"), token: z.string().trim().min(1).max(500) }),
          z.object({ provider: z.literal("kipflow"), token: z.string().trim().min(1).max(500) }),
          z.object({
            provider: z.literal("speedio"),
            username: z.string().trim().min(1).max(300),
            password: z.string().trim().min(1).max(500),
          }),
          z.object({ provider: z.literal("driva"), token: z.string().trim().min(1).max(500) }),
          z.object({ provider: z.literal("lusha"), token: z.string().trim().min(1).max(500) }),
          z.object({
            provider: z.literal("tomba"),
            token: z.string().trim().min(1).max(500),
            secret: z.string().trim().min(1).max(500),
          }),
        ]),
      )
      .output(z.object({ ok: z.literal(true) })),
    removeWorkspaceCommitteeProvider: oc
      .input(
        z.object({ provider: z.enum(["treg", "kipflow", "speedio", "driva", "lusha", "tomba"]) }),
      )
      .output(z.object({ ok: z.literal(true) })),
  },
  /** Who may create an account, kept by an admin in the app on top of the environment's list. */
  signupAccess: {
    list: oc.output(z.object({ entries: z.array(z.string()) })),
    /** E-mails that asked to come in and were not approved, the newest first. */
    waitlist: oc.output(
      z.object({
        entries: z.array(
          z.object({ email: z.string(), attempts: z.number().int(), lastAttemptAt: z.string() }),
        ),
      }),
    ),
    /** Approves a waiting e-mail: it joins the list and leaves the waiting line. */
    approve: oc
      .input(z.object({ email: z.string().trim().min(1).max(254) }))
      .output(z.object({ ok: z.literal(true) })),
    /** Takes a waiting e-mail off the line without approving it. */
    dismiss: oc
      .input(z.object({ email: z.string().trim().min(1).max(254) }))
      .output(z.object({ ok: z.literal(true) })),
    add: oc
      .input(z.object({ entry: z.string().trim().min(1).max(254) }))
      .output(z.object({ ok: z.literal(true) })),
    remove: oc
      .input(z.object({ entry: z.string().trim().min(1).max(254) }))
      .output(z.object({ ok: z.literal(true) })),
  },
  /** The rate and the default ceiling the operator keeps for what the paid data services cost, in reais. */
  costSettings: {
    get: oc.output(z.object({ brlPerUsd: z.number(), capBrl: z.number() })),
    save: oc
      .input(
        z.object({
          brlPerUsd: z.number().min(0.01).max(1000).optional(),
          capBrl: z.number().min(0).max(100_000).optional(),
        }),
      )
      .output(z.object({ ok: z.literal(true) })),
  },
  /** The operator's view of every organization's platform credits and data-service cost: names and numbers only. */
  creditsAdmin: {
    list: oc.output(
      z.object({
        /** True when there are more organizations than the list shows. */
        truncated: z.boolean(),
        organizations: z.array(
          z.object({
            organizationId: Id,
            name: z.string(),
            /** Who to bill: the organization's owner, or null when it has none. */
            owner: z.object({ name: z.string(), email: z.string() }).nullable(),
            monthlyAllowance: z.number().int(),
            monthlyRemaining: z.number().int(),
            topup: z.number().int(),
            total: z.number().int(),
            /** What the paid data services cost this credit month, in reais, against the ceiling. */
            cost: z.object({
              kipflow: z.number(),
              treg: z.number(),
              apify: z.number(),
              total: z.number(),
              cap: z.number(),
              /** True when the organization has its own ceiling instead of the deployment's. */
              ownCap: z.boolean(),
            }),
          }),
        ),
      }),
    ),
    /** Sets one organization's ceiling for the data services, in reais; null follows the deployment's again. */
    setCostCap: oc
      .input(z.object({ organizationId: Id, capBrl: z.number().min(0).max(100_000).nullable() }))
      .output(z.object({ ok: z.literal(true) })),
    grant: oc
      .input(z.object({ organizationId: Id, credits: z.number().int().min(1).max(1_000_000) }))
      .output(z.object({ ok: z.literal(true) })),
    setAllowance: oc
      .input(
        z.object({
          organizationId: Id,
          /** Null goes back to the product's default. */
          monthlyAllowance: z.number().int().min(0).max(1_000_000).nullable(),
        }),
      )
      .output(z.object({ ok: z.literal(true) })),
  },

  /** Live API balance and health for the operator console. Admin-only; never returns secrets. */
  apiBalances: {
    list: oc.output(
      z.object({
        fetchedAt: z.string(),
        warning: z.boolean(),
        providers: z.array(
          z.object({
            id: z.enum(["apify", "meta_ad_library", "firecrawl", "searxng"]),
            name: z.string(),
            configured: z.boolean(),
            status: z.enum([
              "ok",
              "low",
              "exhausted",
              "not_configured",
              "sem_acesso",
              "expirado",
              "invalid",
              "healthy",
              "unhealthy",
              "unavailable",
            ]),
            plan: z.string().optional(),
            used: z.number().optional(),
            cap: z.number().optional(),
            unit: z.enum(["usd", "credits", "requests"]).optional(),
            resetAt: z.string().optional(),
            expiresAt: z.string().optional(),
            warning: z.boolean(),
            billingUrl: z.string().optional(),
            detail: z.string().optional(),
          }),
        ),
      }),
    ),
  },

  /** Shared Meta Ad Library advertiser index, for the operator console. Admin-only. */
  metaAdLibraryIndex: {
    status: oc.output(
      z.object({
        segment: z.string(),
        country: z.string(),
        pages: z.number(),
        ads: z.number(),
        status: z.string(),
        fresh: z.boolean(),
        lastFinishedAt: z.string().nullable(),
        lastCostMicros: z.number(),
        running: z.boolean(),
        queued: z.boolean(),
      }),
    ),
    request: oc
      .input(z.object({ segment: z.string().trim().min(1).max(80).optional() }))
      .output(z.object({ id: z.string() })),
  },

  /** Platform operator provisioning for tenant companies. */
  companiesAdmin: {
    create: oc
      .input(
        z.object({
          name: z.string().trim().min(1).max(100),
          email: z.string().trim().email(),
          seats: z.number().int().positive().nullable().optional(),
        }),
      )
      .output(
        z.object({
          organizationId: Id,
          spaceId: Id,
          invitationId: Id,
          /** The link to share, when the e-mail did not go out. */
          inviteUrl: z.string().url().optional(),
          /** Whether the invitation e-mail was delivered to the provider, and not only written to the log. */
          emailSent: z.boolean(),
        }),
      ),
    /** The invitations of an organization still waiting for an answer. */
    pendingInvitations: oc.input(z.object({ organizationId: Id })).output(
      z.array(
        z.object({
          id: Id,
          email: z.string(),
          role: z.string(),
          expiresAt: z.string(),
        }),
      ),
    ),
    /** Sends a pending invitation again; the link comes back either way, for when the e-mail cannot go out. */
    resendInvitation: oc
      .input(z.object({ invitationId: Id }))
      .output(z.object({ emailSent: z.boolean(), inviteUrl: z.string().url() })),
    /** Every organization with its owners, members and seat limit; companies and personal accounts together. */
    list: oc.output(
      z.array(
        z.object({
          organizationId: Id,
          name: z.string(),
          kind: z.enum(["company", "personal"]),
          ownerEmails: z.array(z.string()),
          members: z.number().int(),
          pendingInvitations: z.number().int(),
          seats: z.number().int().nullable(),
          createdAt: z.string(),
        }),
      ),
    ),
    /** Renames an organization and sets its seat limit. */
    update: oc
      .input(
        z.object({
          organizationId: Id,
          name: z.string().trim().min(1).max(100).optional(),
          seats: z.number().int().positive().nullable().optional(),
        }),
      )
      .output(z.object({ ok: z.literal(true) })),
    /**
     * Deletes a workspace with its bots, files and the accounts that exist only in it. The name must be typed as the
     * workspace has it; it refuses when an account also belongs to another workspace.
     */
    remove: oc
      .input(z.object({ organizationId: Id, name: z.string().trim().min(1).max(100) }))
      .output(z.object({ ok: z.literal(true), deletedAccounts: z.number().int() })),
  },
  /** How the deployment sends e-mail, for the operator: whether invitations really go out, and a test to the operator. */
  emailAdmin: {
    status: oc.output(
      z.object({
        /** `resend` and `smtp` deliver; `log` writes to the log only; `none` has no provider. */
        provider: z.enum(["resend", "smtp", "log", "none"]),
        delivers: z.boolean(),
        /** The sender address, when one is configured. */
        from: z.string().nullable(),
      }),
    ),
    /** Sends a test e-mail to the operator's own address. */
    sendTest: oc.output(z.object({ emailSent: z.boolean(), to: z.string() })),
  },
  /** Companies proposed to the workspace: company data only, until one is sent to Accounts. */
  discovery: {
    list: oc.input(ListCandidatesInput).output(z.array(CandidateSchema)),
    add: oc.input(AddCandidateInput).output(AddCandidateResultSchema),
    /** Adds the company of a CNPJ, with what the public registry holds about it. */
    addByCnpj: oc
      .input(z.object({ cnpj: z.string().trim().min(11).max(20) }))
      .output(AddCandidateResultSchema),
    /** Needs the data-responsibility term accepted for `discovery_send`. */
    send: oc.input(CandidateIdInput).output(z.object({ accountId: Id })),
    dismiss: oc.input(CandidateIdInput).output(z.object({ ok: z.literal(true) })),
    /** Charges one credit and moves a "Para revisar" company into the qualified set. */
    includeReview: oc
      .input(CandidateIdInput)
      .output(z.object({ ok: z.literal(true), charged: z.number().int().nonnegative() })),
    exclude: oc.input(CandidateIdInput).output(z.object({ ok: z.literal(true) })),
    exclusions: oc.output(z.array(ExclusionSchema)),
    /** The states the Federal Revenue's imported data covers; "*" when it covers all of Brazil. */
    registryBase: oc.output(z.object({ states: z.array(z.string()) })),
    /** Fills in the address of a candidate from a CEP. */
    locate: oc.input(LocateCandidateInput).output(CandidateSchema),
    rounds: oc.output(z.array(RoundSchema)),
    createRound: oc.input(CreateRoundInput).output(RoundSchema),
    /** Runs a search now; `credits` is what the person confirmed it costs, refused unless it is the real cost. */
    runRound: oc
      .input(
        z.object({
          id: Id,
          credits: z.number().int().nonnegative(),
          /** The person confirmed spending above their monthly member limit. */
          confirmOverLimit: z.boolean().optional(),
        }),
      )
      .output(RoundSchema),
    updateRound: oc.input(UpdateRoundInput).output(RoundSchema),
    deleteRound: oc.input(RoundIdInput).output(z.object({ ok: z.literal(true) })),
    restoreExclusion: oc.input(z.object({ id: Id })).output(z.object({ ok: z.literal(true) })),
  },

  /**
   * The preloaded company base for Descoberta: filter catalog, search, map aggregates, and radar.
   * Auth: a signed-in workspace member, same session as the other `/rpc` procedures. No extra credits.
   * Live signals are not applied; use `discovery.createRound` / `runRound` for those.
   */
  descoberta: {
    catalog: oc.output(DescobertaCatalogOutput),
    options: oc.input(DescobertaOptionsInput).output(DescobertaOptionsOutput),
    search: oc.input(DescobertaSearchInput).output(DescobertaSearchOutput),
    mapAggregates: oc.input(DescobertaMapAggregatesInput).output(DescobertaMapAggregatesOutput),
    mapPoints: oc.input(DescobertaMapPointsInput).output(DescobertaMapPointsOutput),
    radar: oc.input(DescobertaRadarInput).output(DescobertaRadarOutput),
    geoCoverage: oc.output(DescobertaGeoCoverageOutput),
    /** Companies within `corridorKm` of a driving route, nearest first. */
    corridor: oc.input(DescobertaCorridorInput).output(DescobertaCorridorOutput),
    /** This month's Descoberta list quota for the workspace. */
    listQuota: oc.output(DescobertaListQuotaOutput),
    /** Receita partners of the companies the filters keep (Lista de Pessoas). No phone or e-mail on people. */
    people: oc.input(DescobertaPeopleInput).output(DescobertaPeopleOutput),
    /**
     * Adds companies from the preloaded base to Minhas Contas, with their Receita phone and their partners as people.
     * One quota credit per company, counted and enforced here, not in the browser.
     */
    addToList: oc.input(DescobertaAddToListInput).output(DescobertaAddToListOutput),
    enqueueEnrichment: oc
      .input(DescobertaEnqueueEnrichmentInput)
      .output(DescobertaEnqueueEnrichmentOutput),
    /**
     * Dedicated signal scan over up to 200 filtered companies: checks the nightly 04:00 index and Receita registry
     * first, then queues live checks for the remaining companies on the server.
     */
    /** Workspace-scoped company tags persisted on the server. */
    listTags: oc.input(DescobertaTagListInput.optional()).output(DescobertaTagListOutput),
    addTag: oc.input(DescobertaAddTagInput).output(DescobertaAddTagOutput),
    removeTag: oc.input(DescobertaRemoveTagInput).output(DescobertaRemoveTagOutput),
    /** The workspace's tags with their company counts, and the companies under one tag. */
    listTagged: oc.input(DescobertaTaggedInput.optional()).output(DescobertaTaggedOutput),
  },
  /** The CRMs connected in Composio, and sending accounts to one of them. */
  crm: {
    destinations: oc.output(z.array(CrmDestinationSchema)),
    send: oc.input(SendToCrmInput).output(SendToCrmResultSchema),
    /** Asks the connected CRMs whether the account's company is in one, and ties it when it is. */
    check: oc.input(CheckAccountCrmInput).output(CheckAccountCrmResultSchema),
    confirm: oc.input(ConfirmAccountCrmInput).output(CheckAccountCrmResultSchema),
    /** Reads the companies of a CRM, to count the new ones or to bring them in. */
    import: oc.input(ImportFromCrmInput).output(ImportFromCrmResultSchema),
  },
  /** What is written about an account, by hand or read from its CRM. */
  notes: {
    list: oc.input(ListAccountNotesInput).output(z.array(AccountNoteSchema)),
    create: oc.input(CreateAccountNoteInput).output(AccountNoteSchema),
    update: oc.input(UpdateAccountNoteInput).output(AccountNoteSchema),
    delete: oc.input(DeleteAccountNoteInput).output(z.object({ ok: z.literal(true) })),
    sync: oc.input(SyncAccountNotesInput).output(z.array(AccountNoteSchema)),
  },
  /** The data-responsibility term: whether this person accepted the current version, and accepting it. */
  lgpd: {
    status: oc.input(LgpdKindInput).output(LgpdStatusSchema),
    accept: oc.input(AcceptLgpdInput).output(LgpdStatusSchema),
  },
  /** What the bots wait on a person to allow, from every chat. Answering goes through `threads.answer`. */
  approvals: {
    list: oc.output(z.array(PendingApprovalSchema)),
    prospectDrafts: {
      list: oc.input(ListProspectDraftsInput.optional()).output(z.array(ProspectReplyDraftSchema)),
      update: oc.input(UpdateProspectDraftInput).output(ProspectReplyDraftSchema),
      approve: oc.input(ApproveProspectDraftInput).output(ProspectReplyDraftSchema),
      reject: oc.input(RejectProspectDraftInput).output(ProspectReplyDraftSchema),
    },
  },
  sequences: {
    list: oc.input(ListSequencesInput).output(z.array(SequenceSchema)),
    create: oc.input(CreateSequenceInput).output(SequenceSchema),
    update: oc.input(UpdateSequenceInput).output(SequenceSchema),
    approve: oc.input(SequenceIdInput).output(SequenceSchema),
    reject: oc.input(SequenceIdInput).output(SequenceSchema),
    pause: oc.input(SequenceIdInput).output(SequenceSchema),
    resume: oc.input(SequenceIdInput).output(SequenceSchema),
    end: oc.input(SequenceIdInput).output(SequenceSchema),
    markStepSent: oc.input(MarkStepSentInput).output(SequenceSchema),
    retryStep: oc.input(RetrySequenceStepInput).output(SequenceSchema),
    /** Says how a question of the tree turned out, such as whether the invitation was accepted. */
    answer: oc.input(AnswerSequenceInput).output(SequenceSchema),
    delete: oc.input(SequenceIdInput).output(z.object({ ok: z.literal(true) })),
  },
  interactions: {
    list: oc.input(ListInteractionsInput).output(z.array(InteractionSchema)),
    create: oc.input(CreateInteractionInput).output(InteractionSchema),
    flip: oc.input(FlipInteractionInput).output(InteractionSchema),
    threadStates: oc.input(ListInboxThreadStatesInput).output(z.array(InboxThreadStateSchema)),
    markThreadRead: oc.input(MarkInboxThreadReadInput).output(InboxThreadStateSchema),
    assignThread: oc.input(AssignInboxThreadInput).output(InboxThreadStateSchema),
    sendReply: oc.input(SendInboxReplyInput).output(InteractionSchema),
    acceptCallNote: oc
      .input(AcceptCallNoteInput)
      .output(z.object({ analysis: CallAnalysisSchema, note: AccountNoteSchema })),
    discardCallNote: oc.input(DiscardCallNoteInput).output(CallAnalysisSchema),
    reprocessCallAnalysis: oc.input(ReprocessCallAnalysisInput).output(CallAnalysisSchema),
    queueCallFollowUp: oc
      .input(QueueCallFollowUpInput)
      .output(z.object({ analysis: CallAnalysisSchema, sequenceId: Id })),
  },
  /** What a person is told when a contact they follow replies, and which contacts they follow. */
  replies: {
    list: oc.input(ListReplyNoticesInput).output(ReplyNoticesSchema),
    read: oc.input(ReadReplyNoticesInput).output(z.object({ ok: z.literal(true) })),
    watching: oc.input(AccountInteractionsInput).output(z.array(ContactWatchSchema)),
    watch: oc.input(SetContactWatchInput).output(ContactWatchSchema),
  },
  contacts: {
    list: oc.input(ListContactsInput).output(z.array(ContactSchema)),
    create: oc.input(CreateContactInput).output(ContactSchema),
    update: oc.input(UpdateContactInput).output(ContactSchema),
    decide: oc.input(DecideContactInput).output(ContactSchema),
    /** One more phone, e-mail or profile; the contact comes back with all of them. */
    addHandle: oc.input(AddContactHandleInput).output(ContactSchema),
    removeHandle: oc.input(RemoveContactHandleInput).output(ContactSchema),
    /** Removes contacts for good; what they did stays on the account. */
    delete: oc
      .input(DeleteContactsInput)
      .output(z.object({ deleted: z.number().int().nonnegative() })),
  },
  skills: {
    list: oc.input(botId).output(z.array(TaughtSkillSchema)),
    get: oc.input(z.object({ skillId: Id })).output(TaughtSkillSchema),
    start: oc
      .input(z.object({ botId: Id, goal: z.string().min(1).max(4000) }))
      .output(TaughtSkillSchema),
    appendEvent: oc
      .input(z.object({ skillId: Id, event: TeachRecordingEventSchema }))
      .output(TaughtSkillSchema),
    snapshot: oc.input(z.object({ skillId: Id })).output(TaughtSkillSchema),
    stop: oc.input(z.object({ skillId: Id })).output(TaughtSkillSchema),
    updateDraft: oc
      .input(
        z.object({
          skillId: Id,
          name: z.string().optional(),
          playbook: SkillPlaybookSchema,
        }),
      )
      .output(TaughtSkillSchema),
    save: oc
      .input(z.object({ skillId: Id, name: z.string().optional() }))
      .output(TaughtSkillSchema),
    testRun: oc
      .input(z.object({ skillId: Id, prompt: z.string().optional() }))
      .output(z.object({ runId: Id })),
    remove: oc.input(z.object({ skillId: Id })).output(z.object({ ok: z.literal(true) })),
  },
  /** Claude Agent Skills (SKILL.md recipes) shared across assistants (not taught/demo skills). */
  agentSkills: {
    list: oc.output(z.array(AgentSkillCatalogEntrySchema)),
    get: oc
      .input(
        z
          .object({ skillId: Id.optional(), name: z.string().min(1).max(80).optional() })
          .superRefine((input, ctx) => {
            if (!input.skillId && !input.name?.trim()) {
              ctx.addIssue({
                code: "custom",
                message: "Provide skillId or name",
                path: ["skillId"],
              });
            }
          }),
      )
      .output(AgentSkillSchema),
    create: oc.input(CreateAgentSkillInput).output(AgentSkillSchema),
    update: oc.input(UpdateAgentSkillInput).output(AgentSkillSchema),
    remove: oc.input(z.object({ skillId: Id })).output(z.object({ ok: z.literal(true) })),
  },
  availability: {
    set: oc
      .input(z.object({ kind: AvailabilityKindSchema, id: Id }).and(SpaceAvailabilitySchema))
      .output(SpaceAvailabilitySchema),
    /** The user's own skills, MCP servers, plugins and tool sources across their spaces. */
    items: oc.output(z.array(AccountItemSchema)),
    /** Make exactly the listed items available in a space, keeping each one's other spaces. */
    chooseForSpace: oc
      .input(
        z.object({
          spaceId: Id,
          items: z.array(z.object({ kind: AvailabilityKindSchema, id: Id })).max(500),
        }),
      )
      .output(z.object({ ok: z.literal(true) })),
  },
  marketplace: {
    catalog: oc
      .input(z.object({ query: z.string().trim().max(200).default("") }))
      .output(PluginMarketplaceCatalogSchema),
    /** Admins only. */
    submissions: oc
      .input(z.object({ status: PluginSubmissionStatusSchema.default("pending") }))
      .output(z.array(PluginSubmissionSchema)),
    /** Admins only. */
    review: oc.input(PluginSubmissionReviewSchema).output(PluginSubmissionSchema),
  },
  capabilities: {
    list: oc.output(z.array(CapabilityInstallSchema)),
    catalogSearch: oc
      .input(
        z.object({
          query: z.string().trim().max(253).default(""),
          usePublicCatalog: z.boolean().default(false),
        }),
      )
      .output(
        z.object({
          enabled: z.boolean(),
          results: z.array(IntegrationCatalogResultSchema),
        }),
      ),
    install: oc
      .input(
        z.object({
          kind: z.enum(["skill", "plugin", "mcp", "api", "graphql"]),
          name: z.string().min(1).max(120),
          source: z.string().min(1).max(2048),
          config: z.record(z.string(), z.unknown()).default({}),
          credential: z.string().max(16_384).optional(),
          /** Required for plugins: confirms the exact previewed package content. */
          pluginDigest: z
            .string()
            .regex(/^sha256:[a-f0-9]{64}$/)
            .optional(),
          /** Plugins only: which parts to add; all supported parts when omitted. */
          pluginParts: z.array(PluginPartSchema).min(1).max(2).optional(),
        }),
      )
      .output(CapabilityInstallSchema),
    /** Add or remove parts of an installed plugin at its pinned version; no parts removes it. */
    pluginParts: oc
      .input(z.object({ id: Id, parts: z.array(PluginPartSchema).max(2) }))
      .output(z.object({ install: CapabilityInstallSchema.nullable() })),
    /** Fetch and parse a plugin repo without installing: shows the skills,
     * MCP endpoints, variables, and skipped parts before confirmation. */
    pluginPreview: oc
      .input(z.object({ source: z.string().min(1).max(2048) }))
      .output(PluginPreviewSchema),
    remove: oc.input(z.object({ id: Id })).output(z.object({ ok: z.literal(true) })),
  },
  mcp: {
    servers: {
      list: oc.output(z.array(McpServerSchema)),
      create: oc.input(McpServerConfigInput).output(McpServerSchema),
      update: oc
        .input(
          z.union([
            z.object({ id: Id, config: McpServerConfigInput }),
            z.object({ id: Id, secret: z.string().min(1).max(16384) }),
          ]),
        )
        .output(McpServerSchema),
      remove: oc.input(z.object({ id: Id })).output(z.object({ ok: z.literal(true) })),
      /** Launch the server once (installing a stdio package if needed), list its tools, close it. */
      test: oc.input(z.object({ id: Id })).output(McpServerSchema),
    },
    assignments: {
      list: oc.input(botId).output(z.array(BotMcpServerSchema)),
      all: oc.output(z.array(BotMcpServerSchema)),
      approve: oc
        .input(z.object({ botId: Id, serverId: Id, threadId: Id.optional() }))
        .output(BotMcpServerSchema),
      dismiss: oc
        .input(z.object({ botId: Id, serverId: Id, threadId: Id.optional() }))
        .output(z.object({ ok: z.literal(true) })),
      replace: oc
        .input(
          z.object({
            botId: Id,
            assignments: z.array(
              z.object({
                serverId: Id,
                allowAllTools: z.boolean().default(true),
                allowedTools: z.array(z.string().min(1).max(200)).max(500).default([]),
              }),
            ),
          }),
        )
        .output(z.array(BotMcpServerSchema)),
    },
    oauth: {
      begin: oc.input(z.object({ serverId: Id, redirectUri: z.string().url().optional() })).output(
        z.discriminatedUnion("status", [
          z.object({
            status: z.literal("authorization_required"),
            sessionId: Id,
            authorizationUrl: z.string().url(),
          }),
          z.object({
            status: z.enum(["already_connected", "authorization_not_requested"]),
          }),
        ]),
      ),
      complete: oc
        .input(z.object({ sessionId: Id, code: z.string().min(1), state: z.string().min(1) }))
        .output(z.object({ ok: z.literal(true) })),
      disconnect: oc.input(z.object({ serverId: Id })).output(z.object({ ok: z.literal(true) })),
    },
  },
  onboarding: {
    /** Record the optional signup survey; an empty submission marks it skipped. */
    signupSurvey: oc.input(SignupSurveySchema).output(z.object({ ok: z.literal(true) })),
    /**
     * Makes sure the person has their Orbe and starts the guided onboarding that fits who they are in the workspace.
     * Asking again changes nothing once it was offered.
     */
    begin: oc
      .input(z.object({ locale: z.enum(["pt-BR", "en"]).optional() }))
      .output(OnboardingStateSchema),
    /** Where the person is in the guided onboarding. */
    state: oc.output(OnboardingStateSchema),
    /** Seed the first-run greeting into the bot's thread (focus card is separate). */
    start: oc.input(z.object({ botId: Id })).output(z.object({ ok: z.literal(true) })),
    /** Seed a team member's first conversation: a greeting by name and the basic apps to connect. */
    startMember: oc
      .input(z.object({ botId: Id, locale: z.enum(["pt-BR", "en"]).optional() }))
      .output(z.object({ ok: z.literal(true) })),
    /** Post the focus choice card when the thread is still idle. */
    promptFocus: oc.input(z.object({ botId: Id })).output(z.object({ ok: z.literal(true) })),
    /** Answer the focus choice; posts the app cards. Does not rename the bot. */
    choose: oc
      .input(z.object({ botId: Id, optionId: z.string() }))
      .output(z.object({ ok: z.literal(true) })),
    /** Dismiss the unanswered focus card without choosing an option. */
    dismissFocus: oc.input(z.object({ botId: Id })).output(z.object({ ok: z.literal(true) })),
    /** Flip an app_connect card to connected after authorization completes. */
    appConnected: oc
      .input(
        z.object({
          botId: Id,
          threadId: Id.optional(),
          /** The card's own message, so it is found however far back it is. */
          messageId: Id.optional(),
          provider: z.string(),
          connectorId: z.string().default("composio"),
        }),
      )
      .output(z.object({ ok: z.literal(true) })),
  },
  integrationSetup: {
    get: oc.output(IntegrationSetupStateSchema),
    save: oc.input(IntegrationProviderConfigSchema).output(z.object({ ok: z.literal(true) })),
  },
  connections: {
    catalog: oc
      .input(z.object({ query: z.string().optional(), connectorId: z.string().optional() }))
      .output(z.array(ConnectionCatalogItemSchema)),
    list: oc.output(z.array(ConnectionSchema)),
    begin: oc
      .input(
        z.object({
          connectorId: z.string().default("composio"),
          provider: z.string(),
          displayName: z.string(),
        }),
      )
      .output(z.object({ connectionId: Id, authorizationUrl: z.string().nullable() })),
    complete: oc
      .input(z.object({ connectionId: Id, code: z.string().optional() }))
      .output(ConnectionSchema),
    rename: oc
      .input(
        z.object({
          connectionId: Id,
          displayName: z.string().trim().min(1).max(CONNECTION_LABEL_MAX_LENGTH),
        }),
      )
      .output(ConnectionSchema),
    revoke: oc.input(z.object({ connectionId: Id })).output(z.object({ ok: z.literal(true) })),
    /** Tools the connected provider exposes. Read-only; no per-tool allowlist yet. */
    tools: oc.input(z.object({ connectorId: z.string(), provider: z.string() })).output(
      z.array(
        z.object({
          name: z.string(),
          description: z.string(),
        }),
      ),
    ),
  },
  /** External messaging surface: link state, group channels, agent connections. */
  messaging: {
    installations: {
      list: oc.output(MessagingInstallationsStatusSchema),
      /** Without a bot, the workspace answers as the first bot in the user's default space. */
      start: oc.input(z.object({ botId: Id.optional() })).output(z.object({ url: z.string() })),
      complete: oc
        .input(z.object({ state: z.string().max(64), code: z.string().max(4096) }))
        .output(z.object({ ok: z.literal(true) })),
      remove: oc.input(z.object({ id: Id })).output(z.object({ ok: z.literal(true) })),
    },
    status: oc.output(MessagingStatusSchema),
    /** The deployment's Telegram bot: its token is saved by an admin, checked with Telegram, never read back. */
    telegramSetup: {
      get: oc.output(z.object({ canConfigure: z.boolean(), configured: z.boolean() })),
      save: oc
        .input(z.object({ token: z.string().trim().min(1).max(200) }))
        .output(z.object({ ok: z.literal(true) })),
      remove: oc.output(z.object({ ok: z.literal(true) })),
    },
    /**
     * The workspace's own Telegram bot: the Dono (or an admin) pastes its token in a secret field; it is checked with
     * Telegram, kept in the vault, and never read back.
     */
    workspaceTelegram: {
      get: oc.output(
        z.object({
          canConfigure: z.boolean(),
          configured: z.boolean(),
          provider: z.string(),
          username: z.string().optional(),
        }),
      ),
      save: oc
        .input(z.object({ token: z.string().trim().min(1).max(200) }))
        .output(z.object({ ok: z.literal(true) })),
      remove: oc.output(z.object({ ok: z.literal(true) })),
    },
    /**
     * The deployment's WhatsApp line through the Matrix bridge: a number an admin connects with the bridge's QR code,
     * which people message to talk to their bot. The connection itself goes through senderAccounts with purpose
     * bot_line.
     */
    whatsappLine: {
      get: oc.output(z.object({ canConfigure: z.boolean(), connected: z.boolean() })),
      remove: oc.output(z.object({ ok: z.literal(true) })),
    },
    link: {
      /** Issue a short-lived code the user sends to the line from a chat app. */
      start: oc
        .input(z.object({ botId: Id }))
        .output(z.object({ code: z.string(), expiresAt: z.string() })),
    },
    identities: {
      setBot: oc
        .input(z.object({ identityId: Id, botId: Id }))
        .output(MessagingLinkedIdentitySchema),
      unlink: oc.input(z.object({ identityId: Id })).output(z.object({ ok: z.literal(true) })),
    },
    channels: {
      list: oc.output(z.array(MessagingChannelMembershipSchema)),
      // Addressed by membership, not channel: one user can have two linked
      // chat apps in the same group, and each answers for its own agent.
      respond: oc
        .input(z.object({ membershipId: Id, accept: z.boolean() }))
        .output(MessagingChannelMembershipSchema),
      leave: oc.input(z.object({ membershipId: Id })).output(z.object({ ok: z.literal(true) })),
    },
    connections: {
      list: oc.output(z.array(MessagingAgentConnectionSchema)),
      respond: oc
        .input(z.object({ connectionId: Id, accept: z.boolean() }))
        .output(MessagingAgentConnectionSchema),
      revoke: oc.input(z.object({ connectionId: Id })).output(z.object({ ok: z.literal(true) })),
    },
  },
  approvalRules: {
    list: oc.input(settingsScopeInput.optional()).output(z.array(ActionApprovalRuleSchema)),
    preview: oc
      .input(
        settingsScopeInput.extend({
          id: Id,
          effect: z.enum(["always_allow", "deny", "remove"]),
          sample: z.object({
            tools: z
              .array(
                z.object({
                  name: z.string().trim().min(1).max(200),
                  connectorKind: z.string().trim().min(1).max(200).optional(),
                  readOnly: z.boolean().optional(),
                }),
              )
              .min(1)
              .max(20),
            wrapper: z
              .object({
                name: z.string().trim().min(1).max(200),
                connectorKind: z.string().trim().min(1).max(200).optional(),
              })
              .optional(),
            site: z.string().trim().min(1).max(253).optional(),
          }),
        }),
      )
      .output(ApprovalRulePreviewSchema),
    set: oc
      .input(
        settingsScopeInput.extend({
          effect: z.enum(["always_allow", "deny"]),
          matchKind: z.enum(["tool", "connector", "site"]),
          matchValue: z.string().min(1),
        }),
      )
      .output(ActionApprovalRuleSchema),
    remove: oc
      .input(settingsScopeInput.extend({ id: Id }))
      .output(z.object({ ok: z.literal(true) })),
  },
  /**
   * Sites the signed-in user opens from chat links without the external-link prompt, in every
   * space. The server computes each site from a link; bot fetches never read this list.
   */
  trustedLinkSites: {
    list: oc.output(z.array(z.string())),
    trust: oc
      .input(z.object({ url: z.string().min(1).max(8192) }))
      .output(z.object({ site: z.string() })),
    remove: oc
      .input(z.object({ site: z.string().min(1).max(253) }))
      .output(z.object({ ok: z.literal(true) })),
  },
  autoReview: {
    get: oc.input(settingsScopeInput.optional()).output(ActionAutoReviewSettingsSchema),
    set: oc
      .input(
        settingsScopeInput.extend({
          mode: ApprovalModeSchema.optional(),
          enabled: z.boolean().optional(),
          skipApprovals: z.boolean().optional(),
        }),
      )
      .output(ActionAutoReviewSettingsSchema),
  },
  /** Which account settings the bound Space overrides for the member. */
  spaceSettings: {
    overrides: oc.output(z.array(SpaceSettingSchema)),
    /** Customizing copies the account's settings into the Space; ending it drops the copy. */
    setOverride: oc
      .input(z.object({ setting: SpaceSettingSchema, enabled: z.boolean() }))
      .output(z.array(SpaceSettingSchema)),
  },
  artifacts: {
    list: oc.input(botId).output(z.array(ArtifactSchema)),
    listSpace: oc
      .input(
        z.object({
          botId: Id.optional(),
          cursor: z.string().optional(),
          limit: z.number().int().min(1).max(60).optional(),
        }),
      )
      .output(
        z.object({
          items: z.array(ArtifactSchema.extend({ versionCount: z.number().int() })),
          nextCursor: z.string().nullable(),
        }),
      ),
    listVersions: oc.input(z.object({ familyId: Id })).output(z.array(ArtifactVersionSchema)),
    create: oc
      .input(
        threadTarget.and(
          z.object({
            name: z.string().min(1).max(ARTIFACT_NAME_MAX_LENGTH),
            description: z.string().max(ARTIFACT_DESCRIPTION_MAX_LENGTH).optional(),
            mimeType: z.string().min(1),
            contentBase64: z.string().min(1),
            /** Unique per upload; a retry with the same nonce returns the artifact it created. */
            clientNonce: z.string().min(1).max(200).optional(),
          }),
        ),
      )
      .output(ArtifactSchema),
    get: oc.input(threadTarget.and(z.object({ artifactId: Id }))).output(ArtifactWithContentSchema),
    getById: oc.input(z.object({ artifactId: Id })).output(ArtifactWithContentSchema),
    previewTable: oc
      .input(z.object({ artifactId: Id, sheet: z.string().max(120).optional() }))
      .output(SpreadsheetPreviewSchema),
    remove: oc.input(z.object({ artifactId: Id })).output(z.object({ ok: z.literal(true) })),
  },
  usage: {
    list: oc.output(z.array(UsageRecordSchema)),
    summary: oc.output(UsageSummarySchema),
    platformCredits: oc.output(PlatformCreditsSummarySchema),
    creditLedger: oc
      .input(
        z.object({
          cursor: z.string().optional(),
          limit: z.number().int().min(1).max(100).optional(),
        }),
      )
      .output(CreditLedgerPageSchema),
    computerSummary: oc.output(ComputerCostSummarySchema),
  },
  export: {
    bot: oc.input(botId).output(ExportManifestSchema),
    /**
     * A one-time token for `GET /api/account/export?token=`, which streams the account zip (or
     * encrypted backup when a password is supplied in the RPC body). Needs a recent identity
     * confirmation on this session (IDENTITY_CONFIRMATION_REQUIRED).
     */
    accountToken: oc
      .input(
        z
          .object({
            password: z.string().min(12).max(1024).optional(),
          })
          .optional(),
      )
      .output(
        z.object({
          token: z.string(),
          encrypted: z.boolean().optional(),
        }),
      ),
  },
  notifications: {
    registerPush: oc
      // No whitespace: the token store keeps the registering session on the next line.
      .input(z.object({ token: z.string().min(8).max(512).regex(/^\S+$/) }))
      .output(z.object({ ok: z.literal(true) })),
    unregisterPush: oc.output(z.object({ ok: z.literal(true) })),
    /** Levels and mute for the person in this space (OpenBot NotificationMatrix). */
    settings: oc.output(NotificationSettingsSchema),
    setLevel: oc.input(SetNotificationLevelInput).output(NotificationSettingsSchema),
    setBotLevel: oc.input(SetBotNotificationLevelInput).output(NotificationSettingsSchema),
    mute: oc.input(MuteNotificationsInput).output(NotificationSettingsSchema),
    unmute: oc.output(NotificationSettingsSchema),
  },
  search: {
    query: oc.input(z.object({ q: z.string().max(200) })).output(SearchQueryOutputSchema),
  },
  links: {
    /**
     * The site icon for a link's origin as a small data URL, resolved and cached by the server.
     * `retry` means the server was too busy to look; the origin may still have an icon.
     */
    favicon: oc
      // The longest origin: a scheme, a 253-character host name and a port.
      .input(z.object({ origin: z.string().max("https://".length + 253 + ":65535".length) }))
      .output(z.object({ icon: z.string().nullable(), retry: z.boolean().optional() })),
  },
  runs: {
    list: oc.input(z.object({ filter: z.enum(["active", "recent"]) })).output(RunsListOutputSchema),
  },
  /** The signed-in user's wallet; absent when the deployment offers none. */
  paymentWallet: {
    status: oc.output(PaymentWalletStatusSchema),
    /** Starts a sign-in the user finishes with the provider; `status` then reports it. */
    connect: oc.output(PaymentWalletStatusSchema),
    disconnect: oc.output(PaymentWalletStatusSchema),
  },
  /** Other assistants (Claude, ChatGPT, Grok) the person lets read this space. */
  assistants: {
    info: oc.output(AssistantsInfoSchema),
    list: oc.output(z.array(AssistantAccessSchema)),
    revoke: oc.input(z.object({ clientId: Id })).output(z.object({ ok: z.literal(true) })),
    /** The assistant named in an authorization request, for the consent screen. */
    client: oc.input(z.object({ clientId: Id })).output(AssistantClientSchema),
    /** Remembers the space the person is about to give the assistant, until the consent that follows. */
    chooseSpace: oc.input(z.object({ spaceId: Id })).output(z.object({ ok: z.literal(true) })),
  },
  voice: {
    catalog: oc.output(z.array(VoiceCatalogEntrySchema)),
    status: oc.input(settingsScopeInput.optional()).output(VoiceStatusSchema),
    credentials: oc.input(settingsScopeInput.optional()).output(z.array(VoiceCredentialSchema)),
    connect: oc
      .input(
        z
          .object({
            provider: z.string(),
            /** Optional for a self-hosted server and for providers without keys. */
            apiKey: z.string().max(4096).default(""),
            voiceId: z.string().max(120).optional(),
            speechModel: z.string().max(64).optional(),
            /** Self-hosted (OpenAI-compatible) server address and model ids. */
            baseUrl: z.string().max(2048).optional(),
            ttsModel: z.string().max(200).optional(),
            sttModel: z.string().max(200).optional(),
            /** Where the connection becomes the default voice. */
            scope: SettingsScopeSchema.optional(),
          })
          .superRefine((input, ctx) => {
            // Hosted keys are checked by the server, which knows which providers are keyless.
            if (input.provider === OPENAI_COMPATIBLE_PROVIDER_ID && !input.baseUrl?.trim()) {
              ctx.addIssue({ code: "custom", path: ["baseUrl"], message: "Enter a server URL." });
            }
          }),
      )
      .output(VoiceCredentialSchema),
    disconnect: oc
      .input(z.object({ provider: z.string().min(1) }))
      .output(z.object({ ok: z.literal(true) })),
    setVoice: oc
      .input(
        settingsScopeInput.extend({
          voiceId: z.string().min(1).max(120),
          provider: z.string().optional(),
        }),
      )
      .output(VoiceStatusSchema),
    setSpeechModel: oc
      .input(
        settingsScopeInput.extend({
          provider: z.string().min(1),
          speechModel: z.string().max(64),
        }),
      )
      .output(VoiceCredentialSchema),
    voices: oc
      .input(settingsScopeInput.extend({ provider: z.string().optional() }))
      .output(z.array(VoiceInfoSchema)),
    prepare: oc
      .input(
        z.object({
          text: z.string().max(20000),
          voiceId: z.string().max(120).optional(),
          botId: Id.optional(),
          scope: SettingsScopeSchema.optional(),
        }),
      )
      .output(z.object({ ready: z.boolean(), utterances: z.array(z.string()) })),
  },
  externalConversations: {
    updatePolicy: oc
      .input(UpdateExternalConversationPolicyInput)
      .output(ExternalConversationPolicySchema),
  },
  agentSecrets: {
    list: oc.output(z.array(AgentSecretSchema)),
    put: oc.input(AgentSecretInputSchema).output(AgentSecretSchema),
    remove: oc.input(z.object({ id: Id })).output(z.object({ ok: z.literal(true) })),
  },
  vault: {
    list: oc.input(settingsScopeInput.optional()).output(z.array(BotSecretMetadata)),
    put: oc.input(VaultPutInput).output(BotSecretMetadata),
    /** Needs a recent identity confirmation on this session (IDENTITY_CONFIRMATION_REQUIRED). */
    reveal: oc.input(VaultRevealInput).output(VaultRevealed),
    remove: oc
      .input(settingsScopeInput.extend({ name: StoredBotSecretName }))
      .output(z.object({ ok: z.literal(true) })),
  },
  /** The vault this Space uses, for apps that predate it. The bot only checks access. */
  botSecrets: {
    list: oc.input(z.object({ botId: Id })).output(z.array(BotSecretMetadata)),
    put: oc.input(BotSecretPutInput).output(BotSecretMetadata),
    remove: oc
      .input(z.object({ botId: Id, name: StoredBotSecretName }))
      .output(z.object({ ok: z.literal(true) })),
  },
  today: {
    summary: oc.input(z.object({ botId: Id.optional() })).output(TodaySummarySchema),
  },
  marketing: {
    status: oc.output(MarketingStatusOutputSchema),
    channels: {
      list: oc.output(z.array(MarketingChannelSchema)),
      connect: oc.input(ConnectMarketingChannelInput).output(MarketingChannelSchema),
      disconnect: oc.input(z.object({ id: Id })).output(MarketingChannelSchema),
    },
    posts: {
      list: oc.input(ListContentPostsInput.optional()).output(z.array(ContentPostSchema)),
      get: oc.input(z.object({ id: Id })).output(ContentPostSchema),
      create: oc.input(CreateContentPostInput).output(ContentPostSchema),
      update: oc.input(UpdateContentPostInput).output(ContentPostSchema),
      approve: oc.input(z.object({ id: Id })).output(ContentPostSchema),
      reject: oc
        .input(z.object({ id: Id, reason: z.string().trim().max(500).optional() }))
        .output(ContentPostSchema),
      schedule: oc.input(ScheduleContentPostInput).output(ContentPostSchema),
      markPublished: oc.input(MarkPostPublishedInput).output(ContentPostSchema),
      duplicate: oc.input(DuplicateContentPostInput).output(ContentPostSchema),
      verify: oc.input(z.object({ id: Id })).output(ContentPostSchema),
      remove: oc.input(z.object({ id: Id })).output(z.object({ deleted: z.boolean() })),
    },
    ads: {
      accounts: {
        list: oc.output(z.array(AdAccountSchema)),
        select: oc.input(SelectAdAccountInput).output(AdAccountSchema),
      },
      overview: oc.input(ListAdOverviewInput.optional()).output(AdOverviewOutputSchema),
      sync: oc.input(SyncAdsInput.optional()).output(SyncAdsOutputSchema),
    },
    engagement: {
      summary: oc.output(InstagramEngagementSummarySchema),
      unmatched: {
        list: oc.output(z.array(InstagramUnmatchedHandleSchema)),
      },
      forget: oc
        .input(z.object({ handle: z.string().trim().min(1).max(100) }))
        .output(z.object({ deleted: z.boolean() })),
      run: oc
        .input(RunInstagramEngagementInput.optional())
        .output(RunInstagramEngagementOutputSchema),
    },
  },
  publishedPages: {
    list: oc
      .input(z.object({ botId: Id.optional() }).optional())
      .output(z.array(PublishedPageSummarySchema)),
    unpublish: oc.input(z.object({ id: Id })).output(PublishedPageSummarySchema),
  },
  publishedForms: {
    list: oc.input(z.object({}).optional()).output(z.array(PublishedFormSchema)),
    create: oc.input(CreatePublishedFormInput).output(PublishedFormSchema),
    update: oc.input(UpdatePublishedFormInput).output(PublishedFormSchema),
    submissions: oc.input(z.object({ formId: Id })).output(z.array(PublishedFormSubmissionSchema)),
  },
  announcements: {
    list: oc
      .input(z.object({ includeDismissed: z.boolean().optional() }).optional())
      .output(z.array(AnnouncementSchema)),
    dismiss: oc
      .input(z.object({ id: AnnouncementIdSchema }))
      .output(z.object({ ok: z.literal(true) })),
    restore: oc
      .input(z.object({ id: AnnouncementIdSchema }))
      .output(z.object({ ok: z.literal(true) })),
    admin: {
      list: oc.output(z.array(AnnouncementSchema)),
      upsert: oc.input(AnnouncementUpsertInputSchema).output(AnnouncementSchema),
      remove: oc
        .input(z.object({ id: AnnouncementIdSchema }))
        .output(z.object({ ok: z.literal(true) })),
    },
  },
  teamMap: {
    list: oc.output(TeamMapListOutputSchema),
    broadcast: oc.input(TeamMapBroadcastInput).output(TeamMapBroadcastOutputSchema),
  },
  screens: {
    frames: oc.input(ScreensFramesInput.optional()).output(ScreensFramesOutputSchema),
  },
  funnelTriggers: {
    config: oc.output(FunnelSpaceConfigSchema),
    updateConfig: oc.input(UpdateFunnelSpaceConfigInput).output(FunnelSpaceConfigSchema),
    killAutopilot: oc.output(FunnelSpaceConfigSchema),
    runs: oc.input(ListFunnelTriggerRunsInput.optional()).output(z.array(FunnelTriggerRunSchema)),
    accountSuggestions: oc
      .input(z.object({ accountId: Id }))
      .output(z.array(AccountPendingSuggestionSchema)),
    rewritePrompt: oc.input(RewriteFunnelPromptInput).output(RewriteFunnelPromptOutput),
  },
  bookings: {
    calendars: {
      list: oc.output(z.array(BookingCalendarSchema)),
      create: oc.input(CreateBookingCalendarInput).output(BookingCalendarSchema),
      update: oc.input(UpdateBookingCalendarInput).output(BookingCalendarSchema),
      delete: oc.input(DeleteBookingCalendarInput).output(z.object({ deleted: z.boolean() })),
    },
    list: oc.input(ListBookingsInput.optional()).output(z.array(MeetingBookingSchema)),
    create: oc.input(CreateInternalBookingInput).output(MeetingBookingSchema),
    updateStatus: oc.input(UpdateBookingStatusInput).output(MeetingBookingSchema),
    calendarEvents: oc
      .input(ListExternalCalendarEventsInput)
      .output(ListExternalCalendarEventsOutput),
  },
  automations: {
    list: oc.output(z.array(AutomationWorkflowSchema)),
    get: oc.input(z.object({ id: Id })).output(AutomationWorkflowSchema),
    create: oc.input(CreateAutomationWorkflowInput).output(AutomationWorkflowSchema),
    update: oc.input(UpdateAutomationWorkflowInput).output(AutomationWorkflowSchema),
    delete: oc.input(z.object({ id: Id })).output(z.object({ deleted: z.boolean() })),
    duplicate: oc
      .input(z.object({ id: Id, name: z.string().trim().min(1).max(120).optional() }))
      .output(AutomationWorkflowSchema),
    rotateWebhookSecret: oc
      .input(z.object({ id: Id }))
      .output(z.object({ id: Id, webhookSecret: z.string() })),
    run: oc.input(TriggerAutomationRunInput).output(AutomationRunSchema),
    cancelRun: oc.input(z.object({ runId: Id })).output(z.object({ cancelled: z.boolean() })),
    listRuns: oc.input(ListAutomationRunsInput.optional()).output(z.array(AutomationRunSchema)),
    getRun: oc.input(z.object({ runId: Id })).output(AutomationRunSchema),
    subscribeRun: oc.input(z.object({ runId: Id })).output(eventIterator(AutomationRunEventSchema)),
    /** W2e: decision on an approval step of a run executed by the workflow engine cloned from OpenBot. */
    decideRun: oc
      .input(z.object({ runId: Id, approved: z.boolean() }))
      .output(AutomationRunSchema),
  },
  customSignals: {
    list: oc.output(z.array(CustomSignalDefinitionSchema)),
    create: oc.input(CreateCustomSignalInput).output(CustomSignalDefinitionSchema),
    update: oc.input(UpdateCustomSignalInput).output(CustomSignalDefinitionSchema),
    delete: oc.input(z.object({ id: Id })).output(z.object({ deleted: z.boolean() })),
  },
};

export type AppContract = typeof appContract;

type ProcedurePaths<Router, Prefix extends string = ""> = {
  [Key in keyof Router & string]: Router[Key] extends AnyContractProcedure
    ? `${Prefix}${Key}`
    : ProcedurePaths<Router[Key], `${Prefix}${Key}/`>;
}[keyof Router & string];

type AtPath<Tree, Path extends string> = Path extends `${infer Head}/${infer Rest}`
  ? Head extends keyof Tree
    ? AtPath<Tree[Head], Rest>
    : never
  : Path extends keyof Tree
    ? Tree[Path]
    : never;

/** A procedure's URL path under `/rpc/`, such as `bots/list`. */
export type RpcPath = ProcedurePaths<AppContract>;
type RpcInputs = { [Path in RpcPath]: AtPath<InferContractRouterInputs<AppContract>, Path> };
type RpcOutputs = { [Path in RpcPath]: AtPath<InferContractRouterOutputs<AppContract>, Path> };
export type RpcInput<Path extends RpcPath> = RpcInputs[Path];
export type RpcOutput<Path extends RpcPath> = RpcOutputs[Path];
