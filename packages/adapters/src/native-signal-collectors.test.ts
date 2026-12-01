import { describe, expect, it, vi } from "vitest";
import {
  classifySignalItem,
  companySearchVariants,
  stripLegalSuffixes,
} from "./company-search-variants.js";
import {
  collectBndesByCnpj,
  collectLicitacoesByCnpj,
  collectReengajamentoFromCrm,
  collectRegistroFromReceita,
} from "./native-signal-collectors.js";
import { SearxngFirecrawlSignalCollector } from "./searxng-firecrawl-signal-collector.js";
import { collectSignal } from "./signal-tools.js";

const NOW = new Date("2026-12-01T12:00:00.000Z");

describe("companySearchVariants & classifySignalItem", () => {
  it("strips verbose Brazilian legal suffixes and builds multi-strategy variants", () => {
    expect(stripLegalSuffixes("OPAH IT CONSULTING DESENVOLVIMENTO DE SISTEMAS LTDA")).toBe(
      "OPAH IT CONSULTING",
    );

    const variants = companySearchVariants({
      name: "OPAH IT CONSULTING DESENVOLVIMENTO DE SISTEMAS LTDA",
      tradeName: "Opah IT",
      domain: "https://www.opah.com.br/sobre",
      linkedin: "https://www.linkedin.com/company/opah-it",
      cnpj: "12345678000195",
    });

    expect(variants.map((v) => v.strategy)).toEqual([
      "trade_name",
      "short_legal_name",
      "domain",
      "linkedin",
      "cnpj",
    ]);
    expect(variants[0]).toEqual({ strategy: "trade_name", term: "Opah IT", quoted: true });
    expect(variants[2]).toEqual({ strategy: "domain", term: "opah.com.br", quoted: false });
    expect(variants[4]).toEqual({ strategy: "cnpj", term: "12.345.678/0001-95", quoted: true });
  });

  it("classifies out-of-window items as fora_da_janela and known keys as ja_registrado", () => {
    const oldItem = {
      sourceId: "web" as const,
      url: "https://opah.com.br/vaga-2024",
      title: "Vaga Dev",
      snippet: "Aberta em 2024",
      publishedAt: "2024-05-10",
      dedupeKey: "web:old",
    };
    const oldVerdict = classifySignalItem(oldItem, { now: NOW, windowDays: 90 });
    expect(oldVerdict.keep).toBe(false);
    if (!oldVerdict.keep) {
      expect(oldVerdict.discarded.reason).toBe("fora_da_janela");
    }

    const dupVerdict = classifySignalItem(
      { ...oldItem, publishedAt: "2026-11-20", dedupeKey: "web:dup" },
      { now: NOW, windowDays: 90, knownDedupeKeys: new Set(["web:dup"]) },
    );
    expect(dupVerdict.keep).toBe(false);
    if (!dupVerdict.keep) {
      expect(dupVerdict.discarded.reason).toBe("ja_registrado");
    }
  });

  it("retries at least a 2nd strategy in SearxngFirecrawlSignalCollector when attempt #1 is empty", async () => {
    const search = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          url: "https://opah.com.br/noticias/expansao",
          title: "Opah expande operação",
          snippet: "Expansão em 2026-11-25 para novo escritório",
        },
      ]);
    const extractor = { extract: vi.fn(async () => null) };
    const collector = new SearxngFirecrawlSignalCollector({
      search: { search } as never,
      extractor,
    });
    const res = await collector.collect(
      {
        name: "OPAH IT CONSULTING DESENVOLVIMENTO DE SISTEMAS LTDA",
        domain: "opah.com.br",
        cnpj: "12345678000195",
      },
      "news",
      { organizationId: "org-1", spaceId: "space-1" },
    );
    expect(search).toHaveBeenCalledTimes(2);
    expect(res.items).toHaveLength(1);
    expect(res.queriesAttempted).toHaveLength(2);
    expect(res.strategiesTried).toHaveLength(2);
  });
});

