import type {
  AgentContextStrategy,
  AgentHomeStore,
  AgentRuntime,
  ArtifactStore,
  AutoReviewProvider,
  BrowserProvider,
  ConnectorProvider,
  DataEngine,
  JobPublisher,
  ManagedConnectorProvider,
  MediaGenerationProvider,
  MemoryStore,
  NotificationProvider,
  PaymentWalletProvider,
  SandboxProvider,
  SecretStore,
  WebProvider,
} from "@althius/adapter-kit";
import type { PrismaClient, RunLease, ThreadEvents } from "@althius/db";
import type { CloudAgentConnection } from "./cloud-agent-factory.js";
import type { DiscoveryDependencies } from "./discovery-factory.js";
import type { EnrichmentProvider } from "./enrichment.js";
import type { MemoryProviderResolver } from "./memory-provider-factory.js";
import type { CodexLiveCatalog } from "./pi-codex-catalog.js";
import type { RemoteTransportDependencies } from "./remote-mcp.js";
import type { SequenceSender } from "./sequence-dispatch.js";
import type { TicketChangeNotifier } from "./ticket-changes.js";
import type { SignalCollectorProvider } from "./treg-signal-collector.js";
import type { UserDeviceGateway } from "./user-device-protocol.js";
import type { WorkflowStarter } from "./workflow-tools.js";

export interface ExecutorDeps {
  maxUploadSizeBytes?: number;
  contextStrategy?: AgentContextStrategy;
  prisma: PrismaClient;
  events: ThreadEvents;
  runtime: AgentRuntime;
  sandbox: SandboxProvider;
  memory: MemoryStore;
  memoryProviders: MemoryProviderResolver;
  home: AgentHomeStore;
  artifacts?: ArtifactStore;
  connector?: ConnectorProvider;
  connectors?: {
    managed(id: string): ManagedConnectorProvider | undefined;
    managedProviders?(): ManagedConnectorProvider[];
  };
  secrets: string[];
  secretStore: SecretStore;
  billingEnabled?: boolean;
  deploymentModelKey?: string;
  /** The deployment default model can run; see resolveDeploymentModel. */
  deploymentModelConfigured?: boolean;
  dataDir?: string;
  notifications?: NotificationProvider;
  jobs: JobPublisher;
  /** Publishes board-change signals and wakes ticket owners; absent disables both. */
  onTicketChange?: TicketChangeNotifier;
  /** Tells the open screens that a space's accounts changed; absent disables the live update. */
  onAccountChange?: (spaceId: string) => Promise<void>;
  /** Sends one message from a person's connected account, for the bot's one-off sends. */
  outbound?: SequenceSender;
  ticketBoardEnabled?: boolean;
  assistantExtendedToolsEnabled?: boolean;
  dataToolsEnabled?: boolean;
  dataEngine?: DataEngine;
  publishedAppsEnabled?: boolean;
  publishedAppsUrl?: { apiUrl: string; publishedAppsOrigin?: string };
  marketingPostsEnabled?: boolean;
  /** Starts a workflow by hand for the bot; absent (workflows off) leaves the workflow tools out. */
  workflows?: WorkflowStarter;
  marketingAdsDashboardEnabled?: boolean;
  instagramEngagementEnabled?: boolean;
  instagramEngagementLikesEnabled?: boolean;
  /** Tools left out for every bot. Defaults to the catalog's removed ones; a deployment that needs one passes its own. */
  removedBuiltinTools?: ReadonlySet<string>;
  phoneCallsEnabled?: boolean;
  phoneCallCooldownMinutes?: number;
  phoneCallRingSeconds?: number;
  /** Messaging surface; absent means zero identity queries and no chat prompts. */
  messaging?: { hasIdentity(botId: string): Promise<boolean> };
  listConnectedPluginSlugs?: (userId: string) => Promise<string[]>;
  syncLivePluginConnections?: (
    userId: string,
  ) => Promise<{ slugs: string[]; activeAccounts?: Array<{ id: string; externalId?: string }> }>;
  /** Build a short-lived signed public URL for a run's artifact when external URLs are needed. */
  artifactMediaUrl?: (artifactId: string, options?: { format?: "jpeg" }) => string | undefined;
  /** Builtin web_search / web_fetch. Defaults to keyless HTTP when omitted. */
  web?: WebProvider;
  /** Builtin enrich: the product's own lookups of people and companies. */
  enrichment?: EnrichmentProvider;
  /** Builtin signal_collect: the default collector of the signals catalog. */
  signals?: SignalCollectorProvider;
  /** Discovery search provider, cascade and credits for company prospecting. */
  discovery?: DiscoveryDependencies;
  /**
   * Whether a number has WhatsApp, asked through a hidden-customer WhatsApp of the workspace before a test is drafted.
   * Null when none is connected to ask through; absent leaves drafts unchecked until a person approves them.
   */
  probeWhatsApp?: (spaceId: string, phone: string) => Promise<boolean | null>;
  mediaGeneration?: MediaGenerationProvider;
  /** Page browser (DOM refs) on the bot computer. Defaults to the sandbox live browser when supported. */
  browser?: BrowserProvider;
  secretHttp?: RemoteTransportDependencies;
  /** Allow RFC1918 / Docker-network MCP URLs when the operator enabled the escape. */
  mcpAllowPrivateEndpoint?: boolean;
  /** Remote cloud coding agents. Null/omit means tools stay uninjected. */
  cloudAgent?: CloudAgentConnection | null;
  /** The deployment's payment wallet. Null/omit means purchase tools stay uninjected. */
  paymentWallet?: PaymentWalletProvider | null;
  /** Optional Auto Review verifier. When omitted, the factory selects from env (llm | jev | scripted). */
  autoReview?: AutoReviewProvider;
  /**
   * Live Codex model catalog; when present, a statically excluded Codex model
   * can still run for the OAuth account whose backend lists it.
   */
  codexCatalog?: CodexLiveCatalog;
  /** The run starter's connected desktop; absent never offers user_computer_shell. */
  userDevices?: UserDeviceGateway;
  /** Aborted when createApp stop() begins so in-flight continueRun boot waits exit promptly. */
  shutdownSignal?: AbortSignal;
  /** Set by withRunLease for one attempt; that run's history writes carry its lease. */
  runLease?: RunLease & { runId: string };
}
