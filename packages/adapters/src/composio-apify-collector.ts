// Reads the signal sources only Apify reaches (Reclame Aqui, Gupy) through the workspace's Apify, connected in
// Composio like any other app. Apify bills the workspace's own account, so these sources cost no platform credits.
// Scrapers are configured with production defaults (blackfalcondata for Reclame Aqui, zen-studio for Gupy)
// and can be overridden via environment variables SIGNALS_APIFY_ACTOR_RECLAME_AQUI and SIGNALS_APIFY_ACTOR_GUPY.
import { createHash, randomUUID } from "node:crypto";
import type { AdapterContext, ConnectorProvider } from "@althius/adapter-kit";
import type { SignalSourceId } from "@althius/core/signal-catalog";
import { SIGNAL_SOURCES } from "@althius/core/signal-catalog";
import type { MailConnection } from "./composio-email-sender.js";
import { SEARXNG_FIRECRAWL_SIGNAL_SOURCES } from "./searxng-firecrawl-signal-collector.js";
import {
  type CallTag,
  normalizeEvidence,
  type SignalCollectorProvider,
  type SignalEvidence,
  type SignalTarget,
  type SourceResult,
} from "./treg-signal-collector.js";

/** Composio's Apify tool that runs an actor and returns its dataset in one call (at most 300 s). */
export const APIFY_RUN_ACTOR_TOOL = "APIFY_RUN_ACTOR_SYNC_GET_DATASET_ITEMS";
/** The most items one run returns, and is charged for by pay-per-result actors. */
export const APIFY_MAX_ITEMS = 10;
export const APIFY_TIMEOUT_SECONDS = 120;

/** Default and reserve Apify store actors for Brazilian signal sources. */
export const DEFAULT_APIFY_ACTOR_RECLAME_AQUI = "blackfalcondata~reclameaqui-scraper";
export const DEFAULT_APIFY_ACTOR_GUPY = "zen-studio~gupy-jobs-scraper";
export const RESERVE_APIFY_ACTOR_RECLAME_AQUI = "memo23~reclameaqui-scraper";
export const RESERVE_APIFY_ACTOR_GUPY = "latinamericadata~gupy-vagas-brasil";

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

/** Generates input for Reclame Aqui scrapers (handles company slugs, URLs, names, and search queries). */
export function reclameAquiActorInput(target: SignalTarget): Record<string, unknown> {
  const cleanName = target.name.trim();
  const slug = target.domain
    ? target.domain.replace(/\.(com|com\.br|com\.co|org|io|net)$/i, "").replace(/[^a-z0-9-]/gi, "-")
    : cleanName.toLowerCase().replace(/[^a-z0-9-]/gi, "-");
  return {
    companies: [slug, cleanName],
    searchQueries: [cleanName],
    query: cleanName,
    includeCompanyProfile: true,
    scrapeComplaints: true,
    includeInteractions: true,
    statusFilter: ["LATEST"],
    maxComplaintsPerCompany: APIFY_MAX_ITEMS,
    maxItems: APIFY_MAX_ITEMS,
  };
}

/** Generates input for Gupy job scrapers (handles company search, keyword search, and filters). */
export function gupyActorInput(target: SignalTarget): Record<string, unknown> {
  const cleanName = target.name.trim();
  return {
    searchTerm: cleanName,
    searchTerms: [cleanName],
    companies: [cleanName],
    query: cleanName,
    sortBy: "newest",
    maxResults: APIFY_MAX_ITEMS,
    maxItems: APIFY_MAX_ITEMS,
    pageSize: APIFY_MAX_ITEMS,
    includeDescription: true,
  };
}

function httpUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function isoDate(value: unknown): string | null {
  if (!value) return null;
  const str = String(value).trim();
  const numeric = Number(str);
  const date = Number.isFinite(numeric)
    ? new Date(numeric < 1e12 ? numeric * 1000 : numeric)
    : new Date(str);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function mapReclameAquiRow(
  row: Record<string, unknown>,
  target: SignalTarget,
): SignalEvidence | null {
  const isCompany =
    row.recordType === "company" ||
    row.finalScore !== undefined ||
    row.reputationLabel !== undefined ||
    row.responseRate !== undefined;

  if (isCompany) {
    const rawUrl = (row.companyUrl || row.url || row.website) as string | undefined;
    const url = httpUrl(rawUrl);
    const companyName = String(
      row.fantasyName || row.name || row.companyName || target.name,
    ).trim();
    const score = row.finalScore !== undefined ? String(row.finalScore) : null;
    const label = String(row.reputationLabel || row.raStatus || "").trim();
    const title = `${companyName} no Reclame Aqui${score ? `: nota ${score}` : ""}${label ? ` (${label})` : ""}`;
    const parts: string[] = [];
    if (score) parts.push(`Nota ${score}/10${label ? ` (${label})` : ""}.`);
    if (row.responseRate !== undefined) parts.push(`Taxa de resposta: ${row.responseRate}%.`);
    if (row.resolutionRate !== undefined) parts.push(`Índice de solução: ${row.resolutionRate}%.`);
    if (row.recommendationRate !== undefined) {
      parts.push(`Voltaria a fazer negócio: ${row.recommendationRate}%.`);
    }
    const complaints30 = row.complaints30Days ?? row.complaintsLast30Days;
    if (complaints30 !== undefined) {
      parts.push(`Reclamações últimos 30 dias: ${complaints30}.`);
    }
    if (parts.length === 0 && row.description) parts.push(String(row.description));
    const snippet = parts.join(" ").replace(/\s+/g, " ").trim().slice(0, 300);
    const publishedAt =
      isoDate(row.scrapedAt || row.updatedAt || row.date || row.created_at) ??
      new Date().toISOString();
    const id = String(row.companyId || row.id || row.shortname || target.name);
    const dedupeKey = `reclame-aqui:company:${id}`;
    return {
      sourceId: "reclame-aqui",
      url,
      title: title.slice(0, 200),
      snippet,
      publishedAt,
      confidence: 0.95,
      dedupeKey,
    };
  }

  const rawUrl = (row.url || row.link || row.complaintUrl) as string | undefined;
  const url = httpUrl(rawUrl);
  const title = String(row.title || row.headline || "Reclamação no Reclame Aqui")
    .trim()
    .slice(0, 200);
  const status = row.status ? `[${row.status}] ` : "";
  const desc = String(row.description || row.text || row.snippet || "").trim();
  let reply = "";
  if (Array.isArray(row.interactions) && row.interactions.length > 0) {
    const lastInteraction = row.interactions[row.interactions.length - 1];
    if (
      lastInteraction &&
      typeof lastInteraction === "object" &&
      "messageText" in lastInteraction
    ) {
      reply = ` | Resposta da empresa: ${String(lastInteraction.messageText).trim()}`;
    }
  }
  const snippet = `${status}${desc}${reply}`.replace(/\s+/g, " ").trim().slice(0, 300);
  if (!url && !title && !snippet) return null;
  const publishedAt = isoDate(row.createdAt || row.created_at || row.date || row.publishedAt);
  const id = row.id
    ? String(row.id)
    : createHash("sha256")
        .update(url ?? title)
        .digest("hex")
        .slice(0, 20);
  const dedupeKey = `reclame-aqui:complaint:${id}`;
  const confidence = row.solved ? 0.75 : 0.85;

  return {
    sourceId: "reclame-aqui",
    url,
    title,
    snippet,
    publishedAt,
    confidence,
    dedupeKey,
  };
}

function mapGupyRow(row: Record<string, unknown>, target: SignalTarget): SignalEvidence | null {
  const rawUrl = (row.jobUrl || row.link || row.url || row.applicationUrl) as string | undefined;
  const url = httpUrl(rawUrl);
  const jobTitle = String(row.name || row.title || row.cargo || "Vaga").trim();
  const company = String(row.companyName || row.empresa || target.name).trim();
  const title = `${jobTitle} - ${company}`.slice(0, 200);

  const workplace = (row.workplaceType || row.modalidade) as string | undefined;
  const location =
    row.city || row.local
      ? `${row.city || row.local}${row.state ? `/${row.state}` : ""}`
      : undefined;
  const desc = String(
    row.descriptionPlainText || row.description || row.descricao || row.snippet || "",
  ).trim();

  const parts: string[] = [];
  if (workplace) parts.push(`[${workplace}]`);
  if (location) parts.push(`${location}:`);
  if (desc) parts.push(desc);
  const snippet = parts.join(" ").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!url && !title && !snippet) return null;

  const publishedAt = isoDate(
    row.publishedDate || row.publicationDate || row.publicadoEm || row.createdAt || row.date,
  );
  const id = row.id ?? row.code;
  const dedupeKey = `gupy-jobs:${
    id !== undefined
      ? String(id)
      : createHash("sha256")
          .update(url ?? title)
          .digest("hex")
          .slice(0, 20)
  }`;

  return {
    sourceId: "gupy-jobs",
    url,
    title,
    snippet,
    publishedAt,
    confidence: 0.9,
    dedupeKey,
  };
}

/**
 * Normalizes Apify dataset output into typed SignalEvidence records (URL, trecho, data, confiança, dedupeKey)
 * with dedicated extractors for Reclame Aqui and Gupy.
 */
