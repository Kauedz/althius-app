import type {
  AdapterContext,
  ConnectedConnector,
  ConnectorCall,
  ConnectorCatalogItem,
  ConnectorEvent,
  ConnectorMediaResolver,
  ConnectorProvider,
  ConnectorTool,
  ManagedConnectorProvider,
} from "@althius/adapter-kit";
import { ConnectorAuthUnavailableError } from "@althius/adapter-kit";
import { curatedConnector } from "@althius/core";
import { parseArtifactRef } from "@althius/core/node/artifact-url";
import { getLogger } from "@althius/logging";
import type { ConnectedAccountStatus, ToolRouterCreateSessionConfig } from "@composio/core";
import { Composio } from "@composio/core";
import { COMPOSIO_MULTI_EXECUTE_TOOL, composioToolBatch } from "./composio-batch.js";
import type { ToolkitDirectoryEntry } from "./composio-catalog-cache.js";
import {
  composioToolkitDirectory,
  createToolkitDirectoryCache,
  mergeCatalogWithConnected,
} from "./composio-catalog-cache.js";
import { isVitestRuntime } from "./test-runtime.js";

type SdkSession = Awaited<ReturnType<Composio["create"]>>;

export type ComposioSession = Pick<
  SdkSession,
  "sessionId" | "toolkits" | "tools" | "execute" | "authorize"
>;

/** The Composio SDK surface the connector uses; offline tests inject a stateful fake. */
export type ComposioClient = {
  create(userId: string, config: ToolRouterCreateSessionConfig): Promise<ComposioSession>;
  sessions: { use(sessionId: string): Promise<ComposioSession> };
  connectedAccounts: Pick<Composio["connectedAccounts"], "list" | "waitForConnection" | "delete">;
  files?: {
    upload(params: {
      file: File | string;
      toolSlug: string;
      toolkitSlug: string;
    }): Promise<{ name: string; mimetype: string; s3key: string }>;
  };
  tools?: {
    getRawComposioToolBySlug?(
      slug: string,
      options?: unknown,
      requestOptions?: { signal?: AbortSignal },
    ): Promise<{ inputParameters?: unknown }>;
  };
};

const COMPOSIO_READ_ONLY_META_TOOLS = new Set([
  "COMPOSIO_SEARCH_TOOLS",
  "COMPOSIO_GET_TOOL_SCHEMAS",
]);

/** Account states the user can only leave by reconnecting. */
const RECONNECT_STATUSES: ConnectedAccountStatus[] = ["EXPIRED", "INACTIVE", "FAILED", "REVOKED"];

export function isComposioEnabled(apiKey: string | undefined): boolean {
  return Boolean(apiKey) && !isVitestRuntime();
}

/**
 * Reads optional custom Composio OAuth auth config ids keyed by toolkit slug from
 * generic `COMPOSIO_AUTH_CONFIG_<TOOLKIT>` environment variables.
 */
export function authConfigsFromEnv(
  source: Record<string, string | undefined> = process.env,
): Record<string, string> {
  const configs: Record<string, string> = {};
  for (const [key, raw] of Object.entries(source)) {
    const match = /^COMPOSIO_AUTH_CONFIG_([A-Z0-9_]+)$/.exec(key);
    const trimmed = raw?.trim();
    if (match?.[1] && trimmed) {
      configs[match[1].toLowerCase()] = trimmed;
    }
  }
  return configs;
}

export function asConnectorTools(input: unknown): ConnectorTool[] {
  const items = Array.isArray(input)
    ? input
    : input && typeof input === "object" && Array.isArray((input as { items?: unknown }).items)
      ? ((input as { items: unknown[] }).items ?? [])
      : [];
  const tools: ConnectorTool[] = [];
  for (const item of items) {
    const mapped = mapOneTool(item);
    if (mapped) tools.push(mapped);
  }
  return tools;
}

function mapOneTool(item: unknown): ConnectorTool | undefined {
  if (!item || typeof item !== "object") return undefined;
  const raw = item as Record<string, unknown>;
  if (raw.type === "function" && raw.function && typeof raw.function === "object") {
    const fn = raw.function as Record<string, unknown>;
    const name = String(fn.name ?? "");
    if (!name) return undefined;
    return {
      name,
      description: String(fn.description ?? name),
      inputSchema: asObject(fn.parameters) ?? { type: "object", properties: {} },
      ...(COMPOSIO_READ_ONLY_META_TOOLS.has(name) ? { readOnly: true } : {}),
      batch: composioToolBatch(name),
      route: { connectorId: "composio", toolName: name },
    };
  }
  const name = String(raw.slug ?? raw.name ?? "");
  if (!name) return undefined;
  return {
    name,
    description: String(raw.description ?? name),
    inputSchema: asObject(raw.inputParameters) ??
      asObject(raw.inputSchema) ??
      asObject(raw.parameters) ?? { type: "object", properties: {} },
    ...(COMPOSIO_READ_ONLY_META_TOOLS.has(name) ? { readOnly: true } : {}),
    batch: composioToolBatch(name),
    route: { connectorId: "composio", toolName: name },
  };
}

function asObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export type ComposioCatalogItem = Omit<ConnectorCatalogItem, "connectorId">;

export interface ComposioProvider extends ManagedConnectorProvider {
  warmDirectory(): Promise<void>;
  listConnectedSlugs(userId: string): Promise<string[]>;
}

export function filterCatalog<T extends Pick<ComposioCatalogItem, "name" | "slug">>(
  items: T[],
  query: string,
): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return items;
  return items.filter(
    (item) => item.name.toLowerCase().includes(needle) || item.slug.toLowerCase().includes(needle),
  );
}

export async function collectPages<T>(
  fetchPage: (cursor?: string) => Promise<{ items: T[]; cursor?: string }>,
  maxPages = 200,
): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < maxPages; page += 1) {
    const result = await fetchPage(cursor);
    items.push(...result.items);
    if (!result.cursor) break;
    cursor = result.cursor;
  }
  return items;
}

function composioSlugKey(slug: string): string {
  return slug.trim().toLowerCase();
}

export function executeSessionKey(
  toolkits: string[],
  connectedAccounts: Record<string, string[]> = {},
): string {
  const unique = new Map<string, string>();
  for (const slug of toolkits) {
    const trimmed = slug.trim();
    const key = composioSlugKey(trimmed);
    if (key && !unique.has(key)) unique.set(key, trimmed);
  }
  const toolkitKey = [...unique.values()].sort().join(",");
  const accountKey = Object.entries(connectedAccounts)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([toolkit, ids]) => `${toolkit}:${[...new Set(ids)].sort().join(",")}`)
    .join(";");
  return accountKey ? `${toolkitKey}|${accountKey}` : toolkitKey;
}

