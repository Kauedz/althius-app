import { createHash } from "node:crypto";
import type { SignalSourceId } from "@althius/core/signal-catalog";
import { SIGNAL_SOURCES } from "@althius/core/signal-catalog";
import type { CostReport } from "./enrichment.js";

/** The company a signal is looked for: what the account knows, plus handles the bot may add. */
export type SignalTarget = {
  name: string;
  /** Short trade/brand name when available (avoids quoting verbose legal names). */
  tradeName?: string;
  domain?: string;
  /** The company's LinkedIn page, as a URL or its universal name. */
  linkedin?: string;
  /** The Instagram username, without @. */
  instagram?: string;
  /** The Facebook page URL. */
  facebook?: string;
  /** Words the search adds to the company's name, e.g. "rodada de investimento". */
  topic?: string;
  /** The company's CNPJ, digits only: what the checks of the registry's own data are asked by. */
  cnpj?: string;
};

/** One thing a source found, as evidence for the bot to classify. */
export type SignalEvidence = {
  sourceId: SignalSourceId;
  url: string | null;
  title: string;
  snippet: string;
  publishedAt: string | null;
  /** Same item, same key: found again on a later check, it is not new. */
  dedupeKey: string;
  /** Estimated confidence that the evidence indicates the target signal (0 to 1). */
  confidence?: number | undefined;
};

export type SourceResult = {
  sourceId: SignalSourceId;
  items: SignalEvidence[];
  costMicros: number;
  error?: string;
  /** Queries executed by this collector (persisted to agent_search_logs). */
  queriesAttempted?: string[];
  /** Search strategies tried (e.g. trade_name, domain, cnpj). */
  strategiesTried?: string[];
  /** Contextual company facts observed even when 0 fresh signals fired. */
  usefulFacts?: string[];
};

/** Who is billed for a call, sent to the service so its own ledger can be reconciled with ours. */
export type CallTag = { organizationId: string; spaceId: string };

export interface SignalCollectorProvider {
  collect(
    target: SignalTarget,
    source: SignalSourceId,
    tag: CallTag,
    onCost?: CostReport,
  ): Promise<SourceResult>;
}

/** One call may spend at most this much, in US dollars; the router refuses a route that costs more. */
export const MAX_COST_PER_SIGNAL_CALL_USD = "0.02";
/** The most items kept from one source. */
const MAX_ITEMS = 10;
/** LinkedIn's job search is by keyword over every company: a page holds 60 cards, for one price. */
const JOB_CARDS = 60;
const SNIPPET_MAX = 500;

type Call = { endpoint: string; method: "GET" | "POST"; params: Record<string, string | number> };

