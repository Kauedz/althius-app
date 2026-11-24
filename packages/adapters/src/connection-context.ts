import type { AdapterContext } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import type { ActiveComposioAccount, ComposioConnectionRow } from "./composio-connector.js";
import { reconcileComposioConnectionPlan } from "./composio-connector.js";
import type { ExecutorDeps } from "./executor-deps.js";

export function selectRunConnections<
  T extends { connectorId: string; provider: string; status: string },
>(rows: T[], connectedComposioProviders: string[]): T[] {
  const liveProviders = new Set(
    connectedComposioProviders.map((provider) => provider.trim().toLowerCase()).filter(Boolean),
  );
  const connectedKeys = new Set(
    rows
      .filter((row) => row.status === "connected")
      .map((row) => `${row.connectorId}:${row.provider.trim().toLowerCase()}`),
  );
  return rows.filter((row) => {
    if (row.status === "connected") return true;
    if (row.status === "revoked") return false;
    // Recover a pending/error Composio row only when this provider has no
    // connected row of its own. A sibling that shares the slug must not
    // pull a non-live row — and its dead providerRef — into the run.
    if (row.connectorId !== "composio") return false;
    if (row.status !== "pending" && row.status !== "error") return false;
    const providerKey = row.provider.trim().toLowerCase();
    if (!liveProviders.has(providerKey)) return false;
    return !connectedKeys.has(`composio:${providerKey}`);
  });
}

/** Authorized connection metadata shared by model runs and unattended checks. */
export function connectedContext(
  rows: Array<{
    id: string;
    connectorId: string;
    provider: string;
    displayName: string;
    providerRef: string | null;
  }>,
): Pick<AdapterContext, "connectedConnections" | "connectedProviders"> {
  return {
    connectedConnections: rows.map((row) => ({
      id: row.id,
      connectorId: row.connectorId,
      externalId: row.provider,
      displayName: row.displayName,
      providerRef: row.providerRef ?? undefined,
    })),
    connectedProviders: rows
      .filter((row) => row.connectorId === "composio")
      .map((row) => row.provider),
  };
}

export type LivePluginState =
  | { ok: true; slugs: string[]; activeAccounts?: ActiveComposioAccount[] }
  | { ok: false };

export async function loadLivePluginSlugs(
  listConnectedPluginSlugs: ExecutorDeps["listConnectedPluginSlugs"],
  userId: string,
  syncLivePluginConnections?: ExecutorDeps["syncLivePluginConnections"],
): Promise<LivePluginState> {
  if (syncLivePluginConnections) {
    try {
      const state = await syncLivePluginConnections(userId);
      return { ok: true, slugs: state.slugs, activeAccounts: state.activeAccounts };
    } catch {
      return { ok: false };
    }
  }
  if (!listConnectedPluginSlugs) return { ok: false };
  try {
    return { ok: true, slugs: await listConnectedPluginSlugs(userId) };
  } catch {
    return { ok: false };
  }
}

export async function persistLivePluginConnections(
  prisma: PrismaClient,
  owner: { userId: string; spaceId: string },
  rows: ComposioConnectionRow[],
  liveSlugs: string[],
  activeAccounts?: ActiveComposioAccount[],
): Promise<void> {
  const plan = reconcileComposioConnectionPlan(rows, { liveSlugs, activeAccounts });
  const withoutRefIds: string[] = [];
  const withRefUpdates: Array<{ id: string; providerRef: string }> = [];
  for (const update of plan.connectUpdates) {
    if (update.providerRef) withRefUpdates.push({ id: update.id, providerRef: update.providerRef });
    else withoutRefIds.push(update.id);
  }
  if (withoutRefIds.length > 0) {
    await prisma.connection.updateMany({
      where: {
        id: { in: withoutRefIds },
        userId: owner.userId,
        spaceId: owner.spaceId,
      },
      data: { status: "connected" },
    });
    const set = new Set(withoutRefIds);
    for (const row of rows) {
      if (set.has(row.id)) row.status = "connected";
    }
  }
  for (const update of withRefUpdates) {
    await prisma.connection.updateMany({
      where: {
        id: update.id,
        userId: owner.userId,
        spaceId: owner.spaceId,
      },
      data: { status: "connected", providerRef: update.providerRef },
    });
    const row = rows.find((entry) => entry.id === update.id);
    if (row) {
      row.status = "connected";
      row.providerRef = update.providerRef;
    }
  }
  if (plan.revokeIds.length > 0) {
    await prisma.connection.updateMany({
      where: {
        id: { in: plan.revokeIds },
        userId: owner.userId,
        spaceId: owner.spaceId,
      },
      data: { status: "revoked" },
    });
    const revoked = new Set(plan.revokeIds);
    for (const row of rows) {
      if (revoked.has(row.id)) row.status = "revoked";
    }
  }
  if (plan.errorIds.length > 0) {
    await prisma.connection.updateMany({
      where: {
        id: { in: plan.errorIds },
        userId: owner.userId,
        spaceId: owner.spaceId,
        status: "connected",
      },
      data: { status: "error" },
    });
    const errored = new Set(plan.errorIds);
    for (const row of rows) {
      if (errored.has(row.id)) row.status = "error";
    }
  }
}

/** Providers whose saved connections are all in error and need user reconnection. */
export function selectReconnectConnections<
  T extends { connectorId: string; provider: string; displayName: string; status: string },
>(
  rows: T[],
  connectedPlugins: readonly { connectorId: string; provider: string }[],
): Array<{ connectorId: string; provider: string; displayName: string }> {
  const connected = new Set(
    connectedPlugins.map((row) => `${row.connectorId}:${row.provider.trim().toLowerCase()}`),
  );
  const byProvider = new Map<
    string,
    { connectorId: string; provider: string; displayName: string }
  >();
  for (const row of rows) {
    if (row.status !== "error" || !row.provider) continue;
    const key = `${row.connectorId}:${row.provider.trim().toLowerCase()}`;
    if (connected.has(key) || byProvider.has(key)) continue;
    byProvider.set(key, {
      connectorId: row.connectorId,
      provider: row.provider,
      displayName: row.displayName,
    });
  }
  return [...byProvider.values()];
}

/** Shared sync loader for API and worker executors: reads slugs and concrete ACTIVE ids once. */
export function createLiveComposioSync(settings: {
  resolve(id: "composio"): Promise<
    | {
        listConnectedExternalIds(context: AdapterContext): Promise<string[]>;
        listActiveAccounts?(
          context: AdapterContext,
        ): Promise<Array<{ id: string; externalId?: string }>>;
      }
    | undefined
  >;
}): NonNullable<ExecutorDeps["syncLivePluginConnections"]> {
  return async (userId: string) => {
    const provider = await settings.resolve("composio");
    if (!provider) return { slugs: [] };
    const ctx: AdapterContext = {
      userId,
      spaceId: "",
      operationId: "connections.sync",
      traceId: "connections.sync",
      signal: AbortSignal.timeout(15_000),
    };
    const [slugs, activeAccounts] = await Promise.all([
      provider.listConnectedExternalIds(ctx),
      provider.listActiveAccounts?.(ctx).catch(() => undefined),
    ]);
    return activeAccounts ? { slugs, activeAccounts } : { slugs };
  };
}