/** Connected-account listings are per user and toolkit; this bounds a runaway cursor. */
const MAX_ACCOUNT_PAGES = 20;
/** Folder listings treat a missing path as the account root. */
const DROPBOX_FOLDER_LIST_TOOLS = new Set(["DROPBOX_LIST_FILES_IN_FOLDER", "DROPBOX_LIST_FOLDERS"]);

export type ComposioExecutionCall = {
  tool: string;
  args: Record<string, unknown>;
  account?: string;
};

/**
 * `COMPOSIO_MULTI_EXECUTE_TOOL` nests each tool under `tools[]`. Dropbox folder
 * listing reads `arguments.path` and otherwise returns the account root, so a
 * path passed beside `arguments` or as a JSON string never selects the folder.
 * Those listing tools run directly with the folder path on the listing call.
 */
export function expandComposioMultiExecute(
  tool: string,
  args: Record<string, unknown>,
): ComposioExecutionCall[] {
  if (tool !== COMPOSIO_MULTI_EXECUTE_TOOL || !Array.isArray(args.tools)) {
    return [{ tool, args }];
  }
  const calls: ComposioExecutionCall[] = [];
  let pending: unknown[] = [];
  const flushPending = () => {
    if (pending.length === 0) return;
    calls.push({ tool, args: { ...args, tools: pending } });
    pending = [];
  };
  for (const item of args.tools) {
    const listing = dropboxFolderListCall(item);
    if (listing) {
      flushPending();
      calls.push(listing);
    } else {
      pending.push(item);
    }
  }
  flushPending();
  if (calls.length === 0 || (calls.length === 1 && calls[0]?.tool === tool)) {
    return [{ tool, args }];
  }
  return calls;
}

/** Composio tool slugs are prefixed with their toolkit slug, including multi-execute items. */
function callUsesToolkit(call: ConnectorCall, toolkit: string): boolean {
  const prefix = `${composioSlugKey(toolkit)}_`;
  const tools = Array.isArray(call.args?.tools) ? call.args.tools : [];
  const slugs = [
    call.tool,
    ...tools.map((item) =>
      item && typeof item === "object" ? (item as { tool_slug?: unknown }).tool_slug : undefined,
    ),
  ];
  return slugs.some((slug) => typeof slug === "string" && composioSlugKey(slug).startsWith(prefix));
}

function accountIsPinned(
  connectedAccounts: Record<string, string[]>,
  tool: string,
  account: string,
): boolean {
  const toolKey = composioSlugKey(tool);
  return Object.entries(connectedAccounts).some(
    ([toolkit, ids]) => toolKey.startsWith(`${composioSlugKey(toolkit)}_`) && ids.includes(account),
  );
}

function dropboxFolderListCall(item: unknown): ComposioExecutionCall | undefined {
  if (!item || typeof item !== "object" || Array.isArray(item)) return undefined;
  const record = item as Record<string, unknown>;
  const slug = typeof record.tool_slug === "string" ? record.tool_slug.trim() : "";
  if (!slug || !DROPBOX_FOLDER_LIST_TOOLS.has(slug.toUpperCase())) return undefined;
  const toolArgs = objectArguments(record.arguments);
  if (!toolArgs) {
    throw new Error("Dropbox folder listing arguments must be a JSON object.");
  }
  const path = nonEmptyPath(record.path);
  if (path && !nonEmptyPath(toolArgs.path)) toolArgs.path = path;
  const account = typeof record.account === "string" ? record.account.trim() : "";
  return account ? { tool: slug, args: toolArgs, account } : { tool: slug, args: toolArgs };
}

function objectArguments(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return {};
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return { ...(parsed as Record<string, unknown>) };
      }
    } catch {
      return undefined;
    }
    return undefined;
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return { ...(value as Record<string, unknown>) };
  }
  return {};
}

