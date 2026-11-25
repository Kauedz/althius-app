import { describe, expect, it, vi } from "vitest";
import type {
  ConnectedCommitteeApp,
  ConnectedCommitteeSource,
} from "./committee-connected-providers.js";
import { chosenSources, findCommittee, isGenericContactName } from "./committee-tools.js";
import type { EnrichedMember, EnrichmentProvider } from "./enrichment.js";

function credits(options: { ok?: boolean } = {}) {
  return {
    organizationOf: vi.fn(async () => "org_1"),
    spend: vi.fn(async () =>
      options.ok === false
        ? { ok: false as const, balance: { monthlyRemaining: 0, topup: 0, total: 0 } }
        : { ok: true as const, entryId: "e1" },
    ),
    refund: vi.fn(async () => {}),
    recordCost: vi.fn(async () => {}),
  };
}

function prisma(options: { account?: object | null; known?: object[] } = {}) {
  return {
    targetAccount: {
      findFirst: vi.fn(async () =>
        options.account === undefined
          ? { id: "acc-1", name: "Acme Cargas", domain: "acme.com.br", legalIdentifier: null }
          : options.account,
      ),
    },
    targetContact: { findMany: vi.fn(async () => options.known ?? []) },
  } as never;
}

function operatorProviderSpy(): EnrichmentProvider {
  return {
    person: vi.fn(async () => null),
    company: vi.fn(async () => null),
    workEmail: vi.fn(async () => null),
    phone: vi.fn(async () => null),
    people: vi.fn(async () => []),
    companyLinkedin: vi.fn(async () => null),
    linkedinEmployees: vi.fn(async () => []),
  };
}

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

const run = (args: Record<string, unknown>, deps: Partial<Parameters<typeof findCommittee>[0]>) =>
  findCommittee({
    ...base,
    prisma: prisma(),
    provider: operatorProviderSpy(),
    credits: credits(),
    args: { accountId: "acc-1", ...args },
    ...deps,
  });

