import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import type {
  AgentContextStrategy,
  AgentRuntime,
  BillingProvider,
  ConnectorProvider,
  JobPublisher,
  ManagedConnectorProvider,
  MessagingInboundEvent,
  MessagingSurface,
  NotificationProvider,
  RealtimeFanout,
  SandboxProvider,
  TransactionalEmailProvider,
} from "@althius/adapter-kit";
import {
  callAnalyzeJob,
  SandboxDamagedError,
  SandboxRateLimitError,
  SandboxUnavailableError,
  SandboxUnresponsiveError,
  VoiceAccountError,
} from "@althius/adapter-kit";
import type {
  ComposioProvider,
  ConnectorRegistry,
  MatrixLineSurface,
  PluginRepoFetcher,
  RemoteConnectorDependencies,
  UserDeviceGateway,
} from "@althius/adapters";
import {
  ApifyPeopleSource,
  ApifySettings,
  applyMessagingOutboundStatus,
  ChainedEnrichment,
  CodexCatalogCache,
  ComposioConnector,
  contentKeyProviderFromEnv,
  createAgentHomeStore,
  createArtifactStore,
  createAutomationHandlers,
  createBackgroundJobHandlers,
  createCloudAgentConnection,
  createConnectorStack,
  createDiscoveryDependencies,
  createIdleComputerSweeper,
  createJobReconciler,
  createLiveComposioSync,
  createMatrixClient,
  createMatrixPortals,
  createMessagingContextLoader,
  createMessagingTeamChatHistory,
  createMessagingTeamChatSender,
  createModelCreditReconciler,
  createOutboundSender,
  createPaymentWalletProvider,
  createProductAnalytics,
  createRunExecutor,
  createRunSandbox,
  createRunSecretWriter,
  createSearxngFirecrawlSignalCollector,
  createSecretStore,
  createTicketChangeNotifier,
  createWebProvider,
  deploymentMessaging,
  deploymentModelUsageLookup,
  dispatchTriggerWorkflows,
  dnsEmailCheck,
  EmailEmulator,
  EnrichmentProfilePhoto,
  EnrichmentSettings,
  ExpoPushProvider,
  executeWorkflowRun,
  GraphileJobPublisher,
  InMemoryJobQueue,
  InMemoryRealtimeFanout,
  InstalledConnectorProvider,
  IntegrationProviderSettings,
  installedMessaging,
  isComposioEnabled,
  isPipedreamEnabled,
  isVitestRuntime,
  logContextDecision,
  MAILBOX_PROVIDERS,
  MATRIX_LINE_USER,
  McpConnector,
  McpOAuthBroker,
  MESSAGING_CONFIG_TOPIC,
  matrixChannels,
  matrixConfigFromEnv,
  messagingPlatformsFromEnv,
  PiAgentRuntime,
  PiOAuthLogins,
  PipedreamConnector,
  PostgresRealtimeFanout,
  PrismaPushTokenStore,
  pipedreamConfigFromEnv,
  piSessionsRoot,
  platformProviderBudget,
  prismaMatrixPortalDb,
  RoutedEnrichment,
  RunJobPublisher,
  RunStarter,
  reconcileCloudAgents,
  reconcileComputerUpdates,
  reconcilePurchases,
  reloadOnConfigChange,
  removePiUserSessions,
  resolveDeploymentModel,
  routeSignalCollectors,
  ScriptedAgentRuntime,
  type SenderRoutes,
  SpaceMemoryProviderResolver,
  StripeBillingProvider,
  sandboxProviderOptionsFromEnv,
  senderAvailability,
  stripeBillingConfigFromEnv,
  TregSignalCollector,
  telegramFromVault,
  telegramSettings,
  toTeamChatInbound,
  UserDeviceHub,
  UserDevices,
  userDeviceForwardSecret,
  userDeviceInternalAddress,
  verifyModelServesAgents,
  WorkspaceDirectKeys,
  WorkspaceDrivaSettings,
  WorkspaceKipflowSettings,
  WorkspaceSpeedioSettings,
  WorkspaceTelegramSettings,
  WorkspaceTregSettings,
  whatsappLineSurfaces,
  withSecretPersistence,
  withWorkspaceTelegramBots,
} from "@althius/adapters";
import { createAuth, isBlockedAuthPath, loopbackTwinOrigins } from "@althius/auth";
import type { Actor, AuthCapabilities } from "@althius/contracts";
import {
  AGENDA_FEATURE_ENABLED,
  ASSISTANT_MCP_PATH,
  isLocalhostOrLoopbackIp,
  isViewerRole,
  PLUGIN_SUBMISSIONS_PATH,
  SERVER_BUILD_HEADER,
  setBrlPerUsd,
  viewerMayCallRpc,
} from "@althius/contracts";
import { encryptionKeyWarning, signupPolicyFromEnv } from "@althius/core";
import { signArtifactDownloadUrl } from "@althius/core/node/artifact-url";
import type { Pool, PrismaClient } from "@althius/db";
import {
  createAccountEvents,
  createAutomationRun,
  createBoardEvents,
  createDb,
  createPool,
  createSecurityEventPruner,
  createThreadEvents,
  describeRowSecurity,
  enqueueCallAnalysis,
  getAutomationWorkflowForWebhook,
  IsolationError,
  installSecurityEventStore,
  markMatrixAccountAttention,
  matrixLoginFor,
  ProviderTransactionBusyError,
  parsePositiveInteger,
  providerCostSettings,
  provisionMessagingIdentity,
  pushSessionExpiresAt,
  recordMatrixReply,
  rememberMatrixChat,
  rememberMatrixPerson,
  requireMembership,
  rowSecurityWarning,
  runAsSystem,
  securityEventRetentionDays,
  verifyAutomationWebhookSecret,
  verifyContentKeys,
} from "@althius/db";
import type { Logger } from "@althius/logging";
import {
  createServiceLogger,
  enrichLogContext,
  getLogger,
  installLogger,
  SERVICE_NAMES,
} from "@althius/logging";
import { requestLogging } from "@althius/logging/hono";
import { MarkdownMemoryStore } from "@althius/memory";
import { ORPCError, onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { AccountBackupKeyStore } from "./account-backup-crypto.js";
import { deleteAccountContent, removeAccountRecords } from "./account-deletion.js";
import { mountAccountExportRoute } from "./account-export.js";
import { mountAccountImportRoute } from "./account-import.js";
import { mountAppAssociation, nativePasskeys } from "./app-association.js";
import { mountArtifactDownloadRoute, storeInboundAttachment } from "./artifacts.js";
import { mountAssistantAccess } from "./assistant-access.js";
import { createBillingService } from "./billing.js";
import { mountBillingRoutes } from "./billing-webhook.js";
import { mountPublicBookingRoutes } from "./booking-public.js";
import { mountInteractionAudioRoute } from "./bridged-audio.js";
import { clientBuildMiddleware, readDeployedWebBuild } from "./client-build.js";
import {
  clientIpMiddleware,
  createClientIpResolver,
  defaultTrustedProxies,
  requestClientIp,
  withClientIp,
} from "./client-ip.js";
import { cspReportRoutes } from "./csp-report.js";
import { mountDiagramScript } from "./diagram-script.js";
import { configuredEmailProvider } from "./email.js";
import type { AppEnv } from "./env.js";
import { loadEnv } from "./env.js";
import { healthRoutes } from "./health.js";
import { readBoundedBody } from "./http-body.js";
import { mountLocalComputerHost } from "./local-settings.js";
import { marketingEmailRoutes, sendWelcomeEmail } from "./marketing-email.js";
import { mountMarketingMediaRoute } from "./marketing-media.js";
import { mountMatrixAppservice } from "./matrix-appservice.js";
import { moveMcpArgsIntoSecrets } from "./mcp-args-migration.js";
import {
  createMessagingInboundHandler,
  teamChatSenderCanWakeMessageRoutines,
  wakeMessageRoutines,
} from "./messaging-inbound.js";
import { createMessagingReceipts } from "./messaging-receipts.js";
import { mountMessagingWebhookRoutes } from "./messaging-webhook.js";
import { monitoringRoutes } from "./monitoring.js";
import { pluginSubmissionRoutes } from "./plugin-submissions.js";
import { mountPublicFormRoutes } from "./published-forms.js";
import { mountPublishedPagesRoute } from "./published-pages.js";
import { sendReferralEmails, startReferralEmails } from "./referral-email.js";
import { deliverReplyNotices } from "./reply-pushes.js";
import { mountApiRequestBodyLimits } from "./request-body-limit.js";
import { createRouter } from "./router.js";
import { mountScreenTarget } from "./screen-proxy.js";
import { createAuthResponseAudit } from "./security-audit.js";
import { SignupAllowlist } from "./signup-allowlist.js";
import { createSpeechSummarizer } from "./speech-summary.js";
import { isDeferredReservationLost, TeamChatBridge } from "./team-chat-bridge.js";
import { ModelTeamChatEngagementJudge } from "./team-chat-judge.js";
import {
  PendingTeamChatInbound,
  prefersTeamChatSurface,
  settleWithTimeout,
  TEAM_CHAT_STARTUP_SHUTDOWN_MS,
  TeamChatStartupRetries,
} from "./team-chat-startup.js";
import { mountUserDeviceRoutes } from "./user-devices.js";
import { mountVoiceHttpRoutes, voiceAccountErrorStatus } from "./voice.js";
import { mountWebhookHttpRoutes } from "./webhook.js";

/**
 * Native clients always send the app scheme, including in Expo Go, so no
 * exp:// origin is trusted: it would accept any Expo host as a redirect target.
 * The loopback entries are the Expo web dev server.
 */
export const MOBILE_AUTH_ORIGINS = [
  "althius://",
  "http://localhost:8081",
  "http://127.0.0.1:8081",
  "http://localhost:19006",
  "http://127.0.0.1:19006",
];

export interface AppHandles {
  app: Hono;
  prisma: PrismaClient;
  jobs: JobPublisher;
  sandbox: SandboxProvider;
  composio?: ComposioProvider;
  connectors: ConnectorRegistry;
  messaging?: MessagingSurface;
  email?: TransactionalEmailProvider;
  notifications: NotificationProvider;
  executor: ReturnType<typeof createRunExecutor>;
  runtime: AgentRuntime;
  awaitIdle?: () => Promise<void>;
  backgroundFailures?: () => Array<{ name: string; count: number }>;
  /** Node `upgrade` listener for desktop device sockets; absent when the feature is off. */
  handleUpgrade?: UserDeviceHub["handleUpgrade"];
  stop: () => Promise<void>;
}

// Startup and everything it schedules (pollers, team chat, the in-memory job
// queue, retries) runs across tenants. Requests start without a context and get
// one per route: tenant for signed-in procedures, system for auth and webhooks.
export function createApp(overrides: CreateAppOverrides = {}): Promise<AppHandles> {
  return runAsSystem("api startup and background work", () => buildApp(overrides));
}

type CreateAppOverrides = Partial<AppEnv> & {
  prisma?: PrismaClient;
  realtime?: RealtimeFanout;
  sandbox?: SandboxProvider;
  composio?: ComposioProvider;
  /** Test-only connector providers registered beside the configured ones. */
  connectors?: ConnectorProvider[];
  pipedream?: ManagedConnectorProvider;
  messaging?: MessagingSurface;
  email?: TransactionalEmailProvider;
  notifications?: NotificationProvider;
  billing?: BillingProvider;
  remoteConnectors?: RemoteConnectorDependencies;
  pluginRepoFetcher?: PluginRepoFetcher;
  modelConnectionFetch?: typeof fetch;
  logger?: Logger;
  runtime?: AgentRuntime;
  contextStrategy?: AgentContextStrategy;
  /** Test-only stand-in for desktops connected to this server. */
  userDevices?: UserDeviceGateway;
};

async function buildApp(overrides: CreateAppOverrides): Promise<AppHandles> {
  const {
    prisma: prismaOverride,
    realtime: realtimeOverride,
    sandbox: sandboxOverride,
    composio: composioOverride,
    connectors: connectorOverrides = [],
    pipedream: pipedreamOverride,
    messaging: messagingOverride,
    email: emailOverride,
    notifications: notificationsOverride,
    billing: billingOverride,
    remoteConnectors,
    modelConnectionFetch,
    pluginRepoFetcher,
    logger: loggerOverride,
    runtime: runtimeOverride,
    contextStrategy,
    userDevices: userDevicesOverride,
    ...envOverrides
  } = overrides;
  const env = { ...loadEnv(process.env), ...envOverrides };
  const logger = loggerOverride ?? createServiceLogger({ service: SERVICE_NAMES.api });
  installLogger(logger);
  const created = prismaOverride
    ? { prisma: prismaOverride, pool: undefined }
    : createDb(env.databaseUrl, {
        poolMax: parsePositiveInteger(process.env.DB_POOL_MAX, 4),
        applicationName: "althius-api",
        keyProvider: contentKeyProviderFromEnv(),
        encryptContent: env.contentEncryption,
      });
  let { prisma } = created;
  // Built before anything listens, so a bad TRUSTED_PROXIES entry stops startup.
  const clientIp = createClientIpResolver({
    // Unset trusts the proxies a stack is built with: on loopback or on the API's own networks.
    // Trusting none would make the web proxy every client, one sign-in rate-limit bucket for all.
    trustedProxies: env.trustedProxies.length > 0 ? env.trustedProxies : defaultTrustedProxies(),
    header: env.clientIpHeader,
  });
  const rowSecurity = rowSecurityWarning(await describeRowSecurity(prisma));
  if (rowSecurity) logger.warn(rowSecurity);
  const weakEncryptionKey = encryptionKeyWarning(process.env);
  if (weakEncryptionKey) logger.warn(weakEncryptionKey);
  const realtime =
    realtimeOverride ??
    (created.pool
      ? new PostgresRealtimeFanout({
          connectionString: env.realtimeDatabaseUrl,
          publisher: created.pool,
        })
      : new InMemoryRealtimeFanout());
  const secrets = createSecretStore(env.encryptionKey, process.env, realtime);
  await secrets.start();
  if (secrets.describe().capabilities.degraded)
    logger.warn("Secret storage degraded; encrypted credentials remain available");
  prisma = withSecretPersistence(prisma, secrets);
  installSecurityEventStore(prisma);
  const unreadableMasterKeys = await verifyContentKeys(prisma);
  if (unreadableMasterKeys.length)
    logger.error("Stored space keys need master keys that are not configured", undefined, {
      masterKeyIds: unreadableMasterKeys,
    });
  const analytics = createProductAnalytics();
  const events = createThreadEvents(prisma, realtime, {
    analytics,
    runSecretWriter: createRunSecretWriter(secrets),
  });
  const ticketBoardEnabled = env.ticketBoardEnabled;
  const boardEvents = createBoardEvents(realtime);
  const accountEvents = createAccountEvents(realtime);
  const environmentSignupPolicy = signupPolicyFromEnv(env);
  // Mirror the env policy for the previous release during a rolling deploy.
  await prisma.deploymentSettings.upsert({
    where: { id: "default" },
    create: {
      id: "default",
      signupsEnabled: environmentSignupPolicy.enabled,
      signupAllowlist: environmentSignupPolicy.allowlist.join(","),
      signupPolicyInitialized: true,
    },
    update: {
      signupsEnabled: environmentSignupPolicy.enabled,
      signupAllowlist: environmentSignupPolicy.allowlist.join(","),
      signupPolicyInitialized: true,
    },
  });

  const jobKind = env.wakeupDriver;
  const inMemoryJobs = jobKind === "memory" ? new InMemoryJobQueue() : undefined;
  // prismaOverride skips createDb, so there is no shared pool; keep a bounded one for jobs.
  let ownedJobPool: Pool | undefined;
  if (!inMemoryJobs && !created.pool) {
    ownedJobPool = createPool(env.databaseUrl, {
      poolMax: parsePositiveInteger(process.env.DB_POOL_MAX, 4),
      applicationName: "althius-api-jobs",
    });
  }
  const jobPool = created.pool ?? ownedJobPool;
  const shutdown = new AbortController();
  // Chat starts in the process that receives it; the worker only takes what this one can't.
  const runs = inMemoryJobs ? undefined : new RunStarter(realtime, { signal: shutdown.signal });
  const jobs =
    inMemoryJobs ??
    new RunJobPublisher(
      prisma,
      new GraphileJobPublisher(
        jobPool ??
          (() => {
            throw new Error("Graphile job publisher requires a PostgreSQL pool");
          })(),
        prisma,
      ),
      runs!,
    );
  const ticketChanges = createTicketChangeNotifier({
    boardEvents,
    jobs,
    prisma,
    ticketBoardEnabled,
  });
  const sandbox: SandboxProvider =
    sandboxOverride ??
    (await createRunSandbox(env.sandboxProvider, {
      ...sandboxProviderOptionsFromEnv(),
      supervisorUrl: env.sandboxSupervisorUrl,
      supervisorToken: env.sandboxSupervisorToken,
      e2bApiKey: env.e2bApiKey,
      novitaApiKey: env.novitaApiKey,
      sandboxTemplate: env.sandboxTemplate,
      daytonaApiKey: env.daytonaApiKey,
      daytonaApiUrl: env.daytonaApiUrl,
      daytonaTarget: env.daytonaTarget,
      boatApiKey: env.boatApiKey,
      boatApiUrl: env.boatApiUrl,
      dataDir: env.dataDir,
      prisma,
    }));
  const mcpOAuth = new McpOAuthBroker(
    prisma,
    secrets,
    remoteConnectors,
    env.mcpAllowPrivateEndpoint,
  );
  const memoryProviders = new SpaceMemoryProviderResolver(prisma, secrets);
  const oauthLogins = new PiOAuthLogins(undefined, { prisma, secrets });
  const home = createAgentHomeStore(env.dataDir, prisma);
  void home.removeStaleStaging().catch((error) => getLogger().error("home staging cleanup", error));
  const artifacts = createArtifactStore(env.dataDir, prisma);
  const memory = new MarkdownMemoryStore(prisma);
  const mcp = new McpConnector(
    prisma,
    secrets,
    {
      stdioEnabled: env.mcpStdioEnabled,
      allowedCommands: env.mcpStdioAllowedCommands,
      ...env.mcpStdio,
      network: remoteConnectors,
      events,
      allowPrivateEndpoint: env.mcpAllowPrivateEndpoint,
    },
    mcpOAuth,
  );
  const pipedreamConfig = pipedreamConfigFromEnv(env);
  const pipedream =
    pipedreamOverride ??
    (isPipedreamEnabled(pipedreamConfig) ? new PipedreamConnector(pipedreamConfig) : undefined);
  // This process registers the inbound sink, so it must hold Telegram's getUpdates connection.
  const platformsOf = (values: typeof env) =>
    messagingPlatformsFromEnv(values, { pollInboundMessages: true }).filter(
      (platform) => platform.provider !== "slack" || !env.slackClientId,
    );
  const matrixConfig = matrixConfigFromEnv(process.env);
  const matrixClient = matrixConfig ? createMatrixClient(matrixConfig) : undefined;
  // The Telegram bot can also be saved by an admin from the app, and the WhatsApp line connected through the bridge;
  // either reloads the platforms here and in the other processes, without a restart.
  const telegramKey = telegramSettings(prisma, secrets);
  const workspaceTelegram = new WorkspaceTelegramSettings(prisma, secrets);
  let whatsappLine: MatrixLineSurface | undefined;
  const deploymentSurface =
    messagingOverride ||
    isVitestRuntime() ||
    (env.messagingOpenSignup && !env.deploymentModelConfigured)
      ? undefined
      : deploymentMessaging({
          initial: platformsOf(env),
          build: async () =>
            platformsOf(
              await withWorkspaceTelegramBots(
                { ...env, ...(await telegramFromVault(telegramKey, env)) },
                workspaceTelegram,
              ),
            ),
          extra: () =>
            whatsappLineSurfaces({
              prisma,
              client: matrixClient,
              onLine: (line) => {
                whatsappLine = line;
              },
            }),
        });
  void deploymentSurface?.reload();
  const processId = randomUUID();
  const stopConfigWatch = deploymentSurface
    ? reloadOnConfigChange(realtime, deploymentSurface, processId)
    : undefined;
  const reloadMessaging = deploymentSurface
    ? async () => {
        await deploymentSurface.reload();
        await realtime.publish(MESSAGING_CONFIG_TOPIC, processId).catch(() => undefined);
      }
    : undefined;
  const legacyMessaging = messagingOverride ?? deploymentSurface;
  const { messaging, installations: messagingInstallations } = messagingOverride
    ? { messaging: messagingOverride, installations: undefined }
    : installedMessaging(prisma, secrets, env, legacyMessaging, jobs);
  const configuredEmail = emailOverride ?? configuredEmailProvider(env);
  const localEmailEmulator =
    !configuredEmail && env.emailEmulator
      ? new EmailEmulator((message) => {
          getLogger().info("email emulator captured message", {
            "email.subject": message.subject,
          });
        })
      : undefined;
  if (localEmailEmulator && !isLocalhostOrLoopbackIp(env.apiHost)) {
    throw new Error("EMAIL_EMULATOR requires API_HOST to be a loopback host");
  }
  const email: TransactionalEmailProvider | undefined = configuredEmail ?? localEmailEmulator;
  const onEmailError = (error: unknown) =>
    getLogger().error("transactional email delivery failed", error);
  const stripeBilling = stripeBillingConfigFromEnv(env);
  const billingProvider: BillingProvider | undefined =
    billingOverride ?? (stripeBilling ? new StripeBillingProvider(stripeBilling) : undefined);
  const billing = billingProvider
    ? createBillingService({
        prisma,
        provider: billingProvider,
        webOrigin: env.webOrigin,
        managedModelsAvailable: resolveDeploymentModel().configured,
      })
    : undefined;
  const modelCreditsEnabled = billing?.modelCreditsEnabled ?? false;
  await prisma.deploymentSettings.upsert({
    where: { id: "default" },
    create: {
      id: "default",
      modelCreditsEnabled,
    },
    update: { modelCreditsEnabled },
  });
  const installed = new InstalledConnectorProvider(
    prisma,
    secrets,
    remoteConnectors,
    env.mcpAllowPrivateEndpoint,
  );
  const integrationSettings = new IntegrationProviderSettings(prisma, secrets, env.encryptionKey, {
    composio:
      composioOverride ??
      (isComposioEnabled(env.composioApiKey)
        ? new ComposioConnector({ apiKey: env.composioApiKey })
        : undefined),
    pipedream,
  });
  const stack = createConnectorStack(composioOverride, [
    installed,
    ...integrationSettings
      .providers()
      .filter((provider) => !composioOverride || provider.describe().id !== "composio"),
    mcp,
    ...connectorOverrides,
  ]);
  integrationSettings.warmDirectories();
  const enrichment = new EnrichmentSettings(prisma, secrets);
  const apifySettings = new ApifySettings(prisma, secrets);
  const workspaceTreg = new WorkspaceTregSettings(prisma, secrets);
  const workspaceKipflow = new WorkspaceKipflowSettings(prisma, secrets);
  const workspaceSpeedio = new WorkspaceSpeedioSettings(prisma, secrets);
  const workspaceDriva = new WorkspaceDrivaSettings(prisma, secrets);
  const workspaceDirect = new WorkspaceDirectKeys(prisma, secrets);
  const matrix =
    matrixConfig && matrixClient
      ? { client: matrixClient, channels: matrixChannels(matrixConfig) }
      : undefined;
  // Where a message a bot sends on request goes out from: the person's own connected accounts, as sequences do.
  const senderRoutes: SenderRoutes = {
    matrix: matrixClient
      ? {
          client: matrixClient,
          logins: {
            loginFor: (spaceId, userId, channel) =>
              matrixLoginFor(prisma, spaceId, userId, channel),
          },
          chats: {
            remember: (chat) => rememberMatrixChat(prisma, chat),
            rememberPerson: (person) => rememberMatrixPerson(prisma, person),
          },
        }
      : undefined,
    mail: {
      resolve: () => integrationSettings.resolve("composio"),
      connections: {
        forUser: (spaceId, userId) =>
          prisma.connection.findFirst({
            where: {
              spaceId,
              userId,
              connectorId: "composio",
              provider: { in: [...MAILBOX_PROVIDERS] },
              status: "connected",
            },
            // The mailbox connected last is the one the person means to send from.
            orderBy: { updatedAt: "desc" },
            select: { id: true, provider: true, displayName: true, providerRef: true },
          }),
      },
    },
  };
  const runtime =
    runtimeOverride ??
    (env.agentRuntime === "scripted"
      ? new ScriptedAgentRuntime()
      : new PiAgentRuntime({
          sessionRoot: env.piSessionRecording ? piSessionsRoot(env.dataDir) : undefined,
          onContextDecision: logContextDecision(getLogger()),
        }));
  const pushTokens = new PrismaPushTokenStore(prisma, env.encryptionKey);
  const notifications =
    notificationsOverride ??
    new ExpoPushProvider(pushTokens, {
      sessionExpiresAt: (sessionId) => pushSessionExpiresAt(prisma, sessionId),
      jobs,
      accessToken: env.expoAccessToken,
    });
  // Who may sign up is the environment's list plus the one an admin keeps in the app, read on every decision.
  const signupAllowlist = new SignupAllowlist(prisma, env.signupAllowlist);
  await signupAllowlist.refresh();
  signupAllowlist.start();
  // The rate the operator keeps for dollars is read the same way, so a change reaches every instance without a restart.
  const refreshBrlPerUsd = async () => {
    try {
      setBrlPerUsd((await providerCostSettings(prisma)).brlPerUsd);
    } catch {
      // The next round tries again, and the rate in force stays.
    }
  };
  await refreshBrlPerUsd();
  setInterval(() => void refreshBrlPerUsd(), 30_000).unref();
  // What happens to an account's content before its records go: the same for a person deleting their own account and
  // for an operator deleting a workspace.
  const tearDownAccount = async (userId: string) => {
    // First, so a provider failure aborts deletion before anything is destroyed.
    await billing?.cancelForDeletedUser(userId);
    await deleteAccountContent(
      {
        prisma,
        sandbox,
        home,
        jobs,
        artifacts,
        dataDir: env.dataDir,
        messagingInstallations,
      },
      userId,
    );
    await removePiUserSessions(env.dataDir, userId);
    await pushTokens
      .remove(userId)
      .catch((error) => getLogger().error("push token removal failed", error));
  };
  const assistantServerUrl = env.assistantAccessEnabled
    ? new URL(ASSISTANT_MCP_PATH, env.authUrl).href
    : undefined;
  const auth = createAuth(prisma, {
    analytics,
    assistantAccess: assistantServerUrl ? { resourceUrl: assistantServerUrl } : undefined,
    passwordAuth: env.passwordAuth,
    breachedPasswordCheck: env.breachedPasswordCheck,
    oidc: env.oidc,
    secret: env.authSecret,
    baseURL: env.authUrl,
    webOrigin: env.webOrigin,
    signupsEnabled: env.signupsEnabled,
    signupApprovedOnly: env.signupApprovedOnly,
    adminEmails: env.adminEmails,
    get signupAllowlist() {
      return signupAllowlist.value;
    },
    email,
    logger: {
      level: "error",
      log: (_level, _message, ...args) =>
        getLogger().error(
          "auth.request.failed",
          args.find((arg) => arg instanceof Error),
        ),
    },
    onEmailError,
    afterSignIn:
      email && env.welcomeEmailEnabled
        ? (userId) =>
            sendWelcomeEmail(
              {
                prisma,
                email,
                origin: env.authUrl,
                secret: env.authSecret,
                onError: (error) => getLogger().error("welcome email delivery failed", error),
              },
              userId,
            )
        : undefined,
    extraOrigins: MOBILE_AUTH_ORIGINS,
    androidAppCertFingerprints: env.passkeyAndroidCertFingerprints,
    beforeDeleteUser: tearDownAccount,
    // The session change already happened, so a registration cleanup failure must not fail sign-out.
    afterDeleteSession: async (session) => {
      await pushTokens
        .endSession(session.userId, session.id)
        .catch((error) => getLogger().error("push token removal failed", error));
    },
    afterReplaceSession: async (previous, session) => {
      await pushTokens
        .endSession(session.userId, previous.id, session.id)
        .catch((error) => getLogger().error("push token session update failed", error));
    },
  });
  const oauthTokenUpgrade = auth
    .encryptStoredOAuthTokens()
    .catch((error) => getLogger().error("oauth token encryption upgrade failed", error));
  const mcpArgsMove = moveMcpArgsIntoSecrets(prisma, secrets, { signal: shutdown.signal })
    .then(({ moved }) => {
      if (moved) getLogger().info("mcp server arguments encrypted", { count: moved });
    })
    .catch((error) => {
      if (!shutdown.signal.aborted) getLogger().error("mcp server arguments move failed", error);
    });
  // One provider instance so emulator launches and polls share the same Map.
  const cloudAgent = createCloudAgentConnection({
    CLOUD_AGENT_PROVIDER: env.cloudAgentProvider,
    CURSOR_API_KEY: env.cursorApiKey,
    CLOUD_AGENT_SPACE_ID: env.cloudAgentSpaceId,
  });
  const paymentWallet = await createPaymentWalletProvider({
    PAYMENT_WALLET_PROVIDER: env.paymentWalletProvider,
    PAYMENT_WALLET_CLIENT_ID: env.paymentWalletClientId,
  });
  // One cache serves models.list, selection validation, and run-time model
  // resolution alike, so a list call warms the run path in this process.
  const codexCatalog = new CodexCatalogCache();
  const userDeviceSecret = userDeviceForwardSecret(env.encryptionKey);
  const userDeviceHub = env.userDevicesEnabled
    ? new UserDeviceHub({ prisma, address: userDeviceInternalAddress(env.apiHost, env.port) })
    : undefined;
  const userDevices = userDeviceHub
    ? new UserDevices({ prisma, forwardSecret: userDeviceSecret, hub: userDeviceHub })
    : undefined;
  const discovery = createDiscoveryDependencies({ prisma, secrets });
  const mediaBaseUrl =
    env.apiUrl !== "http://127.0.0.1:3100" && env.apiUrl.startsWith("https://")
      ? env.apiUrl
      : env.authUrl;
  const webProvider = createWebProvider();
  const executor = createRunExecutor({
    discovery,
    billingEnabled: modelCreditsEnabled,
    maxUploadSizeBytes: env.maxUploadSizeBytes,
    contextStrategy,
    prisma,
    runtime,
    codexCatalog,
    sandbox,
    memory,
    memoryProviders,
    home,
    artifacts,
    artifactMediaUrl: (artifactId, options) =>
      signArtifactDownloadUrl({
        baseUrl: mediaBaseUrl,
        secret: env.encryptionKey,
        artifactId,
        format: options?.format,
      }),
    connector: stack.connector,
    connectors: stack.connector,
    syncLivePluginConnections: createLiveComposioSync(integrationSettings),
    secrets: [
      env.deploymentModelKey ?? "",
      env.composioApiKey ?? "",
      env.cursorApiKey ?? "",
      process.env.TYPESAFE_API_KEY ?? "",
    ].filter(Boolean),
    secretStore: secrets,
    secretHttp: remoteConnectors,
    mcpAllowPrivateEndpoint: env.mcpAllowPrivateEndpoint,
    deploymentModelKey: env.deploymentModelKey,
    deploymentModelConfigured: env.deploymentModelConfigured,
    dataDir: env.dataDir,
    notifications,
    jobs,
    events,
    onTicketChange: ticketChanges,
    onAccountChange: (spaceId) => accountEvents.notify(spaceId),
    outbound: createOutboundSender(senderRoutes),
    ticketBoardEnabled,
    assistantExtendedToolsEnabled: env.assistantExtendedToolsEnabled,
    dataToolsEnabled: env.dataToolsEnabled,
    publishedAppsEnabled: env.publishedAppsEnabled,
    publishedAppsUrl: {
      apiUrl: env.apiUrl,
      publishedAppsOrigin: env.publishedAppsOrigin,
    },
    marketingPostsEnabled: env.marketingPostsEnabled,
    marketingAdsDashboardEnabled: env.marketingAdsDashboardEnabled,
    instagramEngagementEnabled: env.instagramEngagementEnabled,
    instagramEngagementLikesEnabled: env.instagramEngagementLikesEnabled,
    phoneCallsEnabled: env.phoneCallsEnabled,
    phoneCallRingSeconds: env.phoneCallRingSeconds,
    phoneCallCooldownMinutes: env.phoneCallCooldownMinutes,
    messaging: messaging ? createMessagingContextLoader(prisma) : undefined,
    web: webProvider,
    enrichment: new ChainedEnrichment({
      primary: new RoutedEnrichment({ credentials: () => enrichment.resolve() }),
      apify: new ApifyPeopleSource({
        token: () => apifySettings.resolve(),
        order: () =>
          prisma.discoveryActor.findMany({
            where: { signal: "comite-de-compra" },
            orderBy: [{ priority: "asc" }],
            select: { actorId: true, enabled: true },
          }),
      }),
      budget: platformProviderBudget(prisma),
      emailCheck: dnsEmailCheck(),
    }),
    signals: routeSignalCollectors({
      treg: new TregSignalCollector({ credentials: () => enrichment.resolve() }),
      searxngFirecrawl: createSearxngFirecrawlSignalCollector(process.env, {
        fallbackWeb: webProvider,
      }),
    }),
    cloudAgent,
    userDevices: userDevicesOverride ?? userDevices,
    paymentWallet,
    shutdownSignal: shutdown.signal,
  });

  const jobHandlers = createBackgroundJobHandlers({
    executor,
    prisma,
    sandbox,
    home,
    artifacts,
    jobs,
    events,
    // Every API container runs node as the same pid, and deploys run old and new side by side.
    workerId: `${hostname()}:${process.pid}`,
    runtime,
    notifications: notifications instanceof ExpoPushProvider ? notifications : undefined,
    secretStore: secrets,
    memoryProviders,
    deploymentModelKey: env.deploymentModelKey,
    deploymentModelConfigured: env.deploymentModelConfigured,
    messaging,
    cloudAgent,
    paymentWallet,
    discovery,
    matrix: matrixClient,
    voiceServerUrl: env.voiceServerUrl,
    mcpAllowPrivateEndpoint: env.mcpAllowPrivateEndpoint,
    onAccountChange: (spaceId) => accountEvents.notify(spaceId),
  });
  if (inMemoryJobs) {
    await inMemoryJobs.start(jobHandlers);
  }
  runs?.attach(jobHandlers);
  const reconciler = inMemoryJobs
    ? createJobReconciler({
        prisma,
        jobs,
        events,
        notifications,
        reconcileModelCredits: createModelCreditReconciler({
          prisma,
          lookup: deploymentModelUsageLookup(),
        }),
        reconcileCloudAgents: () => reconcileCloudAgents({ prisma, jobs, cloudAgent }),
        reconcilePurchases: () => reconcilePurchases({ prisma, jobs, paymentWallet }),
        reconcileComputerUpdates: () => reconcileComputerUpdates({ prisma, jobs }),
        reconcileSecurityEventRetention: createSecurityEventPruner(
          prisma,
          securityEventRetentionDays(),
        ),
        reconcileIdleComputers: createIdleComputerSweeper({ prisma, jobs }),
      })
    : undefined;
  reconciler?.start();
  const stopReferralEmails =
    email && env.welcomeEmailEnabled && billing?.referralsEnabled
      ? startReferralEmails(
          sendReferralEmails({
            prisma,
            email,
            appUrl: new URL("/app", env.webOrigin).href,
            origin: env.authUrl,
            secret: env.authSecret,
            onError: onEmailError,
          }),
          onEmailError,
        )
      : undefined;

  const backupKeys = new AccountBackupKeyStore();
  const outboundSender = createOutboundSender(senderRoutes);
  const automationRuntimeDeps = {
    prisma,
    runtime,
    secretStore: secrets,
    artifacts,
    matrix: matrixClient,
    outboundSender,
    notifications,
    voiceServerUrl: env.voiceServerUrl,
    mcpAllowPrivateEndpoint: env.mcpAllowPrivateEndpoint,
    onAccountChange: (spaceId: string) => accountEvents.notify(spaceId),
    workerId: `api:${hostname()}:${process.pid}`,
  };
  const automationHandlers = createAutomationHandlers(automationRuntimeDeps);
  const router = createRouter({
    automationHandlers,
    speechSummary:
      env.voiceSummaryMinChars === undefined
        ? undefined
        : {
            minChars: env.voiceSummaryMinChars,
            summarize: createSpeechSummarizer({
              prisma,
              runtime,
              resolveModel: executor.resolveModel,
            }),
          },
    analytics,
    pluginRepoFetcher,
    cloudAgent,
    paymentWallet,
    codexCatalog,
    prisma,
    pushTokens,
    backupKeys,
    events,
    ticketChanges,
    boardEvents,
    accountEvents,
    enrichment,
    secondEnrichment: apifySettings,
    workspaceTreg,
    workspaceKipflow,
    workspaceSpeedio,
    workspaceDriva,
    workspaceDirect,
    workspaceTelegram,
    deleteAccount: async (userId) => {
      await tearDownAccount(userId);
      await removeAccountRecords(prisma, userId);
    },
    signupAllowlist,
    senderAvailability: senderAvailability(senderRoutes, {
      onAccountLost: async (spaceId, userId, channel) => {
        await markMatrixAccountAttention(prisma, spaceId, userId, channel);
        await accountEvents.notify(spaceId);
      },
    }),
    profilePhotos: new EnrichmentProfilePhoto({ credentials: () => enrichment.resolve() }),
    auth,
    jobs,
    sandbox,
    memory,
    memoryProviders,
    home,
    secrets,
    oauthLogins,
    integrationSettings,
    matrix,
    mcpOAuth,
    mcp,
    composio: stack.composio,
    connectors: stack.connector,
    remoteConnectors,
    modelConnectionFetch,
    // The scripted runtime never calls a provider, so neither does its connect.
    modelConnectionCheck: env.agentRuntime === "pi" ? verifyModelServesAgents : undefined,
    artifacts,
    email,
    onEmailError,
    outboundSender,
    notifications,
    dataDir: env.dataDir,
    billing,
    messagingInstallations,
    messaging: {
      enabled: Boolean(messaging),
      // Read on each call: the platforms change when an admin saves the Telegram bot.
      get providers() {
        return messaging?.platforms().map((platform) => platform.provider) ?? [];
      },
      get addresses() {
        return Object.fromEntries(
          (messaging?.platforms() ?? []).flatMap((platform) =>
            platform.address ? [[platform.provider, platform.address]] : [],
          ),
        );
      },
      openSignup: env.messagingOpenSignup,
    },
    telegram: reloadMessaging ? { settings: telegramKey, reload: reloadMessaging } : undefined,
    reloadMessaging,
    env: {
      assistantServerUrl,
      phoneCallsEnabled: env.phoneCallsEnabled,
      phoneCallRingSeconds: env.phoneCallRingSeconds,
      ticketBoardEnabled,
      assistantTodayViewEnabled: env.assistantTodayViewEnabled,
      marketingAdsDashboardEnabled: env.marketingAdsDashboardEnabled,
      marketingPostsEnabled: env.marketingPostsEnabled,
      marketingPostPublishingEnabled: env.marketingPostPublishingEnabled,
      instagramEngagementEnabled: env.instagramEngagementEnabled,
      instagramEngagementLikesEnabled: env.instagramEngagementLikesEnabled,
      assistantPrewarmComputer: env.assistantPrewarmComputer,
      computerPrewarmV2Enabled: env.computerPrewarmV2Enabled,
      computerPrewarmMaxConcurrent: env.computerPrewarmMaxConcurrent,
      computerCostMeteringEnabled: env.computerCostMeteringEnabled,
      accountBackupEncryptionEnabled: env.accountBackupEncryptionEnabled,
      publishedAppsEnabled: env.publishedAppsEnabled,
      publishedAppsOrigin: env.publishedAppsOrigin,
      announcementsEnabled: env.announcementsEnabled,
      teamMapEnabled: env.teamMapEnabled,
      teamMapBroadcastEnabled: env.teamMapBroadcastEnabled,
      automationsPageEnabled: env.automationsPageEnabled,
      agentImportLocalAppsEnabled: env.agentImportLocalAppsEnabled,
      screensGridEnabled: env.screensGridEnabled,
      navLinks: env.navLinks,
      adminEmails: env.adminEmails,
      maxUploadSizeBytes: env.maxUploadSizeBytes,
      maxAttachmentsPerMessage: env.maxAttachmentsPerMessage,
      agentRuntime: env.agentRuntime,
      defaultProvider: env.defaultProvider,
      defaultModel: env.defaultModel,
      teamChatJudgeProvider: env.teamChatJudgeProvider,
      teamChatJudgeModel: env.teamChatJudgeModel,
      deploymentModelConfigured: env.deploymentModelConfigured,
      deploymentModelHostCredentials: env.deploymentModelHostCredentials,
      webOrigin: env.webOrigin,
      privacyPolicyUrl: env.privacyPolicyUrl,
      screenProxySecret: env.screenProxySecret,
      sandboxProvider: env.sandboxProvider,
      gitSha: env.gitSha,
      integrationsCatalogUrl: env.integrationsCatalogUrl,
      mcpAllowPrivateEndpoint: env.mcpAllowPrivateEndpoint,
      desktopHostChoiceEnabled: Boolean(env.desktopStackToken),
      mcpStdioEnabled: env.mcpStdioEnabled,
      mcpStdioAllowedCommands: env.mcpStdioAllowedCommands,
      emailFrom: env.emailFrom,
      voiceServerUrl: env.voiceServerUrl,
    },
  });
  const rpc = new RPCHandler(router, {
    clientInterceptors: [onError((error, { path, signal }) => handleRpcError(error, path, signal))],
  });
  const app = new Hono();
  app.use("*", requestLogging(logger));
  app.use("*", clientIpMiddleware(clientIp, env.clientIpHeader));
  app.use(
    "*",
    cors({
      origin: (origin, c) => {
        // Public plugin submissions and public lead-capture forms are cross-origin by design.
        if (c.req.path === PLUGIN_SUBMISSIONS_PATH) return "*";
        if (/^\/api\/(p\/[^/]+\/form|f\/[^/]+)$/.test(c.req.path)) return "*";
        if (!origin) return env.webOrigin;
        return isTrustedOrigin(origin, env) ? origin : "";
      },
      credentials: true,
      exposeHeaders: [SERVER_BUILD_HEADER],
    }),
  );
  // Session and account replies must never be stored by a client or an HTTP cache.
  for (const path of ["/api/auth/*", "/rpc/*"]) {
    app.use(path, async (c, next) => {
      await next();
      c.header("cache-control", "no-store");
    });
  }
  app.get("/api/auth/capabilities", (c) => {
    return c.json({
      sso: env.oidc
        ? { name: env.oidc.name, availability: auth.ssoAvailability() ?? "checking" }
        : null,
      passwordAuth: env.passwordAuth !== false,
      passwordReset: env.passwordAuth !== false && Boolean(email),
      resetUrl:
        env.passwordAuth !== false && email ? new URL("/reset-password", env.webOrigin).href : null,
      emailCode: auth.emailCodeSignIn,
      billing: Boolean(billing),
      passkeyRpId: auth.passkeyRpId,
      nativePasskeys: nativePasskeys(env, auth.passkeyRpId),
      crispWebsiteId: billing ? (env.crispWebsiteId ?? null) : null,
    } satisfies AuthCapabilities);
  });
  mountAppAssociation(app, env);
  if (localEmailEmulator && env.nodeEnv === "development") {
    app.get(
      "/api/dev/emails",
      () =>
        new Response(JSON.stringify(localEmailEmulator.sent), {
          headers: { "cache-control": "no-store", "content-type": "application/json" },
        }),
    );
  }
  app.route(
    "/",
    monitoringRoutes(
      env.browserMonitoring,
      fetch,
      async (request) => (await auth.api.getSession({ headers: request.headers }))?.user.id,
    ),
  );
  app.route("/", cspReportRoutes(requestClientIp));
  app.route(
    "/",
    pluginSubmissionRoutes({
      prisma,
      email,
      adminEmails: env.adminEmails,
      webOrigin: env.webOrigin,
      clientIp: requestClientIp,
      onEmailError,
    }),
  );
  app.route("/", marketingEmailRoutes(prisma, env.authSecret));
  mountApiRequestBodyLimits(app, env.maxUploadSizeBytes);
  mountScreenTarget(app, prisma, env.screenProxySecret);
  mountArtifactDownloadRoute(app, { prisma, artifacts, signingSecret: env.encryptionKey });
  mountDiagramScript(app);
  const auditAuthResponse = createAuthResponseAudit();
  // Account and session tables, signup bootstrap and account deletion span tenants;
  // webhooks authenticate a bot or provider, then resolve the tenant from it.
  for (const [path, reason] of [
    ["/api/auth/*", "authentication"],
    ["/api/v1/bots/*", "bot webhook"],
    ["/api/v1/messaging/*", "messaging webhook"],
    ["/api/v1/phone/*", "messaging webhook"],
    ["/_matrix/app/v1/*", "matrix appservice"],
    ["/transactions/*", "matrix appservice"],
  ] as const) {
    app.use(path, (_c, next) => runAsSystem(reason, next));
  }
  app.on(["GET", "POST"], "/api/auth/*", async (c) => {
    const path = new URL(c.req.url).pathname.replace("/api/auth", "");
    if (isBlockedAuthPath(path)) {
      return c.json({ error: "Not available in version 1" }, 404);
    }
    const ip = requestClientIp(c);
    const response = await auth.handler(withClientIp(emptyAuthBodyAsJson(c.req.raw), ip));
    await auditAuthResponse(path, ip, response);
    return response;
  });
  if (assistantServerUrl) {
    mountAssistantAccess(app, {
      prisma,
      authUrl: env.authUrl,
      handleAuth: (request) => auth.handler(request),
      clientIp: requestClientIp,
    });
  }
  mountLocalComputerHost(app, {
    token: env.desktopStackToken,
    sandboxProvider: env.sandboxProvider,
    prisma,
  });
  const requestSession = async (request: Request) => {
    // The bearer plugin turns a signed `Authorization: Bearer` into the session cookie.
    const session = await auth.api.getSession({ headers: request.headers });
    if (!session?.user) return null;
    const actor = await actorFromMembership(
      requireMembership(prisma, session.user.id, request.headers.get("x-althius-space-id")),
    );
    return {
      actor,
      sessionUser: {
        id: session.user.id,
        email: session.user.email,
        emailVerified: session.user.emailVerified,
      },
      sessionId: session.session.id,
    };
  };
  const sessionActor = async (request: Request) => (await requestSession(request))?.actor ?? null;
  if (userDeviceHub && userDevices) {
    mountUserDeviceRoutes(app, {
      prisma,
      hub: userDeviceHub,
      devices: userDevices,
      forwardSecret: userDeviceSecret,
      sessionUserId: async (request) =>
        (await auth.api.getSession({ headers: request.headers }))?.user.id ?? null,
      trustedOrigin: (origin) => isTrustedOrigin(origin, env),
    });
  }
  if (messagingInstallations) {
    // Slack's registered redirect; the signed-in app finishes it so only the installer can.
    app.get("/api/v1/messaging/install/slack/callback", (c) => {
      const target = new URL("/messaging/slack/callback", env.webOrigin);
      target.search = new URL(c.req.url).search;
      return c.redirect(target.toString());
    });
  }
  app.use(
    "/rpc/*",
    clientBuildMiddleware({
      webBuild: readDeployedWebBuild(),
      minimums: env.minimumClientBuilds ?? {},
    }),
  );
  app.use("/rpc/*", async (c, next) => {
    const session = await requestSession(c.req.raw);
    const actor = session?.actor ?? null;
    if (actor) {
      enrichLogContext({ "user.id": actor.userId, "space.id": actor.spaceId });
      // Leitor: reads and chats with the bot, never changes the workspace.
      const rpcPath = new URL(c.req.url).pathname
        .replace(/^\/rpc\/?/, "")
        .split("/")
        .filter(Boolean);
      if (!viewerMayCallRpc(rpcPath)) {
        // A lookup that fails is an error, not a pass: swallowing it would treat a Leitor as an Editor.
        const membership = await prisma.spaceMember.findUnique({
          where: { spaceId_userId: { spaceId: actor.spaceId, userId: actor.userId } },
          select: { role: true },
        });
        if (isViewerRole(membership?.role)) {
          return c.json(
            {
              json: {
                defined: false,
                code: "FORBIDDEN",
                status: 403,
                message: "Leitores podem ver e conversar com o bot, mas não editar.",
              },
            },
            403,
          );
        }
      }
    }
    const { matched, response } = await rpc.handle(c.req.raw, {
      prefix: "/rpc",
      context: {
        actor,
        sessionUser: session?.sessionUser ?? null,
        sessionId: session?.sessionId,
        signal: c.req.raw.signal,
        // Same user in the same space, so leaving the space also ends a stream.
        // A database failure rejects this check; only a missing membership is unauthorized.
        stillAuthorized: async () => {
          const current = await sessionActor(c.req.raw);
          return Boolean(
            actor && current?.userId === actor.userId && current.spaceId === actor.spaceId,
          );
        },
      },
    });
    if (matched) return c.newResponse(response.body, response);
    await next();
  });
  mountAccountExportRoute(app, { prisma, auth, artifacts, home, backupKeys });
  mountPublishedPagesRoute(app, {
    prisma,
    artifacts,
    enabled: env.publishedAppsEnabled,
  });
  mountPublicFormRoutes(app, {
    prisma,
    enabled: env.publishedAppsEnabled,
    accountEvents,
  });
  mountPublicBookingRoutes(app, {
    prisma,
    events,
    accountEvents,
    notifications,
    outboundSender,
    composio: () => integrationSettings.resolve("composio").catch(() => undefined),
    webOrigin: env.webOrigin,
    enabled: AGENDA_FEATURE_ENABLED,
  });
  mountInteractionAudioRoute(
    app,
    { prisma, matrix: matrixClient, artifacts, jobs, accountEvents },
    (c) => sessionActor(c.req.raw),
  );
  mountVoiceHttpRoutes(app, { prisma, secrets, env }, async (c) => {
    const actor = await sessionActor(c.req.raw);
    if (actor) enrichLogContext({ "user.id": actor.userId, "space.id": actor.spaceId });
    return actor;
  });
  mountAccountImportRoute(
    app,
    {
      prisma,
      sandbox,
      home,
      jobs,
      artifacts,
      dataDir: env.dataDir,
      messagingInstallations,
      maxArtifactBytes: env.maxUploadSizeBytes,
    },
    sessionActor,
    { backupEncryptionEnabled: env.accountBackupEncryptionEnabled },
  );
  mountMarketingMediaRoute(
    app,
    { prisma, artifacts, enabled: () => env.marketingPostsEnabled },
    sessionActor,
  );
  mountWebhookHttpRoutes(app, { prisma, secrets, events, jobs });
  app.post("/api/automations/:id/webhook", async (c) => {
    const workflowId = c.req.param("id");
    const authHeader = c.req.header("authorization") ?? "";
    const bearer = /^Bearer\s+(.+)$/i.exec(authHeader)?.[1]?.trim() ?? null;
    const candidate = bearer || c.req.header("x-althius-webhook-secret")?.trim() || null;
    const found = await runAsSystem("automation webhook lookup", () =>
      getAutomationWorkflowForWebhook(prisma, workflowId),
    );
    if (!found || !verifyAutomationWebhookSecret(candidate, found.webhookSecretHash)) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    const rawBody = await readBoundedBody(c.req.raw, 256 * 1024);
    if (rawBody === null) return c.json({ error: "Payload too large" }, 413);
    let payload: Record<string, unknown> = {};
    if (rawBody.trim()) {
      try {
        const parsed = JSON.parse(rawBody);
        payload =
          parsed && typeof parsed === "object" && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : { value: parsed };
      } catch {
        payload = { text: rawBody };
      }
    }
    const { workflow } = found;
    const webhookNode = workflow.graph.nodes.find(
      (n) => n.kind === "trigger" && n.config.triggerKind === "webhook",
    );
    const run = await runAsSystem("automation webhook run", () =>
      createAutomationRun(prisma, {
        spaceId: workflow.spaceId,
        workflowId: workflow.id,
        triggerNodeId: webhookNode?.id ?? null,
        triggerType: "webhook",
        triggerPayload: payload,
        leaseOwner: automationRuntimeDeps.workerId,
        leaseDurationMs: 5 * 60 * 1000,
      }),
    );
    void runAsSystem("automation webhook execute", () =>
      executeWorkflowRun({
        prisma,
        spaceId: workflow.spaceId,
        workflowId: workflow.id,
        runId: run.id,
        graph: workflow.graph,
        defaultBotId: workflow.defaultBotId,
        triggerNodeId: run.triggerNodeId,
        triggerType: "webhook",
        triggerPayload: payload,
        handlers: automationHandlers,
      }),
    ).catch((error) => {
      getLogger().error("automation webhook execution failed", error, {
        "space.id": workflow.spaceId,
        workflowId: workflow.id,
        runId: run.id,
      });
    });
    return c.json({ accepted: true, runId: run.id }, 202);
  });
  if (matrixConfig?.hsToken) {
    mountMatrixAppservice(app, {
      hsToken: matrixConfig.hsToken,
      ownPrefix: "@althius_",
      db: {
        recordReply: async (reply) => {
          const outcome = await recordMatrixReply(prisma, reply, new Date(), {
            onAudio: (audio) => {
              // Run transcription (local Whisper only) + client-model summary asynchronously in the worker.
              void runAsSystem("queue bridged audio call intelligence", async () => {
                const row = await prisma.targetInteraction.findUnique({
                  where: { id: audio.interactionId },
                  select: { accountId: true },
                });
                if (!row) return;
                await enqueueCallAnalysis(prisma, {
                  spaceId: audio.spaceId,
                  accountId: row.accountId,
                  interactionId: audio.interactionId,
                  audioRef: audio.url,
                  requestedByUserId: audio.userId,
                });
                await jobs.enqueue(callAnalyzeJob(audio.interactionId));
                await accountEvents.notify(audio.spaceId);
              }).catch((error) => {
                getLogger().error("bridged audio call intelligence enqueue", error);
              });
            },
            onInboundMessage: (inbound) => {
              if (inbound.channel !== "whatsapp") return;
              void runAsSystem("whatsapp automation trigger", () =>
                dispatchTriggerWorkflows(automationRuntimeDeps, {
                  spaceId: inbound.spaceId,
                  triggerKind: "whatsapp",
                  payload: {
                    interactionId: inbound.interactionId,
                    accountId: inbound.accountId,
                    contactId: inbound.contactId,
                    userId: inbound.userId,
                    roomId: inbound.roomId,
                    sender: inbound.sender,
                    phone: inbound.address,
                    address: inbound.address,
                    text: inbound.text,
                    ...(inbound.audio ? { audio: inbound.audio } : {}),
                  },
                  handlers: automationHandlers,
                }),
              ).catch((error) => {
                getLogger().error("whatsapp automation trigger failed", error, {
                  "space.id": inbound.spaceId,
                  roomId: inbound.roomId,
                });
              });
            },
          });
          // Telling the people who follow the contact must not hold the homeserver's transaction back.
          if (outcome === "recorded") {
            void deliverReplyNotices({ prisma, notifications, accountEvents }).catch((error) => {
              getLogger().error("reply notice delivery", error);
            });
          }
          return outcome;
        },
      },
      ...(matrixClient
        ? {
            // The chats a bridge opens on its own (the person wrote first, or accepted an invitation) are joined
            // and tied to their contact, so their replies reach the account too.
            portals: createMatrixPortals({
              client: matrixClient,
              db: prismaMatrixPortalDb(prisma, matrixClient),
            }),
            line: {
              userMxid: matrixClient.userMxid(MATRIX_LINE_USER),
              receive: async (reply) => {
                await whatsappLine?.receive(reply);
              },
              invited: async (roomId) => {
                await whatsappLine?.invited(roomId);
              },
            },
          }
        : {}),
    });
  }
  if (billing && billingProvider) {
    mountBillingRoutes(app, {
      billing,
      provider: billingProvider,
      webOrigin: env.webOrigin,
      authenticate: sessionActor,
    });
  }
  // Shared with stop so a shutdown during retry delays does not restart polling.
  let messagingStopped = false;
  let stopInstalledBridges: (() => Promise<void>) | undefined;
  let clearMessagingRetryDelay: (() => void) | undefined;
  let messagingInitTask: Promise<void> | undefined;
  let clearTeamChatRetryDelay: (() => void) | undefined;
  let teamChatInitTask: Promise<void> | undefined;
  let teamChatBridge: TeamChatBridge | undefined;
  /** Constructed even before start() succeeds so stop() can cancel in-flight startup. */
  let teamChatBridgeInstance: TeamChatBridge | undefined;
  const pendingTeamChatInbound = new PendingTeamChatInbound();
  const receipts = messaging ? createMessagingReceipts(messaging) : undefined;
  if (messaging) {
    const inboundDeps = {
      prisma,
      events,
      jobs,
      provision: (request, policyEnv) => provisionMessagingIdentity(prisma, request, policyEnv),
      openSignup: env.messagingOpenSignup,
      signupPolicy: {
        signupsEnabled: env.signupsEnabled,
        signupAllowlist: env.signupAllowlist,
      },
      acknowledge: receipts?.acknowledge,
      workspaceTelegramSpace: (provider: string) => workspaceTelegram.spaceIdForProvider(provider),
      storeAttachment: ({ spaceId, userId, ...input }) =>
        storeInboundAttachment(
          { prisma, artifacts, maxUploadSizeBytes: env.maxUploadSizeBytes },
          { spaceId, userId },
          input,
        ),
    } satisfies Parameters<typeof createMessagingInboundHandler>[0];
    const inbound = createMessagingInboundHandler(inboundDeps);
    const handleTeamChatInbound = async (
      bridge: TeamChatBridge,
      event: Parameters<typeof wakeMessageRoutines>[2],
    ) => {
      const mapped = toTeamChatInbound(event);
      if (!mapped) {
        await inbound(event);
        return;
      }
      const canWake = await teamChatSenderCanWakeMessageRoutines(inboundDeps, event);
      if (!canWake) {
        await bridge.receive(mapped);
        return;
      }

      // Persist a non-reconcilable row until routine routing owns or releases
      // the message, so the timer cannot start a second TeamChat run.
      const target = await bridge.receive(mapped, { queueAgent: false });
      if (!target.deferred) return;
      const leaseHeartbeat = await bridge.startDeferredReservationHeartbeat(
        target.externalMessageId,
      );
      let woken = false;
      bridge.markRoutineWakeInFlight(target.externalMessageId);
      try {
        const wakePromise = wakeMessageRoutines(inboundDeps, target, event, {
          // Must match TeamChatBridge ExternalConversation / recovery provider.
          deliveryProvider: bridge.providerId,
          externalMessageId: target.externalMessageId,
        });
        try {
          woken = await Promise.race([wakePromise, leaseHeartbeat.lost]);
        } catch (error) {
          if (isDeferredReservationLost(error)) {
            // Lease loss must not start a fallback agent beside an in-flight
            // wake: re-hold exclusive ownership while awaiting that wake, then
            // resolve from its settled result.
            let hold: { stop: () => void } | undefined;
            try {
              hold = await bridge.startDeferredReservationHeartbeat(target.externalMessageId);
            } catch {
              // Row already left deferred; wake CAS / resolve decide the winner.
            }
            try {
              try {
                woken = await wakePromise;
              } catch (wakeError) {
                const released = await bridge.resolveDeferredMessage(
                  target.externalMessageId,
                  "agent",
                  mapped.kind,
                );
                if (!released) {
                  throw new Error("Team chat deferred message ownership conflict", {
                    cause: wakeError,
                  });
                }
                await bridge.reconcileOnce();
                getLogger().error(
                  "team chat routine wake failed after deferred lease loss",
                  wakeError,
                );
                return;
              }
            } finally {
              hold?.stop();
            }
          } else {
            await bridge.resolveDeferredMessage(target.externalMessageId, "agent", mapped.kind);
            await bridge.reconcileOnce();
            throw error;
          }
        }
        const resolved = await bridge.resolveDeferredMessage(
          target.externalMessageId,
          woken ? "routine" : "agent",
          mapped.kind,
        );
        if (!resolved) {
          throw new Error("Team chat deferred message ownership conflict");
        }
        if (!woken) await bridge.reconcileOnce();
      } finally {
        bridge.clearRoutineWakeInFlight(target.externalMessageId);
        leaseHeartbeat.stop();
      }
    };
    const flushPendingTeamChatInbound = (bridge: TeamChatBridge) => {
      pendingTeamChatInbound.flush((event) => handleTeamChatInbound(bridge, event));
    };
    const makeTeamChatBridge = (
      botId: string,
      installation?: { id: string; workspaceId: string },
    ) => {
      const judge =
        env.teamChatJudgeProvider && env.teamChatJudgeModel
          ? new ModelTeamChatEngagementJudge({
              prisma,
              runtime,
              secrets,
              deploymentProvider: env.defaultProvider,
              deploymentModel: env.defaultModel,
              deploymentModelKey: env.deploymentModelKey,
              allowPrivateEndpoint: env.mcpAllowPrivateEndpoint,
              providerOverride: env.teamChatJudgeProvider,
              modelOverride: env.teamChatJudgeModel,
            })
          : new ModelTeamChatEngagementJudge({
              prisma,
              runtime,
              secrets,
              deploymentProvider: env.defaultProvider,
              deploymentModel: env.defaultModel,
              deploymentModelKey: env.deploymentModelKey,
              allowPrivateEndpoint: env.mcpAllowPrivateEndpoint,
            });
      const bridge = new TeamChatBridge({
        prisma,
        events,
        jobs,
        send: createMessagingTeamChatSender(messaging),
        fetchThreadHistory: createMessagingTeamChatHistory(messaging),
        storeAttachment: ({ spaceId, userId, ...input }) =>
          storeInboundAttachment(
            { prisma, artifacts, maxUploadSizeBytes: env.maxUploadSizeBytes },
            { spaceId, userId },
            input,
          ),
        providerId: "slack",
        botId,
        workspaceId: installation?.workspaceId,
        conversationPrefix: installation ? `slack~${installation.id}:` : undefined,
        onUnavailable: installation
          ? () => {
              installedBridges.delete(installation.id);
            }
          : undefined,
        isAvailable: installation
          ? async () => Boolean(await messagingInstallations?.isActive(installation.id))
          : undefined,
        judge,
        acknowledge: receipts?.acknowledge,
      });
      return bridge;
    };
    const installedBridges = new Map<
      string,
      { bridge: TeamChatBridge; pending: Promise<TeamChatBridge> }
    >();
    const installedRetries = new TeamChatStartupRetries((error) =>
      getLogger().error("installed team chat restore failed; retrying", error),
    );
    const retryInstalledBridge = (installation: {
      id: string;
      botId: string;
      workspaceId: string;
    }) => {
      installedRetries.schedule(installation.id, () =>
        runAsSystem("retry installed team chat", async () => {
          if (messagingStopped) return;
          const active = await messagingInstallations?.isActive(installation.id);
          if (!active || messagingStopped) return;
          await installedBridge(installation);
        }),
      );
    };
    const installedBridge = (installation: { id: string; botId: string; workspaceId: string }) => {
      const existing = installedBridges.get(installation.id);
      if (existing) return existing.pending;
      const bridge = makeTeamChatBridge(installation.botId, installation);
      const pending = bridge
        .start()
        .then(() => {
          installedRetries.succeeded(installation.id);
          return bridge;
        })
        .catch(async (error) => {
          installedBridges.delete(installation.id);
          await bridge.stop();
          retryInstalledBridge(installation);
          throw error;
        });
      installedBridges.set(installation.id, { bridge, pending });
      return pending;
    };
    if (messagingInstallations) {
      await Promise.all(
        (await messagingInstallations.targets()).map((installation) =>
          runAsSystem("resume installed team chat", () => installedBridge(installation)).catch(
            (error) => {
              getLogger().error("installed team chat could not resume", error);
            },
          ),
        ),
      );
    }
    stopInstalledBridges = async () => {
      installedRetries.stop();
      // Stop first so an in-flight start() is cancelled, then bound the wait
      // as the static bridge does.
      await Promise.all(
        [...installedBridges.values()].map(({ bridge, pending }) =>
          settleWithTimeout(
            bridge
              .stop()
              .catch(() => undefined)
              .then(() => pending.catch(() => undefined)),
            TEAM_CHAT_STARTUP_SHUTDOWN_MS,
          ),
        ),
      );
    };
    if (env.teamChatBotId) {
      const bridge = makeTeamChatBridge(env.teamChatBotId);
      teamChatBridgeInstance = bridge;
      try {
        await bridge.start();
        teamChatBridge = bridge;
      } catch (error) {
        getLogger().error("team chat bridge failed to start; retrying", error);
        teamChatInitTask = (async () => {
          let delayMs = 2_000;
          while (!messagingStopped) {
            await new Promise<void>((resolve) => {
              const timer = setTimeout(resolve, delayMs);
              clearTeamChatRetryDelay = () => {
                clearTimeout(timer);
                clearTeamChatRetryDelay = undefined;
                resolve();
              };
            });
            clearTeamChatRetryDelay = undefined;
            if (messagingStopped) return;
            try {
              await bridge.start();
              if (messagingStopped) {
                await bridge.stop();
                return;
              }
              teamChatBridge = bridge;
              flushPendingTeamChatInbound(bridge);
              return;
            } catch (retryError) {
              if (
                retryError instanceof Error &&
                retryError.message === "Team chat bridge start cancelled"
              ) {
                return;
              }
              getLogger().error("team chat bridge failed to start; retrying", retryError);
              delayMs = Math.min(delayMs * 5, 30_000);
            }
          }
        })();
      }
    }
    const handleInbound = async (event: MessagingInboundEvent) => {
      if (event.type !== "message") {
        await applyMessagingOutboundStatus(prisma, event);
        return;
      }
      if (event.installationBotId && !event.isDirect) {
        if (!event.installationId || !event.workspaceId) return;
        const installation = {
          id: event.installationId,
          botId: event.installationBotId,
          workspaceId: event.workspaceId,
        };
        await handleTeamChatInbound(await installedBridge(installation), event);
        return;
      }
      if (!event.installationBotId && prefersTeamChatSurface(event, env.teamChatBotId)) {
        const bridge = teamChatBridge;
        if (bridge) {
          await handleTeamChatInbound(bridge, event);
          return;
        }
        // Bridge is still starting (or retrying). Do not fall through to the
        // personal-line inbound path — that bypasses externalMessage ownership
        // and can wake routines for unlinked TeamChat senders.
        if (teamChatInitTask) {
          const pending = pendingTeamChatInbound.enqueue(event);
          if (!pending) {
            throw new Error("Team chat inbound buffer is full");
          }
          await pending;
          return;
        }
        throw new Error("Team chat bridge is unavailable");
      }
      await inbound(event);
    };
    messaging.onInbound((event) => runAsSystem("messaging inbound", () => handleInbound(event)));
    mountMessagingWebhookRoutes(app, { messaging });
    // Start polling adapters now rather than on the first webhook or send; a second poller
    // elsewhere would fight this one for Telegram's single getUpdates slot. Bounded retries
    // cover transient startup failures, otherwise polling-only bots stay dark.
    messagingInitTask = (async () => {
      const delayMs = [0, 2_000, 10_000];
      for (let attempt = 0; attempt < delayMs.length; attempt += 1) {
        if (messagingStopped) return;
        if (delayMs[attempt]! > 0) {
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, delayMs[attempt]);
            clearMessagingRetryDelay = () => {
              clearTimeout(timer);
              clearMessagingRetryDelay = undefined;
              resolve();
            };
          });
          clearMessagingRetryDelay = undefined;
        }
        if (messagingStopped) return;
        try {
          await messaging.initialize?.();
          return;
        } catch (error) {
          getLogger().error(
            attempt === delayMs.length - 1
              ? "messaging surface initialize failed"
              : "messaging surface initialize failed; retrying",
            error,
          );
        }
      }
    })();
  }

  app.route(
    "/",
    healthRoutes(
      () => ({
        runtime: env.agentRuntime,
        sandbox: env.sandboxProvider,
        composio: Boolean(stack.composio),
        pipedream: Boolean(pipedream),
        messaging: Boolean(messaging),
        email: email?.describe().id ?? null,
        billing: billingProvider?.describe().id ?? null,
        jobs: jobKind,
        realtime: realtime.describe().id,
        secrets: secrets.describe(),
        degraded: secrets.describe().capabilities.degraded ?? false,
        revision: env.gitSha ?? null,
      }),
      // The statement timeout ends a stuck probe on the server too, freeing its connection.
      () =>
        prisma.$transaction([
          prisma.$executeRaw`SET LOCAL statement_timeout = 1500`,
          prisma.$queryRaw`SELECT 1`,
        ]),
    ),
  );

  return {
    app,
    prisma,
    jobs,
    sandbox,
    composio: stack.composio,
    connectors: stack.connector,
    messaging,
    email,
    notifications,
    executor,
    runtime,
    awaitIdle: inMemoryJobs ? () => inMemoryJobs.awaitIdle() : undefined,
    backgroundFailures: inMemoryJobs ? () => inMemoryJobs.failureCounts() : undefined,
    handleUpgrade: userDeviceHub?.handleUpgrade,
    stop: async () => {
      // Abort in-flight continueRun boot waits before draining jobs so stop() cannot sit
      // on waitForComputerReady for the full boot-wait window during shared Postgres journeys.
      auth.disposeOidcDiscovery();
      shutdown.abort();
      // Aborted runs hand themselves back while realtime is still open to announce them.
      const runsStopped = runs?.stop();
      await userDeviceHub?.close();
      oauthLogins.abortAll();
      messagingStopped = true;
      clearMessagingRetryDelay?.();
      clearTeamChatRetryDelay?.();
      receipts?.stop();
      pendingTeamChatInbound.reject(new Error("Team chat bridge stopped before startup"));
      // Cancel in-flight start() before awaiting the retry task so stop() cannot
      // sit on DB/reconcile work that bridge.start() is still running.
      await settleWithTimeout(
        teamChatBridgeInstance ? teamChatBridgeInstance.stop().catch(() => undefined) : undefined,
        TEAM_CHAT_STARTUP_SHUTDOWN_MS,
      );
      await messagingInitTask?.catch(() => undefined);
      await settleWithTimeout(teamChatInitTask, TEAM_CHAT_STARTUP_SHUTDOWN_MS);
      await messaging?.shutdown?.();
      await teamChatBridge?.stop();
      await stopInstalledBridges?.();
      await stopReferralEmails?.();
      await email?.drain?.();
      await reconciler?.stop();
      await oauthTokenUpgrade;
      await mcpArgsMove;
      await runsStopped;
      await jobs.close();
      await secrets.close();
      await (await stopConfigWatch)?.();
      await realtime.close();
      await mcp.close();
      await prisma.$disconnect().catch(() => undefined);
      await created.pool?.end().catch(() => undefined);
      await ownedJobPool?.end().catch(() => undefined);
      await analytics?.flush();
      await logger.flush({ timeoutMs: 2_000 });
    },
  };
}

