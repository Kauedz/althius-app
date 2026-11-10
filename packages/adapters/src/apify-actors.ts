import type { EnrichedMember } from "./enrichment.js";

/** What an actor is asked about a company. */
export type ActorPeopleLookup = {
  company: string;
  domain?: string;
  roles: string[];
  limit: number;
  /** The company's LinkedIn page, when another source found it. */
  companyLinkedinUrl?: string;
};

/**
 * One store actor that lists the people of a company. The table below is the one place that knows actor ids, what to
 * send them and how to read what they send back. Adding or replacing one is one entry. Costs are estimates from the
 * actors' public price pages, used for the monthly ceiling: change them here when a price changes.
 */
export type PeopleActor = {
  id: string;
  /** What the actor needs to be asked: a company name, its website, or its LinkedIn page. */
  needs: "name" | "domain" | "linkedin";
  costPerRunUsd: number;
  costPerResultUsd: number;
  timeoutSeconds: number;
  /** The input to send, or null when the lookup does not hold what the actor needs. */
  input(lookup: ActorPeopleLookup): Record<string, unknown> | null;
  members(rows: unknown[], lookup: ActorPeopleLookup): EnrichedMember[];
};

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function defined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;
}

const fold = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9 ]/g, " ");

const COMPANY_FILLER = new Set([
  "ltda",
  "sa",
  "eireli",
  "me",
  "epp",
  "comercio",
  "industria",
  "servicos",
  "de",
  "do",
  "da",
  "dos",
  "das",
  "e",
]);

/** Whether a row's company is the one that was asked about: its main name word, or its website. */
export function sameCompany(
  row: { company?: string | undefined; domain?: string | undefined },
  lookup: ActorPeopleLookup,
): boolean {
  if (row.domain && lookup.domain && fold(row.domain).includes(fold(lookup.domain).trim())) {
    return true;
  }
  if (!row.company) return false;
  const word = fold(lookup.company)
    .split(" ")
    .find((part) => part.length >= 4 && !COMPANY_FILLER.has(part));
  return Boolean(word && fold(row.company).includes(word));
}

function objects(rows: unknown[]): Array<Record<string, unknown>> {
  return rows.filter(
    (row): row is Record<string, unknown> => Boolean(row) && typeof row === "object",
  );
}

const roleWords = (lookup: ActorPeopleLookup) => lookup.roles.slice(0, 5);

/** Leads with e-mail and mobile number, found by company name or website and the country. */
const leadsFinder: PeopleActor = {
  id: "devon_gtme~leads-finder",
  needs: "name",
  costPerRunUsd: 0,
  costPerResultUsd: 0.005,
  timeoutSeconds: 60,
  input(lookup) {
    const keyword = lookup.domain ?? text(lookup.company);
    if (!keyword) return null;
    return defined({
      jobTitles: roleWords(lookup).length > 0 ? roleWords(lookup) : undefined,
      locationCountries: ["Brazil"],
      companyKeywords: [keyword],
      maxResults: lookup.limit,
    });
  },
  members(rows, lookup) {
    const found: EnrichedMember[] = [];
    for (const row of objects(rows)) {
      const fullName = text(row.fullName);
      if (!fullName) continue;
      if (!sameCompany({ company: text(row.companyName) }, lookup)) continue;
      found.push(
        defined({
          fullName,
          title: text(row.jobTitle),
          linkedinUrl: text(row.linkedin),
          email: text(row.email),
          phone: text(row.mobileNumber),
        }),
      );
    }
    return found;
  },
};

/** Leads with a work e-mail, found by the company's website. */
const b2bLeadsFinder: PeopleActor = {
  id: "evascrape~b2b-leads-finder",
  needs: "domain",
  costPerRunUsd: 0.03,
  costPerResultUsd: 0.0045,
  timeoutSeconds: 60,
  input(lookup) {
    if (!lookup.domain) return null;
    return defined({
      searchMode: "filters",
      companyDomains: [lookup.domain],
      jobTitles: roleWords(lookup).length > 0 ? roleWords(lookup) : undefined,
      maxResults: lookup.limit,
    });
  },
  members(rows) {
    const found: EnrichedMember[] = [];
    for (const row of objects(rows)) {
      const fullName = [text(row.firstName), text(row.lastName)].filter(Boolean).join(" ");
      if (!fullName) continue;
      found.push(
        defined({
          fullName,
          title: text(row.jobTitle),
          linkedinUrl: text(row.linkedinUrl),
          email: text(row.email),
        }),
      );
    }
    return found;
  },
};

/** The people on a company's LinkedIn page, with their title and profile. */
const linkedinEmployees: PeopleActor = {
  id: "steadyfetch~linkedin-company-employees-scraper",
  needs: "linkedin",
  costPerRunUsd: 0.0065,
  costPerResultUsd: 0.002,
  timeoutSeconds: 60,
  input(lookup) {
    if (!lookup.companyLinkedinUrl) return null;
    const title = roleWords(lookup)[0];
    return defined({
      companies: [lookup.companyLinkedinUrl],
      maxEmployees: lookup.limit,
      jobTitle: title,
    });
  },
  members(rows) {
    const found: EnrichedMember[] = [];
    for (const row of objects(rows)) {
      const fullName = text(row.name);
      if (!fullName) continue;
      found.push(
        defined({
          fullName,
          title: text(row.headline),
          linkedinUrl: text(row.profileUrl),
        }),
      );
    }
    return found;
  },
};

/** In the order they are tried: the ones that bring contact details first, the LinkedIn listing last. */
export const PEOPLE_ACTORS: PeopleActor[] = [leadsFinder, b2bLeadsFinder, linkedinEmployees];

/** Finds a company's LinkedIn page through a web search, for when no other source knows it. */
export const COMPANY_LINKEDIN_ACTOR = {
  id: "apify~google-search-scraper",
  costPerRunUsd: 0.004,
  timeoutSeconds: 40,
  input(lookup: { company: string; domain?: string }): Record<string, unknown> {
    return {
      queries: `site:linkedin.com/company "${lookup.domain ?? lookup.company}"`,
      maxPagesPerQuery: 1,
      countryCode: "br",
      languageCode: "pt",
    };
  },
  /** The first LinkedIn company page among the results. */
  url(rows: unknown[]): string | undefined {
    for (const row of objects(rows)) {
      const results = Array.isArray(row.organicResults) ? row.organicResults : [];
      for (const result of objects(results)) {
        const url = text(result.url);
        if (url && /linkedin\.com\/company\/[^/?#]+/i.test(url)) {
          return url.split("?")[0];
        }
      }
    }
    return undefined;
  },
};
