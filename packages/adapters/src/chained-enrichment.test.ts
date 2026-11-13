import { providerCallEstimateMicros } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import type { ApifyPeopleSource } from "./apify-enrichment.js";
import { ChainedEnrichment, type ProviderBudget } from "./chained-enrichment.js";
import { type EnrichedMember, EnrichmentCallError, type EnrichmentProvider } from "./enrichment.js";
import type { KipflowPeopleSource } from "./kipflow-people.js";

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

/** A ceiling with `room` left in millionths of a US dollar, and the services it refuses outright; `record` sees what each call cost. */
function budget(options: { room?: number; refuse?: string[] } = {}) {
  let room = options.room ?? Number.POSITIVE_INFINITY;
  const record = vi.fn(async (_organizationId: string, _provider: string, _micros: number) => {});
  const hold = vi.fn(
    async (input: { organizationId: string; provider: string; estimateMicros: number }) => {
      if (options.refuse?.includes(input.provider) || input.estimateMicros > room) return null;
      room -= input.estimateMicros;
      return {
        settle: async (micros: number) => {
          if (micros > 0) await record(input.organizationId, input.provider, micros);
        },
      };
    },
  );
  return { hold, record } as unknown as ProviderBudget & {
    hold: typeof hold;
    record: typeof record;
  };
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

  it("keeps people the first service found even with no e-mail or phone, and does not pay an actor for them", async () => {
    // Their e-mail is looked up next by name and company, which costs a fraction of an actor.
    const nameOnly: EnrichedMember = { fullName: "Pedro Alves", title: "Analista" };
    const apify = apifySource();
    const chain = new ChainedEnrichment({
      primary: primary({ people: vi.fn(async () => [nameOnly]) }),
      apify,
    });
    expect(await chain.people(lookup)).toEqual([nameOnly]);
    expect(apify.people).not.toHaveBeenCalled();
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
    expect(ledger.hold).toHaveBeenCalledTimes(2);
  });

  it("asks the next service when one is refused for lack of room, and ends with the limit when all are", async () => {
    const apify = apifySource();
    const tregRefused = new ChainedEnrichment({
      primary: primary({ people: vi.fn(async () => [ana]) }),
      apify,
      budget: budget({ refuse: ["treg"] }),
    }).scoped?.({ organizationId: "org_1" }) as EnrichmentProvider;
    expect(await tregRefused.people(lookup)).toEqual([ana]);
    expect(apify.people).toHaveBeenCalledTimes(1);

    const allRefused = new ChainedEnrichment({
      primary: primary({ people: vi.fn(async () => [ana]) }),
      apify: apifySource(),
      budget: budget({ refuse: ["treg", "apify"] }),
    }).scoped?.({ organizationId: "org_1" }) as EnrichmentProvider;
    await expect(allRefused.people(lookup)).rejects.toMatchObject({ kind: "limit_reached" });
  });

  it("keeps room for each call in turn, so the next is refused when the last room went to the one before", async () => {
    const first = primary();
    const apify = apifySource();
    const chain = new ChainedEnrichment({
      primary: first,
      apify,
      budget: budget({ room: providerCallEstimateMicros("treg") }),
    }).scoped({ organizationId: "org" });
    await expect(chain.people(lookup)).rejects.toMatchObject({ kind: "limit_reached" });
    expect(first.people).toHaveBeenCalledTimes(1);
    expect(apify.people).not.toHaveBeenCalled();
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
    expect(ledger.hold).not.toHaveBeenCalled();
  });
});

function kipflowSource(over: Partial<KipflowPeopleSource> = {}) {
  return {
    configured: vi.fn(async () => true),
    people: vi.fn(async () => [ana]),
    ...over,
  } as unknown as KipflowPeopleSource;
}