export function isTrustedOrigin(
  origin: string,
  env: Pick<AppEnv, "webOrigin" | "apiUrl" | "authUrl">,
) {
  if (!origin) return true;
  if (origin.startsWith("althius://")) return true;
  const allowed = new Set(
    [env.webOrigin, env.apiUrl, env.authUrl, ...MOBILE_AUTH_ORIGINS].flatMap(originVariants),
  );
  return allowed.has(origin);
}

function originVariants(origin: string): string[] {
  if (!origin || origin === "althius://") return [];
  const variants = [origin, ...loopbackTwinOrigins(origin)];
  try {
    const url = new URL(origin);
    if (url.protocol === "http:" || url.protocol === "https:") {
      variants.push(url.origin);
    }
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
      const v6 = new URL(origin);
      v6.hostname = "[::1]";
      variants.push(v6.origin);
    }
  } catch {
    return variants;
  }
  return variants;
}

/**
 * No membership is no actor, which the RPC layer answers as 401. A database
 * failure, including the deployment-settings lookup, must stay a server error
 * so a blip does not look like a rejected session.
 */
export async function actorFromMembership(membership: Promise<Actor>): Promise<Actor | null> {
  try {
    return await membership;
  } catch (error) {
    if (error instanceof IsolationError) return null;
    throw error;
  }
}

