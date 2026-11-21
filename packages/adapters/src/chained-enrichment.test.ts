import { providerCallEstimateMicros } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import type { ApifyPeopleSource } from "./apify-enrichment.js";
import {
  ChainedEnrichment,
  COMMITTEE_DEADLINE_MS,
  type ProviderBudget,
  TREG_WINDOW_MS,
} from "./chained-enrichment.js";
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
    companyLinkedin: vi.fn(async () => undefined),
    linkedinEmployees: vi.fn(async () => []),
    workEmail: vi.fn(async () => null),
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
  it("asks the Apify lead actors first and does not ask Treg when they found enough reachable people", async () => {
    const team: EnrichedMember[] = [
      ana,
      { fullName: "Bia Lima", email: "bia@acme.com.br" },
      { fullName: "Cid Rocha", linkedinUrl: "https://linkedin.com/in/cid" },
    ];
    const first = primary({ people: vi.fn(async () => [ana]) });
    const apify = apifySource({ people: vi.fn(async () => team) });
    const chain = new ChainedEnrichment({ primary: first, apify });
    expect(await chain.people(lookup)).toEqual(team);
    expect(apify.people).toHaveBeenCalledWith(
      { company: "Acme", domain: "acme.com.br", roles: [], limit: 3 },
      expect.any(Function),
      undefined,
    );
    expect(first.people).not.toHaveBeenCalled();
  });

  it("asks Treg to fill what the actors missed, merging the same person", async () => {
    const first = primary({
      people: vi.fn(async () => [
        {
          fullName: "Ana Souza",
          linkedinUrl: "https://linkedin.com/in/ana",
          email: "ana@acme.com.br",
        },
        { fullName: "Pedro Alves", title: "Analista" },
      ]),
    });
    const chain = new ChainedEnrichment({ primary: first, apify: apifySource() });
    expect(await chain.people(lookup)).toEqual([
      {
        fullName: "Ana Souza",
        linkedinUrl: "https://linkedin.com/in/ana",
        email: "ana@acme.com.br",
      },
      { fullName: "Pedro Alves", title: "Analista" },
    ]);
  });

  it("asks Treg when the actors fail", async () => {
    const chain = new ChainedEnrichment({
      primary: primary({ people: vi.fn(async () => [ana]) }),
      apify: apifySource({
        people: vi.fn(async () => {
          throw new EnrichmentCallError("unavailable", "down");
        }),
      }),
    });
    expect(await chain.people(lookup)).toEqual([ana]);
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
    const apify = apifySource({ people: vi.fn(async () => []) });
    const chain = new ChainedEnrichment({
      primary: first,
      apify,
      budget: budget({ room: providerCallEstimateMicros("apify") }),
    }).scoped({ organizationId: "org" });
    await expect(chain.people(lookup)).rejects.toMatchObject({ kind: "limit_reached" });
    expect(apify.people).toHaveBeenCalledTimes(1);
    expect(first.people).not.toHaveBeenCalled();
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

  it("falls back from Treg to Apify for companyLinkedin, linkedinEmployees, and workEmail", async () => {
    const apify = apifySource({
      companyLinkedin: vi.fn(async () => "https://www.linkedin.com/company/acme"),
      linkedinEmployees: vi.fn(async () => [ana]),
      siteContacts: vi.fn(async () => ({ people: [], personalEmails: [] })),
      workEmail: vi.fn(async () => ({ email: "ana.souza@acme.com.br", verified: true })),
    });
    const chain = new ChainedEnrichment({
      primary: primary({
        companyLinkedin: vi.fn(async () => null),
        linkedinEmployees: vi.fn(async () => []),
        workEmail: vi.fn(async () => null),
      }),
      apify,
    }).scoped({ organizationId: "org-1" });

    expect(await chain.companyLinkedin!({ domain: "acme.com.br", name: "Acme" })).toBe(
      "https://www.linkedin.com/company/acme",
    );
    expect(
      await chain.linkedinEmployees!({
        companyLinkedinUrl: "https://www.linkedin.com/company/acme",
        limit: 5,
      }),
    ).toEqual([ana]);
    expect(await chain.workEmail({ fullName: "Ana Souza", domain: "acme.com.br" })).toEqual({
      email: "ana.souza@acme.com.br",
      verified: true,
    });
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

describe("ChainedEnrichment deadline", () => {
  const never = <T>() => new Promise<T>(() => {});

  it("ends a scoped people search inside the deadline when every service hangs, and says it ran out of time", async () => {
    vi.useFakeTimers();
    try {
      const first = primary({ people: vi.fn(() => never<EnrichedMember[]>()) });
      const apify = apifySource({ people: vi.fn(() => never<EnrichedMember[]>()) });
      const chain = new ChainedEnrichment({ primary: first, apify }).scoped({
        organizationId: "org-1",
      });
      const started = Date.now();
      const search = chain.people(lookup).catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(COMMITTEE_DEADLINE_MS + 5_000);
      const outcome = await search;
      expect(outcome).toMatchObject({ kind: "unavailable" });
      expect(Date.now() - started).toBeLessThanOrEqual(95_000);
      expect(chain.outOfTime?.()).toBe(true);
      // The actors were told how long they had, so a run cut at its deadline still hands over its rows.
      const actorDeadline = vi.mocked(apify.people).mock.calls[0]?.[2];
      expect(actorDeadline).toBeLessThanOrEqual(COMMITTEE_DEADLINE_MS - TREG_WINDOW_MS);
      expect(first.people).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the actors' people when Treg runs past its window, and settles within it", async () => {
    vi.useFakeTimers();
    try {
      const first = primary({ people: vi.fn(() => never<EnrichedMember[]>()) });
      const apify = apifySource({ people: vi.fn(async () => [ana]) });
      const chain = new ChainedEnrichment({ primary: first, apify }).scoped({
        organizationId: "org-1",
      });
      let settledAt = 0;
      const started = Date.now();
      const search = chain.people(lookup).then((found) => {
        settledAt = Date.now() - started;
        return found;
      });
      await vi.advanceTimersByTimeAsync(TREG_WINDOW_MS + 1_000);
      expect(await search).toEqual([ana]);
      expect(settledAt).toBeLessThanOrEqual(TREG_WINDOW_MS);
      expect(chain.outOfTime?.()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("skips the details lookups once the search's time is spent", async () => {
    vi.useFakeTimers();
    try {
      const first = primary({ workEmail: vi.fn(async () => ({ email: "ana@acme.com.br" })) });
      const chain = new ChainedEnrichment({ primary: first }).scoped({ organizationId: "org-1" });
      await vi.advanceTimersByTimeAsync(COMMITTEE_DEADLINE_MS);
      await expect(
        chain.workEmail({ fullName: "Ana Souza", domain: "acme.com.br" }),
      ).rejects.toMatchObject({ kind: "unavailable" });
      await expect(chain.phone({ fullName: "Ana Souza" } as never)).rejects.toMatchObject({
        kind: "unavailable",
      });
      expect(first.workEmail).not.toHaveBeenCalled();
      expect(chain.outOfTime?.()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("has no deadline outside a scoped search", async () => {
    const chain = new ChainedEnrichment({ primary: primary(), apify: apifySource() });
    await chain.people(lookup);
    expect(chain.outOfTime()).toBe(false);
  });
});
