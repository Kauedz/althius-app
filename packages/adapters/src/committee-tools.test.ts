import { COMMITTEE_MEMBER_CREDITS, COMMITTEE_MEMBER_MAX_CREDITS } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import type { ApifyPeopleSource } from "./apify-enrichment.js";
import { ChainedEnrichment } from "./chained-enrichment.js";
import type {
  ConnectedCommitteeApp,
  ConnectedCommitteeSource,
} from "./committee-connected-providers.js";
import { findCommittee, isGenericContactName } from "./committee-tools.js";
import { type EnrichedMember, EnrichmentCallError, type EnrichmentProvider } from "./enrichment.js";

function credits(options: { ok?: (call: number) => boolean } = {}) {
  let calls = 0;
  return {
    organizationOf: vi.fn(async () => "org_1"),
    spend: vi.fn(async () => {
      calls += 1;
      return options.ok?.(calls) === false
        ? { ok: false as const, balance: {} as never }
        : { ok: true as const, entryId: `e${calls}` };
    }),
    refund: vi.fn(async () => {}),
    recordCost: vi.fn(async () => {}),
  };
}

function prisma(options: { account?: object | null; known?: object[] } = {}) {
  return {
    targetAccount: {
      findFirst: vi.fn(async () =>
        options.account === undefined
          ? { id: "acc-1", name: "Acme Cargas", domain: "acme.com.br" }
          : options.account,
      ),
    },
    targetContact: { findMany: vi.fn(async () => options.known ?? []) },
  } as never;
}

function provider(over: Partial<EnrichmentProvider> = {}): EnrichmentProvider {
  return {
    person: vi.fn(),
    company: vi.fn(),
    workEmail: vi.fn(async () => null),
    phone: vi.fn(async () => null),
    people: vi.fn(async () => []),
    companyLinkedin: vi.fn(async () => null),
    linkedinEmployees: vi.fn(async () => []),
    ...over,
  } as EnrichmentProvider;
}

const linked = {
  account: { name: "Acme Cargas", link: "/app/contas/acc-1" },
  accountGuidance: expect.stringContaining("(/app/contas/acc-1)"),
};

const base = {
  context: { spaceId: "ws_1", userId: "u1" },
  botId: "bot-1",
  runId: "run-1",
  effectKey: "fx-1",
};

const rita: EnrichedMember = {
  fullName: "Rita Souza",
  title: "Diretora de Compras",
  linkedinUrl: "https://linkedin.com/in/rita",
  email: "rita@acme.com.br",
  phone: "+5511999990000",
};
const caio: EnrichedMember = {
  fullName: "Caio Lima",
  title: "Gerente de Suprimentos",
  linkedinUrl: "https://linkedin.com/in/caio",
};

const run = (args: Record<string, unknown>, deps: Partial<Parameters<typeof findCommittee>[0]>) =>
  findCommittee({
    ...base,
    prisma: prisma(),
    provider: provider(),
    credits: credits(),
    args: { accountId: "acc-1", ...args },
    ...deps,
  });

const app = (
  name: ConnectedCommitteeApp,
  over: Partial<ConnectedCommitteeSource> = {},
): ConnectedCommitteeSource => ({
  app: name,
  people: vi.fn(async () => []),
  ...over,
});

const connectedApps = (...sources: ConnectedCommitteeSource[]) =>
  new Map<ConnectedCommitteeApp, ConnectedCommitteeSource>(
    sources.map((source) => [source.app, source]),
  );

