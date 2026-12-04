import type {
  AgentHomeStore,
  AgentRuntime,
  ArtifactStore,
  JobPublisher,
  MemoryStore,
  NotificationProvider,
  PaymentWalletProvider,
  ProductAnalytics,
  SandboxProvider,
  SecretStore,
  TransactionalEmailProvider,
} from "@althius/adapter-kit";
import type {
  ApifySettings,
  CloudAgentConnection,
  CodexLiveCatalog,
  CompanyRegistryProvider,
  ComposioProvider,
  ConnectorRegistry,
  EnrichmentSettings,
  FaviconResolver,
  IntegrationProviderSettings,
  MatrixClient,
  McpConnector,
  McpOAuthBroker,
  MemoryProviderResolver,
  MessagingInstallations,
  OperatorKey,
  PiOAuthLogins,
  PluginRepoFetcher,
  PostalCodeProvider,
  ProfilePhotoProvider,
  ProviderCatalogCache,
  PushTokenStore,
  RemoteConnectorDependencies,
  SequenceSender,
  TicketChangeNotifier,
  verifyModelServesAgents,
  WorkflowRunHandlers,
  WorkspaceDirectKeys,
  WorkspaceDrivaSettings,
  WorkspaceKipflowSettings,
  WorkspaceSpeedioSettings,
  WorkspaceTelegramSettings,
  WorkspaceTregSettings,
} from "@althius/adapters";
import type { Auth } from "@althius/auth";
import type { NavLink, SequenceChannel } from "@althius/contracts";
import type { AccountEvents, BoardEvents, PrismaClient, ThreadEvents } from "@althius/db";
import type { AccountBackupKeyStore } from "./account-backup-crypto.js";
import type { BillingService } from "./billing.js";
import { accountRoutes } from "./routes/account.js";
import { accountNoteRoutes } from "./routes/account-notes.js";
import { announcementsRoutes } from "./routes/announcements.js";
import { approvalsRoutes } from "./routes/approvals.js";
import { assistantsRoutes } from "./routes/assistants.js";
import { automationsRoutes } from "./routes/automations.js";
import { availabilityRoutes } from "./routes/availability.js";
import { boardsRoutes } from "./routes/boards.js";
import { bookingsRoutes } from "./routes/bookings.js";
import { botsRoutes } from "./routes/bots.js";
import { computerRoutes } from "./routes/computer.js";
import { connectionsRoutes } from "./routes/connections.js";
import { connectorStoreRoutes } from "./routes/connector-store.js";
import { contentRoutes } from "./routes/content.js";
import { createRouterContext } from "./routes/context.js";
import { crmRoutes } from "./routes/crm.js";
import { descobertaRoutes } from "./routes/descoberta.js";
import { discoveryRoutes } from "./routes/discovery.js";
import { funnelTriggersRoutes } from "./routes/funnel-triggers.js";
import { icpRoutes, signalDefinitionHandlers } from "./routes/icp.js";
import { marketingRoutes } from "./routes/marketing.js";
import { mcpRoutes } from "./routes/mcp.js";
import { memoryRoutes } from "./routes/memory.js";
import { messagingRoutes } from "./routes/messaging.js";
import { modelsRoutes } from "./routes/models.js";
import { paymentWalletRoutes } from "./routes/payment-wallet.js";
import { publishedFormsRoutes } from "./routes/published-forms.js";
import { publishedPagesRoutes } from "./routes/published-pages.js";
import { routinesRoutes } from "./routes/routines.js";
import { senderAccountsRoutes } from "./routes/sender-accounts.js";
import { signalsSetupRoutes } from "./routes/signals-setup.js";
import { spacesRoutes } from "./routes/spaces.js";
import { targetAccountsRoutes } from "./routes/target-accounts.js";
import { targetSequencesRoutes } from "./routes/target-sequences.js";
import { teamMapRoutes } from "./routes/team-map.js";
import { threadsRoutes } from "./routes/threads.js";
import { todayRoutes } from "./routes/today.js";
import type { SignupAllowlist } from "./signup-allowlist.js";
import type { VoiceDeps } from "./voice.js";
import type { WhatsAppFallback } from "./whatsapp-fallback.js";

export { nextConnectionLabel } from "./model-credentials.js";
export { botIntroPrompt, enqueueBotIntroRun } from "./routes/bots.js";
export { HEARTBEAT_MS, SESSION_RECHECK_MS } from "./routes/shared.js";
export { callMarkerClientNonce } from "./routes/threads.js";