describe("4 native zero-credit signal collectors", () => {
  it("collectLicitacoesByCnpj queries PNCP by CNPJ and returns structured contracts", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            data: [
              {
                orgaoEntidade: { cnpj: "00394460000141", razaoSocial: "Ministério da Fazenda" },
                anoContrato: 2026,
                sequencialContrato: 42,
                objetoContrato: "Desenvolvimento de sistemas em nuvem",
                valorGlobal: 1_250_000,
                dataAssinatura: "2026-11-10",
              },
            ],
          }),
          { status: 200 },
        ),
    );
    const res = await collectLicitacoesByCnpj({
      cnpj: "12.345.678/0001-95",
      companyName: "Opah IT",
      fetcher: fetcher as unknown as typeof fetch,
      now: NOW,
    });
    expect(res.costMicros).toBe(0);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]?.url).toBe("https://pncp.gov.br/app/contratos/00394460000141/2026/42");
    expect(res.queriesAttempted[0]).toContain("12.345.678/0001-95");
  });

  it("collectBndesByCnpj queries BNDES datastore and filters exact CNPJ matches", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            result: {
              records: [
                {
                  cnpj: "12.345.678/0001-95",
                  cpf_cnpj: "12.345.678/0001-95",
                  data_da_contratacao: "2026-10-15T00:00:00",
                  valor_contratado_reais: 850_000,
                  valor_da_operacao_em_reais: 850_000,
                  produto: "BNDES Inovação",
                },
                {
                  cnpj: "99.999.999/0001-99",
                  cpf_cnpj: "99.999.999/0001-99",
                  data_da_contratacao: "2026-10-15T00:00:00",
                  valor_contratado_reais: 100_000,
                },
              ],
            },
          }),
          { status: 200 },
        ),
    );
    const res = await collectBndesByCnpj({
      cnpj: "12345678000195",
      companyName: "Opah IT",
      fetcher: fetcher as unknown as typeof fetch,
      now: NOW,
    });
    expect(res.costMicros).toBe(0);
    expect(res.items.length).toBeGreaterThanOrEqual(1);
    expect(res.items[0]?.snippet).toContain("BNDES Inovação");
  });

  it("collectRegistroFromReceita reads local Postgres Receita base at 0 credits", async () => {
    const prisma = {
      $queryRaw: vi.fn(async () => [
        {
          cnpj: "12345678000195",
          root: "12345678",
          tradeName: "Opah IT",
          legalName: "OPAH IT CONSULTING LTDA",
          openedAt: "2026-09-01",
          situation: "02",
          mainCnae: "6201501",
          size: "demais",
          capital: 500_000,
          simples: false,
          mei: false,
          cityName: "São Paulo",
          state: "SP",
          branchCount: 4,
        },
      ]),
    };
    const res = await collectRegistroFromReceita({
      prisma: prisma as never,
      cnpj: "12345678000195",
      companyName: "Opah IT",
      now: NOW,
    });
    expect(res.costMicros).toBe(0);
    expect(res.items).toHaveLength(2);
    expect(res.usefulFacts.some((f) => f.includes("Opah IT"))).toBe(true);
    expect(res.usefulFacts.some((f) => f.includes("6201501"))).toBe(true);
  });

  it("collectReengajamentoFromCrm detects overdue next steps and unworked inbound replies", async () => {
    const prisma = {
      targetAccount: {
        findFirst: vi.fn(async () => ({
          id: "acc-1",
          name: "Opah IT",
          stage: "engaged",
          nextStepAt: new Date("2026-11-25T12:00:00.000Z"),
          nextStepNote: "Enviar proposta técnica",
          updatedAt: NOW,
        })),
      },
      targetInteraction: {
        findMany: vi.fn(async () => [
          {
            id: "int-1",
            kind: "reply",
            channel: "email",
            note: "Pode enviar a proposta revisada?",
            occurredAt: new Date("2026-11-28T10:00:00.000Z"),
          },
        ]),
      },
      targetSequence: {
        findMany: vi.fn(async () => []),
      },
    };
    const res = await collectReengajamentoFromCrm({
      prisma: prisma as never,
      spaceId: "space-1",
      accountId: "acc-1",
      now: NOW,
    });
    expect(res.costMicros).toBe(0);
    expect(res.items).toHaveLength(2);
    expect(res.items[0]?.title).toContain("vencido");
    expect(res.items[1]?.title).toContain("inbound");
  });

  it("collectSignal runs native free signals at 0 credits and persists audit log", async () => {
    const spend = vi.fn();
    const logCreate = vi.fn(async () => ({ id: "log-1" }));
    const prisma = {
      targetAccount: {
        findFirst: vi.fn(async () => ({
          id: "acc-1",
          name: "Opah IT",
          domain: "opah.com.br",
          legalIdentifier: "12345678000195",
        })),
      },
      targetAccountSignal: {
        findMany: vi.fn(async () => []),
      },
      agentSearchLog: {
        create: logCreate,
      },
      $queryRaw: vi.fn(async () => [
        {
          cnpj: "12345678000195",
          root: "12345678",
          tradeName: "Opah IT",
          legalName: "OPAH IT CONSULTING LTDA",
          openedAt: "2020-01-10",
          situation: "02",
          mainCnae: "6201501",
          size: "demais",
          capital: 500_000,
          simples: false,
          mei: false,
          cityName: "São Paulo",
          state: "SP",
          branchCount: 1,
        },
      ]),
    };

    const res = await collectSignal({
      prisma: prisma as never,
      collector: { collect: vi.fn() },
      credits: {
        organizationOf: vi.fn(async () => "org-1"),
        spend,
        recordCost: vi.fn(),
        refund: vi.fn(),
      },
      context: { spaceId: "space-1", userId: "user-1" },
      botId: "bot-1",
      runId: "run-1",
      threadId: "th-1",
      effectKey: "eff-1",
      args: { typeId: "registro", accountId: "acc-1" },
      now: NOW,
    });

    expect("error" in res).toBe(false);
    if (!("error" in res)) {
      expect(res.creditsSpent).toBe(0);
      expect(res.usefulFacts?.some((f) => f.includes("Opah IT"))).toBe(true);
    }
    expect(spend).not.toHaveBeenCalled();
    expect(logCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          spaceId: "space-1",
          accountId: "acc-1",
          signalTypeId: "registro",
          source: "receita-registry",
        }),
      }),
    );
  });
});
