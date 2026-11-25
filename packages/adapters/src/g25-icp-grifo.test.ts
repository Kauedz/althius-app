import { emptyIcpGrifo, ICP_GRIFO_PATH, parseIcpGrifo, writeIcpGrifo } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  icpGrifoRead,
  icpGrifoUpdate,
  memoryTopicList,
  memoryTopicRead,
} from "./icp-grifo-tools.js";

function makeMemoryStore() {
  // Space-isolated in-memory store: spaceId -> path -> { content, revision }
  const db = new Map<string, Map<string, { content: string; revision: number }>>();
  const spaceMap = (spaceId: string) => {
    let map = db.get(spaceId);
    if (!map) {
      map = new Map();
      db.set(spaceId, map);
    }
    return map;
  };
  return {
    read: vi.fn(async (req: { scope: string; path?: string }, ctx: { spaceId: string }) => {
      const map = spaceMap(ctx.spaceId);
      if (req.path) {
        const doc = map.get(req.path);
        return {
          documents: doc
            ? [{ id: req.path, path: req.path, content: doc.content, revision: doc.revision }]
            : [],
        };
      }
      return {
        documents: [...map.entries()].map(([path, doc]) => ({
          id: path,
          path,
          content: doc.content,
          revision: doc.revision,
        })),
      };
    }),
    commit: vi.fn(
      async (
        req: { path: string; content: string; expectedRevision?: number },
        ctx: { spaceId: string },
      ) => {
        const map = spaceMap(ctx.spaceId);
        const existing = map.get(req.path);
        const rev = existing?.revision ?? 0;
        if (req.expectedRevision !== undefined && req.expectedRevision !== rev) {
          throw new Error("MEMORY_REVISION_CONFLICT");
        }
        map.set(req.path, { content: req.content, revision: rev + 1 });
        return { id: req.path, path: req.path, content: req.content, revision: rev + 1 };
      },
    ),
    seed(spaceId: string, path: string, content: string) {
      spaceMap(spaceId).set(path, { content, revision: 1 });
    },
  };
}

