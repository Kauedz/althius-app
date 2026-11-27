import type { Actor, DescobertaCompany } from "@althius/contracts";
import * as dbModule from "@althius/db";
import { createRouterClient } from "@orpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

vi.mock("@althius/db", async (original) => ({
  ...(await original<typeof dbModule>()),
  searchDescoberta: vi.fn(),
  memberCreditAllowance: vi.fn(async () => ({ limit: null, used: 0, remaining: null })),
  createRound: vi.fn(async (_db, _spaceId, input) => ({
    id: "round-scan-200",
    maxResults: input.maxResults,
    criteria: input.criteria,
  })),
  requestRoundRun: vi.fn(async () => ({ id: "round-scan-200" })),
}));

const actor: Actor = {
  spaceId: "space-1",
  userId: "user-1",
  email: "owner@example.test",
  isDeploymentOwner: false,
};

function makeCompany(idx: number, overrides: Partial<DescobertaCompany> = {}): DescobertaCompany {
  const root = String(10_000_000 + idx);
  return {
    cnpj: `${root}000195`,
    root,
    legalName: `EMPRESA ${idx} LTDA`,
    tradeName: `EMPRESA ${idx}`,
    headOffice: true,
    cnae: "6920601",
    state: "SP",
    city: "SAO PAULO",
    cityCode: "3550308",
    district: null,
    postalCode: "01310100",
    street: null,
    number: null,
    openedAt: "2023-01-10",
    capital: 100_000,
    size: "01",
    simples: true,
    mei: false,
    emailDomain: `empresa${idx}.com.br`,
    website: null,
    latitude: null,
    longitude: null,
    geoPrecision: "municipality",
    ...overrides,
  };
}