function nonEmptyPath(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export type PluginConnectionRow = {
  id: string;
  provider: string;
  status: string;
  displayName: string;
  providerRef?: string | null;
};

export type ComposioConnectionRow = PluginConnectionRow;

export type ActiveComposioAccount = {
  id: string;
  externalId?: string;
};

export type LiveConnectionReconcilePlan = {
  connectUpdates: Array<{ id: string; providerRef?: string }>;
  revokeIds: string[];
  errorIds: string[];
};

export function isConcreteProviderRef(ref: string | null | undefined, provider: string): boolean {
  const trimmed = ref?.trim();
  if (!trimmed) return false;
  return composioSlugKey(trimmed) !== composioSlugKey(provider);
}

export function needsLivePluginSync(rows: { status: string }[]): boolean {
  return rows.some((row) => row.status === "pending" || row.status === "error");
}

export function mergeConnectedPlugins(
  rows: { provider: string; displayName: string; status?: string }[],
  liveSlugs: string[],
): { provider: string; displayName: string }[] {
  const live = new Set(liveSlugs.map((slug) => composioSlugKey(slug)).filter(Boolean));
  const byProvider = new Map<string, { provider: string; displayName: string }>();
  for (const row of rows) {
    if (!row.provider) continue;
    const include =
      row.status === "connected" ||
      row.status === undefined ||
      ((row.status === "pending" || row.status === "error") &&
        live.has(composioSlugKey(row.provider)));
    if (!include) continue;
    const current = byProvider.get(composioSlugKey(row.provider));
    if (!current || composioSlugKey(current.displayName) === composioSlugKey(current.provider)) {
      byProvider.set(composioSlugKey(row.provider), {
        provider: row.provider,
        displayName: row.displayName,
      });
    }
  }
  return [...byProvider.values()];
}

/** Reuse a revoked/error row only when this provider has no live sibling. */
export function pickReusableConnection<T extends { id: string; status: string }>(
  rows: T[],
): T | undefined {
  if (rows.some((row) => row.status === "connected" || row.status === "pending")) {
    return undefined;
  }
  return rows.find((row) => row.status === "revoked" || row.status === "error");
}

export function planLiveConnectionSync(
  rows: PluginConnectionRow[],
  liveSlugs: string[],
): { connectIds: string[]; revokeIds: string[] } {
  const live = new Set(liveSlugs.map(composioSlugKey).filter(Boolean));
  const connectIds: string[] = [];
  const connectedProviders = new Set(
    rows.filter((row) => row.status === "connected").map((row) => composioSlugKey(row.provider)),
  );
  for (const slug of live) {
    if (connectedProviders.has(slug)) continue;
    const matches = rows.filter((row) => composioSlugKey(row.provider) === slug);
    // Recover in-flight pending/error rows only. A revoked sibling stays
    // revoked even when another row (or the upstream listing) is live for
    // the same slug — reviving it would reattach a dead providerRef.
    const reusable = matches.find((row) => row.status === "pending" || row.status === "error");
    if (!reusable) continue;
    connectIds.push(reusable.id);
    connectedProviders.add(slug);
  }
  const connectIdSet = new Set(connectIds);
  // Providers that already have a connected row before this sync. Extra pending
  // rows for those providers are additional-account attempts, not abandoned
  // first connects — keep them. Concurrent pendings with no connected row yet
  // still collapse to one connect + revoke the rest.
  const previouslyConnected = new Set(
    rows.filter((row) => row.status === "connected").map((row) => composioSlugKey(row.provider)),
  );
  const revokeIds = rows
    .filter((row) => {
      if (row.status !== "pending" && row.status !== "error") return false;
      if (connectIdSet.has(row.id)) return false;
      // Keep only in-flight additional-account pendings; clear abandoned errors
      // so live sync does not keep re-listing forever after a failed attempt.
      if (row.status === "pending" && previouslyConnected.has(composioSlugKey(row.provider))) {
        return false;
      }
      return true;
    })
    .map((row) => row.id);
  return { connectIds, revokeIds };
}

export function reconcileComposioConnectionPlan(
  rows: ComposioConnectionRow[],
  input: {
    liveSlugs: string[];
    activeAccounts?: ActiveComposioAccount[] | null;
    reconnectRefs?: string[];
  },
): LiveConnectionReconcilePlan {
  const activeAccounts = Array.isArray(input.activeAccounts) ? input.activeAccounts : null;
  const activeIds = activeAccounts
    ? new Set(activeAccounts.map((account) => account.id.trim()).filter(Boolean))
    : null;
  const reconnectSet = new Set(
    (input.reconnectRefs ?? []).map((ref) => ref.trim()).filter(Boolean),
  );
  const errorIds = rows
    .filter((row) => {
      if (row.status !== "connected") return false;
      if (!isConcreteProviderRef(row.providerRef, row.provider)) return false;
      const ref = row.providerRef!.trim();
      return reconnectSet.has(ref) || (activeIds !== null && !activeIds.has(ref));
    })
    .map((row) => row.id);
  const errorIdSet = new Set(errorIds);
  // Only providers the remote reports live are synced: a pending connect for another provider is
  // still waiting on its sign-in and must not be revoked by this catalog load.
  const live = new Set(input.liveSlugs.map(composioSlugKey).filter(Boolean));
  const sync = planLiveConnectionSync(
    rows.filter((row) => live.has(composioSlugKey(row.provider))),
    input.liveSlugs,
  );
  if (!activeAccounts || !activeIds) {
    return {
      connectUpdates: sync.connectIds.map((id) => ({ id })),
      revokeIds: sync.revokeIds,
      errorIds,
    };
  }
  const hasSlugMetadata = activeAccounts.some((account) => Boolean(account.externalId?.trim()));
  const claimedIds = new Set<string>();
  const rowsById = new Map(rows.map((row) => [row.id, row]));
  const connectSet = new Set(sync.connectIds);
  for (const row of rows) {
    if (row.status === "revoked" || errorIdSet.has(row.id) || connectSet.has(row.id)) continue;
    if (!isConcreteProviderRef(row.providerRef, row.provider)) continue;
    const ref = row.providerRef!.trim();
    if (activeIds.has(ref)) claimedIds.add(ref);
  }
  const connectUpdates: Array<{ id: string; providerRef?: string }> = [];
  for (const id of sync.connectIds) {
    const row = rowsById.get(id);
    if (!row) continue;
    const currentRef = row.providerRef?.trim();
    const concrete = isConcreteProviderRef(currentRef, row.provider);
    if (concrete && currentRef && activeIds.has(currentRef)) {
      claimedIds.add(currentRef);
      connectUpdates.push({ id });
      continue;
    }
    if (hasSlugMetadata) {
      const providerKey = composioSlugKey(row.provider);
      const unclaimed = activeAccounts.find(
        (account) =>
          account.externalId &&
          composioSlugKey(account.externalId) === providerKey &&
          !claimedIds.has(account.id.trim()),
      );
      if (unclaimed) {
        const nextId = unclaimed.id.trim();
        claimedIds.add(nextId);
        connectUpdates.push({ id, providerRef: nextId });
        continue;
      }
      if (concrete) continue;
    }
    connectUpdates.push({ id });
  }
  return { connectUpdates, revokeIds: sync.revokeIds, errorIds };
}

export class ComposioConnector implements ComposioProvider {
  private client: ComposioClient | undefined;
  private readonly apiKey: string | undefined;
  /** An injected client has its own catalog, so it must not share the process-wide cache. */
  private readonly directoryCache: typeof composioToolkitDirectory;
  private readonly toolSchemaCache = new Map<string, Record<string, unknown> | null>();
  readonly authConfigs: Record<string, string>;
  private readonly offers: (slug: string) => boolean;

  constructor(
    options: {
      apiKey?: string;
      client?: ComposioClient;
      authConfigs?: Record<string, string>;
      /** The apps the catalog offers and lets a user start connecting; the curated list unless given. */
      offers?: (slug: string) => boolean;
    } = {},
  ) {
    this.offers = options.offers ?? ((slug) => Boolean(curatedConnector(slug)));
    this.apiKey = options.apiKey;
    this.client = options.client;
    this.authConfigs = options.authConfigs ?? (options.client ? {} : authConfigsFromEnv());
    this.directoryCache = options.client ? createToolkitDirectoryCache() : composioToolkitDirectory;
  }
  private readonly catalogSessions = new Map<string, string>();
  private readonly executeSessions = new Map<string, { sessionId: string; key: string }>();

  invalidateUserSessions(userId: string): void {
    this.catalogSessions.delete(userId);
    this.executeSessions.delete(userId);
  }

  describe() {
    return {
      id: "composio",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: { discover: true, oauth: true, secretsBrokered: true },
    };
  }

  async sessionFor(userId: string): Promise<ComposioSession> {
    const composio = this.sdk();
    const existing = this.catalogSessions.get(userId);
    if (existing) {
      try {
        return await composio.sessions.use(existing);
      } catch {
        this.catalogSessions.delete(userId);
      }
    }
    const session = await composio.create(userId, {
      manageConnections: false,
      sandbox: { enable: false },
      ...(Object.keys(this.authConfigs).length > 0 ? { authConfigs: this.authConfigs } : {}),
    });
    this.catalogSessions.set(userId, session.sessionId);
    return session;
  }

  /**
   * A toolkit whose every pinned account is no longer ACTIVE is left out of the
   * session: without a pin Composio would act as the user's newest active
   * account for that toolkit, which may be a different mailbox or workspace.
   */
  private async sessionForExecute(
    userId: string,
    connections: ConnectedConnector[],
  ): Promise<{
    session?: ComposioSession;
    reconnect: string[];
    connectedAccounts: Record<string, string[]>;
  }> {
    const requested = await this.canonicalizeToolkits(
      connections.map((connection) => connection.externalId),
    );
    const canonicalByKey = new Map(requested.map((toolkit) => [composioSlugKey(toolkit), toolkit]));
    const liveAccountIds = await this.listActiveAccountIds(userId, requested);
    const pinnedToolkits = new Set<string>();
    const accountIdsByToolkit = new Map<string, Set<string>>();
    for (const connection of connections) {
      const accountId = connection.providerRef?.trim();
      if (!accountId) continue;
      // No-auth and legacy rows store the toolkit slug rather than a remote
      // connected-account id. Only concrete account ids can scope a session.
      if (composioSlugKey(accountId) === composioSlugKey(connection.externalId)) continue;
      const toolkit = canonicalByKey.get(composioSlugKey(connection.externalId));
      if (!toolkit) continue;
      pinnedToolkits.add(toolkit);
      // Drop refs the provider no longer lists as ACTIVE so a revoked sibling
      // with a deleted account cannot fail the whole tool-router session.
      if (liveAccountIds && !liveAccountIds.has(accountId)) continue;
      const ids = accountIdsByToolkit.get(toolkit) ?? new Set<string>();
      ids.add(accountId);
      accountIdsByToolkit.set(toolkit, ids);
    }
    const reconnect = [...pinnedToolkits].filter((toolkit) => !accountIdsByToolkit.has(toolkit));
    const toolkits = requested.filter((toolkit) => !reconnect.includes(toolkit));
    const connectedAccounts: Record<string, string[]> = {};
    for (const [toolkit, ids] of accountIdsByToolkit) {
      connectedAccounts[toolkit] = [...ids].sort();
    }
    if (toolkits.length === 0) return { reconnect, connectedAccounts };
    const key = executeSessionKey(toolkits, connectedAccounts);
    const composio = this.sdk();
    const existing = this.executeSessions.get(userId);
    if (existing?.key === key) {
      try {
        return {
          session: await composio.sessions.use(existing.sessionId),
          reconnect,
          connectedAccounts,
        };
      } catch {
        this.executeSessions.delete(userId);
      }
    }
    // Non-multi-account sessions cap connectedAccounts at one id per toolkit.
    // requireExplicitSelection would also break single-account / no-auth
    // execute paths that do not pass an account parameter.
    const needsMultiAccount = Object.values(connectedAccounts).some((ids) => ids.length >= 2);
    const session = await composio.create(userId, {
      manageConnections: false,
      sandbox: { enable: false },
      toolkits,
      ...(Object.keys(this.authConfigs).length > 0 ? { authConfigs: this.authConfigs } : {}),
      ...(Object.keys(connectedAccounts).length > 0 ? { connectedAccounts } : {}),
      ...(needsMultiAccount
        ? {
            multiAccount: {
              enable: true,
              maxAccountsPerToolkit: 10,
              requireExplicitSelection: true,
            },
          }
        : {}),
    });
    this.executeSessions.set(userId, { sessionId: session.sessionId, key });
    return { session, reconnect, connectedAccounts };
  }

  async catalog(context: AdapterContext, query?: string): Promise<ConnectorCatalogItem[]> {
    const [directory, connected] = await Promise.all([
      this.directory(),
      this.listConnectedSlugs(context.userId),
    ]);
    // Only curated apps are offered, plus any app this user already connected.
    const offered = mergeCatalogWithConnected(directory, connected).filter(
      (item) => item.connected || this.offers(item.slug),
    );
    return filterCatalog(offered, query ?? "").map((item) => {
      const curated = curatedConnector(item.slug);
      return {
        ...item,
        connectorId: "composio",
        category: curated?.category ?? null,
        description: curated?.description ?? null,
      };
    });
  }

  async warmDirectory(): Promise<void> {
    await this.directory();
  }

  private async canonicalizeToolkits(toolkits: string[]): Promise<string[]> {
    const directory = await this.directory().catch(() => []);
    const canonical = new Map(directory.map((item) => [composioSlugKey(item.slug), item.slug]));
    const unique = new Map<string, string>();
    for (const toolkit of toolkits) {
      const trimmed = toolkit.trim();
      const key = composioSlugKey(trimmed);
      if (key && !unique.has(key)) {
        unique.set(key, canonical.get(key) ?? trimmed.toUpperCase());
      }
    }
    return [...unique.values()].sort();
  }

  private async directory(): Promise<ToolkitDirectoryEntry[]> {
    return this.directoryCache.get(() => this.loadDirectory());
  }

  private async loadDirectory(): Promise<ToolkitDirectoryEntry[]> {
    const session = await this.sessionFor("__althius_catalog__");
    const toolkits = await collectPages((cursor) => session.toolkits({ limit: 50, cursor }));
    return toolkits.map((toolkit) => ({
      slug: toolkit.slug,
      name: toolkit.name,
      logo: toolkit.logo ?? null,
      noAuth: Boolean(toolkit.isNoAuth),
    }));
  }

  async listConnectedSlugs(userId: string): Promise<string[]> {
    const session = await this.sessionFor(userId);
    const connected = await collectPages((cursor) =>
      session.toolkits({ isConnected: true, limit: 50, cursor }),
    );
    return connected
      .filter((toolkit) => toolkit.connection?.isActive || toolkit.isNoAuth)
      .map((toolkit) => toolkit.slug);
  }

  async listConnectedExternalIds(context: AdapterContext): Promise<string[]> {
    return this.listConnectedSlugs(context.userId);
  }

  async listReconnectRefs(context: AdapterContext): Promise<string[]> {
    return this.accountIds(context.userId, [], RECONNECT_STATUSES, { signal: context.signal });
  }

  async listActiveAccounts(
    context: AdapterContext,
  ): Promise<Array<{ id: string; externalId?: string }>> {
    return this.listAccounts(context.userId, [], ["ACTIVE"], { signal: context.signal });
  }

  async prepareCallMedia(
    call: ConnectorCall,
    media: ConnectorMediaResolver,
    context: AdapterContext,
  ): Promise<Record<string, unknown> | undefined> {
    const args = call.args ?? {};
    const connectedToolkits = connectedComposioConnections(context).map((c) => c.externalId);
    if (call.tool === COMPOSIO_MULTI_EXECUTE_TOOL && Array.isArray(args.tools)) {
      let changed = false;
      const tools = await Promise.all(
        args.tools.map(async (item) => {
          if (!item || typeof item !== "object" || Array.isArray(item)) return item;
          const record = item as Record<string, unknown>;
          const slug = typeof record.tool_slug === "string" ? record.tool_slug.trim() : "";
          const rawArgs = asObject(record.arguments);
          if (!slug || !rawArgs) return item;
          const toolkitSlug = inferToolkitSlug(slug, connectedToolkits);
          const resolvedArgs = await this.resolveMediaObject(
            rawArgs,
            slug,
            toolkitSlug,
            media,
            context.signal,
          );
          if (!resolvedArgs) return item;
          changed = true;
          return { ...record, arguments: resolvedArgs };
        }),
      );
      return changed ? { ...args, tools } : undefined;
    }
    const toolkitSlug = inferToolkitSlug(call.tool, connectedToolkits);
    return this.resolveMediaObject(args, call.tool, toolkitSlug, media, context.signal);
  }

  private async resolveMediaObject(
    args: Record<string, unknown>,
    toolSlug: string,
    toolkitSlug: string,
    media: ConnectorMediaResolver,
    signal: AbortSignal,
  ): Promise<Record<string, unknown> | undefined> {
    let changed = false;
    const entries = await Promise.all(
      Object.entries(args).map(async ([key, value]) => {
        const resolved = await this.resolveMediaValue(
          value,
          key,
          toolSlug,
          toolkitSlug,
          media,
          signal,
        );
        if (resolved !== value) changed = true;
        return [key, resolved] as const;
      }),
    );
    return changed ? Object.fromEntries(entries) : undefined;
  }

  private async resolveMediaValue(
    value: unknown,
    fieldKey: string,
    toolSlug: string,
    toolkitSlug: string,
    media: ConnectorMediaResolver,
    signal: AbortSignal,
  ): Promise<unknown> {
    if (typeof value === "string") {
      const artifactId = parseArtifactRef(value);
      if (!artifactId) return value;
      const expectsStagedObject =
        !/(?:url|uri|link)$/i.test(fieldKey) &&
        Boolean(this.sdk().files?.upload) &&
        (await this.isFileUploadableField(toolSlug, fieldKey, signal));
      if (expectsStagedObject) {
        const attachment = await media.readAttachment(value);
        if (!attachment) {
          throw new Error(`Attached file ${JSON.stringify(value)} could not be read.`);
        }
        return this.uploadAttachmentToComposio(attachment, toolSlug, toolkitSlug);
      }
      const format = isSocialImageField(toolSlug, toolkitSlug, fieldKey) ? "jpeg" : undefined;
      const signed = media.signArtifactUrl?.(artifactId, format ? { format } : undefined);
      if (!signed) {
        throw new Error(
          `Cannot pass local file ${JSON.stringify(value)} as URL parameter "${fieldKey}": public artifact download URL is unavailable.`,
        );
      }
      return signed;
    }
    if (Array.isArray(value)) {
      let changed = false;
      const items = await Promise.all(
        value.map(async (item) => {
          const next = await this.resolveMediaValue(
            item,
            fieldKey,
            toolSlug,
            toolkitSlug,
            media,
            signal,
          );
          if (next !== item) changed = true;
          return next;
        }),
      );
      return changed ? items : value;
    }
    if (value && typeof value === "object") {
      const record = value as Record<string, unknown>;
      const s3key = typeof record.s3key === "string" ? record.s3key.trim() : "";
      if (s3key && parseArtifactRef(s3key)) {
        const attachment = await media.readAttachment(s3key);
        if (!attachment) {
          throw new Error(`Attached file ${JSON.stringify(s3key)} could not be read.`);
        }
        const fileName =
          typeof record.name === "string" && record.name.trim()
            ? record.name.trim()
            : attachment.name;
        const mimeType =
          typeof record.mimetype === "string" && record.mimetype.trim()
            ? record.mimetype.trim()
            : attachment.mimeType;
        return this.uploadAttachmentToComposio(
          { ...attachment, name: fileName, mimeType },
          toolSlug,
          toolkitSlug,
        );
      }
      return (await this.resolveMediaObject(record, toolSlug, toolkitSlug, media, signal)) ?? value;
    }
    return value;
  }

  private async uploadAttachmentToComposio(
    attachment: { name: string; mimeType: string; bytes: Uint8Array },
    toolSlug: string,
    toolkitSlug: string,
  ): Promise<{ name: string; mimetype: string; s3key: string }> {
    const files = this.sdk().files;
    if (!files?.upload) {
      throw new Error(`Composio file upload is unavailable for ${toolSlug}.`);
    }
    const bytes = new Uint8Array(attachment.bytes);
    const file = new File([bytes], attachment.name, { type: attachment.mimeType });
    const uploaded = await files.upload({ file, toolSlug, toolkitSlug });
    return {
      name: uploaded.name || attachment.name,
      mimetype: uploaded.mimetype || attachment.mimeType,
      s3key: uploaded.s3key,
    };
  }

  private async isFileUploadableField(
    toolSlug: string,
    fieldKey: string,
    signal: AbortSignal,
  ): Promise<boolean> {
    let schema = this.toolSchemaCache.get(toolSlug);
    if (schema === undefined) {
      const lookup = this.sdk().tools?.getRawComposioToolBySlug;
      if (!lookup) return false;
      try {
        const raw = await lookup.call(this.sdk().tools, toolSlug, undefined, { signal });
        schema = asObject(raw?.inputParameters) ?? null;
        if (this.toolSchemaCache.size >= 200) this.toolSchemaCache.clear();
        this.toolSchemaCache.set(toolSlug, schema);
      } catch {
        return false;
      }
    }
    if (!schema) return false;
    const props = asObject(schema.properties);
    const prop = asObject(props?.[fieldKey]);
    if (!prop) return false;
    if (prop.file_uploadable === true) return true;
    const nested = asObject(prop.properties);
    return Boolean(nested?.s3key);
  }

  async discoverTools(context: AdapterContext): Promise<ConnectorTool[]> {
    const connections = connectedComposioConnections(context);
    if (connections.length === 0) return [];
    const { session } = await this.sessionForExecute(context.userId, connections);
    if (!session) return [];
    return asConnectorTools(await session.tools());
  }

  async *execute(call: ConnectorCall, context: AdapterContext): AsyncIterable<ConnectorEvent> {
    const executed = [];
    try {
      const { session, reconnect, connectedAccounts } = await this.sessionForExecute(
        context.userId,
        connectedComposioConnections(context),
      );
      const stale = reconnect.find((toolkit) => callUsesToolkit(call, toolkit));
      if (stale) {
        getLogger().warn("composio connected accounts need reconnect", {
          "composio.toolkits": stale,
        });
        yield {
          type: "error",
          message: `The ${stale} connection is no longer active. Ask the user to reconnect ${stale}.`,
        };
        return;
      }
      if (!session) {
        yield { type: "error", message: "No active Composio connection for this tool." };
        return;
      }
      const planned = expandComposioMultiExecute(call.tool, call.args ?? {});
      const unpinned = planned.find(
        (item) => item.account && !accountIsPinned(connectedAccounts, item.tool, item.account),
      );
      if (unpinned) {
        yield {
          type: "error",
          message: `The account requested for ${unpinned.tool} is not connected to this workspace.`,
        };
        return;
      }
      for (const item of planned) {
        const result = await session.execute(
          item.tool,
          item.args,
          item.account ? { account: item.account } : undefined,
        );
        if (result.error) {
          const logIds = collectLogIds(executed);
          yield {
            type: "error",
            message: sanitizeComposioError(composioResultError(result.error, result.data)),
            ...(logIds.length > 0 ? { logIds } : {}),
          };
          return;
        }
        executed.push(result);
      }
      const result =
        executed.length === 1
          ? executed[0]!
          : { data: executed.map((item) => item.data), error: null };
      const logIds = collectLogIds(executed.length === 1 ? result : executed);
      const logId = logIds[0] ?? "";
      yield {
        type: "result",
        data: {
          data: sanitizePayload(result.data),
          logId,
          ...(logIds.length > 1 ? { logIds: logIds.slice(1).map((id) => ({ logId: id })) } : {}),
        },
      };
    } catch (error) {
      const logIds = collectLogIds(executed);
      yield {
        type: "error",
        message: sanitizeComposioError(error),
        ...(logIds.length > 0 ? { logIds } : {}),
      };
    }
  }

  async begin(
    request: { provider: string; redirectUrl: string },
    context: AdapterContext,
  ): Promise<{ authorizationUrl: string | null; state: string }> {
    if (!this.offers(request.provider)) {
      const connected = await this.listConnectedSlugs(context.userId);
      const wanted = composioSlugKey(request.provider);
      if (!connected.some((slug) => composioSlugKey(slug) === wanted)) {
        throw new Error("This app is not available in the catalog.");
      }
    }
    const session = await this.sessionFor(context.userId);
    try {
      const connectionRequest = await session.authorize(request.provider, {
        callbackUrl: request.redirectUrl,
      });
      this.invalidateUserSessions(context.userId);
      if (!connectionRequest.redirectUrl) {
        const account = await connectionRequest.waitForConnection(20_000).catch(() => undefined);
        return {
          authorizationUrl: null,
          state: account?.id || connectionRequest.id || request.provider,
        };
      }
      return {
        authorizationUrl: connectionRequest.redirectUrl,
        state: connectionRequest.id || request.provider,
      };
    } catch (error) {
      if (isNoAuthToolkitError(error)) {
        return { authorizationUrl: null, state: request.provider };
      }
      if (isNoManagedAuthError(error)) {
        throw new ConnectorAuthUnavailableError({ cause: sanitizeComposioError(error) });
      }
      throw new Error(sanitizeComposioError(error));
    }
  }

  async connectionReady(context: AdapterContext, slug: string): Promise<boolean> {
    const session = await this.sessionFor(context.userId);
    const page = await session.toolkits({ search: slug, limit: 50 });
    const match = page.items.find((item) => composioSlugKey(item.slug) === composioSlugKey(slug));
    if (!match) return false;
    return Boolean(match.connection?.isActive) || Boolean(match.isNoAuth);
  }

  async complete(
    request: { state: string; code?: string },
    context: AdapterContext,
  ): Promise<{ connectionRef: string }> {
    this.invalidateUserSessions(context.userId);
    return { connectionRef: request.state };
  }

  async revoke(connectionRef: string, context: AdapterContext): Promise<void> {
    // Legacy rows may store a toolkit slug. Begin's browser OAuth state may be a
    // connection-request id. Resolve either to a concrete connected-account id
    // before delete — never pass a raw request id to connectedAccounts.delete.
    const requestOptions = { signal: context.signal };
    let accountId: string | undefined;
    try {
      const listed = await this.listConnectedAccountIds(
        context.userId,
        connectionRef,
        requestOptions,
      );
      accountId = listed[0];
      if (!accountId) {
        try {
          const account = await this.sdk().connectedAccounts.waitForConnection(
            connectionRef,
            20_000,
          );
          accountId = account?.id;
        } catch {
          // Not a resolvable request id; fall through to treat ref as an account id.
        }
      }
    } catch (error) {
      // Resolution failed before any DELETE — mark so callers can restore local retry state.
      if (error && typeof error === "object") {
        (error as { remoteRevokePreDelete?: boolean }).remoteRevokePreDelete = true;
      }
      throw error;
    }
    try {
      await this.sdk().connectedAccounts.delete(accountId ?? connectionRef, requestOptions);
    } catch (error) {
      // Already deleted upstream: the revoke goal is met.
      if (!isComposioNotFoundError(error)) throw error;
    } finally {
      this.invalidateUserSessions(context.userId);
    }
  }

  async connectedAccountId(userId: string, slug: string): Promise<string | undefined> {
    const ids = await this.listConnectedAccountIds(userId, slug);
    return ids[0];
  }

  private async listActiveAccountIds(
    userId: string,
    toolkits: string[],
  ): Promise<Set<string> | null> {
    try {
      // A successful list is the allowlist, including empty. Only a thrown
      // lookup leaves filtering skipped so an outage does not strip every pin.
      return new Set(await this.accountIds(userId, toolkits, ["ACTIVE"]));
    } catch {
      return null;
    }
  }

  async listConnectedAccountIds(
    userId: string,
    slug: string,
    requestOptions?: { signal?: AbortSignal },
  ): Promise<string[]> {
    try {
      const ids = await this.accountIds(userId, [slug], ["ACTIVE"], requestOptions);
      if (ids.length > 0) return ids;
    } catch {
      // List may be unavailable; fall through to toolkit metadata.
    }
    if (requestOptions?.signal?.aborted) {
      throw requestOptions.signal.reason instanceof Error
        ? requestOptions.signal.reason
        : new Error("Aborted");
    }
    const session = await this.sessionFor(userId);
    const toolkits = await collectPages(
      (cursor) => session.toolkits({ isConnected: true, limit: 50, cursor }),
      MAX_ACCOUNT_PAGES,
    );
    const id = toolkits.find(
      (item) =>
        composioSlugKey(item.slug) === composioSlugKey(slug) && item.connection?.isActive === true,
    )?.connection?.connectedAccount?.id;
    return id ? [id] : [];
  }

  private async accountIds(
    userId: string,
    toolkits: string[],
    statuses: ConnectedAccountStatus[],
    requestOptions?: { signal?: AbortSignal },
  ): Promise<string[]> {
    const accounts = await this.listAccounts(userId, toolkits, statuses, requestOptions);
    return accounts.map((item) => item.id);
  }

  private async listAccounts(
    userId: string,
    toolkits: string[],
    statuses: ConnectedAccountStatus[],
    requestOptions?: { signal?: AbortSignal },
  ): Promise<ActiveComposioAccount[]> {
    const accounts = await collectPages(async (cursor) => {
      const page = await this.sdk().connectedAccounts.list(
        {
          userIds: [userId],
          ...(toolkits.length > 0 ? { toolkitSlugs: toolkits } : {}),
          statuses,
          ...(cursor ? { cursor } : {}),
        },
        requestOptions,
      );
      return { items: page.items ?? [], cursor: page.nextCursor ?? undefined };
    }, MAX_ACCOUNT_PAGES);
    return accounts.flatMap((item) => {
      if (!item?.id) return [];
      const toolkit = (item as { toolkit?: { slug?: unknown } }).toolkit?.slug;
      return [
        {
          id: item.id,
          ...(typeof toolkit === "string" && toolkit.trim() ? { externalId: toolkit.trim() } : {}),
        },
      ];
    });
  }

  /**
   * Cancel an in-flight browser OAuth authorization by its connection-request id.
   * Composio uses the connected-account nanoid as the request id (INITIATED until
   * OAuth finishes); deleting it invalidates the authorization URL so a revoke-win
   * cannot leave an untracked remote after the user completes the orphaned link.
   */
  async cancelAuthorizationRequest(requestId: string, context: AdapterContext): Promise<void> {
    const id = requestId.trim();
    if (!id) return;
    // Connection-request ids are connected-account nanoids. Delete directly so a
    // revoke-win begin does not wait for OAuth to finish, and the authorization
    // URL cannot later create an untracked remote. Ignore missing ids.
    try {
      await this.sdk().connectedAccounts.delete(id, { signal: context.signal });
    } catch (error) {
      if (!isComposioNotFoundError(error)) throw error;
    } finally {
      this.invalidateUserSessions(context.userId);
    }
  }

  /**
   * Map a begin() state (connection-request id, account id, or provider slug) to
   * the connected-account id revoke must delete. Prefer unused remotes so a
   * second Gmail connect does not reuse the first account's id.
   */
  async resolveConnectedAccountId(
    userId: string,
    slug: string,
    currentRef: string | null | undefined,
    excludeIds: string[] = [],
    _spaceId?: string,
  ): Promise<string | undefined> {
    const excluded = new Set(excludeIds.filter(Boolean));
    const current = currentRef?.trim() || undefined;
    const slugKey = composioSlugKey(slug);

    if (current && composioSlugKey(current) !== slugKey) {
      try {
        const account = await this.sdk().connectedAccounts.waitForConnection(current, 20_000);
        if (account?.id && !excluded.has(account.id)) return account.id;
      } catch {
        // Request id could not be resolved. Do not fall back to another connected
        // account — that can attach a sibling's remote identity to this row.
      }
      return undefined;
    }

    const ids = await this.listConnectedAccountIds(userId, slug);
    if (current && ids.includes(current) && !excluded.has(current)) return current;
    return ids.find((id) => !excluded.has(id));
  }

  private sdk(): ComposioClient {
    this.client ??= new Composio(this.apiKey ? { apiKey: this.apiKey } : undefined);
    return this.client;
  }
}

function isSocialImageField(toolSlug: string, toolkitSlug: string, fieldKey: string): boolean {
  const tool = toolSlug.toLowerCase();
  const toolkit = toolkitSlug.toLowerCase();
  const isSocial =
    toolkit === "instagram" ||
    toolkit === "linkedin" ||
    toolkit === "facebook" ||
    tool.startsWith("instagram_") ||
    tool.startsWith("linkedin_") ||
    tool.startsWith("facebook_");
  if (!isSocial) return false;
  const key = fieldKey.toLowerCase();
  if (/(?:video|audio|caption|text|title|description|message)/.test(key)) return false;
  return true;
}

function inferToolkitSlug(toolSlug: string, connectedToolkits: readonly string[]): string {
  const normalizedTool = composioSlugKey(toolSlug);
  const matched = [...connectedToolkits]
    .map((slug) => composioSlugKey(slug))
    .filter((slug) => slug && normalizedTool.startsWith(`${slug}_`))
    .sort((a, b) => b.length - a.length)[0];
  if (matched) return matched;
  const [prefix] = normalizedTool.split("_");
  return prefix || normalizedTool;
}

function isComposioNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { status?: unknown; statusCode?: unknown };
  return candidate.status === 404 || candidate.statusCode === 404;
}