function linkedinName(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const match = value.match(/linkedin\.com\/company\/([^/?#]+)/i);
  return (match?.[1] ?? value).trim() || undefined;
}

function query(target: SignalTarget): string {
  return [target.name, target.topic].filter(Boolean).join(" ").trim();
}

/** The call a source makes for a target, or null when the target lacks what the source needs. */
export function sourceCall(source: SignalSourceId, target: SignalTarget): Call | null {
  const q = query(target);
  switch (source) {
    case "news":
      return { endpoint: "treg.web.search.news", method: "POST", params: { q, limit: MAX_ITEMS } };
    case "web":
      return { endpoint: "treg.web.search", method: "POST", params: { q } };
    case "serp":
      return { endpoint: "treg.google.serp.organic", method: "POST", params: { q } };
    case "linkedin-jobs":
      return {
        endpoint: "crawl4ai.linkedin.search.jobs",
        method: "POST",
        params: { query: target.name, location: "Brazil", posted: "month", limit: JOB_CARDS },
      };
    case "linkedin-posts": {
      const name = linkedinName(target.linkedin);
      return name
        ? {
            endpoint: "harvestapi.linkedin.company.posts",
            method: "GET",
            params: { companyUniversalName: name, page: 1 },
          }
        : null;
    }
    case "meta-ads":
      return {
        endpoint: "treg.meta-ads.library.advertiser",
        method: "POST",
        params: target.domain ? { company_domain: target.domain } : { company_name: target.name },
      };
    case "google-ads":
      return target.domain
        ? {
            endpoint: "scrapecreators.x.v1-google-company-ads",
            method: "GET",
            params: { domain: target.domain },
          }
        : null;
    case "linkedin-ads":
      return {
        endpoint: "anyapi.linkedin.ads_search",
        method: "POST",
        params: { company: target.name },
      };
    case "maps-reviews":
      return { endpoint: "treg.google.serp.maps", method: "POST", params: { q: target.name } };
    case "instagram":
      return target.instagram
        ? {
            endpoint: "treg.instagram.user.posts",
            method: "POST",
            params: { username: target.instagram.replace(/^@/, "") },
          }
        : null;
    case "facebook":
      return target.facebook
        ? { endpoint: "treg.facebook.user.posts", method: "POST", params: { url: target.facebook } }
        : null;
    case "youtube":
      return { endpoint: "treg.youtube.search.videos", method: "POST", params: { q } };
    case "spotify":
      return {
        endpoint: "scrapecreators.x.v1-spotify-search",
        method: "GET",
        params: { query: target.name },
      };
    default:
      return null;
  }
}

const ROW_KEYS = [
  "rows",
  "elements",
  "results",
  "items",
  "news",
  "jobs",
  "posts",
  "ads",
  "places",
  "reviews",
  "videos",
  "episodes",
  "shows",
  "data",
];
const URL_KEYS = [
  "url",
  "link",
  "href",
  "post_url",
  "job_url",
  "ad_url",
  "adUrl",
  "linkedinUrl",
  "video_url",
  "permalink",
];
const TITLE_KEYS = [
  "title",
  "headline",
  "name",
  "job_title",
  "page_name",
  "advertiser",
  "advertiserName",
];
const TEXT_KEYS = [
  "snippet",
  "description",
  "text",
  "content",
  "body",
  "caption",
  "review_text",
  "ad_text",
];
const DATE_KEYS = [
  "date",
  "published_at",
  "publishedAt",
  "posted_at",
  "posted_on",
  "postedAt",
  "created_at",
  "start_date",
  "firstShown",
  "timestamp",
  "time",
];

function first(row: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && key !== "name") return String(value);
    // A date can come as an object: LinkedIn gives `{ timestamp, date, postedAgoText }`.
    if (value && typeof value === "object") {
      const inner = (value as Record<string, unknown>).date;
      if (typeof inner === "string" && inner.trim()) return inner.trim();
    }
  }
  return undefined;
}

const LEGAL_WORDS = new Set([
  "ltda",
  "sa",
  "s",
  "a",
  "me",
  "epp",
  "eireli",
  "cia",
  "companhia",
  "ltd",
  "inc",
]);

/** A company's name without accents, punctuation or legal suffixes, to tell whether two spellings are one company. */
function nameWords(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((word) => word && !LEGAL_WORDS.has(word))
    .join(" ");
}

/** Whether a job card's company is the one asked about: one name holds the other, word for word. */
function sameCompanyName(card: string, target: string): boolean {
  const left = ` ${nameWords(card)} `;
  const right = ` ${nameWords(target)} `;
  if (left.trim().length < 3 || right.trim().length < 3) return false;
  return left.includes(right) || right.includes(left);
}

function rowsOf(output: unknown): Record<string, unknown>[] {
  if (Array.isArray(output)) return output.filter((row) => row && typeof row === "object");
  if (!output || typeof output !== "object") return [];
  const record = output as Record<string, unknown>;
  for (const key of ROW_KEYS) {
    const value = record[key];
    if (Array.isArray(value)) return rowsOf(value);
    if (value && typeof value === "object" && key === "data") return rowsOf(value);
  }
  return [];
}

function isoDate(value: string | undefined): string | null {
  if (!value) return null;
  const numeric = Number(value);
  const date = Number.isFinite(numeric)
    ? new Date(numeric < 1e12 ? numeric * 1000 : numeric)
    : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function httpUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * The provider's rows, whatever their shape, as evidence: a link, a title, a snippet and a date when present. The
 * key is the link when there is one, else the title and date, so the same item found again keeps its key.
 */
export function normalizeEvidence(source: SignalSourceId, output: unknown): SignalEvidence[] {
  const items: SignalEvidence[] = [];
  const seen = new Set<string>();
  for (const row of rowsOf(output)) {
    const url = httpUrl(first(row, URL_KEYS));
    // A job card has no text of its own: where it is and who posted it say what it is.
    const text =
      first(row, TEXT_KEYS) ??
      [first(row, ["company"]), first(row, ["location"]), first(row, ["posted"])]
        .filter(Boolean)
        .join(" · ");
    const title = (first(row, TITLE_KEYS) ?? text.split("\n")[0] ?? "").slice(0, 200);
    if (!url && !title) continue;
    const publishedAt = isoDate(first(row, DATE_KEYS));
    const identity = url ?? `${title}|${publishedAt ?? ""}`;
    const dedupeKey = `${source}:${createHash("sha256").update(identity).digest("hex").slice(0, 24)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    items.push({
      sourceId: source,
      url,
      title,
      snippet: text.replace(/\s+/g, " ").trim().slice(0, SNIPPET_MAX),
      publishedAt,
      dedupeKey,
    });
    if (items.length >= MAX_ITEMS) break;
  }
  return items;
}

function metaHeader(tag: CallTag): string {
  const clean = (value: string) => value.replace(/[^A-Za-z0-9_-]/g, "");
  return `customer=${clean(tag.organizationId)},workspace=${clean(tag.spaceId)},feature=signals`;
}

/**
 * The default signal collector: each source is one call (two for map reviews) to the operator's Treg router, capped
 * in price, tagged with the customer, its cost read back. Only the evidence goes further; the vendor's raw payload
 * stays here. Judging what the evidence means is the bot's job.
 */
export class TregSignalCollector implements SignalCollectorProvider {
  private readonly fetcher: typeof fetch;
  private readonly credentials: () => Promise<{ baseUrl: string; token: string } | undefined>;

  constructor(options: {
    credentials: () => Promise<{ baseUrl: string; token: string } | undefined>;
    fetcher?: typeof fetch;
  }) {
    this.credentials = options.credentials;
    this.fetcher = options.fetcher ?? fetch;
  }

  private async call(call: Call, tag: CallTag): Promise<{ output: unknown; costMicros: number }> {
    const credentials = await this.credentials();
    if (!credentials) throw new Error("Signal collection is not set up");
    const base = `${credentials.baseUrl.replace(/\/+$/, "")}/call/${call.endpoint}`;
    const search = new URLSearchParams(
      Object.entries(call.params).map(([key, value]) => [key, String(value)]),
    );
    const response = await this.fetcher(call.method === "GET" ? `${base}?${search}` : base, {
      method: call.method,
      headers: {
        accept: "application/json",
        ...(call.method === "POST" ? { "content-type": "application/json" } : {}),
        "X-Treg-Token": credentials.token,
        "X-Treg-Route-Max-Cost": MAX_COST_PER_SIGNAL_CALL_USD,
        "X-Treg-Meta": metaHeader(tag),
      },
      ...(call.method === "POST" ? { body: JSON.stringify(call.params) } : {}),
    });
    const headerCost = Number(response.headers.get("X-Treg-Cost-Micro"));
    if (!response.ok) {
      throw Object.assign(new Error(`The signal service answered ${response.status}.`), {
        status: response.status,
        costMicros: Number.isFinite(headerCost) ? headerCost : 0,
      });
    }
    const answer = (await response.json()) as {
      output?: unknown;
      _treg?: { cost_micro?: unknown } | null;
    };
    const bodyCost = Number(answer._treg?.cost_micro);
    const costMicros =
      Number.isFinite(headerCost) && response.headers.has("X-Treg-Cost-Micro")
        ? headerCost
        : Number.isFinite(bodyCost)
          ? bodyCost
          : 0;
    // The router wraps its answer in `output`; a provider's own endpoint comes back as the provider's body.
    const output = "output" in answer ? (answer.output ?? null) : answer;
    return { output, costMicros: Math.max(0, Math.round(costMicros)) };
  }

  async collect(
    target: SignalTarget,
    source: SignalSourceId,
    tag: CallTag,
    onCost?: CostReport,
  ): Promise<SourceResult> {
    if (SIGNAL_SOURCES[source].via !== "treg") {
      return { sourceId: source, items: [], costMicros: 0, error: "connector_source" };
    }
    const call = sourceCall(source, target);
    if (!call) return { sourceId: source, items: [], costMicros: 0, error: "missing_target" };
    let costMicros = 0;
    try {
      const answer = await this.call(call, tag);
      costMicros += answer.costMicros;
      let output = answer.output;
      if (source === "maps-reviews") {
        const place = rowsOf(output)[0];
        const placeId = place ? first(place, ["place_id", "placeId", "data_id"]) : undefined;
        if (!placeId) {
          onCost?.(costMicros);
          return { sourceId: source, items: [], costMicros };
        }
        const reviews = await this.call(
          { endpoint: "treg.google.maps.reviews", method: "POST", params: { place_id: placeId } },
          tag,
        );
        costMicros += reviews.costMicros;
        output = reviews.output;
      }
      // LinkedIn's search is by keyword over every company: only the cards of this one are evidence about it.
      if (source === "linkedin-jobs") {
        output = rowsOf(output).filter((row) =>
          sameCompanyName(String(row.company ?? ""), target.name),
        );
      }
      onCost?.(costMicros);
      return { sourceId: source, items: normalizeEvidence(source, output), costMicros };
    } catch (error) {
      const spent = Number((error as { costMicros?: unknown }).costMicros) || 0;
      costMicros += spent;
      onCost?.(costMicros);
      return {
        sourceId: source,
        items: [],
        costMicros,
        error: error instanceof Error ? error.message : "failed",
      };
    }
  }
}