describe("G25 — Grifo de ICP e Memória por tópicos sob demanda", () => {
  it("serializa e interpreta em Markdown todos os campos da planilha (Organização Alvo, Consumidor, 3 Personas, Complexidade, Dores, Processo de Compra)", () => {
    const grifo = emptyIcpGrifo();
    grifo.organizacaoAlvo.numeroColaboradores = "50 a 200";
    grifo.organizacaoAlvo.segmentoIndustria = "Logística e Transportes B2B";
    grifo.organizacaoAlvo.receitaAnual = "R$ 5M a R$ 30M";
    grifo.organizacaoAlvo.regiaoAtuacao = "Sudeste e Sul";
    grifo.organizacaoAlvo.oQueVendem = "Transporte rodoviário refrigerado";
    grifo.organizacaoAlvo.paraQuemVendem = "Indústrias alimentícias";
    grifo.organizacaoAlvo.perfisProcessoCompra =
      "Diretor Comercial, Gerente de Operações, Analista de TI";
    grifo.organizacaoAlvo.budgetDisponivel = "R$ 60k/ano";
    grifo.organizacaoAlvo.ferramentasUsadas = "TOTVS, HubSpot";
    grifo.organizacaoAlvo.caracteristicasSucesso = "Time comercial estruturado com meta mensal";
    grifo.organizacaoAlvo.doresEmpresa = "Prospecção manual lenta e dados desatualizados";
    grifo.organizacaoAlvo.tipoEmpresa = "B2B";

    grifo.perfilConsumidor.cargoFuncao = "Gerente Comercial";
    grifo.perfilConsumidor.papelProcessoCompra = "Champion";
    grifo.perfilConsumidor.metricasSucesso = "Reuniões qualificadas por semana";

    grifo.personas.champion.cargoFuncao = "Gerente de Vendas";
    grifo.personas.champion.maioresDesafios = "Falta de previsibilidade de pipeline";
    grifo.personas.decision_maker.cargoFuncao = "Diretor Comercial / Sócio";
    grifo.personas.decision_maker.objetivosMetas = "Crescer receita 30% no ano";
    grifo.personas.influencer.cargoFuncao = "Analista de RevOps / TI";
    grifo.personas.influencer.objecoes = "Integração com CRM atual";

    grifo.matrizComplexidade = {
      nivel: "complexa",
      cicloVendaDias: "45",
      ticketMedio: "R$ 5.000/mês",
      numeroDecisores: "3",
      criterios: "Venda consultiva com comitê",
    };

    grifo.dores = [
      {
        dor: "Equipe gasta muito tempo em pesquisa manual",
        urgencia: "alta",
        consciencia: "explícita",
        gravidade: "alta",
        frequencia: "diária",
      },
    ];

    grifo.processoCompra.objecoesFrequentes = "Preço e tempo de implementação";
    grifo.processoCompra.alternativasConsideradas = "Planilhas manuais e listas frias";

    const md = writeIcpGrifo(grifo);
    expect(md).toContain("## Organização Alvo");
    expect(md).toContain("## Perfil 1 - Buyer Champion");
    expect(md).toContain("## Perfil 2 - Decisor");
    expect(md).toContain("## Perfil 3 - Influenciador");
    expect(md).toContain("## Matriz de Complexidade");

    const parsed = parseIcpGrifo(md);
    expect(parsed).toEqual(grifo);
  });

  it("permite aos bots ler e atualizar o Grifo via tools com isolamento estrito por spaceId", async () => {
    const memory = makeMemoryStore();
    const ctxSpaceA = { spaceId: "space-A", userId: "u-1" } as never;
    const ctxSpaceB = { spaceId: "space-B", userId: "u-2" } as never;

    const updated = await icpGrifoUpdate({
      memory,
      context: ctxSpaceA,
      runId: "run-1",
      threadId: "th-1",
      patch: {
        organizacaoAlvo: {
          segmentoIndustria: "Indústria Química",
          tipoEmpresa: "B2B",
        },
        personas: {
          decision_maker: {
            cargoFuncao: "Diretor Industrial",
            objetivosMetas: "Reduzir custo operacional em 15%",
          },
        },
        matrizComplexidade: { nivel: "complexa" },
      },
    });
    expect(updated.ok).toBe(true);

    // Space A reads its own Grifo
    const readA = await icpGrifoRead({ memory, context: ctxSpaceA });
    expect(readA.path).toBe(ICP_GRIFO_PATH);
    expect(readA.grifo.organizacaoAlvo.segmentoIndustria).toBe("Indústria Química");
    expect(readA.grifo.personas.decision_maker.cargoFuncao).toBe("Diretor Industrial");
    expect(readA.grifo.matrizComplexidade.nivel).toBe("complexa");

    // Space B NEVER sees Space A's Grifo
    const readB = await icpGrifoRead({ memory, context: ctxSpaceB });
    expect(readB.revision).toBe(0);
    expect(readB.grifo.organizacaoAlvo.segmentoIndustria).toBe("");
  });

  it("lista tópicos de memória em Markdown sem carregar todo o conteúdo de uma vez e carrega tópico sob demanda", async () => {
    const memory = makeMemoryStore();
    memory.seed("space-A", "memory/topics/mercado-logistica.md", "# Logística\nMargens apertadas.");
    memory.seed("space-A", "memory/topics/objecoes-comuns.md", "# Objeções\nTempo de implantação.");
    memory.seed("space-A", ICP_GRIFO_PATH, "# Grifo de ICP\n");

    const ctx = { spaceId: "space-A", userId: "u-1" } as never;
    const listed = await memoryTopicList({ memory, context: ctx });
    expect(listed.topics.map((t) => t.path)).toEqual([
      "memory/topics/mercado-logistica.md",
      "memory/topics/objecoes-comuns.md",
      ICP_GRIFO_PATH,
    ]);
    // Index contains only lightweight metadata, not full contents
    expect((listed.topics[0] as unknown as Record<string, unknown>).content).toBeUndefined();

    // Load a single topic on demand
    const loaded = await memoryTopicRead({
      memory,
      context: ctx,
      path: "memory/topics/mercado-logistica.md",
    });
    expect(loaded).toMatchObject({
      ok: true,
      path: "memory/topics/mercado-logistica.md",
      content: "# Logística\nMargens apertadas.",
    });

    // Rejects path traversal
    const bad = await memoryTopicRead({ memory, context: ctx, path: "../secret.md" });
    expect(bad.ok).toBe(false);
  });
});