export class ConnectorRegistry implements ConnectorProvider {
  private readonly providers = new Map<string, ConnectorProvider>();

  constructor(providers: ConnectorProvider[]) {
    for (const provider of providers) {
      const id = provider.describe().id;
      if (this.providers.has(id)) throw new Error(`Duplicate connector id ${id}`);
      this.providers.set(id, provider);
    }
  }

  managedProviders(): ManagedConnectorProvider[] {
    return [...this.providers.values()].filter(isManagedConnectorProvider);
  }

  managed(id: string): ManagedConnectorProvider | undefined {
    const provider = this.providers.get(id);
    return provider && isManagedConnectorProvider(provider) ? provider : undefined;
  }

  describe() {
    return {
      id: "connector-registry",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: { discover: true, oauth: true, secretsBrokered: true },
    };
  }

  async discoverTools(context: AdapterContext): Promise<ConnectorTool[]> {
    const discovered: ConnectorTool[] = [];
    const used = new Set<string>();
    const providerTools = await Promise.all(
      [...this.providers].map(async ([connectorId, provider]) => {
        try {
          return [connectorId, await provider.discoverTools(context)] as const;
        } catch (error) {
          getLogger().error("connector discovery failed", sanitizeComposioError(error), {
            "connector.id": connectorId,
          });
          return [connectorId, []] as const;
        }
      }),
    );
    for (const [connectorId, tools] of providerTools) {
      for (const tool of tools) {
        let name = tool.name;
        if (used.has(name)) name = `${connectorId}.${name}`;
        let suffix = 2;
        while (used.has(name)) {
          name = `${connectorId}.${tool.name}.${suffix}`;
          suffix += 1;
        }
        used.add(name);
        discovered.push({
          ...tool,
          name,
          route: tool.route ?? { connectorId, toolName: tool.name },
        });
      }
    }
    return discovered;
  }

