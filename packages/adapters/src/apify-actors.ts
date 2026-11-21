import { preferPersonalEmail } from "./committee-connected-providers.js";
import { isGenericContactName } from "./committee-tools.js";
import type { EmailLookup, EnrichedEmail, EnrichedMember } from "./enrichment.js";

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

/** Leads with a work e-mail, found by the company's website (second reserve catalog actor). */
const codeCrafterLeadsFinder: PeopleActor = {
  id: "code_crafter~leads-finder",
  needs: "domain",
  costPerRunUsd: 0.02,
  costPerResultUsd: 0.002,
  timeoutSeconds: 60,
  input(lookup) {
    if (!lookup.domain) return null;
    return defined({
      company_domain: [lookup.domain],
      contact_job_title: roleWords(lookup).length > 0 ? roleWords(lookup) : undefined,
      fetch_count: Math.max(10, lookup.limit),
    });
  },
  members(rows, lookup) {
    const found: EnrichedMember[] = [];
    for (const row of objects(rows)) {
      const company = text(row.company_name) ?? text(row.organization_name);
      const domain = text(row.company_domain) ?? text(row.organization_website_url);
      if ((company || domain) && !sameCompany({ company, domain }, lookup)) continue;
      const fullName =
        text(row.full_name) ??
        [text(row.first_name), text(row.last_name)].filter(Boolean).join(" ");
      if (!fullName || isGenericContactName(fullName)) continue;
      found.push(
        defined({
          fullName,
          title: text(row.job_title) ?? text(row.title) ?? text(row.headline),
          linkedinUrl: text(row.linkedin) ?? text(row.linkedin_url),
          email: text(row.email) ?? text(row.work_email),
          company,
          companyDomain: domain,
        }),
      );
    }
    return found;
  },
};

function prioritizeRoles(found: EnrichedMember[], roles: string[]): EnrichedMember[] {
  const words = roles.map((role) => fold(role).trim()).filter((role) => role.length >= 3);
  const fits = (member: EnrichedMember) =>
    words.some((word) => fold(member.title ?? "").includes(word)) ? 0 : 1;
  return found
    .map((member, index) => ({ member, index }))
    .sort((a, b) => fits(a.member) - fits(b.member) || a.index - b.index)
    .map(({ member }) => member);
}

/** People on a company's LinkedIn page with profile + verified work email search when available. */
const harvestapiLinkedinEmployees: PeopleActor = {
  id: "harvestapi~linkedin-company-employees",
  needs: "linkedin",
  costPerRunUsd: 0.02,
  costPerResultUsd: 0.012,
  timeoutSeconds: 90,
  input(lookup) {
    if (!lookup.companyLinkedinUrl) return null;
    return {
      companies: [lookup.companyLinkedinUrl],
      maxItems: Math.max(10, lookup.limit * 3),
      // The value must be the store's exact option label: the bare "Full + email search" is refused as invalid input.
      profileScraperMode: "Full + email search ($12 per 1k)",
    };
  },
  members(rows, lookup) {
    const found: EnrichedMember[] = [];
    for (const row of objects(rows)) {
      const fullName =
        text(row.fullName) ??
        text(row.name) ??
        [text(row.firstName), text(row.lastName)].filter(Boolean).join(" ");
      if (!fullName || isGenericContactName(fullName)) continue;
      const positions = Array.isArray(row.currentPositions) ? objects(row.currentPositions) : [];
      const emails = Array.isArray(row.emails) ? row.emails : [];
      const firstEmail = preferPersonalEmail([...emails.map(text), text(row.email)]);
      found.push(
        defined({
          fullName,
          title:
            text(positions[0]?.title) ??
            text(row.headline) ??
            text(row.title) ??
            text(row.jobTitle),
          linkedinUrl: text(row.linkedinUrl) ?? text(row.profileUrl) ?? text(row.url),
          email: firstEmail,
        }),
      );
    }
    return prioritizeRoles(found, lookup.roles);
  },
};

/** The people on a company's LinkedIn page, with their title and profile (reserve LinkedIn scraper). */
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
    return prioritizeRoles(found, lookup.roles);
  },
};

/** A row some lead actors add to explain an empty search: it names nobody. */
const isDiagnosticRow = (row: Record<string, unknown>) =>
  Boolean(row.rowType || row.recordType) && !text(row.fullName) && !text(row.firstName);

