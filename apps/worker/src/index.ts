import { hostname } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import type { JobPublisher, JobWorkerHost } from "@althius/adapter-kit";
import { callAnalyzeJob, createAdapterContext } from "@althius/adapter-kit";
import {
  AGENDA_FEATURE_ENABLED,
  type ApifyConnections,
  type ApifyDiscoveryConnections,
  ApifyPeopleSource,
  ApifySettings,
  announceLimitHits,
  apifyActorsFromEnv,
  ChainedEnrichment,
  ComposioConnector,
  collectInstagramEngagement,
  createAutomationHandlers,
  createComposioApifyCollector,
  createComposioSchemaGuard,
  createDiscoveryDependencies,
  createDiscoveryRunner,
  createLiveComposioSync,
  createMatrixClient,
  createMatrixPortals,
  createOutboundSender,
  createSearxngFirecrawlSignalCollector,
  createSequenceDispatcher,
  dispatchTriggerWorkflows,
  dnsEmailCheck,
  EnrichmentSettings,
  IntegrationProviderSettings,
  joinPendingPortals,
  lastRunUsedGraphicalTools,
  MAILBOX_PROVIDERS,
  matrixConfigFromEnv,
  platformProviderBudget,
  prismaMatrixPortalDb,
  probeOnWhatsApp,
  publishDuePosts,
  RoutedEnrichment,
  readMailboxReplies,
  reconcileActorHealth,
  reconcileAdsAcrossSpaces,
  reconcileAlwaysOnSignals,
  reconcileCrm,
  reconcileFunnelTriggers,
  reconcileMeetingBookings,
  reconcilePendingCallAnalyses,
  routeSignalCollectors,
  runDueWorkflowSchedules,
  type SenderRoutes,
  senderAvailability,
  startManualWorkflowRun,
  TregSignalCollector,
  triggerBackgroundComputerPrewarm,
} from "@althius/adapters";
import { phoneCallSettings } from "@althius/core";
import { loadRootEnv } from "@althius/core/node/load-root-env";
import { stopOnShutdownSignals } from "@althius/core/node/shutdown-signals";
import { startWorkerHealth, watchEventLoopStalls } from "./health.js";
import { createWorkerSecretStore } from "./secret-store.js";

loadRootEnv();

import {
  CodexCatalogCache,
  contentKeyProviderFromEnv,
  createAgentHomeStore,
  createArtifactStore,
  createBackgroundJobHandlers,
  createCloudAgentConnection,
  createCnpjBaseUpdater,
  createCompanyEnrichmentWorker,
  createConnectorStack,
  createDeadJobPruner,
  createIdleComputerSweeper,
  createJobReconciler,
  createMessagingContextLoader,
  createModelCreditReconciler,
  createPaymentWalletProvider,
  createPostgresReconciliationLeadership,
  createProductAnalytics,
  createPublicDatasetLoader,
  createReservedGraphileJobWorkerHost,
  createRoutineRetryNoticeReconciler,
  createRunExecutor,
  createRunSandbox,
  createRunSecretWriter,
  createTicketChangeNotifier,
  createWebProvider,
  databaseCapacityBackoffMs,
  deploymentMessaging,
  deploymentModelUsageLookup,
  ExpoPushProvider,
  GraphileJobPublisher,
  homeStorageSweeper,
  InMemoryJobQueue,
  InstalledConnectorProvider,
  installedMessaging,
  isComposioEnabled,
  isPipedreamEnabled,
  logContextDecision,
  McpConnector,
  McpOAuthBroker,
  mcpStdioOptionsFromEnv,
  messagingEnvFromProcess,
  messagingPlatformsFromEnv,
  PiAgentRuntime,
  PipedreamConnector,
  PostgresRealtimeFanout,
  PrismaPushTokenStore,
  pipedreamConfigFromEnv,
  provisionComputer,
  RunJobPublisher,
  RunStarter,
  RunWorkerHost,
  recommendedMaintenanceConcurrency,
  reconcileCloudAgents,
  reconcileComputerUpdates,
  reconcilePurchases,
  reloadOnConfigChange,
  resolveDeploymentModel,
  resolvePiSessionRoot,
  resolveSandboxProvider,
  ScriptedAgentRuntime,
  SpaceMemoryProviderResolver,
  sandboxProviderOptionsFromEnv,
  shutdownPiTelemetry,
  telegramFromVault,
  telegramSettings,
  UserDevices,
  userDeviceForwardSecret,
  WorkspaceTelegramSettings,
  whatsappLineSurfaces,
  withRunWorker,
  withSecretPersistence,
  withWorkspaceTelegramBots,
} from "@althius/adapters";
import { resolveEncryptionKey, resolveSupervisorToken, uploadSizeFromEnv } from "@althius/core";
import { signArtifactDownloadUrl } from "@althius/core/node/artifact-url";
import {
  CALL_INTELLIGENCE_REALTIME_TOPIC,
  createAccountEvents,
  createBoardEvents,
  createDb,
  createSecurityEventPruner,
  createThreadEvents,
  describeRowSecurity,
  FUNNEL_EVENT_REALTIME_TOPIC,
  getMonthlyInstagramEngagementSpendUsd,
  installSecurityEventStore,
  isPoolCheckoutTimeout,
  isTooManyDatabaseConnections,
  markMatrixAccountAttention,
  matrixLoginFor,
  parsePositiveInteger,
  probeAccountUser,
  pushSessionExpiresAt,
  rememberMatrixChat,
  rememberMatrixPerson,
  rowSecurityWarning,
  runAsSystem,
  securityEventRetentionDays,
  verifyContentKeys,
} from "@althius/db";
import { getLogger, SERVICE_NAMES } from "@althius/logging";
import { createRootLogger } from "@althius/logging/axiom";
import { MarkdownMemoryStore } from "@althius/memory";

