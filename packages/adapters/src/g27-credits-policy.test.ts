import { describe, expect, it, vi } from "vitest";
import type {
  ConnectedCommitteeApp,
  ConnectedCommitteeSource,
} from "./committee-connected-providers.js";
import { findCommittee } from "./committee-tools.js";
import { discoverySearch } from "./discovery-search-tool.js";
import type { EnrichedMember } from "./enrichment.js";

function creditMeter(options: { ok?: boolean } = {}) {
  let seq = 0;
  return {
    organizationOf: vi.fn(async () => "org_g27"),
    spend: vi.fn(async () => {
      if (options.ok === false) {
        return {
          ok: false as const,
          balance: { monthlyRemaining: 0, topup: 0, total: 0 },
        };
      }
      seq += 1;
      return { ok: true as const, entryId: `entry_${seq}` };
    }),
    refund: vi.fn(async () => {}),
    recordCost: vi.fn(async () => {}),
  };
}

function connectedMap(
  ...sources: ConnectedCommitteeSource[]
): Map<ConnectedCommitteeApp, ConnectedCommitteeSource> {
  return new Map(sources.map((source) => [source.app, source]));
}

describe("G27 — Credits charged ONLY on company discovery, never on buying-committee enrichment", () => {
  it("runs a full buying committee search (profile + email + phone) without ever calling credits.spend", async () => {
    const meter = creditMeter({ ok: false });
    const rita: EnrichedMember = {
      fullName: "Rita Souza",
      title: "Diretora de Compras",
      linkedinUrl: "https://linkedin.com/in/rita",
    };
    const apollo: ConnectedCommitteeSource = {
      app: "apollo",
      people: vi.fn(async () => [rita]),
      workEmail: vi.fn(async () => "rita@acme.com.br"),
      phone: vi.fn(async () => "+5511999990000"),
    };
    const prisma = {
      targetAccount: {
        findFirst: vi.fn(async () => ({
          id: "acc-1",
          name: "Acme Cargas",
          domain: "acme.com.br",
          legalIdentifier: null,
        })),
      },
      targetContact: {
        findMany: vi.fn(async () => []),
      },
    } as never;

    const result = await findCommittee({
      prisma,
      credits: meter,
      connected: connectedMap(apollo),
      context: { spaceId: "space_1", userId: "user_1" },
      botId: "bot_1",
      runId: "run_1",
      effectKey: "fx_g27_1",
      args: { accountId: "acc-1", people: 1, roles: ["Compras"] },
    });

    expect(meter.spend).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      found: 1,
      creditsSpent: 0,
      providerCostMicros: 0,
      people: [
        {
          name: "Rita Souza",
          email: "rita@acme.com.br",
          phone: "+5511999990000",
        },
      ],
    });
  });

  it("completes existing contacts (email + phone) without ever calling credits.spend", async () => {
    const meter = creditMeter({ ok: false });
    const lusha: ConnectedCommitteeSource = {
      app: "lusha",
      people: vi.fn(async () => []),
      workEmail: vi.fn(async () => "socio@acme.com.br"),
      phone: vi.fn(async () => "+5511988887777"),
    };
    const prisma = {
      targetAccount: {
        findFirst: vi.fn(async () => ({
          id: "acc-1",
          name: "Acme Cargas",
          domain: "acme.com.br",
          legalIdentifier: null,
        })),
      },
      targetContact: {
        findMany: vi.fn(async () => [
          {
            id: "c-1",
            name: "João Sócio",
            role: "Sócio",
            email: null,
            phone: null,
            linkedinUrl: null,
          },
        ]),
      },
    } as never;

    const result = await findCommittee({
      prisma,
      credits: meter,
      connected: connectedMap(lusha),
      context: { spaceId: "space_1", userId: "user_1" },
      botId: "bot_1",
      runId: "run_1",
      effectKey: "fx_g27_2",
      args: { accountId: "acc-1", contactIds: ["c-1"] },
    });

    expect(meter.spend).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      found: 1,
      creditsSpent: 0,
      providerCostMicros: 0,
      people: [
        {
          name: "João Sócio",
          email: "socio@acme.com.br",
          phone: "+5511988887777",
        },
      ],
    });
  });

  it("continues charging credits normally on company discovery via discoverySearch", async () => {
    const meter = creditMeter();
    const discoveryProvider = {
      search: vi.fn(async () => [
        {
          name: "Acme Logística Ltda",
          domain: "acmelog.com.br",
          segment: "Logística",
          city: "São Paulo",
          state: "SP",
          cnpj: "11222333000181",
        },
      ]),
    };
    const prisma = {
      targetAccount: { findFirst: vi.fn(async () => null) },
      discoveryExclusion: { findFirst: vi.fn(async () => null) },
      discoveryCandidate: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          id: "cand-1",
          status: "new",
          createdAt: new Date(),
          ...data,
        })),
      },
      targetAccountSignal: { create: vi.fn(async () => ({})) },
      discoveryRound: {
        findUnique: vi.fn(async () => null),
        update: vi.fn(async () => ({})),
      },
    } as never;

    const res = await discoverySearch(
      {
        prisma,
        providers: [discoveryProvider as never],
        credits: meter,
      },
      {
        spaceId: "space_1",
        userId: "user_1",
        botId: "bot_1",
        idempotencyKey: "fx_g27_discovery",
        segment: "Logística",
        cities: ["São Paulo"],
        state: "SP",
        exactCount: 5,
      },
    );

    expect(res).not.toHaveProperty("error");
    expect(meter.spend).toHaveBeenCalled();
    expect(meter.spend).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: "org_g27",
        spaceId: "space_1",
      }),
    );
  });
});
