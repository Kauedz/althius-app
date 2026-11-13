import type { DataProvider } from "@althius/contracts";
import { providerCallEstimateMicros } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { emailForPerson, type SiteContacts } from "./apify-actors.js";
import type { ApifyPeopleSource } from "./apify-enrichment.js";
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
import type { KipflowPeopleSource } from "./kipflow-people.js";
import { type HoldProviderCost, holdProviderCostIn, underCeiling } from "./provider-hold.js";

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
      /** The Brazilian company data: asked for people first, since it names who runs the company. */
      kipflow?: KipflowPeopleSource;
      apify?: ApifyPeopleSource;
      budget?: ProviderBudget;
    },
    private readonly organizationId?: string,
  ) {}

  scoped(scope: { organizationId: string }): EnrichmentProvider {
    return new ChainedEnrichment(this.options, scope.organizationId);
  }

  private paid<T>(
    provider: DataProvider,
    onCost: CostReport | undefined,
    run: (cost: CostReport) => Promise<T>,
  ): Promise<T> {
    return underCeiling(
      this.options.budget?.hold,
      this.organizationId,
      provider,
      providerCallEstimateMicros(provider),
      run,
      onCost,
    );
  }

  person(lookup: PersonLookup, onCost?: CostReport): Promise<EnrichedPerson | null> {
    return this.paid("treg", onCost, (cost) => this.options.primary.person(lookup, cost));
  }

  company(lookup: CompanyLookup, onCost?: CostReport): Promise<EnrichedCompany | null> {
    return this.paid("treg", onCost, (cost) => this.options.primary.company(lookup, cost));
  }

  /** The first service's address; when it finds none or fails, one published on the company's own website. */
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
    if (failure) throw failure;
    return null;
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

  companyLinkedin(
    lookup: { domain?: string; name?: string },
    onCost?: CostReport,
  ): Promise<string | null> {
    const { primary } = this.options;
    if (!primary.companyLinkedin) return Promise.resolve(null);
    return this.paid(
      "treg",
      onCost,
      async (cost) => (await primary.companyLinkedin?.(lookup, cost)) ?? null,
    );
  }

  linkedinEmployees(
    lookup: { companyLinkedinUrl: string; limit: number },
    onCost?: CostReport,
  ): Promise<EnrichedMember[]> {
    const { primary } = this.options;
    if (!primary.linkedinEmployees) return Promise.resolve([]);
    return this.paid(
      "treg",
      onCost,
      async (cost) => (await primary.linkedinEmployees?.(lookup, cost)) ?? [],
    );
  }

  /**
   * The first service, then the Brazilian company data (the managers and directors of the company's LinkedIn page, with
   * their title, profile and e-mail), then the Apify actors. Each is asked only when the one before found nobody or
   * failed, and one whose share of the month's ceiling is spent is skipped. The first service costs cents a person and
   * finds someone at two companies in three; the company data costs about R$ 0,64 a person, so it is the second chance,
   * for the companies the first service knows nothing of (in a measured run of 30 small companies, putting it first
   * raised the cost per person from R$ 0,08 to R$ 0,33 for 3 points more companies with a decision maker, and a
   * LinkedIn profile on 40% of the people). A failure of one is told only if the next ones fail too: a clean "nobody"
   * from a later service is an answer. A person found with no e-mail or phone is kept: the e-mail is looked up next, by
   * name and company, at a fraction of what an actor costs. In a measured run of 24 companies, asking the actors for
   * those people too raised the cost per person found from US$ 0.004 to US$ 0.034 for 4 points more companies with
   * someone.
   */
  async people(lookup: CommitteeLookup, onCost?: CostReport): Promise<EnrichedMember[]> {
    let failure: unknown;
    try {
      const found = await this.paid("treg", onCost, (cost) =>
        this.options.primary.people(lookup, cost),
      );
      if (found.length > 0) return found;
    } catch (error) {
      failure = error;
    }
    const { kipflow } = this.options;
    if (kipflow && (await kipflow.configured())) {
      try {
        const found = await this.paid("kipflow", onCost, (cost) => kipflow.people(lookup, cost));
        if (found.length > 0) return found.slice(0, lookup.limit);
        // The company data answered, with nobody: that, not the failure of the service before it, is what is told.
        failure = undefined;
      } catch (error) {
        failure ??= error;
      }
    }
    const { apify } = this.options;
    const asked = lookup.company ?? lookup.domain;
    if (apify && asked && (await apify.configured())) {
      try {
        const found = await this.paid("apify", onCost, (cost) =>
          apify.people(
            {
              company: lookup.company ?? lookup.domain ?? "",
              ...(lookup.domain ? { domain: lookup.domain } : {}),
              roles: lookup.roles,
              limit: lookup.limit,
            },
            cost,
          ),
        );
        if (found.length > 0) return found.slice(0, lookup.limit);
      } catch (error) {
        failure ??= error;
      }
    }
    if (failure) throw failure;
    return [];
  }
}
