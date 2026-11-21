import type { PlatformAction } from "@althius/contracts";
import { getLogger } from "@althius/logging";
import type { EmailVerdict } from "./email-check.js";

export type EnrichedPerson = {
  fullName: string;
  title?: string;
  company?: string;
  companyDomain?: string;
  linkedinUrl?: string;
  location?: string;
};

export type EnrichedCompany = {
  name: string;
  domain?: string;
  description?: string;
  industry?: string;
  employees?: string;
  founded?: number;
  location?: string;
  cnpj?: string;
  size?: string;
};

export type EnrichedEmail = { email: string; confidence?: number; verified?: boolean };

/** One person of a company, as the lookups found them: every contact detail is only there when it was found. */
export type EnrichedMember = {
  fullName: string;
  title?: string;
  company?: string;
  companyDomain?: string;
  linkedinUrl?: string;
  email?: string;
  phone?: string;
};

export type PersonLookup = {
  email?: string;
  linkedinUrl?: string;
  fullName?: string;
  domain?: string;
};
export type CompanyLookup = { domain?: string; name?: string; linkedinUrl?: string };
export type EmailLookup = { linkedinUrl?: string; fullName?: string; domain?: string };
export type PhoneLookup = {
  linkedinUrl?: string;
  fullName?: string;
  domain?: string;
  email?: string;
};
/** The people to look for at a company: its domain, or else its name, and the roles to try one after the other. */
export type CommitteeLookup = {
  domain?: string;
  company?: string;
  /** The company's CNPJ, digits only, when the account has it: what the Brazilian company data finds it by. */
  cnpj?: string;
  roles: string[];
  limit: number;
};

/** The product's own lookups of people and companies. Each answers null on a miss; failures throw. */
export interface EnrichmentProvider {
  /** `onCost` hears what the lookup cost, in millionths of a dollar, when the service says: a miss can cost too. */
  person(lookup: PersonLookup, onCost?: CostReport): Promise<EnrichedPerson | null>;
  company(lookup: CompanyLookup, onCost?: CostReport): Promise<EnrichedCompany | null>;
  workEmail(lookup: EmailLookup, onCost?: CostReport): Promise<EnrichedEmail | null>;
  /** People of a company by role, at most `limit`, never the same person twice. */
  people(lookup: CommitteeLookup, onCost?: CostReport): Promise<EnrichedMember[]>;
  /** A person's phone, or null when none is known. */
  phone(lookup: PhoneLookup, onCost?: CostReport): Promise<string | null>;
  /** The provider bound to one workspace, so the monthly cost ceiling applies and what each call costs is kept. */
  scoped?(scope: { organizationId: string }): EnrichmentProvider;
  /** True once a scoped search skipped or cut a lookup because it ran out of time: what it returns is partial. */
  outOfTime?(): boolean;
  /** Whether an address can take mail, before it is saved or charged; absent means nothing is checked. */
  checkEmail?(email: string): Promise<EmailVerdict>;
  /** The LinkedIn page of a company, from its domain or else its name; null when none is known. */
  companyLinkedin?(
    lookup: { domain?: string; name?: string },
    onCost?: CostReport,
  ): Promise<string | null>;
  /** People listed on a company's LinkedIn page, at most `limit`, with no contact details. */
  linkedinEmployees?(
    lookup: { companyLinkedinUrl: string; limit: number },
    onCost?: CostReport,
  ): Promise<EnrichedMember[]>;
}

export type CostReport = (costMicros: number) => void;

/**
 * `out_of_balance` is the service refusing for payment: the operator's account needs credit, and retrying cannot help.
 * `limit_reached` is the workspace's monthly ceiling for what the services cost: nothing is asked of them until it renews.
 */
export type EnrichmentFailureKind =
  | "not_configured"
  | "out_of_balance"
  | "limit_reached"
  | "unavailable";

/** Thrown by lookups so callers can tell a missing key from a failed call without reading vendor words. */
export class EnrichmentCallError extends Error {
  readonly kind: EnrichmentFailureKind;
  readonly status?: number;
  constructor(kind: EnrichmentFailureKind, message: string, status?: number) {
    super(message);
    this.name = "EnrichmentCallError";
    this.kind = kind;
    this.status = status;
  }
}

export function enrichmentFailureKind(error: unknown): EnrichmentFailureKind {
  if (error instanceof EnrichmentCallError) return error.kind;
  if (error instanceof Error && error.message === "Enrichment is not set up")
    return "not_configured";
  return "unavailable";
}

