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
    siteContacts: vi.fn(async () => ({ people: [], personalEmails: ["ana.souza@exemplo.com.br"] })),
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

describe("ChainedEnrichment.workEmail", () => {
  it("returns Treg email when Treg finds it and does not call siteContacts", async () => {
    const apify = apifySource();
    const chain = new ChainedEnrichment({
      primary: primary({
        workEmail: vi.fn(async () => ({ email: "treg@exemplo.com.br" })),
      }),
      apify,
    }).scoped({ organizationId: "org-1" });
    const result = await chain.workEmail({ fullName: "Ana Souza", domain: "exemplo.com.br" });
    expect(result).toEqual({ email: "treg@exemplo.com.br" });
    expect(apify.siteContacts).not.toHaveBeenCalled();
  });

  it("returns site email when Treg returns null, with scope", async () => {
    const apify = apifySource();
    const chain = new ChainedEnrichment({
      primary: primary({ workEmail: vi.fn(async () => null) }),
      apify,
    }).scoped({ organizationId: "org-1" });
    const result = await chain.workEmail({ fullName: "Ana Souza", domain: "exemplo.com.br" });
    expect(result).toEqual({ email: "ana.souza@exemplo.com.br" });
    expect(apify.siteContacts).toHaveBeenCalledTimes(1);
  });

  it("calls siteContacts only once when four workEmails run concurrently for the same domain", async () => {
    const apify = apifySource({
      siteContacts: vi.fn(async () => ({
        people: [
          { fullName: "Ana Souza", email: "ana.souza@exemplo.com.br" },
          { fullName: "Bruno Lima", email: "bruno.lima@exemplo.com.br" },
          { fullName: "Carlos Reis", email: "carlos.reis@exemplo.com.br" },
          { fullName: "Diana Dias", email: "diana.dias@exemplo.com.br" },
        ],
        personalEmails: [],
      })),
    });
    const chain = new ChainedEnrichment({
      primary: primary({ workEmail: vi.fn(async () => null) }),
      apify,
    }).scoped({ organizationId: "org-1" });
    const people = ["Ana Souza", "Bruno Lima", "Carlos Reis", "Diana Dias"];
    const results = await Promise.all(
      people.map((fullName) => chain.workEmail({ fullName, domain: "exemplo.com.br" })),
    );
    expect(results).toEqual([
      { email: "ana.souza@exemplo.com.br" },
      { email: "bruno.lima@exemplo.com.br" },
      { email: "carlos.reis@exemplo.com.br" },
      { email: "diana.dias@exemplo.com.br" },
    ]);
    expect(apify.siteContacts).toHaveBeenCalledTimes(1);
  });

  it("does not call siteContacts and returns null without scope", async () => {
    const apify = apifySource();
    const chain = new ChainedEnrichment({
      primary: primary({ workEmail: vi.fn(async () => null) }),
      apify,
    });
    const result = await chain.workEmail({ fullName: "Ana Souza", domain: "exemplo.com.br" });
    expect(result).toBeNull();
    expect(apify.siteContacts).not.toHaveBeenCalled();
  });

  it("does not call siteContacts when fullName or domain is missing", async () => {
    const apify = apifySource();
    const chain = new ChainedEnrichment({
      primary: primary({ workEmail: vi.fn(async () => null) }),
      apify,
    }).scoped({ organizationId: "org-1" });
    expect(await chain.workEmail({ domain: "exemplo.com.br" })).toBeNull();
    expect(await chain.workEmail({ fullName: "Ana Souza" })).toBeNull();
    expect(apify.siteContacts).not.toHaveBeenCalled();
  });

  it("does not call siteContacts and returns null when Apify budget share is spent", async () => {
    const apify = apifySource();
    const apifyShare = Math.round(PROVIDER_MONTHLY_COST_CAP_MICROS * 0.6);
    const chain = new ChainedEnrichment({
      primary: primary({ workEmail: vi.fn(async () => null) }),
      apify,
      budget: budget({ apify: apifyShare }),
    }).scoped({ organizationId: "org-1" });
    const result = await chain.workEmail({ fullName: "Ana Souza", domain: "exemplo.com.br" });
    expect(result).toBeNull();
    expect(apify.siteContacts).not.toHaveBeenCalled();
  });

  it("returns site email when Treg throws out_of_balance and site finds it", async () => {
    const apify = apifySource();
    const chain = new ChainedEnrichment({
      primary: primary({
        workEmail: vi.fn(async () => {
          throw new EnrichmentCallError("out_of_balance", "refused", 402);
        }),
      }),
      apify,
    }).scoped({ organizationId: "org-1" });
    const result = await chain.workEmail({ fullName: "Ana Souza", domain: "exemplo.com.br" });
    expect(result).toEqual({ email: "ana.souza@exemplo.com.br" });
    expect(apify.siteContacts).toHaveBeenCalledTimes(1);
  });

  it("rethrows Treg error when Treg throws and site does not find email", async () => {
    const apify = apifySource({
      siteContacts: vi.fn(async () => ({ people: [], personalEmails: [] })),
    });
    const chain = new ChainedEnrichment({
      primary: primary({
        workEmail: vi.fn(async () => {
          throw new EnrichmentCallError("unavailable", "treg error", 500);
        }),
      }),
      apify,
    }).scoped({ organizationId: "org-1" });
    await expect(
      chain.workEmail({ fullName: "Ana Souza", domain: "exemplo.com.br" }),
    ).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("resolves null when siteContacts throws, or rethrows Treg error if Treg also threw, never Apify error", async () => {
    const failingApify = apifySource({
      siteContacts: vi.fn(async () => {
        throw new EnrichmentCallError("unavailable", "apify error", 500);
      }),
    });
    const chainTregOk = new ChainedEnrichment({
      primary: primary({ workEmail: vi.fn(async () => null) }),
      apify: failingApify,
    }).scoped({ organizationId: "org-1" });
    expect(
      await chainTregOk.workEmail({ fullName: "Ana Souza", domain: "exemplo.com.br" }),
    ).toBeNull();

    const chainTregFail = new ChainedEnrichment({
      primary: primary({
        workEmail: vi.fn(async () => {
          throw new EnrichmentCallError("out_of_balance", "treg out of balance", 402);
        }),
      }),
      apify: failingApify,
    }).scoped({ organizationId: "org-1" });
    const err = await chainTregFail
      .workEmail({ fullName: "Ana Souza", domain: "exemplo.com.br" })
      .catch((e) => e);
    expect(err).toBeInstanceOf(EnrichmentCallError);
    expect(err).toMatchObject({ kind: "out_of_balance" });
  });

  it("phone never calls siteContacts", async () => {
    const apify = apifySource();
    const chain = new ChainedEnrichment({
      primary: primary({ phone: vi.fn(async () => null) }),
      apify,
    }).scoped({ organizationId: "org-1" });
    const result = await chain.phone({ fullName: "Ana Souza", domain: "exemplo.com.br" });
    expect(result).toBeNull();
    expect(apify.siteContacts).not.toHaveBeenCalled();
  });

  it("records cost reported by siteContacts in budget.record as apify once per domain", async () => {
    const ledger = budget();
    const apify = apifySource({
      siteContacts: vi.fn(async (_lookup: unknown, onCost?: (micros: number) => void) => {
        onCost?.(12_000);
        return { people: [], personalEmails: ["ana.souza@exemplo.com.br"] };
      }) as never,
    });
    const chain = new ChainedEnrichment({
      primary: primary({ workEmail: vi.fn(async () => null) }),
      apify,
      budget: ledger,
    }).scoped({ organizationId: "org-1" });
    const onCost = vi.fn();
    const results = await Promise.all([
      chain.workEmail({ fullName: "Ana Souza", domain: "exemplo.com.br" }, onCost),
      chain.workEmail({ fullName: "Ana Souza", domain: "exemplo.com.br" }, onCost),
    ]);
    expect(results[0]).toEqual({ email: "ana.souza@exemplo.com.br" });
    expect(results[1]).toEqual({ email: "ana.souza@exemplo.com.br" });
    expect(ledger.record).toHaveBeenCalledTimes(1);
    expect(ledger.record).toHaveBeenCalledWith("org-1", "apify", 12_000);
    expect(onCost).toHaveBeenCalledWith(12_000);
  });
});