  async *execute(call: ConnectorCall, context: AdapterContext): AsyncIterable<ConnectorEvent> {
    const connectorId = call.route?.connectorId ?? "composio";
    const provider = this.providers.get(connectorId);
    if (!provider) {
      yield { type: "error", message: `unknown connector ${connectorId}` };
      return;
    }
    yield* provider.execute({ ...call, tool: call.route?.toolName ?? call.tool }, context);
  }

  async resolveCall(
    call: ConnectorCall,
    context: AdapterContext,
  ): Promise<{ call: ConnectorCall; tool: ConnectorTool } | undefined> {
    const connectorId = call.route?.connectorId;
    if (!connectorId) {
      for (const provider of this.providers.values()) {
        const resolved = await provider.resolveCall?.(call, context);
        if (resolved) return resolved;
      }
      return undefined;
    }
    const provider = this.providers.get(connectorId);
    return provider?.resolveCall?.({ ...call, tool: call.route?.toolName ?? call.tool }, context);
  }

  async prepareCallMedia(
    call: ConnectorCall,
    media: ConnectorMediaResolver,
    context: AdapterContext,
  ): Promise<Record<string, unknown> | undefined> {
    const connectorId = call.route?.connectorId ?? "composio";
    const provider = this.providers.get(connectorId);
    if (!provider?.prepareCallMedia) return undefined;
    return provider.prepareCallMedia(
      { ...call, tool: call.route?.toolName ?? call.tool },
      media,
      context,
    );
  }
}