/** What a person is told when the ceiling is reached: no service is named, and it says when it renews. */
export const CEILING_MESSAGE =
  "The monthly limit for data lookups was reached. It renews on the 1st of next month.";

export function enrichmentBotError(kind: EnrichmentFailureKind): string {
  if (kind === "not_configured") return "Lookup is not set up.";
  if (kind === "out_of_balance") return "Lookup is paused on our side. Try again later.";
  if (kind === "limit_reached") return CEILING_MESSAGE;
  return "Lookup is unavailable right now. Try again later.";
}

/** The most job titles searched at once. */
const MAX_PARALLEL_ROLES = 3;

/** Timeout in milliseconds for an enrichment call. */
export const CALL_TIMEOUT_MS = 20_000;

/**
 * Lookups that try many sources one after the other need longer than the rest. The e-mail lookup took from 9 to over 45
 * seconds in a run of 6 on 2026-11-12, and one in three was dropped at 45 and answered nothing; the answer was likely paid for.
 */
const CALL_TIMEOUT_MS_BY_ENDPOINT: Record<string, number> = {
  "treg.people.email.find": 90_000,
  "treg.people.phone.find": 30_000,
};

/** How long one call to an endpoint may take before it is dropped. */
export function callTimeoutMs(endpoint: string): number {
  return CALL_TIMEOUT_MS_BY_ENDPOINT[endpoint] ?? CALL_TIMEOUT_MS;
}

/** The most one lookup may spend, in US dollars, by endpoint. Starting values: change them here and nowhere else. */
const MAX_COST_USD_BY_ENDPOINT: Record<string, string> = {
  "treg.people.search": "0.01",
  "treg.people.email.find": "0.015",
  "treg.people.phone.find": "0.03",
  "blitzapi.companies.domain-to-linkedin": "0.002",
};

/** Endpoints with no ceiling of their own keep the one every lookup had before. */
const DEFAULT_MAX_COST_PER_LOOKUP_USD = "0.25";

/**
 * Sources that bill a search that finds nothing, left out of the routed lookups so a miss costs nothing. Names are the
 * part of a source id before its first dot, as the service expects them. Checked against its public plan on 2026-11-10.
 */
const EXCLUDED_SOURCES_BY_ENDPOINT: Record<string, string> = {
  "treg.people.search": "parallel,exa,harvestapi,companyenrich,findymail",
  "treg.people.email.find": "harvestapi,orbisearch",
};

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function defined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;
}

/**
 * The operator's enrichment service, which routes each lookup to the cheapest source that can answer it. The
 * answer's raw payload and the name of the source are dropped here, so nothing about the vendor goes further.
 */
export class RoutedEnrichment implements EnrichmentProvider {
  private readonly fetcher: typeof fetch;
  private readonly credentials: () => Promise<{ baseUrl: string; token: string } | undefined>;

  /** `credentials` is asked on every lookup, so a key saved or changed in the app is used at once. */
  constructor(options: {
    credentials: () => Promise<{ baseUrl: string; token: string } | undefined>;
    fetcher?: typeof fetch;
  }) {
    this.credentials = options.credentials;
    this.fetcher = options.fetcher ?? fetch;
  }