/**
 * Some clients POST auth actions with an empty body (older phone sign-out, the web deletion code);
 * Better Auth rejects that before the endpoint runs.
 */
function emptyAuthBodyAsJson(request: Request) {
  if (
    request.method !== "POST" ||
    request.headers.get("content-length") !== "0" ||
    request.headers.has("transfer-encoding")
  ) {
    return request;
  }
  const headers = new Headers(request.headers);
  headers.set("content-type", "application/json");
  headers.delete("content-length");
  return new Request(request, { headers, body: "{}" });
}

/**
 * Non-ORPCError failures are flattened into an opaque "Internal server error", so this log is
 * the only record of what broke. The cause chain matters: undici and most SDKs report a bare
 * "fetch failed" and keep the host and errno one level down.
 */
export function handleRpcError(
  error: unknown,
  path: readonly string[],
  signal?: AbortSignal,
): void {
  // A missing or foreign resource is the caller's mistake (a stale client, a deleted bot),
  // not a server failure, so it is a warning rather than an error report.
  if (error instanceof IsolationError) {
    getLogger().warn(`rpc ${path.join("/")} not found`, { "error.stack": error.stack });
    throw new ORPCError("NOT_FOUND", { message: error.message, cause: error });
  }
  // The user's own voice account refused the request: theirs to fix.
  if (error instanceof VoiceAccountError) {
    getLogger().warn(`rpc ${path.join("/")} voice provider account rejected the request`, {
      reason: error.code ?? error.message,
    });
    throw new ORPCError(error.code ?? "FORBIDDEN", {
      status: voiceAccountErrorStatus(error.code),
      message: error.message,
      cause: error,
    });
  }
  // The computer provider did not start the computer in time, or could not be reached: an outage
  // on its side the user can retry, not a server failure.
  if (error instanceof SandboxUnavailableError || error instanceof SandboxUnresponsiveError) {
    const unavailable =
      error instanceof SandboxUnavailableError
        ? error
        : new SandboxUnavailableError({ cause: error });
    getLogger().warn(`rpc ${path.join("/")} computer unavailable`, {
      reason: unavailable.cause instanceof Error ? unavailable.cause.message : undefined,
    });
    throw new ORPCError("SERVICE_UNAVAILABLE", { message: unavailable.message, cause: error });
  }
  // A provider kept another transaction busy past the wait; nothing failed, so the caller retries.
  if (error instanceof ProviderTransactionBusyError) {
    getLogger().warn(`rpc ${path.join("/")} provider transaction busy`);
    throw new ORPCError("SERVICE_UNAVAILABLE", { message: error.message, cause: error });
  }
  if (error instanceof SandboxRateLimitError) {
    getLogger().warn(`rpc ${path.join("/")} computer rate limited`, {
      reason: error.cause instanceof Error ? error.cause.message : undefined,
    });
    throw new ORPCError("TOO_MANY_REQUESTS", { message: error.message, cause: error });
  }
  // A retry cannot fix a damaged computer; its message tells the user to Recover it.
  if (error instanceof SandboxDamagedError) {
    getLogger().warn(`rpc ${path.join("/")} computer damaged`);
    throw new ORPCError("CONFLICT", { message: error.message, cause: error });
  }
  // The client went away mid-request, so whatever failed next has no one waiting for it.
  if (signal?.aborted && !(error instanceof ORPCError)) {
    getLogger().warn(`rpc ${path.join("/")} client disconnected`, {
      reason: error instanceof Error ? error.message : String(error),
    });
    return;
  }
  logUnexpectedRpcError(error, path);
}

export function logUnexpectedRpcError(error: unknown, path: readonly string[]): void {
  if (error instanceof ORPCError) return;
  const where = `rpc ${path.join("/")} failed`;
  getLogger().error(where, error);
}