function isManagedConnectorProvider(
  provider: ConnectorProvider,
): provider is ManagedConnectorProvider {
  const candidate = provider as Partial<ManagedConnectorProvider>;
  return (
    typeof candidate.catalog === "function" &&
    typeof candidate.begin === "function" &&
    typeof candidate.complete === "function" &&
    typeof candidate.connectionReady === "function" &&
    typeof candidate.listConnectedExternalIds === "function" &&
    typeof candidate.revoke === "function"
  );
}

function connectedComposioConnections(context: AdapterContext): ConnectedConnector[] {
  return (
    context.connectedConnections?.filter((connection) => connection.connectorId === "composio") ??
    (context.connectedProviders ?? []).map((externalId) => ({
      id: `legacy:${externalId}`,
      connectorId: "composio",
      externalId,
      displayName: externalId,
    }))
  );
}

export function createConnectorStack(
  composio: ComposioProvider | undefined,
  providers: ConnectorProvider[] = [],
) {
  return {
    composio,
    connector: new ConnectorRegistry([...(composio ? [composio] : []), ...providers]),
  };
}

export function collectLogIds(value: unknown): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const record = node as Record<string, unknown>;
    for (const [key, nested] of Object.entries(record)) {
      if (
        (key === "logId" || key === "log_id") &&
        typeof nested === "string" &&
        nested &&
        !seen.has(nested)
      ) {
        seen.add(nested);
        ids.push(nested);
      } else {
        walk(nested);
      }
    }
  };
  walk(value);
  return ids;
}

