import { describe, expect, it, vi } from "vitest";
import { runSignalBatch } from "./signal-batch-runner.js";
import type { SignalTurnAudit } from "./signal-response-guard.js";
import {
  buildSignalAuditAddendum,
  ensureCompleteSignalReply,
  isShallowSignalReply,
} from "./signal-response-guard.js";

const NOW = new Date("2026-12-01T12:00:00.000Z");

describe("runSignalBatch", () => {
  it("runs multiple signals in parallel with bounded concurrency and enforces 1-credit cap", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const chargedSources = new Set<string>();

    const prisma = {
      targetAccount: {
        findFirst: vi.fn(async () => ({
          id: "acc-opah",
          name: "Opah IT Consulting",
          domain: "opah.com.br",
          legalIdentifier: "12345678000195",
        })),
      },
      targetAccountSignal: {
        findMany: vi.fn(async () => []),
      },
      agentSearchLog: {
        create: vi.fn(async () => ({ id: "log-1" })),
      },
      $queryRaw: vi.fn(async () => [
        {
          cnpj: "12345678000195",
          root: "12345678",
          tradeName: "Opah IT",
          legalName: "OPAH IT CONSULTING LTDA",
          openedAt: "2018-05-01",
          situation: "02",
          mainCnae: "6201501",
          size: "demais",
          capital: 500_000,
          simples: false,
          mei: false,
          cityName: "São Paulo",
          state: "SP",
          branchCount: 2,
        },
      ]),
      targetInteraction: { findMany: vi.fn(async () => []) },
      targetSequence: { findMany: vi.fn(async () => []) },
    };

    const collector = {
      collect: vi.fn(async (_target: unknown, sourceId: string) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 15));
        inFlight -= 1;
        if (sourceId === "news") {
          return {
            sourceId: "news" as const,
            items: [
              {
                sourceId: "news" as const,
                url: "https://opah.com.br/news/2026",
                title: "Opah abre nova unidade",
                snippet: "Expansão em SP",
                publishedAt: "2026-11-20",
                dedupeKey: "news:1",
              },
              {
                sourceId: "news" as const,
                url: "https://opah.com.br/news/2023",
                title: "Notícia antiga",
                snippet: "Evento de 2023",
                publishedAt: "2023-08-10",
                dedupeKey: "news:old",
              },
            ],
            costMicros: 0,
            queriesAttempted: ['"Opah IT" notícia'],
            strategiesTried: ["trade_name"],
          };
        }
        return {
          sourceId: sourceId as "web",
          items: [],
          costMicros: 0,
          queriesAttempted: [`"Opah IT" ${sourceId}`],
          strategiesTried: ["trade_name", "domain"],
        };
      }),
    };

    const credits = {
      organizationOf: vi.fn(async () => "org-1"),
      spend: vi.fn(async (req: { action: string; source: string }) => {
        if (req.action === "signal.check") {
          chargedSources.add(req.source);
        }
        return { ok: true as const, entryId: `entry-${req.source}` };
      }),
      recordCost: vi.fn(async () => undefined),
      refund: vi.fn(async () => undefined),
    };

    const res = await runSignalBatch({
      prisma: prisma as never,
      collector,
      credits,
      context: { spaceId: "space-1", userId: "user-1" },
      botId: "bot-1",
      runId: "run-batch-1",
      threadId: "th-1",
      effectKey: "eff-batch",
      args: {
        accountId: "acc-opah",
        typeIds: ["registro", "reengajamento", "noticias", "movimentacao", "mencoes"],
      },
      concurrency: 2,
      now: NOW,
    });

    expect("error" in res).toBe(false);
    if (!("error" in res)) {
      expect(res.checkedCount).toBe(5);
      expect(res.totalFreshItems).toBe(1);
      expect(res.totalDiscardedItems).toBe(1);
      expect(res.creditsSpent).toBe(1);
      expect(res.usefulFacts.some((f) => f.includes("Opah IT"))).toBe(true);
      expect(res.perSignal.find((s) => s.typeId === "noticias")?.status).toBe("found");
      expect(res.perSignal.find((s) => s.typeId === "noticias")?.discarded[0]?.reason).toBe(
        "fora_da_janela",
      );
      expect(maxInFlight).toBeLessThanOrEqual(2);
      // All paid signal checks in this batch share the exact same idempotency source key (1 credit/company/run).
      expect(chargedSources.size).toBe(1);
    }
  });
});

describe("signal-response-guard", () => {
  const sampleAudits: SignalTurnAudit[] = [
    {
      company: "Opah IT Consulting",
      signalsChecked: ["vagas", "noticias", "registro"],
      sourcesChecked: ["linkedin-jobs", "news", "receita-registry"],
      queriesAttempted: [
        '"Opah IT" vagas',
        '"Opah IT" notícia',
        "receita_local:cnpj=12.345.678/0001-95",
      ],
      freshCount: 0,
      discarded: [
        {
          url: "https://opah.com.br/vaga-2024",
          title: "Desenvolvedor Java Sênior",
          snippet: "Vaga encerrada em 2024",
          publishedAt: "2024-04-01",
          reason: "fora_da_janela",
          detail: "Publicado em 2024-04-01 (974 dias atrás, fora da janela de 90 dias).",
        },
      ],
      usefulFacts: ["Nome fantasia: Opah IT", "Porte: demais", "CNAE principal: 6201501"],
    },
  ];

  it("flags bare shallow '0 sinais' replies and enriches them with auditable facts", () => {
    const shallow = "Verifiquei a Opah IT e encontrei 0 sinais novos relevantes.";
    expect(isShallowSignalReply(shallow, sampleAudits)).toBe(true);

    const guarded = ensureCompleteSignalReply(shallow, sampleAudits);
    expect(guarded).toContain("Resumo auditável (Opah IT Consulting)");
    expect(guarded).toContain("linkedin-jobs, news, receita-registry");
    expect(guarded).toContain("fora_da_janela");
    expect(guarded).toContain("CNAE principal: 6201501");
    expect(guarded).toContain("Próximo passo");
  });

  it("leaves already complete 5-section replies completely untouched", () => {
    const complete = [
      "**Resultado:** 0 sinais recentes registrados para a Opah IT Consulting nos últimos 90 dias.",
      "**O que foi checado:** consultei vagas no LinkedIn, notícias na web e o cadastro na Receita Federal (CNAE 6201501).",
      "**Por que sem sinal recente:** encontrei 1 vaga antiga de 2024, descartada por estar fora da janela de 90 dias.",
      "**O que apareceu de útil:** empresa de porte demais, nome fantasia Opah IT, capital social de R$ 500 mil.",
      "**Próximo passo:** posso buscar os decisores de TI no comitê de compra ou agendar monitoramento semanal.",
    ].join("\n");

    expect(isShallowSignalReply(complete, sampleAudits)).toBe(false);
    expect(ensureCompleteSignalReply(complete, sampleAudits)).toBe(complete);
  });

  it("handles empty reply text gracefully via buildSignalAuditAddendum", () => {
    const addendum = buildSignalAuditAddendum(sampleAudits);
    expect(addendum).toContain("Opah IT Consulting");
    expect(ensureCompleteSignalReply("", sampleAudits)).toBe(addendum);
  });
});