export interface RouterDeps {
  pushTokens: PushTokenStore;
  backupKeys?: AccountBackupKeyStore;
  analytics?: ProductAnalytics;
  cloudAgent?: CloudAgentConnection | null;
  /** The deployment's wallet provider; absent hides purchases. */
  paymentWallet?: PaymentWalletProvider | null;
  prisma: PrismaClient;
  events: ThreadEvents;
  boardEvents: BoardEvents;
  accountEvents: AccountEvents;
  /** Looks companies up by CNPJ; defaults to BrasilAPI. */
  companyRegistry?: CompanyRegistryProvider;
  /** Looks a CEP up; defaults to BrasilAPI with ViaCEP behind it. */
  postalCodes?: PostalCodeProvider;
  /** Finds a contact's picture from their LinkedIn profile, when the operator has an enrichment service. */
  profilePhotos?: ProfilePhotoProvider;
  /** Whether a person has an account connected for a channel, so the agenda can say a step has none. */
  senderAvailability?: (
    spaceId: string,
    userId: string,
    channel: SequenceChannel,
  ) => Promise<boolean>;
  /** Who may create an account, as an admin keeps it in the app. */
  signupAllowlist?: Pick<SignupAllowlist, "entries" | "add" | "remove">;
  /** The operator's enrichment key, saved by an admin from the app. */
  enrichment?: Pick<EnrichmentSettings, "configured" | "save" | "remove">;
  /** Deletes one account with everything that leaves with it: what the operator uses to delete a workspace. */
  deleteAccount?: (userId: string) => Promise<void>;
  /** The operator's key for the second data service, saved the same way. */
  secondEnrichment?: Pick<ApifySettings, "configured" | "save" | "remove" | "resolve">;
  /** Workspace-scoped Treg.to API key connector (G28). */
  workspaceTreg?: Pick<WorkspaceTregSettings, "configured" | "save" | "remove">;
  /** Workspace-scoped Brazilian BYOK committee connectors (G28 item 3). */
  workspaceKipflow?: Pick<WorkspaceKipflowSettings, "configured" | "save" | "remove">;
  workspaceSpeedio?: Pick<WorkspaceSpeedioSettings, "configured" | "save" | "remove">;
  workspaceDriva?: Pick<WorkspaceDrivaSettings, "configured" | "save" | "remove">;
  /** Direct Lusha / Tomba connections with the workspace's own keys. */
  workspaceDirect?: Pick<WorkspaceDirectKeys, "configured" | "save" | "remove">;
  /** Each workspace's own Telegram bot, saved by its Dono; saving or removing it reloads the platforms. */
  workspaceTelegram?: Pick<
    WorkspaceTelegramSettings,
    "configured" | "save" | "remove" | "username" | "spaceIdForProvider"
  >;
  /** Builds the messaging platforms again, in this process and the others, after their set-up changed. */
  reloadMessaging?: () => Promise<void>;
  /** The deployment's Telegram bot, saved by an admin in the app; saving or removing it reloads the platforms. */
  telegram?: {
    settings: Pick<OperatorKey, "configured" | "save" | "remove">;
    reload: () => Promise<void>;
  };
  /** The Matrix server and bridges, when this deployment has them: WhatsApp and LinkedIn connect through it. */
  matrix?: { client: MatrixClient; channels: readonly SequenceChannel[] };
  /** W3a-2: the Baileys WhatsApp fallback, used when the Matrix bridge is missing or fails. */
  whatsappFallback?: WhatsAppFallback;
  ticketChanges: TicketChangeNotifier;
  auth: Auth;
  jobs: JobPublisher;
  sandbox: SandboxProvider;
  memory: MemoryStore;
  memoryProviders: MemoryProviderResolver;
  home: AgentHomeStore;
  secrets: SecretStore;
  oauthLogins: PiOAuthLogins;
  /** Live Codex catalog seam; defaults to the shared per-process cache. */
  codexCatalog?: CodexLiveCatalog;
  providerCatalog?: ProviderCatalogCache;
  /** HTTP transport for model connection checks and catalog probes. */
  modelConnectionFetch?: typeof fetch;
  /** One real request proving a newly keyed model can serve agents; absent skips it. */
  modelConnectionCheck?: typeof verifyModelServesAgents;
  /** Site icons for links; defaults to the per-process cache that fetches them. */
  favicons?: FaviconResolver;
  /** Detached refresh for an expired bearer, so the live catalog never refreshes inline. */
  refreshExpiredModelCredential?: (
    scope: { userId: string; spaceId: string },
    secretId: string,
    provider: string,
  ) => void;
  integrationSettings?: IntegrationProviderSettings;
  composio?: ComposioProvider;
  mcpOAuth?: McpOAuthBroker;
  /** Probes MCP server health; without it servers are never probed from here. */
  mcp?: Pick<McpConnector, "probe">;
  connectors: ConnectorRegistry;
  remoteConnectors?: RemoteConnectorDependencies;
  pluginRepoFetcher?: PluginRepoFetcher;
  artifacts: ArtifactStore;
  dataDir: string;
  messagingInstallations?: MessagingInstallations;
  messaging?: {
    enabled: boolean;
    providers: string[];
    addresses: Record<string, string>;
    openSignup: boolean;
  };
  /** Present only when the deployment bills; self-hosted installs leave it unset. */
  billing?: BillingService;
  email?: TransactionalEmailProvider;
  onEmailError?: (error: unknown) => void;
  outboundSender?: SequenceSender;
  notifications?: NotificationProvider;
  speechSummary?: VoiceDeps["speechSummary"];
  /** Optional runtime override for natural-language funnel trigger prompt rewrites (tests). */
  funnelPromptRuntime?: AgentRuntime;
  /** Optional step execution handlers for visual automation workflows. */
  automationHandlers?: WorkflowRunHandlers;
  env: {
    /** The address other assistants connect to; absent when the deployment keeps that off. */
    assistantServerUrl?: string;
    ticketBoardEnabled?: boolean;
    assistantTodayViewEnabled?: boolean;
    assistantPrewarmComputer?: boolean;
    computerPrewarmV2Enabled?: boolean;
    computerPrewarmMaxConcurrent?: number;
    computerCostMeteringEnabled?: boolean;
    accountBackupEncryptionEnabled?: boolean;
    publishedAppsEnabled?: boolean;
    publishedAppsOrigin?: string;
    announcementsEnabled?: boolean;
    teamMapEnabled?: boolean;
    teamMapBroadcastEnabled?: boolean;
    automationsPageEnabled?: boolean;
    agentImportLocalAppsEnabled?: boolean;
    screensGridEnabled?: boolean;
    marketingAdsDashboardEnabled?: boolean;
    marketingPostsEnabled?: boolean;
    marketingPostPublishingEnabled?: boolean;
    instagramEngagementEnabled?: boolean;
    instagramEngagementLikesEnabled?: boolean;
    composioApiKey?: string;
    navLinks?: NavLink[];
    adminEmails?: string[];
    /** The public plugin registries to list, by name; every one when unset. */
    pluginMarketplaces?: string[];
    phoneCallsEnabled?: boolean;
    phoneCallRingSeconds?: number;
    maxUploadSizeBytes?: number;
    maxAttachmentsPerMessage?: number;
    agentRuntime: string;
    teamChatJudgeProvider?: string;
    teamChatJudgeModel?: string;
    defaultProvider: string;
    defaultModel: string;
    deploymentModelConfigured?: boolean;
    deploymentModelHostCredentials?: boolean;
    apiUrl?: string;
    webOrigin: string;
    privacyPolicyUrl?: string;
    screenProxySecret: string;
    sandboxProvider: string;
    gitSha?: string;
    integrationsCatalogUrl?: string;
    mcpAllowPrivateEndpoint?: boolean;
    desktopHostChoiceEnabled?: boolean;
    mcpStdioEnabled?: boolean;
    mcpStdioAllowedCommands?: string[];
    /** The sender address of transactional e-mail, shown to the operator. */
    emailFrom?: string;
    /** The deployment's own voice server, when it runs one. */
    voiceServerUrl?: string;
  };
}