function setup(
  options: {
    metaAdvertisers?: Array<{ pageName: string; domains: string[]; adLibraryUrl: string | null }>;
  } = {},
) {
  const tagRows: Array<{
    spaceId: string;
    cnpj: string;
    tag: string;
    createdByUserId: string | null;
  }> = [];

  const prisma = {
    metaAdLibraryAdvertiser: {
      findMany: vi.fn(async () => options.metaAdvertisers ?? []),
    },
    platformCreditEntry: {},
    $queryRawUnsafe: vi.fn(async () => []),
    descobertaCompanyTag: {
      findMany: vi.fn(
        async (args: {
          where: { spaceId: string; cnpj?: { in: string[] } };
          distinct?: string[];
        }) => {
          let filtered = tagRows.filter((row) => row.spaceId === args.where.spaceId);
          if (args.where.cnpj?.in) {
            const wanted = new Set(args.where.cnpj.in);
            filtered = filtered.filter((row) => wanted.has(row.cnpj));
          }
          if (args.distinct?.includes("tag")) {
            return [...new Set(filtered.map((r) => r.tag))].sort().map((tag) => ({ tag }));
          }
          return filtered.map((r) => ({ cnpj: r.cnpj, tag: r.tag }));
        },
      ),
      createMany: vi.fn(
        async (args: {
          data: Array<{
            spaceId: string;
            cnpj: string;
            tag: string;
            createdByUserId: string | null;
          }>;
        }) => {
          let count = 0;
          for (const item of args.data) {
            if (
              tagRows.some(
                (r) => r.spaceId === item.spaceId && r.cnpj === item.cnpj && r.tag === item.tag,
              )
            ) {
              continue;
            }
            tagRows.push(item);
            count += 1;
          }
          return { count };
        },
      ),
      deleteMany: vi.fn(async (args: { where: { spaceId: string; cnpj: string; tag: string } }) => {
        let count = 0;
        for (let i = tagRows.length - 1; i >= 0; i -= 1) {
          const row = tagRows[i]!;
          if (
            row.spaceId === args.where.spaceId &&
            row.cnpj === args.where.cnpj &&
            row.tag === args.where.tag
          ) {
            tagRows.splice(i, 1);
            count += 1;
          }
        }
        return { count };
      }),
    },
  };

  const accountEvents = { notify: vi.fn(async () => {}), follow: vi.fn() };
  const client = createRouterClient(
    createRouter({
      prisma,
      env: { webOrigin: "https://app.test", adminEmails: ["owner@example.test"] },
      accountEvents,
    } as unknown as RouterDeps),
    { context: { actor } },
  );
  return { client, prisma, accountEvents };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("descoberta.scanSignals", () => {
  it("checks the 04:00 Meta index first and queues a live round for up to 200 remaining companies (past the old 25 cap)", async () => {
    const companies = Array.from({ length: 120 }, (_, i) => makeCompany(i + 1));
    vi.mocked(dbModule.searchDescoberta).mockResolvedValue({ items: companies, nextCursor: null });

    const { client, accountEvents } = setup({
      metaAdvertisers: [
        {
          pageName: "Empresa 1",
          domains: ["empresa1.com.br"],
          adLibraryUrl: "https://www.facebook.com/ads/library/?id=999",
        },
      ],
    });

    const result = await client.descoberta.scanSignals({
      filters: { states: ["SP"], cnaes: ["6920601"] },
      signals: ["anuncios-meta"],
      limit: 200,
    });

    expect(result.cnpjs).toHaveLength(120);
    expect(result.indexHits).toEqual([
      {
        cnpj: companies[0]!.cnpj,
        signal: "anuncios-meta",
        source: "index",
        url: "https://www.facebook.com/ads/library/?id=999",
        phrase: "Anúncio ativo no índice da Biblioteca de Anúncios da Meta",
      },
    ]);
    expect(result.pendingLiveCount).toBe(119);
    expect(result.roundId).toBe("round-scan-200");
    expect(dbModule.createRound).toHaveBeenCalledWith(
      expect.anything(),
      "space-1",
      expect.objectContaining({
        maxResults: 119,
        frequency: "manual",
        enabled: true,
        criteria: expect.objectContaining({
          signal: "anuncios-meta",
          cnpjs: expect.arrayContaining([companies[1]!.cnpj]),
        }),
      }),
      { createdByUserId: "user-1" },
    );
    expect(dbModule.requestRoundRun).toHaveBeenCalledWith(
      expect.anything(),
      "space-1",
      "round-scan-200",
    );
    expect(accountEvents.notify).toHaveBeenCalledWith("space-1");
  });

  it("resolves Receita-only signals locally without creating a live round or spending credits", async () => {
    const recent = makeCompany(1, { openedAt: new Date().toISOString().slice(0, 10) });
    vi.mocked(dbModule.searchDescoberta).mockResolvedValue({ items: [recent], nextCursor: null });

    const { client } = setup();
    const result = await client.descoberta.scanSignals({
      filters: { states: ["SP"] },
      signals: ["nova-empresa-aberta"],
      signalWindowDays: 30,
    });

    expect(result.roundId).toBeNull();
    expect(result.pendingLiveCount).toBe(0);
    expect(result.estimatedCredits).toBe(0);
    expect(result.indexHits).toHaveLength(1);
    expect(dbModule.createRound).not.toHaveBeenCalled();
  });

  it("rejects unknown signals with BAD_REQUEST", async () => {
    const { client } = setup();
    await expect(
      client.descoberta.scanSignals({ signals: ["sinal-inexistente"] }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("enforces member monthly credit limits unless confirmOverLimit is passed", async () => {
    const companies = Array.from({ length: 40 }, (_, i) => makeCompany(i + 1));
    vi.mocked(dbModule.searchDescoberta).mockResolvedValue({ items: companies, nextCursor: null });
    vi.mocked(dbModule.memberCreditAllowance).mockResolvedValue({
      limit: 10,
      used: 5,
      remaining: 5,
    } as never);

    const { client } = setup();
    await expect(
      client.descoberta.scanSignals({
        filters: { states: ["SP"] },
        signals: ["abertura-de-vagas"],
        limit: 40,
      }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(dbModule.createRound).not.toHaveBeenCalled();
  });
});

describe("descoberta server-side tags endpoints", () => {
  it("adds, lists, and removes workspace-scoped company tags on the server", async () => {
    const { client } = setup();
    const added = await client.descoberta.addTag({
      cnpjs: ["12.345.678/0001-95", "98.765.432/0001-00"],
      tag: "Quente",
    });
    expect(added).toEqual({ added: 2 });

    const listed = await client.descoberta.listTags({ cnpjs: ["12345678000195"] });
    expect(listed).toEqual({
      tagsByCnpj: { "12345678000195": ["Quente"] },
      availableTags: ["Quente"],
    });

    const removed = await client.descoberta.removeTag({
      cnpj: "12.345.678/0001-95",
      tag: "Quente",
    });
    expect(removed).toEqual({ removed: 1 });

    const after = await client.descoberta.listTags({ cnpjs: ["12345678000195"] });
    expect(after).toEqual({
      tagsByCnpj: {},
      availableTags: ["Quente"],
    });
  });
});