export function normalizeApifyEvidence(
  source: SignalSourceId,
  output: unknown,
  target: SignalTarget,
): SignalEvidence[] {
  const rows: Record<string, unknown>[] = Array.isArray(output)
    ? output.filter((item): item is Record<string, unknown> =>
        Boolean(item && typeof item === "object"),
      )
    : output &&
        typeof output === "object" &&
        "data" in output &&
        Array.isArray((output as { data: unknown }).data)
      ? (output as { data: unknown[] }).data.filter((item): item is Record<string, unknown> =>
          Boolean(item && typeof item === "object"),
        )
      : [];

  if (rows.length === 0) return normalizeEvidence(source, output);

  const items: SignalEvidence[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    let item: SignalEvidence | null = null;
    if (source === "reclame-aqui") {
      item = mapReclameAquiRow(row, target);
    } else if (source === "gupy-jobs") {
      item = mapGupyRow(row, target);
    }
    if (!item) {
      const fallback = normalizeEvidence(source, [row])[0];
      if (fallback) item = { ...fallback, confidence: 0.8 };
    }
    if (item && !seen.has(item.dedupeKey)) {
      seen.add(item.dedupeKey);
      items.push(item);
      if (items.length >= APIFY_MAX_ITEMS) break;
    }
  }

  return items;
}

/**
 * The actors for each source, from the operator's environment: `SIGNALS_APIFY_ACTOR_RECLAME_AQUI` and
 * `SIGNALS_APIFY_ACTOR_GUPY`, defaulting to top-rated Apify Store scrapers when unset.
 */
export function apifyActorsFromEnv(
  env: Record<string, string | undefined>,
): Partial<Record<SignalSourceId, ApifySourceActor>> {
  const actors: Partial<Record<SignalSourceId, ApifySourceActor>> = {};
  const reclameAqui =
    env.SIGNALS_APIFY_ACTOR_RECLAME_AQUI !== undefined
      ? env.SIGNALS_APIFY_ACTOR_RECLAME_AQUI.trim()
      : DEFAULT_APIFY_ACTOR_RECLAME_AQUI;
  if (reclameAqui) {
    actors["reclame-aqui"] = {
      actorId: reclameAqui.replace("/", "~"),
      input: reclameAquiActorInput,
    };
  }

  const gupy =
    env.SIGNALS_APIFY_ACTOR_GUPY !== undefined
      ? env.SIGNALS_APIFY_ACTOR_GUPY.trim()
      : DEFAULT_APIFY_ACTOR_GUPY;
  if (gupy) {
    actors["gupy-jobs"] = {
      actorId: gupy.replace("/", "~"),
      input: gupyActorInput,
    };
  }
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
            return {
              sourceId: source,
              items: normalizeApifyEvidence(source, data, target),
              costMicros: 0,
            };
          }
        }
        return skip("Apify ended without a result.");
      } catch (error) {
        return skip(error instanceof Error ? error.message : "failed");
      }
    },
  };
}

/**
 * Sends each signal source to its collector:
 * - Apify sources go to the workspace's connected Apify collector.
 * - Web/news/SERP/reviews sources prefer self-hosted SearXNG + Firecrawl (G31, zero cost) when
 *   configured, falling back to Treg only if SearXNG + Firecrawl errors or returns empty.
 * - Remaining platform sources go to Treg.
 */
export function routeSignalCollectors(collectors: {
  treg: SignalCollectorProvider;
  apify?: SignalCollectorProvider | undefined;
  searxngFirecrawl?: SignalCollectorProvider | undefined;
}): SignalCollectorProvider {
  return {
    async collect(target, source, tag, onCost) {
      if (SIGNAL_SOURCES[source].via === "apify") {
        if (collectors.apify) {
          const apifyResult = await collectors.apify.collect(target, source, tag, onCost);
          if (!apifyResult.error && apifyResult.items.length > 0) {
            return apifyResult;
          }
          // When Apify is not connected or returned empty, run the open-web Dual-Engine search
          // automatically instead of blocking the user with "connect Gupy/Apify".
          if (collectors.searxngFirecrawl && SEARXNG_FIRECRAWL_SIGNAL_SOURCES.has(source)) {
            const openWeb = await collectors.searxngFirecrawl.collect(target, source, tag, onCost);
            if (!openWeb.error) return openWeb;
          }
          return apifyResult;
        }
        if (collectors.searxngFirecrawl && SEARXNG_FIRECRAWL_SIGNAL_SOURCES.has(source)) {
          return collectors.searxngFirecrawl.collect(target, source, tag, onCost);
        }
        return {
          sourceId: source,
          items: [],
          costMicros: 0,
          error: APIFY_NOT_CONNECTED,
        };
      }
      if (collectors.searxngFirecrawl && SEARXNG_FIRECRAWL_SIGNAL_SOURCES.has(source)) {
        const selfHosted = await collectors.searxngFirecrawl.collect(target, source, tag, onCost);
        if (!selfHosted.error && selfHosted.items.length > 0) {
          return selfHosted;
        }
        const fallback = await collectors.treg.collect(target, source, tag, onCost);
        // When Treg is unconfigured or also errors, preserve a clean self-hosted empty answer over an error.
        if (fallback.error && !selfHosted.error) return selfHosted;
        return fallback;
      }
      return collectors.treg.collect(target, source, tag, onCost);
    },
  };
}
