import type { PrismaClient } from "@althius/db";
import {
  enqueueEnrichmentSegment,
  saveCompanyEnrichment,
  takeEnrichmentBatch,
  type EnrichmentJob,
} from "@althius/db";
import { SearxngWebSearchProvider, parseSearxngUrl, SEARXNG_DEFAULT_URL } from "./searxng-web-search.js";

const SOCIAL_HOSTS = {
  instagram: /(^|\.)instagram\.com$/i,
  facebook: /(^|\.)(facebook\.com|fb\.com)$/i,
  linkedin: /(^|\.)linkedin\.com$/i,
} as const;

const SKIP_HOSTS =
  /(gupy\.io|glassdoor|reclameaqui|jusbrasil|econodata|casadosdados|cnpj\.biz|consultacnpj|receitaws|google\.|bing\.|wikipedia\.|youtube\.|apple\.com|play\.google)/i;

export type EnrichmentHit = { url: string; title?: string; snippet?: string };

export type EnrichmentFields = {
  website?: { value: string; source: string; confidence: number };
  instagram?: { value: string; source: string; confidence: number };
  facebook?: { value: string; source: string; confidence: number };
  linkedin?: { value: string; source: string; confidence: number };
};

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return undefined;
  }
}

/** Cleans a social or site URL down to a stable company page, or returns nothing. */
export function canonicalizeEnrichmentUrl(
  url: string,
  kind: "website" | "instagram" | "facebook" | "linkedin",
): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
  parsed.hash = "";
  const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
  const path = parsed.pathname.replace(/\/+$/, "");
  if (kind === "instagram") {
    const match = path.match(/^\/([A-Za-z0-9._]+)$/);
    if (!/(^|\.)instagram\.com$/i.test(host) || !match) return undefined;
    if (/^(p|reel|stories|explore|accounts|legal|about|directory)$/i.test(match[1])) return undefined;
    return `https://www.instagram.com/${match[1]}`;
  }
  if (kind === "facebook") {
    if (!/(^|\.)(facebook\.com|fb\.com)$/i.test(host)) return undefined;
    const match = path.match(/^\/([^/]+)/);
    if (!match || /^(watch|events|groups|permalink\.php|photo|login|sharer|tr)$/i.test(match[1])) {
      return undefined;
    }
    return `https://www.facebook.com/${match[1]}`;
  }
  if (kind === "linkedin") {
    if (!/(^|\.)linkedin\.com$/i.test(host)) return undefined;
    const match = path.match(/^\/(company|school)\/([^/]+)/i);
    if (!match) return undefined;
    return `https://www.linkedin.com/${match[1].toLowerCase()}/${match[2]}`;
  }
  if (SKIP_HOSTS.test(host) || SOCIAL_HOSTS.instagram.test(host) || SOCIAL_HOSTS.facebook.test(host) || SOCIAL_HOSTS.linkedin.test(host)) {
    return undefined;
  }
  parsed.hostname = parsed.hostname.toLowerCase();
  parsed.search = "";
  if (path === "" || path === "/") parsed.pathname = "/";
  return parsed.toString().replace(/\/$/, "");
}

/**
 * Picks website and social URLs from search hits, preferring a hit whose title or host mentions the company.
 */
export function fieldsFromHits(
  hits: EnrichmentHit[],
  company: { legalName?: string | null; tradeName?: string | null },
): EnrichmentFields {
  const names = [company.tradeName, company.legalName]
    .map((value) => fold(value ?? ""))
    .filter((value) => value.length >= 4);
  const fields: EnrichmentFields = {};
  for (const hit of hits) {
    const host = hostOf(hit.url);
    if (!host) continue;
    const hay = fold(`${hit.title ?? ""} ${hit.snippet ?? ""} ${host}`);
    const mentions = names.some((name) => hay.includes(name) || name.split(" ").filter((w) => w.length > 3).some((word) => hay.includes(word)));
    const source = "searxng";
    const instagram = canonicalizeEnrichmentUrl(hit.url, "instagram");
    if (instagram && !fields.instagram) {
      fields.instagram = { value: instagram, source, confidence: mentions ? 0.85 : 0.55 };
    }
    const facebook = canonicalizeEnrichmentUrl(hit.url, "facebook");
    if (facebook && !fields.facebook) {
      fields.facebook = { value: facebook, source, confidence: mentions ? 0.85 : 0.55 };
    }
    const linkedin = canonicalizeEnrichmentUrl(hit.url, "linkedin");
    if (linkedin && !fields.linkedin) {
      fields.linkedin = { value: linkedin, source, confidence: mentions ? 0.9 : 0.6 };
    }
    const website = canonicalizeEnrichmentUrl(hit.url, "website");
    if (website && !fields.website && mentions) {
      fields.website = { value: website, source, confidence: 0.8 };
    }
  }
  if (!fields.website) {
    const fallback = hits
      .map((hit) => ({ hit, url: canonicalizeEnrichmentUrl(hit.url, "website") }))
      .find((item) => item.url);
    if (fallback?.url) {
      fields.website = { value: fallback.url, source: "searxng", confidence: 0.45 };
    }
  }
  return fields;
}

