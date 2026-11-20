import type { DataProvider } from "@althius/contracts";
import { providerCallEstimateMicros } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { emailForPerson, type SiteContacts } from "./apify-actors.js";
import type { ApifyPeopleSource } from "./apify-enrichment.js";
import { hasEnoughPeople, mergeMembers } from "./committee-members.js";
import type { EmailCheck, EmailVerdict } from "./email-check.js";
import type {
  CommitteeLookup,
  CompanyLookup,
  CostReport,
  EmailLookup,
  EnrichedCompany,
  EnrichedEmail,
  EnrichedMember,
  EnrichedPerson,
  EnrichmentProvider,
  PersonLookup,
  PhoneLookup,
} from "./enrichment.js";
import { EnrichmentCallError, enrichmentFailureKind } from "./enrichment.js";
import { type HoldProviderCost, holdProviderCostIn, underCeiling } from "./provider-hold.js";

/** A whole committee search, the people and then their details, ends within this; what was found by then is kept. */
export const COMMITTEE_DEADLINE_MS = 90_000;
/** Treg's share of it, when the actors left people to find. */
export const TREG_WINDOW_MS = 25_000;
/** Kept back at the end of the search to merge and save what was found. */
export const COMMITTEE_SAVE_RESERVE_MS = 5_000;
/** An actor run cut at its deadline still reads its dataset, which takes a moment. */
const APIFY_READ_GRACE_MS = 3_000;

/** What a workspace's monthly ceiling for the services' cost asks of a call: room to make it, and a way to write down its cost. */
export interface ProviderBudget {
  hold: HoldProviderCost;
}

/** The budget kept in the database, so it holds across every instance. */
export function platformProviderBudget(prisma: PrismaClient): ProviderBudget {
  return { hold: holdProviderCostIn(prisma) };
}

/**
 * The product's data lookups across more than one service. The first service is asked first, and the others only when
 * it finds nobody or fails. Every paid call first keeps room under the workspace's monthly ceiling for what the
 * services cost, in reais and summed over all of them, and writes down what it really cost when it ends. Scope it to a
 * workspace with `scoped` to apply the ceiling; the lookups that have a single source go straight to the first service.
 */
export class ChainedEnrichment implements EnrichmentProvider {
  /** One reading of each company's website per scoped search, shared by everyone looked up in it. */
  private readonly siteContactsByDomain = new Map<string, Promise<SiteContacts | null>>();

  constructor(
    private readonly options: {
      primary: EnrichmentProvider;
      apify?: ApifyPeopleSource;
      budget?: ProviderBudget;
      deadlineMs?: number;
      tregWindowMs?: number;
      /** Checks each address found before it is kept; without it nothing is checked. */
      emailCheck?: EmailCheck;
    },
    private readonly organizationId?: string,
    /** When the scoped search started: its lookups share one deadline. */
    private readonly startedAt?: number,
  ) {}

  /** Set when a lookup was skipped or cut because the search ran out of time. */
  private cut = false;

  /** One search in a workspace: the monthly ceiling applies and every lookup shares the search's deadline. */
  scoped(scope: { organizationId: string }): EnrichmentProvider {
    return new ChainedEnrichment(this.options, scope.organizationId, Date.now());
  }

  outOfTime(): boolean {
    return this.cut;
  }

  async checkEmail(email: string): Promise<EmailVerdict> {
    return (await this.options.emailCheck?.check(email)) ?? "unknown";
  }

  /** What is left of the search's time, less what saving needs; unbounded outside a scoped search. */
  private left(): number {
    if (this.startedAt === undefined) return Number.POSITIVE_INFINITY;
    const deadline = this.options.deadlineMs ?? COMMITTEE_DEADLINE_MS;
    return this.startedAt + deadline - COMMITTEE_SAVE_RESERVE_MS - Date.now();
  }