/** Leads by the company's website with LinkedIn, e-mail and phone, from Apollo/ZoomInfo/Lusha-style data; cheapest per lead. */
const pipelineLabsLeads: PeopleActor = {
  id: "pipelinelabs~lead-scraper-apollo-zoominfo-lusha-ppe",
  needs: "domain",
  costPerRunUsd: 0.00001,
  costPerResultUsd: 0.001,
  timeoutSeconds: 60,
  input(lookup) {
    if (!lookup.domain) return null;
    // No title filter: it over-constrains the search into an empty diagnostic row, so roles are ranked here instead.
    return {
      totalResults: Math.min(25, Math.max(5, lookup.limit * 3)),
      companyDomainIncludes: [lookup.domain],
    };
  },
  members(rows, lookup) {
    const found: EnrichedMember[] = [];
    for (const row of objects(rows)) {
      if (isDiagnosticRow(row)) continue;
      const company = text(row.companyName);
      const domain = text(row.companyDomain);
      if ((company || domain) && !sameCompany({ company, domain }, lookup)) continue;
      const fullName =
        text(row.fullName) ?? [text(row.firstName), text(row.lastName)].filter(Boolean).join(" ");
      if (!fullName || isGenericContactName(fullName)) continue;
      found.push(
        defined({
          fullName,
          title: text(row.title) ?? text(row.position),
          linkedinUrl: text(row.linkedinUrl),
          email: preferPersonalEmail([text(row.email)]),
          phone: text(row.phone),
          company,
          companyDomain: domain,
        }),
      );
    }
    return prioritizeRoles(found, lookup.roles);
  },
};

/** Leads by the company's website and the roles, with LinkedIn, e-mail and mobile phone when the data has it. */
const microworldsLeads: PeopleActor = {
  id: "microworlds~leads-finder",
  needs: "domain",
  costPerRunUsd: 0.001,
  costPerResultUsd: 0.003,
  timeoutSeconds: 60,
  input(lookup) {
    if (!lookup.domain) return null;
    return defined({
      max_result: Math.min(25, Math.max(5, lookup.limit)),
      company_domains: [lookup.domain],
      contact_job_titles: roleWords(lookup).length > 0 ? roleWords(lookup) : undefined,
      include_mobile: true,
    });
  },
  members(rows, lookup) {
    const found: EnrichedMember[] = [];
    for (const row of objects(rows)) {
      const company = text(row.organization_name);
      const domain = text(row.organization_primary_domain) ?? text(row.organization_website_url);
      if ((company || domain) && !sameCompany({ company, domain }, lookup)) continue;
      const fullName =
        text(row.full_name) ??
        [text(row.first_name), text(row.last_name)].filter(Boolean).join(" ");
      if (!fullName || isGenericContactName(fullName)) continue;
      found.push(
        defined({
          fullName,
          title: text(row.title) ?? text(row.headline),
          linkedinUrl: text(row.linkedin_url),
          email: preferPersonalEmail([text(row.email), text(row.personal_email)]),
          phone: text(row.mobile_number) ?? text(row.mobile_number_formatted) ?? text(row.phone),
          company,
          companyDomain: domain,
        }),
      );
    }
    return prioritizeRoles(found, lookup.roles);
  },
};

/**
 * In the order they are tried (the "comite-de-compra" rows of the actor registry can reorder or disable them): lead
 * finders by the company's website with LinkedIn, e-mail and phone first, LinkedIn company employee scrapers next,
 * the reserve lead finders last.
 */
export const PEOPLE_ACTORS: PeopleActor[] = [
  pipelineLabsLeads,
  microworldsLeads,
  harvestapiLinkedinEmployees,
  linkedinEmployees,
  b2bLeadsFinder,
  codeCrafterLeadsFinder,
];

export type CompanyLinkedinActor = {
  id: string;
  costPerRunUsd: number;
  timeoutSeconds: number;
  maxChargeUsd: number;
  input(lookup: { company: string; domain?: string }): Record<string, unknown>;
  url(rows: unknown[]): string | undefined;
};

