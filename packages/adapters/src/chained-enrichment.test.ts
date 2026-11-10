import { PROVIDER_MONTHLY_COST_CAP_MICROS } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import type { ApifyPeopleSource } from "./apify-enrichment.js";
import { ChainedEnrichment, type ProviderBudget } from "./chained-enrichment.js";
import { type EnrichedMember, EnrichmentCallError, type EnrichmentProvider } from "./enrichment.js";

const ana: EnrichedMember = { fullName: "Ana Souza", linkedinUrl: "https://linkedin.com/in/ana" };
const lookup = { domain: "acme.com.br", company: "Acme", roles: [], limit: 3 };

function primary(over: Partial<EnrichmentProvider> = {}): EnrichmentProvider {
  return {
    person: vi.fn(async () => null),
    company: vi.fn(async () => null),
    workEmail: vi.fn(async () => null),
    phone: vi.fn(async () => null),
    people: vi.fn(async () => []),
    ...over,
  };
}

function apifySource(over: Partial<ApifyPeopleSource> = {}) {
  return {
    configured: vi.fn(async () => true),
    people: vi.fn(async () => [ana]),
    ...over,
  } as unknown as ApifyPeopleSource;
}

function budget(
  spent: Record<string, number> = {},
): ProviderBudget & { record: ReturnType<typeof vi.fn> } {
  return { spent: vi.fn(async () => spent), record: vi.fn(async () => {}) };
}

describe("ChainedEnrichment", () => {
  it("answers from the first service and never asks the second when it finds people", async () => {
    const apify = apifySource();
    const chain = new ChainedEnrichment({
      primary: primary({ people: vi.fn(async () => [ana]) }),
      apify,
    });
    expect(await chain.people(lookup)).toEqual([ana]);
    expect(apify.people).not.toHaveBeenCalled();
  });

  it("asks the second service when the first finds nobody", async () => {
    const apify = apifySource();
    const chain = new ChainedEnrichment({ primary: primary(), apify });
    expect(await chain.people(lookup)).toEqual([ana]);
    expect(apify.people).toHaveBeenCalledWith(
      { company: "Acme", domain: "acme.com.br", roles: [], limit: 3 },
      expect.any(Function),
    );
  });

  it("asks the second service too when the first finds people nobody can reach, and puts its own first", async () => {
    const nameOnly: EnrichedMember = { fullName: "Pedro Alves", title: "Analista" };
    const apify = apifySource();
    const chain = new ChainedEnrichment({
      primary: primary({ people: vi.fn(async () => [nameOnly]) }),
      apify,
    });
    expect(await chain.people(lookup)).toEqual([ana, nameOnly]);
    expect(apify.people).toHaveBeenCalledTimes(1);
  });

  it("keeps what the first service found when the second finds nobody", async () => {
    const nameOnly: EnrichedMember = { fullName: "Pedro Alves" };
    const chain = new ChainedEnrichment({
      primary: primary({ people: vi.fn(async () => [nameOnly]) }),
      apify: apifySource({ people: vi.fn(async () => []) as never }),
    });
    expect(await chain.people(lookup)).toEqual([nameOnly]);
  });

  it("asks the second service when the first has no credit, which is why it exists", async () => {
    const chain = new ChainedEnrichment({
      primary: primary({
        people: vi.fn(async () => {
          throw new EnrichmentCallError("out_of_balance", "refused", 402);
        }),
      }),
      apify: apifySource(),
    });
    expect(await chain.people(lookup)).toEqual([ana]);
  });

  it("fails with the first service's reason when nobody could help", async () => {
    const chain = new ChainedEnrichment({
      primary: primary({
        people: vi.fn(async () => {
          throw new EnrichmentCallError("out_of_balance", "refused", 402);
        }),
      }),
      apify: apifySource({
        people: vi.fn(async () => {
          throw new EnrichmentCallError("unavailable", "down");
        }),
      }),
    });
    await expect(chain.people(lookup)).rejects.toMatchObject({ kind: "out_of_balance" });
  });

  it("does not ask a second service that has no key", async () => {
    const apify = apifySource({ configured: vi.fn(async () => false) });
    const chain = new ChainedEnrichment({ primary: primary(), apify });
    expect(await chain.people(lookup)).toEqual([]);
    expect(apify.people).not.toHaveBeenCalled();
  });

  it("writes down what each service cost the workspace, and counts it for the next call", async () => {
    const ledger = budget();
    const chain = new ChainedEnrichment(
      {
        primary: primary({
          people: vi.fn(async (_lookup, onCost) => {
            onCost?.(2_000);
            return [];
          }),
        }),
        apify: apifySource({
          people: vi.fn(async (_lookup: unknown, onCost?: (micros: number) => void) => {
            onCost?.(50_000);
            return [ana];
          }) as never,
        }),
        budget: ledger,
      },
      undefined,
    ).scoped?.({ organizationId: "org_1" }) as EnrichmentProvider;
    expect(await chain.people(lookup)).toEqual([ana]);
    expect(ledger.record).toHaveBeenCalledWith("org_1", "treg", 2_000);
    expect(ledger.record).toHaveBeenCalledWith("org_1", "apify", 50_000);
    expect(ledger.spent).toHaveBeenCalledTimes(1);
  });

  it("skips a service whose share of the month is spent, and stops them all at the ceiling", async () => {
    const share = Math.round(PROVIDER_MONTHLY_COST_CAP_MICROS * 0.6);
    const apify = apifySource();
    const tregSpent = new ChainedEnrichment({
      primary: primary({ people: vi.fn(async () => [ana]) }),
      apify,
      budget: budget({ treg: share }),
    }).scoped?.({ organizationId: "org_1" }) as EnrichmentProvider;
    expect(await tregSpent.people(lookup)).toEqual([ana]);
    expect(apify.people).toHaveBeenCalledTimes(1);

    const allSpent = new ChainedEnrichment({
      primary: primary({ people: vi.fn(async () => [ana]) }),
      apify: apifySource(),
      budget: budget({ treg: share - 1, apify: PROVIDER_MONTHLY_COST_CAP_MICROS - share + 1 }),
    }).scoped?.({ organizationId: "org_1" }) as EnrichmentProvider;
    await expect(allSpent.people(lookup)).rejects.toMatchObject({ kind: "out_of_balance" });
  });

  it("does not meter anything when it is not scoped to a workspace", async () => {
    const ledger = budget();
    const chain = new ChainedEnrichment({
      primary: primary({
        people: vi.fn(async (_lookup, onCost) => {
          onCost?.(5_000);
          return [ana];
        }),
      }),
      budget: ledger,
    });
    await chain.people(lookup);
    expect(ledger.record).not.toHaveBeenCalled();
    expect(ledger.spent).not.toHaveBeenCalled();
  });
});