export function isNoAuthToolkitError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.includes("ToolkitsIsNoAuth") || message.includes("does not require authentication")
  );
}

/** Composio has no managed OAuth app for the toolkit and the project has no auth config of its own. */
export function isNoManagedAuthError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("ToolRouterV2_NoManagedAuth");
}

/**
 * COMPOSIO_MULTI_EXECUTE_TOOL reports a failed batch as "N out of M tools
 * failed" and puts each tool's real error in `data.results`. Keep those, or the
 * model cannot tell "message not found" apart from a broken integration.
 */
export function composioResultError(summary: string, data: unknown): string {
  const results = (data as { results?: unknown } | null | undefined)?.results;
  if (!Array.isArray(results)) return summary;
  const details = results.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as {
      tool_slug?: unknown;
      error?: unknown;
      response?: { error?: unknown } | null;
    };
    const error = [item.error, item.response?.error].find(
      (value): value is string => typeof value === "string" && value.length > 0,
    );
    if (!error) return [];
    const redacted = redactConnectorText(error);
    const detail = redacted.length > 500 ? `${redacted.slice(0, 500)}…` : redacted;
    return [typeof item.tool_slug === "string" ? `${item.tool_slug}: ${detail}` : detail];
  });
  if (details.length === 0) return summary;
  const shown = details.slice(0, 5);
  const more = details.length - shown.length;
  return `${summary}: ${shown.join("; ")}${more > 0 ? `; +${more} more` : ""}`;
}

