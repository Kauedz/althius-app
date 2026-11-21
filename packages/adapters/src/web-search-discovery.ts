// The web as the first look of a map search: one search per city on the operator's own key. A company found here is
// only kept once the Federal Revenue's data confirms it (MapsFirstDiscovery checks), so a blog or a listing that
// slips through never becomes a lead.

import { randomUUID } from "node:crypto";
import type { WebSearchHit, WebSearchProvider } from "@althius/adapter-kit";
import { normalizeDomain } from "@althius/contracts";
import type { FoundCompany } from "./discovery-provider.js";
import type { MapSource } from "./platform-maps-discovery.js";
import { TAVILY_MAX_RESULTS } from "./tavily-web-search.js";

/** One city's web search may take this long; past it the map is asked as before. */
export const WEB_SEARCH_TIMEOUT_MS = 8_000;

/** Sites that list, review or talk about companies: a page there is never the company's own site. */
const NOT_A_COMPANY_SITE = [
  "apontador.com.br",
  "bing.com",
  "casadosdados.com.br",
  "catho.com.br",
  "cnpj.biz",
  "cnpj.info",
  "cnpja.com",
  "econodata.com.br",
  "empresascnpj.com",
  "facebook.com",
  "glassdoor.com",
  "glassdoor.com.br",
  "google.com",
  "google.com.br",
  "gov.br",
  "guiamais.com.br",
  "indeed.com",
  "infojobs.com.br",
  "instagram.com",
  "jusbrasil.com.br",
  "linkedin.com",
  "mercadolivre.com.br",
  "olx.com.br",
  "reclameaqui.com.br",
  "solutudo.com.br",
  "telelistas.net",
  "tiktok.com",
  "tripadvisor.com",
  "tripadvisor.com.br",
  "twitter.com",
  "wikipedia.org",
  "x.com",
  "yelp.com",
  "youtube.com",
];

/** Titles of pages about many companies at once: rankings, lists and guides. */
const LISTING_TITLE =
  /\b(melhores|top\s*\d+|\d+\s+(empresas|maiores)|maiores|ranking|lista de|guia de|onde encontrar)\b/i;

/** Words a site puts before or after its name that say nothing about the company. */
const SITE_WORDS = /^(home|in[ií]cio|p[aá]gina inicial|site oficial|bem[- ]vindo[s]?( (a|ao))?)$/i;

const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");

function isCompanySite(domain: string): boolean {
  return !NOT_A_COMPANY_SITE.some((site) => domain === site || domain.endsWith(`.${site}`));
}

/** The company's name in a page title: the part that matches its site, or the first part that is not a site word. */
export function nameOfTitle(title: string, domain: string): string | undefined {
  const parts = title
    .split(/\s+[|\-–—:·•]\s+/)
    .map((part) => part.trim())
    .filter((part) => part && !SITE_WORDS.test(part));
  const label = fold(domain.split(".")[0] ?? "");
  const matching = parts.find((part) => {
    const key = fold(part);
    return key.length >= 3 && label.length >= 3 && (label.includes(key) || key.includes(label));
  });
  const name = matching ?? parts[0];
  return name && name.length >= 2 && name.length <= 80 ? name : undefined;
}

/** The companies a city's web results stand for: one per site, own sites only, never a listing page. */
export function companiesOfWebHits(
  hits: WebSearchHit[],
  city: { name: string; state: string },
): FoundCompany[] {
  const seen = new Set<string>();
  const companies: FoundCompany[] = [];
  for (const hit of hits) {
    const domain = normalizeDomain(hit.url);
    if (!domain || !isCompanySite(domain) || seen.has(domain)) continue;
    if (LISTING_TITLE.test(hit.title)) continue;
    const name = nameOfTitle(hit.title, domain);
    if (!name) continue;
    seen.add(domain);
    companies.push({
      name,
      domain,
      ...(hit.snippet ? { description: hit.snippet.slice(0, 500) } : {}),
      city: city.name,
      state: city.state,
      country: "BR",
      location: { city: city.name, state: city.state },
    });
  }
  return companies;
}

/**
 * The web as a map source: the same words searched in each city, all at once. A city whose search fails is skipped;
 * when every city fails the error is thrown, so the caller falls back to the map.
 */
export function webCompanySource(options: {
  search: WebSearchProvider;
  timeoutMs?: number;
}): MapSource {
  return async ({ query, places, limit }) => {
    const timeoutMs = options.timeoutMs ?? WEB_SEARCH_TIMEOUT_MS;
    const results = await Promise.allSettled(
      places.map(async (city) => {
        const signal = AbortSignal.timeout(timeoutMs);
        const hits = await options.search.search(
          {
            query: `${query} em ${city.name} ${city.state}`,
            maxResults: Math.min(TAVILY_MAX_RESULTS, Math.max(5, limit)),
            signal,
          },
          { operationId: randomUUID(), traceId: "", spaceId: "", userId: "", signal },
        );
        return companiesOfWebHits(hits, city);
      }),
    );
    const found = results.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
    const failed = results.find(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    if (failed && found.length === 0 && results.every((result) => result.status === "rejected")) {
      throw failed.reason;
    }
    return found;
  };
}
