import { describe, expect, it, vi } from "vitest";
import { findCommittee } from "./committee-tools.js";
import { discoverySearch } from "./discovery-search-tool.js";
import type { EnrichedMember, EnrichmentProvider } from "./enrichment.js";

function creditMeter() {
  let seq = 0;
  return {
    organizationOf: vi.fn(async () => "org_g27"),
    spend: vi.fn(async () => {
      seq += 1;
      return { ok: true as const, entryId: `entry_${seq}` };
    }),
    refund: vi.fn(async () => {}),
    recordCost: vi.fn(async () => {}),
  };
}

describe("G27 — Credits charged ONLY on company discovery, never on buying-committee enrichment", () => {
  it("runs a full buying committee search (profile + email + phone) without ever calling credits.spend, while keeping providerCostMicros for audit", async () => {
    const meter = creditMeter();
    const rita: EnrichedMember = {
      fullName: "Rita Souza",
      title: "Diretora de Compras",
      linkedinUrl: "https://linkedin.com/in/rita",
    };
    const provider: EnrichmentProvider = {
      person: vi.fn(async () => null),
      company: vi.fn(async () => null),
      people: vi.fn(async (_lookup, onCost) => {
        onCost?.(2_500);
        return [rita];
      }),
      workEmail: vi.fn(async (_lookup, onCost) => {
        onCost?.(1_200);
        return { email: "rita@acme.com.br", verified: true };
      }),
      phone: vi.fn(async (_lookup, onCost) => {
        onCost?.(3_100);
        return "+5511999990000";
      }),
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
      provider,
      credits: meter,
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
      providerCostMicros: 6_800,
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
    const meter = creditMeter();
    const provider: EnrichmentProvider = {
      person: vi.fn(async () => null),
      company: vi.fn(async () => null),
      people: vi.fn(async () => []),
      workEmail: vi.fn(async (_lookup, onCost) => {
        onCost?.(1_500);
        return { email: "socio@acme.com.br" };
      }),
      phone: vi.fn(async (_lookup, onCost) => {
        onCost?.(2_000);
        return "+5511988887777";
      }),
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
      provider,
      credits: meter,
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
      providerCostMicros: 3_500,
    });
  });

  it("continues charging credits normally on company discovery via discoverySearch", async () => {
    const meter = creditMeter();
    const discoveryProvider = {
      search: vi.fn(async () => [
        {
          name: "Acme Log?stica Ltda",
          domain: "acmelog.com.br",
          segment: "Log?stica",
          city: "S?o Paulo",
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
        segment: "Log?stica",
        city: "S?o Paulo",
        state: "SP",
        target: 5,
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