describe("ChainedEnrichment with the Brazilian company data as the second chance", () => {
  it("answers from the first service, and asks neither the company data nor the actors when it finds people", async () => {
    const kipflow = kipflowSource();
    const first = primary({ people: vi.fn(async () => [ana]) });
    const apify = apifySource();
    const chain = new ChainedEnrichment({ kipflow, primary: first, apify });
    expect(await chain.people(lookup)).toEqual([ana]);
    expect(first.people).toHaveBeenCalledTimes(1);
    expect(kipflow.people).not.toHaveBeenCalled();
    expect(apify.people).not.toHaveBeenCalled();
  });

  it("asks the company data when the first service finds nobody, and the actors only after it", async () => {
    const kipflow = kipflowSource();
    const apify = apifySource();
    const chain = new ChainedEnrichment({ kipflow, primary: primary(), apify });
    expect(await chain.people(lookup)).toEqual([ana]);
    expect(kipflow.people).toHaveBeenCalledWith(lookup, expect.any(Function));
    expect(apify.people).not.toHaveBeenCalled();
    const none = kipflowSource({ people: vi.fn(async () => []) });
    const apify2 = apifySource();
    await new ChainedEnrichment({ kipflow: none, primary: primary(), apify: apify2 }).people(
      lookup,
    );
    expect(apify2.people).toHaveBeenCalledTimes(1);
  });

  it("keeps no more people than were asked for", async () => {
    const more = [ana, { fullName: "B" }, { fullName: "C" }, { fullName: "D" }];
    const chain = new ChainedEnrichment({
      kipflow: kipflowSource({ people: vi.fn(async () => more) }),
      primary: primary(),
    });
    expect(await chain.people({ ...lookup, limit: 2 })).toEqual(more.slice(0, 2));
  });

  it("goes on to the company data when the first service fails, whatever the failure", async () => {
    for (const kind of ["not_configured", "out_of_balance", "unavailable"] as const) {
      const kipflow = kipflowSource();
      const chain = new ChainedEnrichment({
        kipflow,
        primary: primary({
          people: vi.fn(async () => {
            throw new EnrichmentCallError(kind, "x");
          }),
        }),
      });
      expect(await chain.people(lookup), kind).toEqual([ana]);
      expect(kipflow.people).toHaveBeenCalledTimes(1);
    }
  });

  it("goes on to the actors when the company data fails, and tells its failure only if they find nobody either", async () => {
    const failing = () =>
      kipflowSource({
        people: vi.fn(async () => {
          throw new EnrichmentCallError("out_of_balance", "x");
        }),
      });
    const found = new ChainedEnrichment({
      kipflow: failing(),
      primary: primary(),
      apify: apifySource(),
    });
    expect(await found.people(lookup)).toEqual([ana]);
    const none = new ChainedEnrichment({
      kipflow: failing(),
      primary: primary(),
      apify: apifySource({ people: vi.fn(async () => []) as never }),
    });
    await expect(none.people(lookup)).rejects.toMatchObject({ kind: "out_of_balance" });
  });

  it("says nobody was found, and not that the first service failed, when the company data answers cleanly with nobody", async () => {
    const chain = new ChainedEnrichment({
      kipflow: kipflowSource({ people: vi.fn(async () => []) }),
      primary: primary({
        people: vi.fn(async () => {
          throw new EnrichmentCallError("unavailable", "x");
        }),
      }),
    });
    expect(await chain.people(lookup)).toEqual([]);
  });

  it("tells the failure when the first service and the company data both fail", async () => {
    const chain = new ChainedEnrichment({
      kipflow: kipflowSource({
        people: vi.fn(async () => {
          throw new EnrichmentCallError("out_of_balance", "x");
        }),
      }),
      primary: primary({
        people: vi.fn(async () => {
          throw new EnrichmentCallError("unavailable", "y");
        }),
      }),
    });
    await expect(chain.people(lookup)).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("does not ask a company data service that has no key", async () => {
    const kipflow = kipflowSource({ configured: vi.fn(async () => false) });
    const chain = new ChainedEnrichment({ kipflow, primary: primary() });
    expect(await chain.people(lookup)).toEqual([]);
    expect(kipflow.people).not.toHaveBeenCalled();
  });

  it("writes down what the company data cost the workspace, under its own name", async () => {
    const tally = budget();
    const kipflow = kipflowSource({
      people: vi.fn(async (_lookup: unknown, onCost?: (micros: number) => void) => {
        onCost?.(120_000);
        return [ana];
      }) as never,
    });
    const chain = new ChainedEnrichment({ kipflow, primary: primary(), budget: tally }).scoped({
      organizationId: "org",
    }) as ChainedEnrichment;
    await chain.people(lookup);
    expect(tally.record).toHaveBeenCalledWith("org", "kipflow", 120_000);
  });

  it("does not ask the company data when the ceiling has no room for it, and tells the limit", async () => {
    const kipflow = kipflowSource();
    const chain = new ChainedEnrichment({
      kipflow,
      primary: primary(),
      budget: budget({ refuse: ["kipflow"] }),
    }).scoped({ organizationId: "org" });
    await expect(chain.people(lookup)).rejects.toMatchObject({ kind: "limit_reached" });
    expect(kipflow.people).not.toHaveBeenCalled();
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

  it("does not call siteContacts and returns null when the ceiling has no room for the site actor", async () => {
    const apify = apifySource();
    const chain = new ChainedEnrichment({
      primary: primary({ workEmail: vi.fn(async () => null) }),
      apify,
      budget: budget({ refuse: ["apify"] }),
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