/** Finds a company's LinkedIn page through a web search, for when no other source knows it. */
export const COMPANY_LINKEDIN_ACTOR: CompanyLinkedinActor = {
  id: "apify~google-search-scraper",
  costPerRunUsd: 0.004,
  timeoutSeconds: 40,
  /** The actor refuses a cost ceiling below fifty cents, though a search costs a fraction of it. */
  maxChargeUsd: 0.5,
  input(lookup) {
    return {
      queries: `site:linkedin.com/company "${lookup.domain ?? lookup.company}"`,
      maxPagesPerQuery: 1,
      countryCode: "br",
    };
  },
  /** The first LinkedIn company page among the results. */
  url(rows) {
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

/** Fallback actor when search engine lookup misses the LinkedIn company URL. */
const harvestapiCompanyLinkedin: CompanyLinkedinActor = {
  id: "harvestapi~linkedin-company",
  costPerRunUsd: 0.004,
  timeoutSeconds: 45,
  maxChargeUsd: 0.05,
  input(lookup) {
    return {
      // The actor searches LinkedIn by company name: a bare domain finds nothing.
      searches: [lookup.company || lookup.domain],
    };
  },
  url(rows) {
    for (const row of objects(rows)) {
      const url = text(row.linkedinUrl) ?? text(row.url);
      if (url && /linkedin\.com\/company\/[^/?#]+/i.test(url)) {
        return url.split("?")[0];
      }
    }
    return undefined;
  },
};

export const COMPANY_LINKEDIN_ACTORS: CompanyLinkedinActor[] = [
  COMPANY_LINKEDIN_ACTOR,
  harvestapiCompanyLinkedin,
];

/** What a company's own website publishes about its people, as a contact actor read it. */
export type SiteContacts = {
  /** People named on the site, with the address or profile the page itself links. */
  people: Array<{ fullName: string; title?: string; email?: string; linkedinUrl?: string }>;
  /** Addresses on the site shaped like a person's (first.last@), with no name attached. */
  personalEmails: string[];
};

/** One store actor that reads a company's website for contacts. Costs are estimates from its public price page. */
export type ContactActor = {
  id: string;
  costPerRunUsd: number;
  /** Charged only when the site had a contact. */
  costPerSiteUsd: number;
  maxChargeUsd: number;
  timeoutSeconds: number;
  input(domain: string): Record<string, unknown>;
  contacts(rows: unknown[]): SiteContacts;
};

/** Named people from a company's team and about pages, with the address the page links to each, when it does. */
const teamPageContacts: ContactActor = {
  id: "lukehunter~company-contact-scraper",
  costPerRunUsd: 0,
  costPerSiteUsd: 0.008,
  maxChargeUsd: 0.05,
  timeoutSeconds: 60,
  input(domain) {
    return {
      websites: [domain],
      maxItems: 1,
      maxPagesPerSite: 6,
      includePeople: true,
      outputMode: "company",
      outputFormat: "full",
    };
  },
  contacts(rows) {
    const people: SiteContacts["people"] = [];
    for (const row of objects(rows)) {
      const listed = Array.isArray(row.people) ? row.people : [];
      for (const person of objects(listed)) {
        const fullName = text(person.name);
        if (!fullName || isGenericContactName(fullName)) continue;
        people.push(
          defined({
            fullName,
            title: text(person.title),
            email: text(person.email),
            linkedinUrl: text(person.linkedin),
          }),
        );
      }
    }
    return { people, personalEmails: [] };
  },
};

/** Addresses on a company's website that look like a person's, for when no page names them. */
const sitePersonalEmails: ContactActor = {
  id: "insight.solutions~website-contact-extractor",
  costPerRunUsd: 0.0005,
  costPerSiteUsd: 0.004,
  maxChargeUsd: 0.05,
  timeoutSeconds: 40,
  input(domain) {
    return {
      domains: [domain],
      maxPagesPerDomain: 4,
      includePersonalEmails: true,
      extractPhones: false,
      extractSocials: false,
      maxRunSecs: 30,
    };
  },
  contacts(rows) {
    const personalEmails: string[] = [];
    for (const row of objects(rows)) {
      const emails = Array.isArray(row.emails) ? row.emails : [];
      for (const email of objects(emails)) {
        const address = text(email.address);
        if (address && email.type === "personal") personalEmails.push(address.toLowerCase());
      }
    }
    return { people: [], personalEmails };
  },
};

/** Fallback contact crawler collecting e-mails directly from the domain's pages. */
const vdrmotaContactScraper: ContactActor = {
  id: "vdrmota~contact-info-scraper",
  costPerRunUsd: 0,
  costPerSiteUsd: 0.015,
  // Apify refuses a run of this actor capped below $0.50; it still costs cents.
  maxChargeUsd: 0.5,
  timeoutSeconds: 60,
  input(domain) {
    return {
      startUrls: [{ url: `https://${domain}` }],
      maxRequestsPerStartUrl: 5,
      sameDomain: true,
      proxyConfig: { useApifyProxy: true },
    };
  },
  contacts(rows) {
    const personalEmails = new Set<string>();
    for (const row of objects(rows)) {
      const emails = Array.isArray(row.emails) ? row.emails : [];
      for (const item of emails) {
        const addr = text(item)?.toLowerCase();
        if (addr?.includes("@")) personalEmails.add(addr);
      }
    }
    return { people: [], personalEmails: [...personalEmails] };
  },
};

/** In the order they are tried: named people first, person-shaped addresses after. */
export const CONTACT_ACTORS: ContactActor[] = [
  teamPageContacts,
  sitePersonalEmails,
  vdrmotaContactScraper,
];

export type EmailFinderActor = {
  id: string;
  costPerRunUsd: number;
  costPerResultUsd: number;
  maxChargeUsd: number;
  timeoutSeconds: number;
  input(lookup: EmailLookup): Record<string, unknown> | null;
  email(rows: unknown[], expectedDomain?: string): EnrichedEmail | null;
};

function cleanHost(value: string): string {
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("/")[0] ?? ""
  );
}

function emailMatchesDomain(email: string, domain?: string): boolean {
  if (!domain) return true;
  const host = cleanHost(email.split("@")[1] ?? "");
  const wanted = cleanHost(domain);
  return Boolean(host && wanted && (host === wanted || host.endsWith(`.${wanted}`)));
}

function extractEmailResult(rows: unknown[], expectedDomain?: string): EnrichedEmail | null {
  for (const row of objects(rows)) {
    const nested =
      row.data && typeof row.data === "object" ? (row.data as Record<string, unknown>) : row;
    const email = text(nested.email)?.toLowerCase();
    if (!email?.includes("@")) continue;
    if (!emailMatchesDomain(email, expectedDomain)) continue;
    const verification =
      nested.verification && typeof nested.verification === "object"
        ? (nested.verification as Record<string, unknown>)
        : undefined;
    const verified =
      nested.verified === true ||
      verification?.status === "valid" ||
      text(nested.status) === "valid";
    const confidence = typeof nested.score === "number" ? nested.score : undefined;
    return defined({ email, verified: verified || undefined, confidence });
  }
  return null;
}

/** Finds a work e-mail directly from the person's LinkedIn URL. */
const tombaLinkedinFinder: EmailFinderActor = {
  id: "tomba-io~linkedin-finder",
  costPerRunUsd: 0,
  costPerResultUsd: 0.01,
  maxChargeUsd: 0.05,
  timeoutSeconds: 40,
  input(lookup) {
    if (!lookup.linkedinUrl) return null;
    return { linkedinUrls: [lookup.linkedinUrl], maxResults: 1 };
  },
  email: extractEmailResult,
};

/** Finds a work e-mail from the person's full name and company domain. */
const tombaEmailFinder: EmailFinderActor = {
  id: "tomba-io~email-finder",
  costPerRunUsd: 0,
  costPerResultUsd: 0.01,
  maxChargeUsd: 0.05,
  timeoutSeconds: 40,
  input(lookup) {
    if (!lookup.domain || !lookup.fullName) return null;
    const parts = lookup.fullName.trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2) return null;
    return {
      requests: [
        {
          domain: cleanHost(lookup.domain),
          firstName: parts[0],
          lastName: parts.slice(1).join(" "),
          fullName: lookup.fullName.trim(),
        },
      ],
      maxResults: 1,
    };
  },
  email: extractEmailResult,
};

export const EMAIL_FINDER_ACTORS: EmailFinderActor[] = [tombaLinkedinFinder, tombaEmailFinder];

/**
 * The address a site publishes for one person: the one linked to their name on the site, else a person-shaped address
 * at the company's domain whose name part is theirs (ana.souza@, ana_souza@, ana-souza@, anasouza@, asouza@, a.souza@).
 * Never a guess: an address that is not on the site is never built here, and a name of one word matches nothing.
 */
export function emailForPerson(
  contacts: SiteContacts,
  person: { fullName: string },
  domain: string,
): string | undefined {
  const site = domain.toLowerCase();
  const atCompany = (email: string) => {
    const host = email.toLowerCase().split("@")[1] ?? "";
    return host === site || host.endsWith(`.${site}`);
  };
  const words = fold(person.fullName).split(" ").filter(Boolean);
  const first = words[0];
  const last = words[words.length - 1];
  if (!first || !last || words.length < 2) return undefined;
  const sameName = (name: string) => {
    const other = fold(name).split(" ").filter(Boolean);
    return other[0] === first && other[other.length - 1] === last;
  };
  for (const listed of contacts.people) {
    if (listed.email && atCompany(listed.email) && sameName(listed.fullName)) {
      return listed.email.toLowerCase();
    }
  }
  const shapes = new Set([
    `${first}.${last}`,
    `${first}_${last}`,
    `${first}-${last}`,
    `${first}${last}`,
    `${first[0]}${last}`,
    `${first[0]}.${last}`,
  ]);
  for (const email of contacts.personalEmails) {
    const local = (email.split("@")[0] ?? "").normalize("NFD").replace(/\p{M}/gu, "");
    if (atCompany(email) && shapes.has(local)) return email.toLowerCase();
  }
  return undefined;
}