export function sanitizeComposioError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return redactConnectorText(message);
}

const CREDENTIAL_FIELD_NAME =
  "composio[_-]?api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|session[_-]?token|client[_-]?secret|api[_-]?key|password|passwd|secret";

const CREDENTIAL_FIELD_KEY = new RegExp(`^(?:${CREDENTIAL_FIELD_NAME})$`, "i");

const CREDENTIAL_ASSIGNMENT = new RegExp(
  `(["']?\\b(?:${CREDENTIAL_FIELD_NAME})\\b["']?\\s*[=:]\\s*)` +
    `(?:"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'|[^\\s,&;}]+(?:;(?![A-Za-z0-9_]+[=:])[^\\s,&;}]+)*)`,
  "gi",
);

function sanitizePayload(data: unknown): unknown {
  return redactConnectorData(data);
}

function redactConnectorData(data: unknown): unknown {
  if (typeof data === "string") return redactConnectorText(data);
  if (Array.isArray(data)) return data.map((item) => redactConnectorData(item));
  if (!data || typeof data !== "object") return data;
  const seen = new Map<string, number>();
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => [
      distinctRedactedKey(redactSecretLiterals(key), seen),
      isCredentialField(key) ? "[redacted]" : redactConnectorData(value),
    ]),
  );
}

function distinctRedactedKey(key: string, seen: Map<string, number>): string {
  const count = (seen.get(key) ?? 0) + 1;
  seen.set(key, count);
  return count === 1 ? key : `${key}~${count}`;
}

function isCredentialField(key: string): boolean {
  return CREDENTIAL_FIELD_KEY.test(key);
}

function redactConnectorText(value: string): string {
  return redactSecretLiterals(
    value
      .replace(CREDENTIAL_ASSIGNMENT, '$1"[redacted]"')
      .replace(
        /COMPOSIO_API_KEY(?!\s*[=:])\s+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\S+)/gi,
        "COMPOSIO_API_KEY=[redacted]",
      ),
  );
}

function redactSecretLiterals(value: string): string {
  return value
    .replace(/ak_[A-Za-z0-9]+/g, "[redacted]")
    .replace(/ck_[A-Za-z0-9]+/g, "[redacted]")
    .replace(/sk-or-v1-[A-Za-z0-9]+/g, "[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]");
}
