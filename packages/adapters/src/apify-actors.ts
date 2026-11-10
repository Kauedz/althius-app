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
      // The actor refuses fewer than ten.
      maxResults: Math.max(10, lookup.limit),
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
    // No title filter: LinkedIn titles are often in English and a Portuguese word would match nobody. More people are
    // asked for instead, and the ones whose title fits come first.
    // The actor skips people the account already has, so a second search of the same company would find nobody:
    // every search must be asked for them again.
    return {
      companies: [lookup.companyLinkedinUrl],
      maxEmployees: Math.max(10, lookup.limit * 3),
      includeKnownEmployees: true,
    };
  },
  members(rows, lookup) {
    const words = lookup.roles.map((role) => fold(role).trim()).filter((role) => role.length >= 3);
    const fits = (member: EnrichedMember) =>
      words.some((word) => fold(member.title ?? "").includes(word)) ? 0 : 1;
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
    return found
      .map((member, index) => ({ member, index }))
      .sort((a, b) => fits(a.member) - fits(b.member) || a.index - b.index)
      .map(({ member }) => member);
  },
};

/**
 * In the order they are tried: the one that brings e-mails first, the LinkedIn listing last. A leads finder that
 * matches companies by what they do, not by name, belongs to discovery and not here.
 */
export const PEOPLE_ACTORS: PeopleActor[] = [b2bLeadsFinder, linkedinEmployees];

/** Finds a company's LinkedIn page through a web search, for when no other source knows it. */
export const COMPANY_LINKEDIN_ACTOR = {
  id: "apify~google-search-scraper",
  costPerRunUsd: 0.004,
  timeoutSeconds: 40,
  /** The actor refuses a cost ceiling below fifty cents, though a search costs a fraction of it. */
  maxChargeUsd: 0.5,
  input(lookup: { company: string; domain?: string }): Record<string, unknown> {
    return {
      queries: `site:linkedin.com/company "${lookup.domain ?? lookup.company}"`,
      maxPagesPerQuery: 1,
      countryCode: "br",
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