const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export function enrichmentQueriesOf(job: {
  legalName: string | null;
  tradeName: string | null;
  cityName: string | null;
  state: string;
}): string[] {
  const place = [job.cityName, job.state].filter(Boolean).join(" ");
  const names = [...new Set([job.tradeName, job.legalName].filter((value): value is string => Boolean(value?.trim())))];
  const queries: string[] = [];
  for (const name of names.slice(0, 2)) {
    queries.push(`"${name}" ${place}`.trim());
    queries.push(`"${name}" site oficial`.trim());
    queries.push(`"${name}" linkedin`);
  }
  return queries.slice(0, 4);
}

const MONTH_MS = 30 * 24 * 60 * 60 * 1000;
const DEFAULT_GAP_MS = 2_500;

export type EnrichmentWorkerOptions = {
  prisma: PrismaClient;
  searxngUrl?: string;
  firecrawlUrl?: string;
  firecrawlKey?: string;
  batchSize?: number;
  gapMs?: number;
  now?: () => Date;
  search?: (query: string) => Promise<EnrichmentHit[]>;
  log?: (message: string, extra?: unknown) => void;
};

/**
 * One tick of the enrichment worker: takes a small batch, searches SearXNG, stores what it found,
 * and waits between companies so the self-hosted search is not blocked by a CAPTCHA.
 */
export function createCompanyEnrichmentWorker(options: EnrichmentWorkerOptions) {
  const gapMs = options.gapMs ?? DEFAULT_GAP_MS;
  const batchSize = options.batchSize ?? 4;
  const now = options.now ?? (() => new Date());
  const log = options.log ?? (() => {});
  let running = false;

  const search =
    options.search ??
    (async (query: string): Promise<EnrichmentHit[]> => {
      const provider = new SearxngWebSearchProvider({
        baseUrl: parseSearxngUrl(options.searxngUrl ?? process.env.SEARXNG_URL ?? SEARXNG_DEFAULT_URL),
      });
      const hits = await provider.search(
        { query, maxResults: 10 },
        {
          operationId: "company-enrichment",
          traceId: "company-enrichment",
          spaceId: "system",
          userId: "system",
          signal: AbortSignal.timeout(20_000),
        },
      );
      return hits.map((hit) => ({ url: hit.url, title: hit.title, snippet: hit.snippet }));
    });

  return {
    async enqueueEnabledSegments(): Promise<number> {
      const segments = await options.prisma.enrichmentSegment.findMany({
        where: { enabled: true },
        orderBy: { position: "asc" },
      });
      let total = 0;
      for (const segment of segments) {
        total += await enqueueEnrichmentSegment(options.prisma, segment.id);
      }
      return total;
    },
    async tick(): Promise<{ processed: number; found: number }> {
      if (running) return { processed: 0, found: 0 };
      running = true;
      let processed = 0;
      let found = 0;
      try {
        const batch = await takeEnrichmentBatch(options.prisma, batchSize);
        for (const job of batch) {
          processed += 1;
          try {
            const hits: EnrichmentHit[] = [];
            for (const query of enrichmentQueriesOf(job)) {
              hits.push(...(await search(query)));
            }
            const fields = fieldsFromHits(hits, job);
            const any = Boolean(fields.website || fields.instagram || fields.facebook || fields.linkedin);
            if (any) found += 1;
            await saveCompanyEnrichment(options.prisma, {
              cnpj: job.cnpj,
              root: job.root,
              segment: job.segment,
              status: "done",
              website: fields.website,
              instagram: fields.instagram,
              facebook: fields.facebook,
              linkedin: fields.linkedin,
              nextCheckAt: new Date(now().getTime() + MONTH_MS),
            });
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const captcha = /captcha|429|too many|blocked/i.test(message);
            log("enrichment failed", { cnpj: job.cnpj, message });
            await saveCompanyEnrichment(options.prisma, {
              cnpj: job.cnpj,
              root: job.root,
              segment: job.segment,
              status: captcha ? "pending" : "failed",
              lastError: message.slice(0, 300),
              nextCheckAt: new Date(now().getTime() + (captcha ? 60 * 60 * 1000 : MONTH_MS)),
            });
            if (captcha) break;
          }
          await new Promise((resolve) => setTimeout(resolve, gapMs));
        }
      } finally {
        running = false;
      }
      return { processed, found };
    },
  };
}