  private async call(
    endpoint: string,
    body: Record<string, unknown>,
    onCost: CostReport | undefined,
    onMeta?: (meta: Record<string, unknown>) => void,
  ) {
    const credentials = await this.credentials();
    if (!credentials) {
      getLogger().warn("enrichment lookup skipped: not configured", { endpoint });
      throw new EnrichmentCallError("not_configured", "Enrichment is not set up");
    }
    let response: Response;
    try {
      const signal = AbortSignal.timeout(callTimeoutMs(endpoint));
      const fetchPromise = this.fetcher(
        `${credentials.baseUrl.replace(/\/+$/, "")}/call/${endpoint}`,
        {
          method: "POST",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            "X-Treg-Token": credentials.token,
            "X-Treg-Route-Max-Cost":
              MAX_COST_USD_BY_ENDPOINT[endpoint] ?? DEFAULT_MAX_COST_PER_LOOKUP_USD,
            ...(EXCLUDED_SOURCES_BY_ENDPOINT[endpoint]
              ? { "X-Treg-Route-Exclude": EXCLUDED_SOURCES_BY_ENDPOINT[endpoint] }
              : {}),
          },
          body: JSON.stringify(defined(body)),
          signal,
        },
      );
      response = await Promise.race([
        fetchPromise,
        new Promise<never>((_, reject) => {
          if (signal.aborted) {
            reject(signal.reason);
          } else {
            signal.addEventListener("abort", () => reject(signal.reason), { once: true });
          }
        }),
      ]);
    } catch (error) {
      getLogger().warn("enrichment lookup network error", {
        endpoint,
        name: error instanceof Error ? error.name : "unknown",
      });
      throw new EnrichmentCallError(
        "unavailable",
        error instanceof Error ? error.message : "Enrichment network error",
      );
    }
    // `status` is what the shared retry policy reads: 5xx and 429 are worth asking again.
    if (!response.ok) {
      if (response.status === 402) {
        const refusal = (await response.json().catch(() => null)) as {
          detail?: { error?: unknown } | null;
          error?: unknown;
        } | null;
        if ((refusal?.detail?.error ?? refusal?.error) === "route_max_cost") {
          // Nothing was charged: no source could answer under this lookup's ceiling. A miss, not an unpaid account.
          getLogger().warn("enrichment lookup over its cost ceiling", { endpoint });
          return {};
        }
        // Not a passing fault: every lookup fails until the operator's account has credit again.
        getLogger().error(
          "enrichment account is out of balance: add credit to the operator's service account",
          {
            endpoint,
            status: response.status,
          },
        );
        throw new EnrichmentCallError(
          "out_of_balance",
          "The enrichment service refused for payment.",
          response.status,
        );
      }
      getLogger().warn("enrichment lookup failed", { endpoint, status: response.status });
      throw new EnrichmentCallError(
        "unavailable",
        `The enrichment service answered ${response.status}.`,
        response.status,
      );
    }
    const answer = (await response.json()) as {
      output?: Record<string, unknown> | null;
      _treg?: Record<string, unknown> | null;
    };
    // The header is what was charged; the body carries the same, and older answers named it differently.
    const reported =
      response.headers.get("X-Treg-Cost-Micro") ??
      answer._treg?.charged_micro ??
      answer._treg?.cost_micro;
    const cost = Number(reported);
    if (reported != null && reported !== "" && Number.isFinite(cost) && cost >= 0) {
      onCost?.(Math.round(cost));
    }
    if (answer._treg) onMeta?.(answer._treg);
    return answer.output ?? {};
  }

  async person(lookup: PersonLookup, onCost?: CostReport): Promise<EnrichedPerson | null> {
    const output = await this.call(
      "treg.people.enrich",
      {
        email: lookup.email,
        linkedin_url: lookup.linkedinUrl,
        full_name: lookup.fullName,
        domain: lookup.domain,
      },
      onCost,
    );
    const fullName = text(output.full_name);
    if (!fullName) return null;
    return defined({
      fullName,
      title: text(output.title),
      company: text(output.company),
      companyDomain: text(output.company_domain),
      linkedinUrl: linkedinProfileOf(output),
      location: text(output.location),
    });
  }

  async company(lookup: CompanyLookup, onCost?: CostReport): Promise<EnrichedCompany | null> {
    const output = await this.call(
      "treg.companies.enrich",
      {
        domain: lookup.domain,
        name: lookup.name,
        linkedin_url: lookup.linkedinUrl,
      },
      onCost,
    );
    const name = text(output.name);
    if (!name) return null;
    return defined({
      name,
      domain: text(output.domain),
      description: text(output.description),
      industry: text(output.industry),
      employees: text(output.employees),
      founded: typeof output.founded === "number" ? output.founded : undefined,
      location: text(output.location),
      cnpj: text(output.cnpj) ?? text(output.tax_id) ?? text(output.legal_identifier),
      size: text(output.size) ?? text(output.porte),
    });
  }

  async workEmail(lookup: EmailLookup, onCost?: CostReport): Promise<EnrichedEmail | null> {
    let domainMatch: unknown;
    const output = await this.call(
      "treg.people.email.find",
      {
        linkedin_url: lookup.linkedinUrl,
        full_name: lookup.fullName,
        domain: lookup.domain,
      },
      onCost,
      (meta) => {
        domainMatch = meta.domain_match;
      },
    );
    // An address at another domain is most often a former employer's: it is not how to reach them here.
    if (domainMatch === false) return null;
    const email = text(output.email);
    if (!email) return null;
    return defined({
      email,
      confidence: typeof output.confidence === "number" ? output.confidence : undefined,
      verified: typeof output.verified === "boolean" ? output.verified : undefined,
    });
  }

  async people(lookup: CommitteeLookup, onCost?: CostReport): Promise<EnrichedMember[]> {
    // Each of the first roles is searched, and everyone listed there too, all at once: the service answers in ten
    // seconds or so, and asking one after the other would make the person wait for the sum. A search refused for
    // payment does not end the others: the service answers some from sources that cost nothing.
    const searches: Array<string | undefined> = [
      ...lookup.roles.slice(0, MAX_PARALLEL_ROLES),
      undefined,
    ];
    const body = (role: string | undefined) =>
      lookup.domain
        ? { company_domain: lookup.domain, ...(role ? { title: role } : {}), limit: lookup.limit }
        : { q: [role, lookup.company].filter(Boolean).join(" at "), limit: lookup.limit };
    const answers = await Promise.allSettled(
      searches.map((role) => this.call("treg.people.search", body(role), onCost)),
    );
    const found = new Map<string, EnrichedMember>();
    let lastError: unknown;
    let successfulCalls = 0;
    for (const answer of answers) {
      if (answer.status === "rejected") {
        lastError = answer.reason;
        getLogger().warn("enrichment people search failed", {
          status: answer.reason instanceof EnrichmentCallError ? answer.reason.status : undefined,
          kind: enrichmentFailureKind(answer.reason),
        });
        continue;
      }
      successfulCalls += 1;
      const rows = Array.isArray(answer.value.people) ? answer.value.people : [];
      for (const row of rows) {
        const member = memberOf(row);
        if (member && !found.has(memberKey(member))) found.set(memberKey(member), member);
      }
    }
    if (found.size === 0 && successfulCalls === 0 && lastError) throw lastError;
    return [...found.values()].slice(0, lookup.limit);
  }

  async phone(lookup: PhoneLookup, onCost?: CostReport): Promise<string | null> {
    const output = await this.call(
      "treg.people.phone.find",
      {
        linkedin_url: lookup.linkedinUrl,
        email: lookup.email,
        full_name: lookup.fullName,
        domain: lookup.domain,
      },
      onCost,
    );
    return text(output.phone) ?? null;
  }

  async companyLinkedin(
    lookup: { domain?: string; name?: string },
    onCost?: CostReport,
  ): Promise<string | null> {
    const domain = cleanDomain(lookup.domain);
    if (domain) {
      const output = await this.call("blitzapi.companies.domain-to-linkedin", { domain }, onCost);
      if (output.found === false) return null;
      return text(output.company_linkedin_url) ?? null;
    }
    const name = text(lookup.name);
    if (name) {
      const output = await this.call("treg.companies.enrich", { name }, onCost);
      return text(output.linkedin_url) ?? null;
    }
    return null;
  }

  async linkedinEmployees(
    lookup: { companyLinkedinUrl: string; limit: number },
    onCost?: CostReport,
  ): Promise<EnrichedMember[]> {
    const maxResults = Math.max(1, Math.min(50, lookup.limit));
    const found = new Map<string, EnrichedMember>();
    const output = await this.call(
      "blitzapi.people.employee-finder",
      {
        company_linkedin_url: lookup.companyLinkedinUrl,
        max_results: maxResults,
        page: 1,
      },
      onCost,
    );
    const rows = Array.isArray(output.results) ? output.results : [];
    for (const row of rows) {
      const member = employeeOf(row);
      if (member && !found.has(memberKey(member))) found.set(memberKey(member), member);
    }
    if (found.size === 0) {
      try {
        const filteredOutput = await this.call(
          "blitzapi.people.employee-finder",
          {
            company_linkedin_url: lookup.companyLinkedinUrl,
            max_results: maxResults,
            page: 1,
            job_level: ["C-Team", "VP", "Director", "Manager"],
          },
          onCost,
        );
        const filteredRows = Array.isArray(filteredOutput.results) ? filteredOutput.results : [];
        for (const row of filteredRows) {
          const member = employeeOf(row);
          if (member && !found.has(memberKey(member))) found.set(memberKey(member), member);
        }
      } catch (error) {
        getLogger().warn("enrichment employee-finder filtered attempt failed", {
          status: error instanceof EnrichmentCallError ? error.status : undefined,
        });
      }
    }
    return [...found.values()].slice(0, lookup.limit);
  }
}