export function createRouter(deps: RouterDeps) {
  const ctx = createRouterContext(deps);
  const { os } = ctx;
  const targetAccounts = targetAccountsRoutes(ctx);

  return os.router({
    ...accountRoutes(ctx),
    ...spacesRoutes(ctx),
    ...modelsRoutes(ctx),
    ...botsRoutes(ctx),
    ...threadsRoutes(ctx),
    ...computerRoutes(ctx),
    ...icpRoutes(ctx),
    ...memoryRoutes(ctx),
    ...routinesRoutes(ctx),
    ...automationsRoutes(ctx),
    ...funnelTriggersRoutes(ctx),
    ...bookingsRoutes(ctx),
    ...boardsRoutes(ctx),
    ...targetAccounts,
    signals: {
      ...targetAccounts.signals,
      definitions: signalDefinitionHandlers(ctx),
    },
    ...discoveryRoutes(ctx),
    ...descobertaRoutes(ctx),
    ...crmRoutes(ctx),
    ...accountNoteRoutes(ctx),
    ...approvalsRoutes(ctx),
    ...targetSequencesRoutes(ctx),
    ...senderAccountsRoutes(ctx),
    ...connectorStoreRoutes(ctx),
    ...signalsSetupRoutes(ctx),
    ...mcpRoutes(ctx),
    ...availabilityRoutes(ctx),
    ...connectionsRoutes(ctx),
    ...messagingRoutes(ctx),
    ...contentRoutes(ctx),
    ...paymentWalletRoutes(ctx),
    ...assistantsRoutes(ctx),
    ...todayRoutes(ctx),
    ...marketingRoutes(ctx),
    ...publishedPagesRoutes(ctx),
    ...publishedFormsRoutes(ctx),
    ...announcementsRoutes(ctx),
    ...teamMapRoutes(ctx),
  });
}
