import { randomUUID } from "node:crypto";
import type { DataProvider, ProviderCostSums } from "@althius/contracts";
import { providerHasBudget } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { providerCostSums, recordProviderCost } from "@althius/db";
import type { ApifyPeopleSource } from "./apify-enrichment.js";
import {
  type CommitteeLookup,
  type CompanyLookup,
  type CostReport,
  type EmailLookup,
  type EnrichedCompany,
  type EnrichedEmail,
  type EnrichedMember,
  type EnrichedPerson,
  EnrichmentCallError,
  type EnrichmentProvider,
  type PersonLookup,
  type PhoneLookup,
} from "./enrichment.js";

/** What the services cost each workspace this month, and where to write down a new cost. */
export interface ProviderBudget {
  spent(organizationId: string): Promise<ProviderCostSums>;
  record(organizationId: string, provider: DataProvider, micros: number): Promise<void>;
}

/** The budget kept in the database, so it holds across every instance. */
export function platformProviderBudget(prisma: PrismaClient): ProviderBudget {
  return {
    spent: (organizationId) => providerCostSums(prisma, organizationId, new Date()),
    record: (organizationId, provider, micros) =>
      recordProviderCost(prisma, {
        organizationId,
        provider,
        costMicros: micros,
        source: `cost:${provider}:${randomUUID()}`,
      }),
  };
}

const PAUSED = "The workspace reached its monthly ceiling for data lookups.";

/**
 * The product's data lookups across more than one service. The first service is asked first, and the others only when
 * it finds nobody or fails; a service whose share of the workspace's monthly cost ceiling is spent is skipped. The
 * lookups that have a single source go straight to the first service. Scope it to a workspace with `scoped` to apply
 * the ceiling and write down what each call costs.
 */
export class ChainedEnrichment implements EnrichmentProvider {
  private sums: Promise<ProviderCostSums> | undefined;

  constructor(
    private readonly options: {
      primary: EnrichmentProvider;
      apify?: ApifyPeopleSource;
      budget?: ProviderBudget;
    },
    private readonly organizationId?: string,
  ) {}

  scoped(scope: { organizationId: string }): EnrichmentProvider {
    return new ChainedEnrichment(this.options, scope.organizationId);
  }

  private async allowed(provider: DataProvider): Promise<boolean> {
    const { budget } = this.options;
    if (!budget || !this.organizationId) return true;
    this.sums ??= budget.spent(this.organizationId);
    return providerHasBudget(await this.sums, provider);
  }

  private async paid<T>(
    provider: DataProvider,
    onCost: CostReport | undefined,
    run: (cost: CostReport) => Promise<T>,
  ): Promise<T> {
    if (!(await this.allowed(provider))) throw new EnrichmentCallError("out_of_balance", PAUSED);
    let micros = 0;
    try {
      return await run((cost) => {
        micros += cost;
        onCost?.(cost);
      });
    } finally {
      const { budget } = this.options;
      if (budget && this.organizationId && micros > 0) {
        const sums = await (this.sums ?? Promise.resolve({} as ProviderCostSums));
        this.sums = Promise.resolve({ ...sums, [provider]: (sums[provider] ?? 0) + micros });
        await budget.record(this.organizationId, provider, micros).catch(() => undefined);
      }
    }
  }

  person(lookup: PersonLookup, onCost?: CostReport): Promise<EnrichedPerson | null> {
    return this.paid("treg", onCost, (cost) => this.options.primary.person(lookup, cost));
  }

  company(lookup: CompanyLookup, onCost?: CostReport): Promise<EnrichedCompany | null> {
    return this.paid("treg", onCost, (cost) => this.options.primary.company(lookup, cost));
  }

  workEmail(lookup: EmailLookup, onCost?: CostReport): Promise<EnrichedEmail | null> {
    return this.paid("treg", onCost, (cost) => this.options.primary.workEmail(lookup, cost));
  }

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
   * The first service's people. When it finds nobody, fails, or finds people with no way to reach them (no e-mail,
   * phone or profile), the Apify actors are asked too, in the order of their table, and what they find comes first.
   */
  async people(lookup: CommitteeLookup, onCost?: CostReport): Promise<EnrichedMember[]> {
    let failure: unknown;
    let weak: EnrichedMember[] = [];
    try {
      const found = await this.paid("treg", onCost, (cost) =>
        this.options.primary.people(lookup, cost),
      );
      if (found.some(canBeReached)) return found;
      weak = found;
    } catch (error) {
      failure = error;
    }
    const { apify } = this.options;
    const asked = lookup.company ?? lookup.domain;
    if (apify && asked && (await apify.configured()) && (await this.allowed("apify"))) {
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
        if (found.length > 0) return [...found, ...weak].slice(0, lookup.limit);
      } catch (error) {
        failure ??= error;
      }
    }
    if (weak.length > 0) return weak;
    if (failure) throw failure;
    return [];
  }
}

/** Whether there is any way to reach the person: an e-mail, a phone or their profile. */
function canBeReached(member: EnrichedMember): boolean {
  return Boolean(member.email || member.phone || member.linkedinUrl);
}