function cleanDomain(value: unknown): string | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  return (
    raw
      .replace(/^https?:\/\//i, "")
      .replace(/^www\./i, "")
      .split("/")[0]
      ?.trim() || undefined
  );
}

/**
 * A person's LinkedIn profile however the service names it: Treg's people search answers it as `profile_url`, which was
 * read as nothing, so every person came without a profile and the phone lookup (which goes by profile) found none.
 */
function linkedinProfileOf(fields: Record<string, unknown>): string | undefined {
  const direct = text(fields.linkedin_url) ?? text(fields.linkedinUrl);
  if (direct) return direct;
  for (const key of ["profile_url", "linkedin", "linkedin_profile_url", "profileUrl"]) {
    const value = text(fields[key]);
    if (value && /linkedin\.com\//i.test(value)) return value;
  }
  return undefined;
}

function employeeOf(row: unknown): EnrichedMember | undefined {
  if (!row || typeof row !== "object") return undefined;
  const fields = row as Record<string, unknown>;
  const fullName = text(fields.full_name) ?? text(fields.name);
  if (!fullName) return undefined;
  let title = text(fields.headline);
  if (!title && Array.isArray(fields.experiences)) {
    const current = fields.experiences.find(
      (exp) =>
        exp && typeof exp === "object" && (exp as Record<string, unknown>).job_is_current === true,
    ) as Record<string, unknown> | undefined;
    title = current ? text(current.job_title) : undefined;
  }
  return defined({
    fullName,
    title,
    linkedinUrl: linkedinProfileOf(fields),
  });
}

function memberOf(row: unknown): EnrichedMember | undefined {
  if (!row || typeof row !== "object") return undefined;
  const fields = row as Record<string, unknown>;
  const fullName = text(fields.full_name) ?? text(fields.name);
  if (!fullName) return undefined;
  return defined({
    fullName,
    title: text(fields.title) ?? text(fields.headline),
    linkedinUrl: linkedinProfileOf(fields),
    email: text(fields.email),
    phone: text(fields.phone),
  });
}

/** The same person however the lookups spell them: by profile, else by e-mail, else by name. */
function memberKey(member: EnrichedMember): string {
  return (
    member.linkedinUrl?.toLowerCase().replace(/\/+$/, "") ??
    member.email?.toLowerCase() ??
    member.fullName.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
  );
}

export type EnrichmentToolResult =
  | { found: true; data: object }
  | { found: false }
  | { error: string };

/** What a tool call asks for: its price class and how to ask, or what is missing from the request. */
export type EnrichmentPlan =
  | {
      action: PlatformAction;
      run: (provider: EnrichmentProvider, onCost?: CostReport) => Promise<object | null>;
    }
  | { error: string };

export function planEnrichment(args: Record<string, unknown>): EnrichmentPlan {
  const email = text(args.email);
  const linkedinUrl = text(args.linkedinUrl);
  const fullName = text(args.fullName);
  const domain = text(args.domain);
  const name = text(args.name);
  const named = Boolean(fullName && domain);
  switch (args.kind) {
    case "person":
      if (!email && !linkedinUrl && !named) {
        return { error: "Give an email, a LinkedIn URL, or a name with a company domain." };
      }
      return {
        action: "enrich.person",
        run: (provider, onCost) =>
          provider.person({ email, linkedinUrl, fullName, domain }, onCost),
      };
    case "company":
      if (!domain && !name && !linkedinUrl) {
        return { error: "Give a domain, a name or a LinkedIn URL." };
      }
      return {
        action: "enrich.company",
        run: (provider, onCost) => provider.company({ domain, name, linkedinUrl }, onCost),
      };
    case "email":
      if (!linkedinUrl && !named) {
        return { error: "Give a LinkedIn URL, or a name with a company domain." };
      }
      return {
        action: "enrich.email",
        run: (provider, onCost) => provider.workEmail({ linkedinUrl, fullName, domain }, onCost),
      };
    default:
      return { error: "kind must be person, company or email." };
  }
}

/** Runs a planned lookup and answers in words a bot can use, with nothing about the source. */
export async function runEnrichment(
  provider: EnrichmentProvider,
  plan: Exclude<EnrichmentPlan, { error: string }>,
  onCost?: CostReport,
): Promise<EnrichmentToolResult> {
  try {
    const data = await plan.run(provider, onCost);
    return data ? { found: true, data } : { found: false };
  } catch (error) {
    const kind = enrichmentFailureKind(error);
    getLogger().warn("enrichment tool failed", {
      kind,
      status: error instanceof EnrichmentCallError ? error.status : undefined,
    });
    // The service's own words can carry the key or its name; neither goes to the bot.
    return { error: enrichmentBotError(kind) };
  }
}