const logger = createRootLogger(SERVICE_NAMES.worker);

async function main() {
  const stopStallWatch = watchEventLoopStalls();
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required");
  const poolMax = parsePositiveInteger(process.env.DB_POOL_MAX, 8);
  // Three queue listeners and reconciliation leadership hold connections. Leave
  // room for job queries and transactions instead of starting a stalled worker.
  if (process.env.WAKEUP_DRIVER !== "memory" && poolMax < 6)
    throw new Error("DB_POOL_MAX must be at least 6 for the Graphile worker");
  // Prisma, queue publishing, the three queue listeners and reconciliation
  // leadership share one bounded pool rather than opening a pool per component.
  // A larger max competes for Postgres max_connections (53300).
  const created = createDb(databaseUrl, {
    poolMax,
    applicationName: "althius-worker",
    keyProvider: contentKeyProviderFromEnv(),
  });
  const { pool } = created;
  let { prisma } = created;
  const rowSecurity = rowSecurityWarning(await describeRowSecurity(prisma));
  if (rowSecurity) logger.warn(rowSecurity);
  const realtime = new PostgresRealtimeFanout({
    connectionString: process.env.REALTIME_DATABASE_URL ?? databaseUrl,
    publisher: pool,
  });
  const secrets = await createWorkerSecretStore(process.env, realtime);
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
  const ticketBoardEnabled = process.env.TICKET_BOARD_ENABLED === "true";
  const boardEvents = createBoardEvents(realtime);
  const accountEvents = createAccountEvents(realtime);
  const dataDir = process.env.DATA_DIR ?? "./data";
  const runtime =
    process.env.AGENT_RUNTIME === "scripted"
      ? new ScriptedAgentRuntime()
      : new PiAgentRuntime({
          sessionRoot: resolvePiSessionRoot(dataDir),
          onContextDecision: logContextDecision(getLogger()),
        });
  // Same resolver the API uses, so both processes agree on provider, model and key.
  const { key: deploymentModelKey, configured: deploymentModelConfigured } =
    resolveDeploymentModel();
  const sandboxProvider = resolveSandboxProvider(process.env);
  const sandbox = await createRunSandbox(sandboxProvider, {
    ...sandboxProviderOptionsFromEnv(process.env),
    supervisorUrl: process.env.SANDBOX_SUPERVISOR_URL ?? "http://127.0.0.1:7091",
    supervisorToken: sandboxProvider === "docker" ? resolveSupervisorToken(process.env) : undefined,
    dataDir,
    prisma,
  });
  const allowPrivateEndpoint = process.env.MCP_ALLOW_PRIVATE_ENDPOINT === "true";
  const mcpOAuth = new McpOAuthBroker(prisma, secrets, {}, allowPrivateEndpoint);
  const mcpStdio = {
    stdioEnabled: process.env.MCP_STDIO_ENABLED === "true",
    allowedCommands: (process.env.MCP_STDIO_ALLOWED_COMMANDS ?? "")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean),
  };
  const mcp = new McpConnector(
    prisma,
    secrets,
    {
      ...mcpStdio,
      ...mcpStdioOptionsFromEnv(process.env),
      events,
      allowPrivateEndpoint,
    },
    mcpOAuth,
  );
  const pipedreamConfig = pipedreamConfigFromEnv({
    pipedreamClientId: process.env.PIPEDREAM_CLIENT_ID,
    pipedreamClientSecret: process.env.PIPEDREAM_CLIENT_SECRET,
    pipedreamProjectId: process.env.PIPEDREAM_PROJECT_ID,
    pipedreamEnvironment: process.env.PIPEDREAM_ENVIRONMENT,
    encryptionKey: resolveEncryptionKey(process.env),
  });
  const pipedream = isPipedreamEnabled(pipedreamConfig)
    ? new PipedreamConnector(pipedreamConfig)
    : undefined;
  // Never poll inbound here: Telegram allows a single getUpdates consumer,
  // and that is the API process, which owns the inbound sink.
  const messagingEnv = messagingEnvFromProcess(process.env);
  const platformsOf = (values: typeof messagingEnv) =>
    messagingPlatformsFromEnv(values).filter(
      (platform) => platform.provider !== "slack" || !process.env.SLACK_CLIENT_ID,
    );
  // The Telegram bot an admin saved in the app, and the WhatsApp line connected through the bridge, join the
  // environment's platforms, and a change reloads them here too: the bots' answers go out from this process.
  const telegramKey = telegramSettings(prisma, secrets);
  const lineConfig = matrixConfigFromEnv(process.env);
  const lineClient = lineConfig ? createMatrixClient(lineConfig) : undefined;
  const legacyMessaging =
    process.env.MESSAGING_OPEN_SIGNUP === "true" && !deploymentModelConfigured
      ? undefined
      : deploymentMessaging({
          initial: platformsOf(messagingEnv),
          build: async () =>
            platformsOf(
              await withWorkspaceTelegramBots(
                { ...messagingEnv, ...(await telegramFromVault(telegramKey, messagingEnv)) },
                new WorkspaceTelegramSettings(prisma, secrets),
              ),
            ),
          extra: () => whatsappLineSurfaces({ prisma, client: lineClient }),
        });
  void legacyMessaging?.reload();
  const stopConfigWatch = legacyMessaging
    ? reloadOnConfigChange(realtime, legacyMessaging, `worker:${process.pid}`)
    : undefined;
  const integrationSettings = new IntegrationProviderSettings(
    prisma,
    secrets,
    resolveEncryptionKey(process.env),
    {
      composio: isComposioEnabled(process.env.COMPOSIO_API_KEY)
        ? new ComposioConnector({ apiKey: process.env.COMPOSIO_API_KEY })
        : undefined,
      pipedream,
    },
  );
  const stack = createConnectorStack(undefined, [
    new InstalledConnectorProvider(prisma, secrets, {}, allowPrivateEndpoint),
    ...integrationSettings.providers(),
    mcp,
  ]);
  integrationSettings.warmDirectories();
  const memoryProviders = new SpaceMemoryProviderResolver(prisma, secrets);
  const home = createAgentHomeStore(dataDir, prisma);
  void home.removeStaleStaging().catch((error) => logger.error("home staging cleanup", error));
  const artifacts = createArtifactStore(dataDir, prisma);
  const shutdown = new AbortController();
  const inMemoryJobs = process.env.WAKEUP_DRIVER === "memory" ? new InMemoryJobQueue() : undefined;
  const runs = new RunStarter(realtime, { signal: shutdown.signal });
  const jobs: JobPublisher =
    inMemoryJobs ?? new RunJobPublisher(prisma, new GraphileJobPublisher(pool, prisma), runs);
  const { messaging } = installedMessaging(
    prisma,
    secrets,
    {
      slackClientId: process.env.SLACK_CLIENT_ID,
      slackClientSecret: process.env.SLACK_CLIENT_SECRET,
      slackSigningSecret: process.env.SLACK_SIGNING_SECRET,
      apiUrl: process.env.API_URL,
    },
    legacyMessaging,
    jobs,
  );
  const ticketChanges = createTicketChangeNotifier({
    boardEvents,
    jobs,
    prisma,
    ticketBoardEnabled,
  });
  // One provider instance so emulator launches and polls share the same Map.
  const cloudAgent = createCloudAgentConnection();
  const paymentWallet = await createPaymentWalletProvider();
  // Shared with the reconciler so a stuck wait uses the same push path as a finish notice.
  const pushTokens = new PrismaPushTokenStore(prisma, resolveEncryptionKey(process.env));
  const notifications = new ExpoPushProvider(pushTokens, {
    sessionExpiresAt: (sessionId) => pushSessionExpiresAt(prisma, sessionId),
    jobs,
    accessToken: process.env.EXPO_ACCESS_TOKEN,
  });
  // Where messages go out from: through the Matrix bridge when the person connected that way, through their Gmail
  // (Composio) for e-mail.
  const matrixConfig = matrixConfigFromEnv(process.env);
  const senderRoutes: SenderRoutes = {
    matrix: matrixConfig
      ? {
          client: createMatrixClient(matrixConfig),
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
  /** The workspace's active Apify, connected in Composio: used by signal sources. */
  const apifyConnections: ApifyConnections & ApifyDiscoveryConnections = {
    async forSpace(spaceId) {
      const row = await prisma.connection.findFirst({
        where: { spaceId, connectorId: "composio", provider: "apify", status: "connected" },
        orderBy: { updatedAt: "desc" },
        select: {
          id: true,
          userId: true,
          provider: true,
          displayName: true,
          providerRef: true,
        },
      });
      return row ? { userId: row.userId, connection: row } : null;
    },
  };
  const discovery = createDiscoveryDependencies({ prisma, secrets });
  const marketingSchemaGuard = createComposioSchemaGuard();
  const ADS_SYNC_INTERVAL_MS = 6 * 60 * 60 * 1000;
  const IG_ENGAGEMENT_INTERVAL_MS = 12 * 60 * 60 * 1000;
  let lastAdsSyncAt = 0;
  let lastIgEngagementAt = 0;
  const workerEncryptionKey = resolveEncryptionKey(process.env);
  const workerMediaBaseUrl = (process.env.API_URL ?? "").trim();
  const webProvider = createWebProvider();
  const executor = createRunExecutor({
    discovery,
    maxUploadSizeBytes: uploadSizeFromEnv(process.env),
    prisma,
    runtime,
    // Live per-account Codex catalog; never refreshes or writes credentials.
    codexCatalog: new CodexCatalogCache(),
    sandbox,
    memory: new MarkdownMemoryStore(prisma),
    memoryProviders,
    home,
    artifacts,
    artifactMediaUrl: (artifactId, options) =>
      signArtifactDownloadUrl({
        baseUrl: workerMediaBaseUrl,
        secret: workerEncryptionKey,
        artifactId,
        format: options?.format,
      }),
    connector: stack.connector,
    connectors: stack.connector,
    syncLivePluginConnections: createLiveComposioSync(integrationSettings),
    secrets: [
      deploymentModelKey ?? "",
      process.env.COMPOSIO_API_KEY ?? "",
      process.env.CURSOR_API_KEY ?? "",
      process.env.TYPESAFE_API_KEY ?? "",
    ].filter(Boolean),
    secretStore: secrets,
    mcpAllowPrivateEndpoint: process.env.MCP_ALLOW_PRIVATE_ENDPOINT === "true",
    deploymentModelKey,
    deploymentModelConfigured,
    dataDir,
    notifications,
    jobs,
    events,
    onTicketChange: ticketChanges,
    onAccountChange: (spaceId) => accountEvents.notify(spaceId),
    outbound: createOutboundSender(senderRoutes),
    ticketBoardEnabled,
    assistantExtendedToolsEnabled: process.env.ASSISTANT_EXTENDED_TOOLS_ENABLED === "true",
    dataToolsEnabled: process.env.DATA_TOOLS_ENABLED === "true",
    publishedAppsEnabled: process.env.PUBLISHED_APPS_ENABLED === "true",
    publishedAppsUrl: {
      apiUrl: process.env.API_URL ?? "http://127.0.0.1:3100",
      publishedAppsOrigin: process.env.PUBLISHED_APPS_ORIGIN?.trim() || undefined,
    },
    marketingPostsEnabled: process.env.MARKETING_POSTS_ENABLED === "true",
    // The bot builds and runs workflows only where Automações is on; runs start with the worker's step handlers.
    ...(process.env.AUTOMATIONS_PAGE_ENABLED === "true"
      ? {
          workflows: {
            start: (input: {
              spaceId: string;
              workflowId: string;
              payload?: Record<string, unknown> | null;
            }) =>
              startManualWorkflowRun(automationRuntimeDeps, {
                ...input,
                handlers: automationHandlers,
              }),
          },
        }
      : {}),
    marketingAdsDashboardEnabled: process.env.MARKETING_ADS_DASHBOARD_ENABLED === "true",
    instagramEngagementEnabled: process.env.INSTAGRAM_ENGAGEMENT_ENABLED === "true",
    instagramEngagementLikesEnabled: process.env.INSTAGRAM_ENGAGEMENT_LIKES_ENABLED === "true",
    ...phoneCallSettings(process.env),
    messaging: messaging ? createMessagingContextLoader(prisma) : undefined,
    web: webProvider,
    enrichment: new ChainedEnrichment({
      primary: new RoutedEnrichment({
        credentials: () => new EnrichmentSettings(prisma, secrets).resolve(),
      }),
      apify: new ApifyPeopleSource({
        token: () => new ApifySettings(prisma, secrets).resolve(),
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
    // Signals are collected through Dual-Engine SearXNG + Firecrawl + WebProvider fallback -> Treg + Apify.
    signals: routeSignalCollectors({
      searxngFirecrawl: createSearxngFirecrawlSignalCollector(process.env, {
        fallbackWeb: webProvider,
      }),
      treg: new TregSignalCollector({
        credentials: () => new EnrichmentSettings(prisma, secrets).resolve(),
      }),
      apify: createComposioApifyCollector({
        resolve: () => integrationSettings.resolve("composio"),
        actors: apifyActorsFromEnv(process.env),
        connections: apifyConnections,
      }),
    }),
    // Hidden-customer drafts are checked on WhatsApp through the workspace's test WhatsApp before a person sees them.
    probeWhatsApp: senderRoutes.matrix
      ? async (spaceId, phone) => {
          const userId = await probeAccountUser(prisma, spaceId);
          if (!userId || !senderRoutes.matrix) return null;
          return probeOnWhatsApp({ client: senderRoutes.matrix.client, userId, phone });
        }
      : undefined,
    cloudAgent,
    // Device sockets live in an API process; the worker forwards to whichever one holds it.
    userDevices:
      process.env.USER_DEVICES_ENABLED === "false"
        ? undefined
        : new UserDevices({
            prisma,
            forwardSecret: userDeviceForwardSecret(resolveEncryptionKey(process.env)),
          }),
    paymentWallet,
    shutdownSignal: shutdown.signal,
  });

  const maintenanceConcurrency = recommendedMaintenanceConcurrency(poolMax);
  const jobHost: JobWorkerHost =
    inMemoryJobs ??
    withRunWorker(
      new RunWorkerHost(prisma, realtime, runs, { pool }),
      createReservedGraphileJobWorkerHost(pool, {
        concurrency: parsePositiveInteger(process.env.GRAPHILE_WORKER_CONCURRENCY, 4),
        maintenanceConcurrency,
      }),
    );

  const jobHandlers = createBackgroundJobHandlers({
    executor,
    prisma,
    sandbox,
    home,
    artifacts,
    jobs,
    events,
    // Deploys run the old and new worker side by side, and every container runs node as the same pid.
    workerId: `${hostname()}:${process.pid}`,
    runtime,
    secretStore: secrets,
    memoryProviders,
    deploymentModelKey,
    deploymentModelConfigured,
    messaging,
    cloudAgent,
    paymentWallet,
    notifications,
    discovery,
    matrix: senderRoutes.matrix?.client ?? lineClient,
    voiceServerUrl: process.env.VOICE_SERVER_URL?.trim() || undefined,
    mcpAllowPrivateEndpoint: allowPrivateEndpoint,
    onAccountChange: (spaceId) => accountEvents.notify(spaceId),
  });
  let lastCrmPassAt = 0;
  const CRM_PASS_INTERVAL_MS = 10 * 60 * 1000;
  let lastSignalMonitorPassAt = 0;
  const SIGNAL_MONITOR_INTERVAL_MS = 6 * 60 * 60 * 1000;
  let lastPortalPassAt = 0;
  const PORTAL_PASS_INTERVAL_MS = 10 * 60 * 1000;
  let lastMailboxPassAt = 0;
  const MAILBOX_PASS_INTERVAL_MS = 5 * 60 * 1000;
  // The steps of approved sequences that fell due go out from the approver's connected account.
  const dispatchSequences = createSequenceDispatcher({
    prisma,
    ...senderRoutes,
    onAccountLost: async (spaceId, userId, channel) => {
      await markMatrixAccountAttention(prisma, spaceId, userId, channel);
      logger.warn("Sender bridge session missing; marked channel for reconnection", {
        spaceId,
        userId,
        channel,
      });
      accountEvents.notify(spaceId);
    },
    onRefused: (refusal) => {
      logger.warn("Sequence step send refused", refusal);
    },
  });
  // The discovery rounds that fell due search through the operator's data service, charged to the workspace.
  const runDiscovery = createDiscoveryRunner({
    prisma,
    provider: discovery.provider,
    cascade: discovery.cascade,
    credits: discovery.credits,
    mapsRating: discovery.mapsRating,
    onChange: (spaceId) => accountEvents.notify(spaceId),
  });
  // W2e: executors for the workflow engine cloned from OpenBot (agent, LLM, voice, account/cadence nodes, outputs).
  const automationRuntimeDeps = {
    prisma,
    runtime,
    secretStore: secrets,
    artifacts,
    matrix: senderRoutes.matrix?.client,
    outboundSender: createOutboundSender(senderRoutes),
    notifications,
    voiceServerUrl: process.env.VOICE_SERVER_URL?.trim() || undefined,
    mcpAllowPrivateEndpoint: allowPrivateEndpoint,
    onAccountChange: (spaceId: string) => accountEvents.notify(spaceId),
    workerId: `worker:${hostname()}:${process.pid}`,
  };
  const automationHandlers = createAutomationHandlers(automationRuntimeDeps);

  let funnelPassInFlight: Promise<void> | null = null;
  let funnelPassQueued = false;
  const runFunnelTriggersSafely = async (): Promise<void> => {
    if (funnelPassInFlight) {
      funnelPassQueued = true;
      return funnelPassInFlight;
    }
    funnelPassInFlight = (async () => {
      try {
        do {
          funnelPassQueued = false;
          const result = await runAsSystem("funnel triggers", () =>
            reconcileFunnelTriggers({
              prisma,
              events,
              runtime,
              secretStore: secrets,
              mcpAllowPrivateEndpoint: allowPrivateEndpoint,
              outboundSender: createOutboundSender(senderRoutes),
              hasSenderAccount: senderAvailability(senderRoutes, {
                onAccountLost: async (spaceId, userId, channel) => {
                  await markMatrixAccountAttention(prisma, spaceId, userId, channel);
                  accountEvents.notify(spaceId);
                },
              }),
              onAccountLost: async (spaceId, userId, channel) => {
                await markMatrixAccountAttention(prisma, spaceId, userId, channel);
                accountEvents.notify(spaceId);
              },
              onAccountChange: (spaceId) => accountEvents.notify(spaceId),
              onFunnelEvent: async (storedEvent) => {
                const channel =
                  typeof storedEvent.payload.channel === "string"
                    ? storedEvent.payload.channel
                    : null;
                const basePayload: Record<string, unknown> = {
                  ...storedEvent.payload,
                  eventId: storedEvent.id,
                  eventType: storedEvent.eventType,
                  accountId: storedEvent.accountId,
                  occurredAt: storedEvent.occurredAt.toISOString(),
                  text:
                    typeof storedEvent.payload.preview === "string"
                      ? storedEvent.payload.preview
                      : typeof storedEvent.payload.phrase === "string"
                        ? storedEvent.payload.phrase
                        : storedEvent.eventType,
                };
                // Signal workflows are independent of the legacy funnel routine. Run
                // their trigger first and isolate each dispatch so a legacy funnel
                // handler cannot prevent the signal run from being created.
                const kinds: Array<"signal" | "whatsapp" | "email" | "funnel_event"> =
                  storedEvent.eventType === "signal_added"
                    ? ["signal", "funnel_event"]
                    : ["funnel_event"];
                if (storedEvent.eventType === "inbound_reply" && channel === "whatsapp")
                  kinds.push("whatsapp");
                if (storedEvent.eventType === "inbound_reply" && channel === "email")
                  kinds.push("email");
                for (const triggerKind of kinds) {
                  try {
                    await dispatchTriggerWorkflows(automationRuntimeDeps, {
                      spaceId: storedEvent.spaceId,
                      triggerKind,
                      payload: basePayload,
                      handlers: automationHandlers,
                    });
                  } catch (error) {
                    logger.error("funnel event automation dispatch failed", error, {
                      eventId: storedEvent.id,
                      eventType: storedEvent.eventType,
                      triggerKind,
                    });
                  }
                }
              },
            }),
          );
          if (
            result.silence.emitted > 0 ||
            result.events.processed > 0 ||
            result.events.failed > 0
          ) {
            logger.info("funnel triggers reconciled", {
              silenceEmitted: result.silence.emitted,
              eventsProcessed: result.events.processed,
              approvals: result.events.approvals,
              succeeded: result.events.succeeded,
              ignored: result.events.ignored,
              failed: result.events.failed,
            });
          }
        } while (funnelPassQueued && !shutdown.signal.aborted);
      } catch (error) {
        logger.error("funnel trigger reconciliation failed", error);
      } finally {
        funnelPassInFlight = null;
      }
    })();
    return funnelPassInFlight;
  };
  const reconciler = createJobReconciler({
    prisma,
    jobs,
    events,
    notifications,
    leadership: createPostgresReconciliationLeadership(pool),
    reconcileModelCredits: createModelCreditReconciler({
      prisma,
      lookup: deploymentModelUsageLookup(),
    }),
    reconcileCloudAgents: () => reconcileCloudAgents({ prisma, jobs, cloudAgent }),
    reconcilePurchases: () => reconcilePurchases({ prisma, jobs, paymentWallet }),
    reconcileComputerUpdates: () => reconcileComputerUpdates({ prisma, jobs }),
    reconcileRoutineRetryNotices: inMemoryJobs
      ? undefined
      : createRoutineRetryNoticeReconciler(pool, (runId) =>
          executor.notifyRoutineRetryAttemptsExhausted(runId),
        ),
    reconcileSecurityEventRetention: createSecurityEventPruner(
      prisma,
      securityEventRetentionDays(),
    ),
    reconcileHomeStorage: homeStorageSweeper(home),
    reconcileIdleComputers: createIdleComputerSweeper({ prisma, jobs }),
    reconcileDeadJobs: inMemoryJobs ? undefined : createDeadJobPruner(pool),
    reconcileSequences: async () => {
      const result = await dispatchSequences();
      if (result.sent > 0 || result.uncertain > 0) {
        logger.info("sequence steps sent", { sent: result.sent, uncertain: result.uncertain });
      }
      // When an account's limit held sends back, the Orb says so, once a day for each limit.
      await announceLimitHits({ prisma, events }, result.limitHits);
    },
    reconcileFunnelTriggers: async () => {
      await runFunnelTriggersSafely();
    },
    reconcileWorkflowSchedules: async () => {
      try {
        // Across spaces: the pass lists active scheduled workflows as the system, each engine call is per space.
        const started = await runAsSystem("workflow schedules", () =>
          runDueWorkflowSchedules({ prisma, providers: automationHandlers }),
        );
        if (started.length > 0) {
          logger.info("scheduled workflows started", { runs: started.length });
        }
      } catch (error) {
        logger.error("scheduled workflows pass failed", error);
      }
    },
    reconcileSignalMonitor: async () => {
      if (Date.now() - lastSignalMonitorPassAt < SIGNAL_MONITOR_INTERVAL_MS) return;
      lastSignalMonitorPassAt = Date.now();
      try {
        const summary = await reconcileAlwaysOnSignals({ prisma });
        if (summary.signalsRecorded > 0 || summary.accountsChecked > 0) {
          logger.info("always-on signal monitor reconciled", summary);
        }
      } catch (error) {
        logger.error("always-on signal monitor failed", error);
      }
    },
    reconcileCallAnalyses: async () => {
      try {
        const result = await reconcilePendingCallAnalyses({ prisma, jobs });
        if (result.enqueued > 0) {
          logger.info("call intelligence jobs enqueued", result);
        }
      } catch (error) {
        logger.error("call intelligence reconciliation failed", error);
      }
    },
    reconcileBookings: async () => {
      if (!AGENDA_FEATURE_ENABLED) return;
      try {
        const result = await runAsSystem("meeting bookings", () =>
          reconcileMeetingBookings({
            prisma,
            outboundSender: createOutboundSender(senderRoutes),
            events,
            notifications,
            webOrigin: process.env.WEB_ORIGIN ?? process.env.API_URL ?? "",
            onAccountChange: (spaceId) => accountEvents.notify(spaceId),
          }),
        );
        if (result.reminders24hSent > 0 || result.reminders1hSent > 0 || result.noShowsMarked > 0) {
          logger.info("meeting bookings reconciled", { ...result });
        }
      } catch (error) {
        logger.error("meeting bookings reconciliation failed", error);
      }
    },
    reconcileDiscovery: async () => {
      await runDiscoverySafely();
    },
    reconcileActorHealth: async () => {
      await reconcileActorHealth({ prisma });
    },
    // The companies of the CRMs people connected are asked about a few at a time, not on every pass.
    reconcileCrm: async () => {
      if (Date.now() - lastCrmPassAt < CRM_PASS_INTERVAL_MS) return;
      lastCrmPassAt = Date.now();
      const done = await reconcileCrm({
        prisma,
        composio: async () =>
          (await integrationSettings.resolve("composio").catch(() => undefined)) ?? undefined,
      });
      if (done.verified + done.checked + done.notes > 0) logger.info("crm reconciled", { ...done });
    },
    reconcileInbound: async () => {
      const matrix = senderRoutes.matrix;
      if (matrix && Date.now() - lastPortalPassAt >= PORTAL_PASS_INTERVAL_MS) {
        lastPortalPassAt = Date.now();
        // The one-to-one chats the bridges opened while nobody listened are joined, so their replies arrive.
        const seen = await joinPendingPortals({
          client: matrix.client,
          portals: createMatrixPortals({
            client: matrix.client,
            db: prismaMatrixPortalDb(prisma, matrix.client),
          }),
          users: async () =>
            (
              await prisma.senderAccount.findMany({
                where: {
                  channel: { in: ["whatsapp", "linkedin"] },
                  matrixLoginId: { not: null },
                  status: { in: ["connected", "attention"] },
                },
                distinct: ["userId"],
                select: { userId: true },
              })
            ).map(({ userId }) => ({ userId, userMxid: matrix.client.userMxid(userId) })),
        });
        if (seen > 0) logger.info("bridged chats joined", { seen });
      }
      if (Date.now() - lastMailboxPassAt >= MAILBOX_PASS_INTERVAL_MS) {
        lastMailboxPassAt = Date.now();
        // What contacts answered to the Gmail or Outlook people connected goes on their accounts.
        const read = await readMailboxReplies({
          prisma,
          composio: async () =>
            (await integrationSettings.resolve("composio").catch(() => undefined)) ?? undefined,
          onRecorded: (spaceId) => accountEvents.notify(spaceId),
        });
        if (read.recorded > 0 || read.failed > 0) logger.info("mailbox replies read", read);
      }
    },
    // The CNPJ base follows the Federal Revenue's monthly publication, once it has been imported by hand.
    reconcileCnpjBase: createCnpjBaseUpdater({ prisma }),
    reconcilePublicDatasets: createPublicDatasetLoader({ prisma }),
    reconcileCompanyEnrichment: (() => {
      const enrichmentWorker = createCompanyEnrichmentWorker({
        prisma,
        searxngUrl: process.env.SEARXNG_URL,
        firecrawlUrl: process.env.FIRECRAWL_API_URL ?? process.env.FIRECRAWL_URL,
        gapMs: 1_000,
        batchSize: 8,
        log: (message, extra) => getLogger().info(message, extra),
      });
      return async () => {
        const result = await enrichmentWorker.tick();
        if (result.processed > 0) getLogger().info("company enrichment tick", result);
      };
    })(),
    // Meta Ad Library nightly indexing is off until it uses the official Meta token (no Apify for Meta).
    reconcileMarketing: async () => {
      if (process.env.MARKETING_POST_PUBLISHING_ENABLED === "true") {
        try {
          const result = await publishDuePosts({
            prisma,
            composio: async () =>
              (await integrationSettings.resolve("composio").catch(() => undefined)) ?? undefined,
            schemaGuard: marketingSchemaGuard,
            apiUrl: workerMediaBaseUrl || undefined,
            signingSecret: workerEncryptionKey || undefined,
            enabled: true,
          });
          if (result.published + result.missed + result.failed + result.uncertain > 0) {
            logger.info("marketing posts reconciled", result);
          }
        } catch (error) {
          logger.error("marketing reconciliation failed", error);
        }
      }

      if (
        process.env.MARKETING_ADS_DASHBOARD_ENABLED === "true" &&
        Date.now() - lastAdsSyncAt >= ADS_SYNC_INTERVAL_MS
      ) {
        lastAdsSyncAt = Date.now();
        try {
          const adsResult = await reconcileAdsAcrossSpaces({
            prisma,
            composio: async () =>
              (await integrationSettings.resolve("composio").catch(() => undefined)) ?? undefined,
            schemaGuard: marketingSchemaGuard,
          });
          if (adsResult.syncedAccounts > 0 || adsResult.rowsUpserted > 0) {
            logger.info("marketing ads reconciled", adsResult);
          }
        } catch (error) {
          logger.error("marketing ads reconciliation failed", error);
        }
      }

      if (
        process.env.INSTAGRAM_ENGAGEMENT_ENABLED === "true" &&
        Date.now() - lastIgEngagementAt >= IG_ENGAGEMENT_INTERVAL_MS
      ) {
        lastIgEngagementAt = Date.now();
        try {
          const spaces = await prisma.marketingChannel.findMany({
            where: { platform: "instagram", status: "connected" },
            distinct: ["spaceId"],
            select: { spaceId: true },
          });
          for (const { spaceId } of spaces) {
            await collectInstagramEngagement(
              {
                prisma,
                composio: async () =>
                  (await integrationSettings.resolve("composio").catch(() => undefined)) ??
                  undefined,
                apifyToken: () => new ApifySettings(prisma, secrets).resolve(),
                composioSchemaGuard: marketingSchemaGuard,
                monthlySpentUsdBeforeRun: (id, monthStart) =>
                  getMonthlyInstagramEngagementSpendUsd(prisma, id, monthStart),
                enabled: true,
                likesEnabled: process.env.INSTAGRAM_ENGAGEMENT_LIKES_ENABLED === "true",
              },
              spaceId,
            ).catch((error) =>
              logger.error("instagram engagement collection failed for space", error, { spaceId }),
            );
          }
        } catch (error) {
          logger.error("instagram engagement reconciliation failed", error);
        }
      }
    },
    prewarmRoutineComputer: async (botId) => {
      const bot = await prisma.bot.findUnique({
        where: { id: botId },
        select: { computerId: true, spaceId: true, userId: true, archivedAt: true },
      });
      if (!bot?.computerId || bot.archivedAt) return;
      const context = createAdapterContext(
        { userId: bot.userId, spaceId: bot.spaceId },
        botId,
        `prewarm:${botId}:${Date.now()}`,
      );
      if (process.env.COMPUTER_PREWARM_V2_ENABLED === "true") {
        const graphical = await lastRunUsedGraphicalTools(prisma, botId);
        triggerBackgroundComputerPrewarm({
          deps: { prisma, sandbox, home, jobs, events, dataDir },
          botId,
          computerId: bot.computerId,
          context: { ...context, signal: shutdown.signal },
          reason: "routine",
          graphical,
        });
        return;
      }
      await provisionComputer({ prisma, sandbox, home, jobs, events, dataDir }, bot.computerId, {
        ...context,
        signal: shutdown.signal,
      });
    },
  });
  const runDiscoverySafely = async () => {
    try {
      const runs = await runDiscovery();
      if (runs.length > 0) {
        logger.info("discovery rounds run", {
          rounds: runs.length,
          found: runs.reduce((total, run) => total + run.found, 0),
        });
      }
    } catch (error) {
      logger.error("discovery round failed", error);
    }
  };
  const unsubscribeDiscovery = await realtime
    .subscribe("discovery:run", () => {
      void runDiscoverySafely();
    })
    .catch(() => undefined);
  const unsubscribeFunnel = await realtime
    .subscribe(FUNNEL_EVENT_REALTIME_TOPIC, () => {
      void runFunnelTriggersSafely();
    })
    .catch(() => undefined);
  const unsubscribeCallIntelligence = await realtime
    .subscribe(CALL_INTELLIGENCE_REALTIME_TOPIC, (interactionId) => {
      if (typeof interactionId === "string" && interactionId.trim()) {
        void jobs
          .enqueue({ ...callAnalyzeJob(interactionId.trim()), keepExisting: true })
          .catch((error) => logger.error("call intelligence enqueue failed", error));
      }
    })
    .catch(() => undefined);
  let stopHealth: (() => Promise<void>) | undefined;
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    shutdown.abort();
    stopStallWatch();
    try {
      await stopHealth?.();
      await unsubscribeDiscovery?.();
      await unsubscribeFunnel?.();
      await unsubscribeCallIntelligence?.();
      await reconciler.stop();
      await jobHost.stop();
      await jobs.close();
      await secrets.close();
      await (await stopConfigWatch)?.();
      await realtime.close();
      await mcp.close();
      await prisma.$disconnect().catch(() => undefined);
      await pool.end().catch(() => undefined);
    } finally {
      await analytics?.flush();
      await shutdownPiTelemetry();
      await logger.flush({ timeoutMs: 2_000 });
    }
  };
  stopOnShutdownSignals(stop);
  // graphile-worker fires completeJob()/failJobs() without awaiting them. When
  // pool.connect() then hits Postgres 53300 or a saturated pool's checkout timeout,
  // that rejection is unhandled. Exiting on 53300 is a crash loop: Docker restarts
  // the process before Postgres has reaped the old backends. Exiting on a checkout
  // timeout aborts every active run over one transient stall. Stay up on those
  // rejections only — do not resume after uncaughtException (Node leaves the
  // process in an undefined state).
  process.on("uncaughtException", (error) => {
    logger.error("uncaughtException", error);
    void stop().finally(() => process.exit(1));
  });
  process.on("unhandledRejection", (reason) => {
    logger.error("unhandledRejection", reason);
    if (isTooManyDatabaseConnections(reason) || isPoolCheckoutTimeout(reason)) return;
    void stop().finally(() => process.exit(1));
  });

  // Direct runs may already be active while the scheduler waits for capacity.
  // Keep retrying without exiting; the handlers above drain them on shutdown.
  for (let attempt = 0; !stopping; attempt += 1) {
    try {
      await jobHost.start(jobHandlers);
      break;
    } catch (error) {
      if (stopping) return;
      if (!isTooManyDatabaseConnections(error)) {
        await stop();
        throw error;
      }
      logger.error("worker job host start waiting on database capacity", error);
      await sleep(databaseCapacityBackoffMs(attempt), undefined, { signal: shutdown.signal }).catch(
        () => undefined,
      );
    }
  }
  if (stopping) return;
  reconciler.start();
  stopHealth = startWorkerHealth(reconciler.lastCompletedAt);

  logger.info("worker ready", {
    degraded: secrets.describe().capabilities.degraded ?? false,
    poolMax,
    maintenanceConcurrency,
  });
}

// The worker only does cross-tenant work: job dispatch, reconcilers, leadership and
// realtime, all keyed by ids rather than a signed-in user. This is its one
// row-level security bypass; jobs re-enter it explicitly (see wakeup.ts).
runAsSystem("worker process", main).catch(async (error) => {
  logger.error("worker startup failed", error);
  await logger.flush({ timeoutMs: 2_000 });
  // jobHost.start retries 53300 without bound above, so a saturated Postgres at
  // that step does not reach here. Other startup failures still exit.
  process.exit(1);
});