describe("committee_find", () => {
  it("links the account it searched, whether people were found or not", async () => {
    const found = await run(
      { people: 1 },
      { provider: provider({ people: vi.fn(async () => [rita]) }) },
    );
    expect(found).toMatchObject({
      found: 1,
      account: { name: "Acme Cargas", link: "/app/contas/acc-1" },
    });
    expect((found as { accountGuidance: string }).accountGuidance).toContain(
      "[Acme Cargas](/app/contas/acc-1)",
    );
    const none = await run({ people: 1 }, {});
    expect(none).toMatchObject({
      found: 0,
      account: { link: "/app/contas/acc-1" },
    });
  });

  it("escapes brackets of the company name inside the link text", async () => {
    const result = await run(
      { people: 1 },
      { prisma: prisma({ account: { id: "a b", name: "Acme [BR]", domain: null } }) },
    );
    expect((result as { accountGuidance: string }).accountGuidance).toContain(
      "[Acme \\[BR\\]](/app/contas/a%20b)",
    );
  });

  it("ends within 95 seconds when every lookup hangs, keeping and marking what was found", async () => {
    vi.useFakeTimers();
    try {
      const hang = () => new Promise<never>(() => {});
      const apify = {
        configured: async () => true,
        people: vi.fn(async () => [caio]),
        siteContacts: vi.fn(hang),
        companyLinkedin: vi.fn(hang),
        linkedinEmployees: vi.fn(hang),
        workEmail: vi.fn(hang),
      } as unknown as ApifyPeopleSource;
      const chain = new ChainedEnrichment({
        primary: provider({ people: vi.fn(hang), workEmail: vi.fn(hang), phone: vi.fn(hang) }),
        apify,
      });
      const started = Date.now();
      let settledAt = Number.POSITIVE_INFINITY;
      const search = run({ people: 2 }, { provider: chain }).then((result) => {
        settledAt = Date.now() - started;
        return result;
      });
      await vi.advanceTimersByTimeAsync(95_000);
      const result = await search;
      expect(settledAt).toBeLessThanOrEqual(95_000);
      expect(result).toMatchObject({ partial: true, found: 1 });
      expect((result as { people: Array<{ name: string }> }).people[0]?.name).toBe("Caio Lima");
    } finally {
      vi.useRealTimers();
    }
  });

  it("charges person with email and phone in three stages (profile, email, phone), each at its own price", async () => {
    const meter = credits();
    const lookup = provider({
      people: vi.fn(async (_lookup, onCost) => {
        onCost?.(2_000);
        return [rita];
      }),
    });
    const result = await run(
      { people: 1, roles: ["Compras"] },
      { credits: meter, provider: lookup },
    );
    expect(lookup.people).toHaveBeenCalledWith(
      {
        domain: "acme.com.br",
        company: "Acme Cargas",
        roles: ["Compras"],
        limit: 1,
      },
      expect.any(Function),
    );
    expect(meter.spend).toHaveBeenCalledTimes(3);
    expect(meter.spend).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        credits: COMMITTEE_MEMBER_CREDITS.profile,
        action: "enrich.committee_member",
        source: "spend:fx-1:0:profile",
      }),
    );
    expect(meter.spend).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        credits: COMMITTEE_MEMBER_CREDITS.email,
        action: "enrich.committee_member",
        source: "spend:fx-1:0:email",
      }),
    );
    expect(meter.spend).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        credits: COMMITTEE_MEMBER_CREDITS.phone,
        action: "enrich.committee_member",
        source: "spend:fx-1:0:phone",
      }),
    );
    expect(meter.recordCost).toHaveBeenCalledWith("e1", 2_000n);
    expect(result).toEqual({
      found: 1,
      discardedGeneric: 0,
      discardedOtherCompany: 0,
      people: [
        {
          name: "Rita Souza",
          title: "Diretora de Compras",
          persona: "decision_maker",
          linkedinUrl: "https://linkedin.com/in/rita",
          email: "rita@acme.com.br",
          phone: "+5511999990000",
        },
      ],
      notFound: 0,
      creditsSpent: COMMITTEE_MEMBER_MAX_CREDITS,
      source: "search",
      ...linked,
    });
  });

  it("includes person with only LinkedIn in people and charges only the profile", async () => {
    const meter = credits();
    const lookup = provider({
      people: vi.fn(async () => [caio]),
    });
    const result = await run({ people: 1 }, { credits: meter, provider: lookup });
    expect(meter.spend).toHaveBeenCalledTimes(1);
    expect(meter.spend).toHaveBeenCalledWith(
      expect.objectContaining({
        credits: COMMITTEE_MEMBER_CREDITS.profile,
        action: "enrich.committee_member",
        source: "spend:fx-1:0:profile",
      }),
    );
    expect(result).toEqual({
      found: 1,
      discardedGeneric: 0,
      discardedOtherCompany: 0,
      people: [
        {
          name: "Caio Lima",
          title: "Gerente de Suprimentos",
          persona: "influencer",
          linkedinUrl: "https://linkedin.com/in/caio",
        },
      ],
      notFound: 0,
      creditsSpent: COMMITTEE_MEMBER_CREDITS.profile,
      source: "search",
      ...linked,
    });
  });

  it("discards person with neither LinkedIn nor email nor phone with no charge", async () => {
    const meter = credits();
    const nameless: EnrichedMember = {
      fullName: "Desconhecido",
    };
    const lookup = provider({
      people: vi.fn(async () => [nameless]),
    });
    const result = await run({ people: 1 }, { credits: meter, provider: lookup });
    expect(meter.spend).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      people: [],
      notFound: 1,
      creditsSpent: 0,
    });
  });

  it("stops charging when credit runs out in the middle, omits unpaid data and returns noCredits: true", async () => {
    const meter = credits({ ok: (call) => call === 1 });
    const lookup = provider({
      people: vi.fn(async () => [
        {
          fullName: "Caio Lima",
          title: "Gerente de Suprimentos",
          linkedinUrl: "https://linkedin.com/in/caio",
        },
      ]),
      workEmail: vi.fn(async () => ({ email: "caio@acme.com.br" })),
      phone: vi.fn(async () => "+5511988880000"),
    });
    const result = await run({ people: 1 }, { credits: meter, provider: lookup });
    expect(meter.spend).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({
      people: [
        {
          name: "Caio Lima",
          title: "Gerente de Suprimentos",
          linkedinUrl: "https://linkedin.com/in/caio",
        },
      ],
      notFound: 0,
      creditsSpent: COMMITTEE_MEMBER_CREDITS.profile,
      noCredits: true,
    });
    const [person] = (result as { people: Array<{ email?: string; phone?: string }> }).people;
    expect(person?.email).toBeUndefined();
    expect(person?.phone).toBeUndefined();
  });

  it("uses plan B when normal search returns empty and returns candidates with source linkedin", async () => {
    const meter = credits();
    const lookup = provider({
      people: vi.fn(async () => []),
      companyLinkedin: vi.fn(async () => "https://linkedin.com/company/acme"),
      linkedinEmployees: vi.fn(async () => [caio]),
    });
    const result = await run({ people: 1 }, { credits: meter, provider: lookup });
    expect(result).toMatchObject({
      people: [
        {
          name: "Caio Lima",
          title: "Gerente de Suprimentos",
          linkedinUrl: "https://linkedin.com/in/caio",
        },
      ],
      notFound: 0,
      creditsSpent: COMMITTEE_MEMBER_CREDITS.profile,
      source: "linkedin",
      companyLinkedinUrl: "https://linkedin.com/company/acme",
    });
  });

  it("returns people: [] with structured reason and counts without ready English phrases when everything fails", async () => {
    const meter = credits();
    const lookup = provider({
      people: vi.fn(async () => {
        throw new EnrichmentCallError("unavailable", "Server error");
      }),
      companyLinkedin: vi.fn(async () => {
        throw new Error("Network error");
      }),
    });
    const result = await run({ people: 2 }, { credits: meter, provider: lookup });
    expect(result).toMatchObject({
      people: [],
      found: 0,
      notFound: 2,
      reason: "no_match",
      creditsSpent: 0,
    });
    expect((result as { stop?: boolean }).stop).toBeUndefined();
    expect(meter.spend).not.toHaveBeenCalled();
  });

  it("keeps stop: true and reason: not_configured when not_configured", async () => {
    const meter = credits();
    const lookup = provider({
      people: vi.fn(async () => {
        throw new EnrichmentCallError("not_configured", "Enrichment is not set up");
      }),
    });
    const result = await run({ people: 1 }, { credits: meter, provider: lookup });
    expect(result).toMatchObject({
      error: "Lookup is not set up.",
      stop: true,
      reason: "not_configured",
    });
    expect(meter.spend).not.toHaveBeenCalled();
  });

  it("says the search is paused, and charges nothing, when the data account has no credit", async () => {
    const meter = credits();
    const lookup = provider({
      people: vi.fn(async () => {
        throw new EnrichmentCallError("out_of_balance", "refused for payment", 402);
      }),
    });
    const result = await run({ people: 1 }, { credits: meter, provider: lookup });
    expect(result).toMatchObject({
      error: "Lookup is paused on our side. Try again later.",
      stop: true,
    });
    expect((result as { guidance?: string }).guidance).toMatch(/paused on our side/i);
    expect((result as { guidance?: string }).guidance).toMatch(/do not name any supplier/i);
    expect(meter.spend).not.toHaveBeenCalled();
  });

  it("gives the account's CNPJ to the search of people, so the company data can find the company by it", async () => {
    const lookup = provider({ people: vi.fn(async () => [rita]) });
    const withCnpj = prisma({
      account: {
        id: "acc-1",
        name: "Acme Cargas",
        domain: "acme.com.br",
        legalIdentifier: "11222333000181",
      },
    });
    await run({ people: 1 }, { provider: lookup, prisma: withCnpj });
    expect(lookup.people).toHaveBeenCalledWith(
      expect.objectContaining({ cnpj: "11222333000181", domain: "acme.com.br" }),
      expect.any(Function),
    );
  });

  it("asks for the people already in the committee on top, and leaves them out", async () => {
    const lookup = provider({
      people: vi.fn(async () => [rita, { ...caio, email: "caio@acme.com.br" }]),
    });
    const result = await run(
      { people: 1 },
      {
        provider: lookup,
        prisma: prisma({
          known: [
            { name: "Rita Souza", email: null, linkedinUrl: "https://linkedin.com/in/rita/" },
          ],
        }),
      },
    );
    expect(lookup.people).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 2 }),
      expect.any(Function),
    );
    expect(result).toMatchObject({ people: [{ name: "Caio Lima" }], notFound: 0 });
    expect((result as { people: unknown[] }).people).toHaveLength(1);
  });

  it("uses idempotent source keys so repeated calls with the same effectKey do not charge twice", async () => {
    const meter = credits();
    const lookup = provider({
      people: vi.fn(async () => [caio]),
    });
    await run({ people: 1 }, { credits: meter, provider: lookup, effectKey: "fx-idempotent" });
    expect(meter.spend).toHaveBeenCalledWith(
      expect.objectContaining({
        source: "spend:fx-idempotent:0:profile",
      }),
    );
  });

  it("refuses an account of another workspace, and a number of people it does not do", async () => {
    expect(await run({}, { prisma: prisma({ account: null }) })).toEqual({
      error: "Account not found.",
    });
    expect(await run({ people: 0 }, {})).toEqual({ error: "people is a number from 1 to 10." });
    expect(await run({ people: 11 }, {})).toEqual({ error: "people is a number from 1 to 10." });
  });

  it("searches an area asked as a persona by its family's titles", async () => {
    const lookup = provider({ people: vi.fn(async () => [caio]) });
    await run({ people: 1, roles: ["comercial", "Compras"] }, { provider: lookup });
    const asked = vi.mocked(lookup.people).mock.calls[0]?.[0].roles;
    expect(asked?.[0]).toBe("gerente comercial");
    expect(asked).toEqual(expect.arrayContaining(["SDR", "closer", "Compras"]));
  });

  it("neither saves nor charges an e-mail that cannot take mail, and asks the next source", async () => {
    const meter = credits();
    const checkEmail = vi.fn(async (email: string) =>
      email === "caio.lima@acme.com.br" ? ("valid" as const) : ("invalid" as const),
    );
    const lookup = provider({
      people: vi.fn(async () => [{ ...caio, email: "caio@acme.com.br" }]),
      workEmail: vi.fn(async () => ({ email: "c.lima@acme.com.br" })),
      checkEmail,
    });
    const result = (await run({ people: 1 }, { credits: meter, provider: lookup })) as {
      people: Array<{ email?: string }>;
    };
    expect(result.people).toHaveLength(1);
    expect(result.people[0]?.email).toBeUndefined();
    expect(checkEmail).toHaveBeenCalledWith("caio@acme.com.br");
    expect(checkEmail).toHaveBeenCalledWith("c.lima@acme.com.br");
    const sources = meter.spend.mock.calls.map(
      (call) => (call as unknown as [{ source: string }])[0].source,
    );
    expect(sources.some((source) => source.endsWith(":email"))).toBe(false);

    const kept = provider({
      people: vi.fn(async () => [{ ...caio, email: "caio@acme.com.br" }]),
      workEmail: vi.fn(async () => ({ email: "caio.lima@acme.com.br" })),
      checkEmail,
    });
    const found = (await run({ people: 1 }, { provider: kept })) as {
      people: Array<{ email?: string }>;
    };
    expect(found.people[0]?.email).toBe("caio.lima@acme.com.br");
  });

  it("looks for three people when it is not told how many", async () => {
    const lookup = provider();
    await run({}, { provider: lookup });
    expect(lookup.people).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 3 }),
      expect.any(Function),
    );
  });

  it("filters out members of another company while keeping those of the account domain", async () => {
    const meter = credits();
    const otherCompanyMember: EnrichedMember = {
      fullName: "Carlos Silva",
      company: "Outra Exemplo",
      linkedinUrl: "https://linkedin.com/in/carlos",
    };
    const validMember: EnrichedMember = {
      fullName: "Ana Souza",
      company: "Empresa Exemplo",
      email: "ana@acme.com.br",
      linkedinUrl: "https://linkedin.com/in/ana",
    };
    const genericMember: EnrichedMember = {
      fullName: "Atendimento — Barbearia Exemplo",
      email: "atendimento@acme.com.br",
      linkedinUrl: "https://linkedin.com/in/atendimento",
    };

    const lookup = provider({
      people: vi.fn(async () => [otherCompanyMember, validMember, genericMember]),
    });

    const result = await run({ people: 3 }, { credits: meter, provider: lookup });
    expect(result).toMatchObject({
      found: 1,
      discardedOtherCompany: 1,
      discardedGeneric: 1,
      people: [
        expect.objectContaining({
          name: "Ana Souza",
        }),
      ],
    });
  });

  it("looks up workEmail and phone for a candidate found with only name and role", async () => {
    const meter = credits();
    const daniel: EnrichedMember = {
      fullName: "Daniel Rodrigues",
      title: "CEO",
    };
    const workEmail = vi.fn(async (lookup: { fullName?: string; domain?: string }) => {
      expect(lookup.fullName).toBe("Daniel Rodrigues");
      expect(lookup.domain).toBe("acme.com.br");
      return { email: "daniel@acme.com.br" };
    });
    const phone = vi.fn(async (lookup: { fullName?: string; email?: string; domain?: string }) => {
      expect(lookup.fullName).toBe("Daniel Rodrigues");
      expect(lookup.email).toBe("daniel@acme.com.br");
      expect(lookup.domain).toBe("acme.com.br");
      return "+5511988887777";
    });
    const lookup = provider({
      people: vi.fn(async () => [daniel]),
      workEmail,
      phone,
    });

    const result = await run({ people: 1 }, { credits: meter, provider: lookup });
    expect(workEmail).toHaveBeenCalled();
    expect(phone).toHaveBeenCalled();
    expect(result).toMatchObject({
      found: 1,
      people: [
        expect.objectContaining({
          name: "Daniel Rodrigues",
          title: "CEO",
          email: "daniel@acme.com.br",
          phone: "+5511988887777",
        }),
      ],
    });
  });

  it("with all, asks the platform and every connected app at once and charges only the platform's data", async () => {
    const meter = credits();
    let releaseAlthius: (people: EnrichedMember[]) => void = () => {};
    const lookup = provider({
      people: vi.fn(
        () =>
          new Promise<EnrichedMember[]>((resolve) => {
            releaseAlthius = resolve;
          }),
      ),
    });
    const apolloPeople = vi.fn(async () => [{ ...caio, email: "caio.lima@gmail.com" }]);
    const hunterPeople = vi.fn(async () => [rita]);
    const clayPeople = vi.fn(async () => []);
    const search = run(
      { people: 3, providers: { profiles: "all", emails: "all", phones: "all" } },
      {
        credits: meter,
        provider: lookup,
        connected: connectedApps(
          app("apollo", { people: apolloPeople }),
          app("clay", { people: clayPeople }),
          app("hunter", { people: hunterPeople }),
        ),
      },
    );
    // The apps were asked while the platform's own search was still running.
    await vi.waitFor(() => {
      expect(apolloPeople).toHaveBeenCalled();
      expect(clayPeople).toHaveBeenCalled();
      expect(hunterPeople).toHaveBeenCalled();
    });
    releaseAlthius([{ fullName: "Bia Nunes", linkedinUrl: "https://linkedin.com/in/bia" }]);
    const result = await search;
    expect(result).toMatchObject({
      found: 3,
      sources: {
        althius: { people: 1 },
        apollo: { people: 1, emails: 1 },
        hunter: { people: 1, emails: 1, phones: 1 },
        clay: { people: 0 },
      },
    });
    const charged = meter.spend.mock.calls.map(
      (call) => (call as unknown as [{ source: string }])[0].source,
    );
    expect(charged.every((source) => source.endsWith(":profile"))).toBe(true);
    expect(charged).toHaveLength(1);
  });

  it("cuts a connected app that hangs at the search's deadline and marks the answer partial", async () => {
    vi.useFakeTimers();
    try {
      const hang = () => new Promise<never>(() => {});
      const started = Date.now();
      let settledAt = Number.POSITIVE_INFINITY;
      const search = run(
        { people: 2, providers: { profiles: "all", emails: "all", phones: "all" } },
        {
          provider: provider({ people: vi.fn(async () => [caio]) }),
          connected: connectedApps(
            app("apollo", { people: vi.fn(hang), workEmail: vi.fn(hang), phone: vi.fn(hang) }),
          ),
        },
      ).then((result) => {
        settledAt = Date.now() - started;
        return result;
      });
      await vi.advanceTimersByTimeAsync(95_000);
      const result = await search;
      expect(settledAt).toBeLessThanOrEqual(95_000);
      expect(result).toMatchObject({ partial: true, found: 1 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("tells an app whose connection was revoked apart from one never connected", async () => {
    const result = await run(
      { people: 1, providers: { profiles: "all", emails: "althius", phones: "althius" } },
      {
        provider: provider({ people: vi.fn(async () => [rita]) }),
        connected: connectedApps(),
        reconnect: ["apollo"],
      },
    );
    expect(result).toMatchObject({
      reconnectProviders: ["apollo"],
      unavailableProviders: ["clay", "hunter"],
    });
    expect((result as { guidance: string }).guidance).toMatch(/reconnect/);
  });

  it("uses only the connected app the person chose and spends no credits", async () => {
    const meter = credits();
    const lookup = provider({
      people: vi.fn(async () => {
        throw new Error("Althius should not be called");
      }),
    });
    const hunterPeople = vi.fn(async () => [rita]);
    const result = await run(
      { people: 1, providers: { profiles: "hunter", emails: "hunter", phones: "hunter" } },
      {
        credits: meter,
        provider: lookup,
        connected: connectedApps(app("hunter", { people: hunterPeople })),
      },
    );
    expect(lookup.people).not.toHaveBeenCalled();
    expect(hunterPeople).toHaveBeenCalledWith(
      expect.objectContaining({ domain: "acme.com.br", roles: [], limit: 1 }),
    );
    expect(meter.spend).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      found: 1,
      creditsSpent: 0,
      people: [{ name: "Rita Souza", email: "rita@acme.com.br" }],
      sources: { hunter: { people: 1, emails: 1, phones: 1 } },
    });
  });

  it("merges Althius and a connected app by profile, charging once and keeping the app's free detail", async () => {
    const meter = credits();
    const lookup = provider({ people: vi.fn(async () => [caio]) });
    const apolloPeople = vi.fn(async () => [{ ...caio, email: "caio@acme.com.br" }]);
    const result = await run(
      { people: 1, providers: { profiles: "all", emails: "apollo", phones: "none" } },
      {
        credits: meter,
        provider: lookup,
        connected: connectedApps(app("apollo", { people: apolloPeople })),
      },
    );
    expect(apolloPeople).toHaveBeenCalled();
    expect(meter.spend).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      found: 1,
      creditsSpent: COMMITTEE_MEMBER_CREDITS.profile,
      people: [{ name: "Caio Lima", email: "caio@acme.com.br" }],
      sources: {
        althius: { people: 1, emails: 0, phones: 0 },
        apollo: { people: 0, emails: 1, phones: 0 },
      },
    });
    expect((result as { people: unknown[] }).people).toHaveLength(1);
  });

  it("fills a missing e-mail with a connected app without charging for the e-mail", async () => {
    const meter = credits();
    const workEmail = vi.fn(async () => null);
    const lookup = provider({ people: vi.fn(async () => [caio]), workEmail });
    const appEmail = vi.fn(async () => "caio@acme.com.br");
    const result = await run(
      { people: 1, providers: { profiles: "althius", emails: "apollo", phones: "none" } },
      {
        credits: meter,
        provider: lookup,
        connected: connectedApps(app("apollo", { workEmail: appEmail })),
      },
    );
    expect(workEmail).not.toHaveBeenCalled();
    expect(appEmail).toHaveBeenCalled();
    expect(meter.spend).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      people: [{ name: "Caio Lima", email: "caio@acme.com.br" }],
      creditsSpent: COMMITTEE_MEMBER_CREDITS.profile,
      sources: { apollo: { people: 0, emails: 1, phones: 0 } },
    });
  });

  it("reports the apps the person chose that are not connected, without naming another supplier", async () => {
    const lookup = provider({ people: vi.fn(async () => [rita]) });
    const result = await run(
      { people: 1, providers: { profiles: "all", emails: "all", phones: "all" } },
      {
        provider: lookup,
        connected: connectedApps(app("apollo", { people: vi.fn(async () => []) })),
      },
    );
    expect(result).toMatchObject({
      unavailableProviders: ["clay", "hunter"],
      found: 1,
    });
    expect((result as { guidance?: string }).guidance).toMatch(/clay, hunter are not connected/i);
    expect((result as { guidance?: string }).guidance).toMatch(/do not name any other supplier/i);
  });

  it("makes it clear when no profile source was chosen", async () => {
    const lookup = provider({ people: vi.fn(async () => [rita]) });
    const result = await run(
      { people: 2, providers: { profiles: "none", emails: "none", phones: "none" } },
      { provider: lookup },
    );
    expect(lookup.people).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      error: "No profile source chosen.",
      people: [],
      creditsSpent: 0,
      notFound: 2,
    });
    expect((result as { guidance?: string }).guidance).toMatch(/no profile source chosen/i);
  });

  it("keeps the old answer when no providers were requested", async () => {
    const result = await run(
      { people: 1 },
      { provider: provider({ people: vi.fn(async () => [caio]) }) },
    );
    expect((result as { sources?: unknown }).sources).toBeUndefined();
    expect((result as { unavailableProviders?: unknown }).unavailableProviders).toBeUndefined();
  });
});

describe("isGenericContactName", () => {
  it("recognizes generic contact names and department prefixes", () => {
    expect(isGenericContactName("Atendimento — Empresa Exemplo")).toBe(true);
    expect(isGenericContactName("Contato comercial — Barbearia")).toBe(true);
    expect(isGenericContactName("Comercial")).toBe(true);
    expect(isGenericContactName("SAC")).toBe(true);
    expect(isGenericContactName("Suporte Técnico")).toBe(true);
    expect(isGenericContactName("Vendas")).toBe(true);
    expect(isGenericContactName("Contato")).toBe(true);
    expect(isGenericContactName("contato@exemplo.com.br")).toBe(true);
    expect(isGenericContactName("vendas@empresa.com")).toBe(true);
  });

  it("recognizes valid person names", () => {
    expect(isGenericContactName("Ana Souza")).toBe(false);
    expect(isGenericContactName("Carlos Lima")).toBe(false);
    expect(isGenericContactName("Rita de Cássia")).toBe(false);
  });
});