  /**
   * A paid call, cut at `windowMs` and at what is left of the search. A call with no time left is not made, and one cut
   * short is let go: both fail as unavailable, so the next source or the rows already found carry on.
   */
  private paid<T>(
    provider: DataProvider,
    onCost: CostReport | undefined,
    run: (cost: CostReport) => Promise<T>,
    windowMs = Number.POSITIVE_INFINITY,
  ): Promise<T> {
    const call = () =>
      underCeiling(
        this.options.budget?.hold,
        this.organizationId,
        provider,
        providerCallEstimateMicros(provider),
        run,
        onCost,
      );
    const ms = Math.min(windowMs, this.left());
    if (ms === Number.POSITIVE_INFINITY) return call();
    const outOfTime = () => {
      this.cut = true;
      return new EnrichmentCallError("unavailable", "The search ran out of time");
    };
    if (ms <= 0) return Promise.reject(outOfTime());
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
      call(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(outOfTime()), ms);
      }),
    ]).finally(() => clearTimeout(timer));
  }

  person(lookup: PersonLookup, onCost?: CostReport): Promise<EnrichedPerson | null> {
    return this.paid("treg", onCost, (cost) => this.options.primary.person(lookup, cost));
  }

  company(lookup: CompanyLookup, onCost?: CostReport): Promise<EnrichedCompany | null> {
    return this.paid("treg", onCost, (cost) => this.options.primary.company(lookup, cost));
  }

  /** The first service's address; when it finds none or fails, one published on the company's website, then email-finder actors. */
  async workEmail(lookup: EmailLookup, onCost?: CostReport): Promise<EnrichedEmail | null> {
    let failure: unknown;
    try {
      const found = await this.paid("treg", onCost, (cost) =>
        this.options.primary.workEmail(lookup, cost),
      );
      if (found) return found;
    } catch (error) {
      failure = error;
    }
    const email = await this.siteEmail(lookup, onCost).catch(() => undefined);
    if (email) return { email };
    const foundByActor = await this.apifyWorkEmail(lookup, onCost).catch(() => null);
    if (foundByActor) return foundByActor;
    if (failure) throw failure;
    return null;
  }

  private async apifyWorkEmail(
    lookup: EmailLookup,
    onCost?: CostReport,
  ): Promise<EnrichedEmail | null> {
    const { apify } = this.options;
    if (!apify?.workEmail || !this.organizationId) return null;
    if (!(await apify.configured())) return null;
    return this.paid("apify", onCost, (cost) => apify.workEmail(lookup, cost));
  }

  /**
   * A person's address from their company's website. Only within a workspace, so the monthly ceiling applies, and
   * only with a name and a domain to match; the site is read once per company however many people are looked up.
   */
  private async siteEmail(lookup: EmailLookup, onCost?: CostReport): Promise<string | undefined> {
    const { apify } = this.options;
    const domain = lookup.domain
      ?.trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("/")[0];
    if (!apify || !this.organizationId || !domain || !lookup.fullName) return undefined;
    if (!(await apify.configured())) return undefined;
    let contacts = this.siteContactsByDomain.get(domain);
    if (!contacts) {
      contacts = this.paid("apify", onCost, (cost) => apify.siteContacts({ domain }, cost)).catch(
        () => null,
      );
      this.siteContactsByDomain.set(domain, contacts);
    }
    const found = await contacts;
    return found ? emailForPerson(found, { fullName: lookup.fullName }, domain) : undefined;
  }

  /** Only the first service: the contact actors find a company's numbers, never a person's. */
  phone(lookup: PhoneLookup, onCost?: CostReport): Promise<string | null> {
    return this.paid("treg", onCost, (cost) => this.options.primary.phone(lookup, cost));
  }

  async companyLinkedin(
    lookup: { domain?: string; name?: string },
    onCost?: CostReport,
  ): Promise<string | null> {
    const { primary, apify } = this.options;
    let failure: unknown;
    if (primary.companyLinkedin) {
      try {
        const found = await this.paid(
          "treg",
          onCost,
          async (cost) => (await primary.companyLinkedin?.(lookup, cost)) ?? null,
        );
        if (found) return found;
      } catch (error) {
        failure = error;
      }
    }
    const query = {
      company: lookup.name ?? lookup.domain ?? "",
      ...(lookup.domain ? { domain: lookup.domain } : {}),
    };
    if (apify && (lookup.name || lookup.domain) && (await apify.configured())) {
      try {
        const found = await this.paid(
          "apify",
          onCost,
          async (cost) => (await apify.companyLinkedin(query, cost)) ?? null,
        );
        if (found) return found;
      } catch (error) {
        failure ??= error;
      }
    }
    if (failure) throw failure;
    return null;
  }

  async linkedinEmployees(
    lookup: { companyLinkedinUrl: string; limit: number },
    onCost?: CostReport,
  ): Promise<EnrichedMember[]> {
    const { primary, apify } = this.options;
    let failure: unknown;
    if (primary.linkedinEmployees) {
      try {
        const found = await this.paid(
          "treg",
          onCost,
          async (cost) => (await primary.linkedinEmployees?.(lookup, cost)) ?? [],
        );
        if (found.length > 0) return found;
      } catch (error) {
        failure = error;
      }
    }
    if (apify?.linkedinEmployees && (await apify.configured())) {
      try {
        const found = await this.paid("apify", onCost, (cost) =>
          apify.linkedinEmployees(lookup, cost),
        );
        if (found.length > 0) return found;
      } catch (error) {
        failure ??= error;
      }
    }
    if (failure) throw failure;
    return [];
  }

  /**
   * Asks the Apify lead actors first; Treg is asked next when they found fewer people than asked for, or fewer than
   * half with an e-mail or a LinkedIn profile, and only fills what they missed. In a scoped search the actors get what
   * is left less Treg's window, and Treg at most its window, so both end inside the search's deadline.
   */
  async people(lookup: CommitteeLookup, onCost?: CostReport): Promise<EnrichedMember[]> {
    let apifyFailure: unknown;
    let tregFailure: unknown;
    let found: EnrichedMember[] = [];
    const { apify } = this.options;
    const asked = lookup.company ?? lookup.domain;
    const tregWindowMs = this.options.tregWindowMs ?? TREG_WINDOW_MS;
    if (apify && asked && (await apify.configured())) {
      const apifyMs = Math.max(0, this.left() - tregWindowMs - APIFY_READ_GRACE_MS);
      try {
        const people = await this.paid(
          "apify",
          onCost,
          (cost) =>
            apify.people(
              {
                company: lookup.company ?? lookup.domain ?? "",
                ...(lookup.domain ? { domain: lookup.domain } : {}),
                roles: lookup.roles,
                limit: lookup.limit,
              },
              cost,
              Number.isFinite(apifyMs) ? apifyMs : undefined,
            ),
          apifyMs + APIFY_READ_GRACE_MS,
        );
        found = mergeMembers([], people);
      } catch (error) {
        apifyFailure = error;
      }
    }
    const reachable = (member: EnrichedMember) => Boolean(member.email || member.linkedinUrl);
    if (!hasEnoughPeople(found, lookup.limit, reachable)) {
      try {
        const people = await this.paid(
          "treg",
          onCost,
          (cost) => this.options.primary.people(lookup, cost),
          tregWindowMs,
        );
        found = mergeMembers(found, people);
      } catch (error) {
        tregFailure = error;
      }
    }
    if (found.length > 0) return found.slice(0, lookup.limit);
    // Nobody found: the most telling reason wins, a refusal (no credit, no room) over a service that was down.
    const failures = [apifyFailure, tregFailure].filter((error) => error !== undefined);
    const telling = failures.find((error) => enrichmentFailureKind(error) !== "unavailable");
    const failure = telling ?? failures[0];
    if (failure) throw failure;
    return [];
  }
}
