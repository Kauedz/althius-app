// Reads the signal sources only Apify reaches (Reclame Aqui, Gupy) through the workspace's Apify, connected in
// Composio like any other app. Apify bills the workspace's own account, so these sources cost no platform credits.
// Which actor reads each source is the operator's choice, set per source; until one is set the source is skipped.
import { randomUUID } from "node:crypto";
import type { AdapterContext, ConnectorProvider } from "@althius/adapter-kit";
import type { SignalSourceId } from "@althius/core/signal-catalog";
import { SIGNAL_SOURCES } from "@althius/core/signal-catalog";
import type { MailConnection } from "./composio-email-sender.js";
import {
  type CallTag,
  normalizeEvidence,
  type SignalCollectorProvider,
  type SignalTarget,
  type SourceResult,
} from "./treg-signal-collector.js";

/** Composio's Apify tool that runs an actor and returns its dataset in one call (at most 300 s). */
export const APIFY_RUN_ACTOR_TOOL = "APIFY_RUN_ACTOR_SYNC_GET_DATASET_ITEMS";
/** The most items one run returns, and is charged for by pay-per-result actors. */
const APIFY_MAX_ITEMS = 10;
const APIFY_TIMEOUT_SECONDS = 120;

/** The actor that reads one source, and the input it takes for a company. */
export interface ApifySourceActor {
  /** "username~actor-name" or the actor id. */
  actorId: string;
  input(target: SignalTarget): Record<string, unknown>;
}

export interface ApifyConnections {
  /** An active Apify connection in the workspace and whose Composio account it is, or null when there is none. */
  forSpace(spaceId: string): Promise<{ userId: string; connection: MailConnection } | null>;
}

/** Errors a source can end with, read by the signal_collect tool to say why it was skipped. */
export const APIFY_NOT_CONNECTED = "apify_not_connected";
export const APIFY_ACTOR_UNSET = "apify_actor_unset";

/**
 * The actors for each source, from the operator's environment: `SIGNALS_APIFY_ACTOR_RECLAME_AQUI` and
 * `SIGNALS_APIFY_ACTOR_GUPY`. The input is the company's name as a search, with the item cap, which is what the
 * search actors of the Apify Store take; an actor that wants other fields needs its own input here.
 */
export function apifyActorsFromEnv(
  env: Record<string, string | undefined>,
): Partial<Record<SignalSourceId, ApifySourceActor>> {
  const search = (target: SignalTarget) => ({
    query: target.name,
    searchTerms: [target.name],
    maxItems: APIFY_MAX_ITEMS,
  });
  const actors: Partial<Record<SignalSourceId, ApifySourceActor>> = {};
  const reclameAqui = env.SIGNALS_APIFY_ACTOR_RECLAME_AQUI?.trim();
  if (reclameAqui) actors["reclame-aqui"] = { actorId: reclameAqui, input: search };
  const gupy = env.SIGNALS_APIFY_ACTOR_GUPY?.trim();
  if (gupy) actors["gupy-jobs"] = { actorId: gupy, input: search };
  return actors;
}

export function createComposioApifyCollector(deps: {
  /** The Composio provider, or undefined while it is not set up. */
  resolve: () => Promise<Pick<ConnectorProvider, "execute"> | undefined>;
  connections: ApifyConnections;
  actors: Partial<Record<SignalSourceId, ApifySourceActor>>;
}): SignalCollectorProvider {
  return {
    async collect(
      target: SignalTarget,
      source: SignalSourceId,
      tag: CallTag,
    ): Promise<SourceResult> {
      const skip = (error: string): SourceResult => ({
        sourceId: source,
        items: [],
        costMicros: 0,
        error,
      });
      if (SIGNAL_SOURCES[source].via !== "apify") return skip("not_an_apify_source");
      const actor = deps.actors[source];
      if (!actor) return skip(APIFY_ACTOR_UNSET);
      const found = await deps.connections.forSpace(tag.spaceId);
      if (!found) return skip(APIFY_NOT_CONNECTED);
      const composio = await deps.resolve();
      if (!composio) return skip(APIFY_NOT_CONNECTED);
      const { userId, connection } = found;
      const context: AdapterContext = {
        operationId: "signals.apify",
        traceId: "signals.apify",
        spaceId: tag.spaceId,
        userId,
        signal: AbortSignal.timeout((APIFY_TIMEOUT_SECONDS + 30) * 1000),
        connectedConnections: [
          {
            id: connection.id,
            connectorId: "composio",
            externalId: connection.provider,
            displayName: connection.displayName,
            ...(connection.providerRef ? { providerRef: connection.providerRef } : {}),
          },
        ],
        connectedProviders: [connection.provider],
      };
      try {
        for await (const event of composio.execute(
          {
            tool: APIFY_RUN_ACTOR_TOOL,
            args: {
              actorId: actor.actorId,
              input: actor.input(target),
              limit: APIFY_MAX_ITEMS,
              maxItems: APIFY_MAX_ITEMS,
              timeout: APIFY_TIMEOUT_SECONDS,
              format: "json",
            },
            executionId: randomUUID(),
          },
          context,
        )) {
          if (event.type === "error") return skip(event.message);
          if (event.type === "result") {
            const data = (event.data as { data?: unknown } | null)?.data ?? event.data;
            return { sourceId: source, items: normalizeEvidence(source, data), costMicros: 0 };
          }
        }
        return skip("Apify ended without a result.");
      } catch (error) {
        return skip(error instanceof Error ? error.message : "failed");
      }
    },
  };
}

/** Sends each source to its collector: Treg for most, the workspace's Apify for the ones only it reaches. */
export function routeSignalCollectors(collectors: {
  treg: SignalCollectorProvider;
  apify?: SignalCollectorProvider | undefined;
}): SignalCollectorProvider {
  return {
    collect(target, source, tag, onCost) {
      if (SIGNAL_SOURCES[source].via === "apify") {
        return collectors.apify
          ? collectors.apify.collect(target, source, tag, onCost)
          : Promise.resolve({
              sourceId: source,
              items: [],
              costMicros: 0,
              error: APIFY_NOT_CONNECTED,
            });
      }
      return collectors.treg.collect(target, source, tag, onCost);
    },
  };
}