describe("committee_find (G27 zero-credits + G28 user-connectors + G29 persona)", () => {
  it("makes ZERO calls to operator treg.* when no user connector is connected (spy)", async () => {
    const operatorSpy = operatorProviderSpy();
    const meter = credits();
    const result = await run({ people: 3 }, { provider: operatorSpy, credits: meter });

    expect(operatorSpy.people).not.toHaveBeenCalled();
    expect(operatorSpy.workEmail).not.toHaveBeenCalled();
    expect(operatorSpy.phone).not.toHaveBeenCalled();
    expect(operatorSpy.company).not.toHaveBeenCalled();
    expect(operatorSpy.person).not.toHaveBeenCalled();
    expect(operatorSpy.companyLinkedin).not.toHaveBeenCalled();
    expect(operatorSpy.linkedinEmployees).not.toHaveBeenCalled();
    expect(meter.spend).not.toHaveBeenCalled();

    expect(result).toMatchObject({
      error: "No connected committee provider configured.",
      reason: "no_connected_provider",
      people: [],
      found: 0,
      notFound: 3,
      creditsSpent: 0,
      account: { name: "Acme Cargas", link: "/app/contas/acc-1" },
    });
  });

  it("includes lusha, tomba, and workspace treg in chosenSources alongside apollo, clay, and hunter", () => {
    const connected = connectedApps(
      app("apollo"),
      app("clay"),
      app("hunter"),
      app("lusha"),
      app("tomba"),
      app("treg"),
    );
    const allProfiles = chosenSources("profiles", { providers: {}, connected });
    expect(allProfiles).toEqual([
      { kind: "connected_app", app: "apollo" },
      { kind: "connected_app", app: "clay" },
      { kind: "connected_app", app: "hunter" },
      { kind: "connected_app", app: "lusha" },
      { kind: "connected_app", app: "tomba" },
      { kind: "connected_app", app: "treg" },
    ]);

    expect(chosenSources("emails", { providers: { emails: "lusha" }, connected })).toEqual([
      { kind: "connected_app", app: "lusha" },
    ]);
    expect(chosenSources("phones", { providers: { phones: "tomba" }, connected })).toEqual([
      { kind: "connected_app", app: "tomba" },
    ]);
    expect(chosenSources("profiles", { providers: { profiles: "treg" }, connected })).toEqual([
      { kind: "connected_app", app: "treg" },
    ]);
    // Legacy "althius" choice never triggers operator treg.to
    expect(chosenSources("profiles", { providers: { profiles: "althius" }, connected })).toEqual(
      [],
    );
  });

  it("enriches committee via connected Lusha + Tomba with persona classification, 0 operator calls, and 0 credits", async () => {
    const operatorSpy = operatorProviderSpy();
    const meter = credits({ ok: false });
    const lusha = app("lusha", {
      people: vi.fn(async () => [caio]),
      phone: vi.fn(async () => "+5511988887777"),
    });
    const tomba = app("tomba", {
      workEmail: vi.fn(async () => "caio@acme.com.br"),
    });

    const result = await run(
      {
        people: 1,
        roles: ["Compras"],
        providers: { profiles: "lusha", emails: "tomba", phones: "lusha" },
      },
      {
        provider: operatorSpy,
        credits: meter,
        connected: connectedApps(lusha, tomba),
      },
    );

    expect(operatorSpy.people).not.toHaveBeenCalled();
    expect(operatorSpy.workEmail).not.toHaveBeenCalled();
    expect(operatorSpy.phone).not.toHaveBeenCalled();
    expect(meter.spend).not.toHaveBeenCalled();

    expect(result).toMatchObject({
      found: 1,
      notFound: 0,
      creditsSpent: 0,
      providerCostMicros: 0,
      people: [
        {
          name: "Caio Lima",
          title: "Gerente de Suprimentos",
          persona: "influencer",
          linkedinUrl: "https://linkedin.com/in/caio",
          email: "caio@acme.com.br",
          phone: "+5511988887777",
        },
      ],
      sources: expect.objectContaining({
        lusha: { people: 1, emails: 0, phones: 1 },
        tomba: { people: 0, emails: 1, phones: 0 },
      }),
    });
  });

  it("links the account and escapes brackets in accountGuidance", async () => {
    const apollo = app("apollo", { people: vi.fn(async () => [rita]) });
    const result = await run(
      { people: 1 },
      {
        prisma: prisma({
          account: { id: "a b", name: "Acme [BR]", domain: "acme.com.br", legalIdentifier: null },
        }),
        connected: connectedApps(apollo),
      },
    );
    expect((result as { accountGuidance: string }).accountGuidance).toContain(
      "[Acme \\[BR\\]](/app/contas/a%20b)",
    );
  });

  it("expands role families, classifies persona, and filters generic or other-company contacts", async () => {
    const apollo = app("apollo", {
      people: vi.fn(async () => [
        {
          fullName: "Carlos Silva",
          company: "Outra Empresa",
          linkedinUrl: "https://linkedin.com/in/carlos",
        },
        {
          fullName: "Atendimento — Acme",
          email: "atendimento@acme.com.br",
        },
        rita,
      ]),
    });
    const result = await run(
      { people: 3, roles: ["comercial", "Compras"] },
      { connected: connectedApps(apollo) },
    );
    const askedRoles = vi.mocked(apollo.people).mock.calls[0]?.[0].roles;
    expect(askedRoles?.[0]).toBe("gerente comercial");
    expect(result).toMatchObject({
      found: 1,
      discardedOtherCompany: 1,
      discardedGeneric: 1,
      creditsSpent: 0,
      people: [expect.objectContaining({ name: "Rita Souza", persona: "decision_maker" })],
    });
  });

  it("completes existing contacts using connected apps with 0 credits and 0 operator calls", async () => {
    const operatorSpy = operatorProviderSpy();
    const meter = credits({ ok: false });
    const blocked = await run(
      { contactIds: ["c-1"] },
      {
        provider: operatorSpy,
        credits: meter,
        prisma: prisma({
          known: [{ id: "c-1", name: "Caio Lima", email: null, phone: null, linkedinUrl: null }],
        }),
      },
    );
    expect(operatorSpy.company).not.toHaveBeenCalled();
    expect(operatorSpy.workEmail).not.toHaveBeenCalled();
    expect(meter.spend).not.toHaveBeenCalled();
    expect(blocked).toMatchObject({
      error: "No connected committee provider configured.",
      reason: "no_connected_provider",
      found: 0,
      creditsSpent: 0,
    });

    const tomba = app("tomba", { workEmail: vi.fn(async () => "caio@acme.com.br") });
    const completed = await run(
      { contactIds: ["c-1"], providers: { emails: "tomba", phones: "none" } },
      {
        provider: operatorSpy,
        credits: meter,
        prisma: prisma({
          known: [
            {
              id: "c-1",
              name: "Caio Lima",
              role: "Sócio",
              email: null,
              phone: null,
              linkedinUrl: null,
            },
          ],
        }),
        connected: connectedApps(tomba),
      },
    );
    expect(operatorSpy.workEmail).not.toHaveBeenCalled();
    expect(meter.spend).not.toHaveBeenCalled();
    expect(completed).toMatchObject({
      found: 1,
      creditsSpent: 0,
      providerCostMicros: 0,
      people: [{ name: "Caio Lima", email: "caio@acme.com.br", contactId: "c-1" }],
    });
  });

  it("reports explicitly chosen unavailable or revoked providers cleanly", async () => {
    const result = await run(
      { people: 1, providers: { profiles: "lusha", emails: "tomba" } },
      { connected: connectedApps(), reconnect: ["lusha"] },
    );
    expect(result).toMatchObject({
      reconnectProviders: ["lusha"],
      unavailableProviders: ["tomba"],
      found: 0,
    });
  });

  it("refuses another workspace's account and out-of-range people counts", async () => {
    expect(await run({}, { prisma: prisma({ account: null }) })).toEqual({
      error: "Account not found.",
    });
    expect(await run({ people: 0 }, {})).toEqual({ error: "people is a number from 1 to 10." });
    expect(await run({ people: 11 }, {})).toEqual({ error: "people is a number from 1 to 10." });
  });
});

describe("isGenericContactName", () => {
  it("flags generic department names and emails", () => {
    expect(isGenericContactName("Atendimento — Acme")).toBe(true);
    expect(isGenericContactName("contato@acme.com.br")).toBe(true);
    expect(isGenericContactName("Rita Souza")).toBe(false);
  });
});
