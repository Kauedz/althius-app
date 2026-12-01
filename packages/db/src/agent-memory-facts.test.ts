import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  loadMemoryContextSnapshot,
  normalizeMemoryKey,
  saveAgentMemoryFact,
  searchAgentMemoryFacts,
} from "./agent-memory-facts.js";
import { queryAgentSearchLogs, recordAgentSearchLog } from "./agent-search-logs.js";

describe("agent-memory-facts & agent-search-logs", () => {
  it("migration enables Postgres RLS tenant + system policies on both tables", () => {
    const sql = readFileSync(
      resolve(
        __dirname,
        "../prisma/migrations/20270116002500_agent_search_logs_and_memory_facts/migration.sql",
      ),
      "utf8",
    );
    for (const table of ["agent_search_logs", "agent_memory_facts"]) {
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS "${table}"`);
      expect(sql).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;`);
      expect(sql).toContain(`CREATE POLICY "${table}_tenant" ON "${table}"`);
      expect(sql).toContain(`CREATE POLICY "${table}_system" ON "${table}"`);
    }
  });

  it("normalizes memory keys and upserts strictly scoped by spaceId", async () => {
    expect(normalizeMemoryKey("Preferência de Canal: WhatsApp!")).toBe(
      "preferencia_de_canal_whatsapp",
    );

    const now = new Date("2026-12-01T12:00:00.000Z");
    const upsert = vi.fn(async ({ create }: { create: Record<string, unknown> }) => ({
      id: "fact-1",
      ...create,
      updatedAt: now,
    }));
    const prisma = {
      agentMemoryFact: {
        upsert,
        count: vi.fn(async () => 1),
      },
    } as never;

    const saved = await saveAgentMemoryFact(prisma, {
      spaceId: "space-a",
      scope: "account",
      scopeId: "acc-1",
      category: "tech_stack",
      key: "ERP Principal",
      content: "Usa SAP S/4HANA desde 2024",
      source: "web_search",
      createdByBotId: "bot-1",
    });

    expect(saved.key).toBe("erp_principal");
    expect(saved.spaceId).toBe("space-a");
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          spaceId_scope_scopeId_key: {
            spaceId: "space-a",
            scope: "account",
            scopeId: "acc-1",
            key: "erp_principal",
          },
        },
      }),
    );
  });

  it("searches memory facts strictly within spaceId and builds bounded snapshot", async () => {
    const now = new Date("2026-12-01T12:00:00.000Z");
    const findMany = vi.fn(async () => [
      {
        id: "f1",
        spaceId: "space-a",
        scope: "workspace",
        scopeId: "space-a",
        category: "rule",
        key: "icp_regiao",
        content: "Focar em empresas de TI em SP com 50+ funcionários",
        source: "chat",
        confidence: 1,
        updatedAt: now,
      },
      {
        id: "f2",
        spaceId: "space-a",
        scope: "account",
        scopeId: "acc-opah",
        category: "fact",
        key: "porte",
        content: "Consultoria de TI médio porte, sede em SP",
        source: "receita",
        confidence: 0.95,
        updatedAt: now,
      },
    ]);
    const updateMany = vi.fn(async () => ({ count: 2 }));
    const prisma = { agentMemoryFact: { findMany, updateMany } } as never;

    const results = await searchAgentMemoryFacts(prisma, {
      spaceId: "space-a",
      query: "TI",
    });
    expect(results).toHaveLength(2);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ spaceId: "space-a" }),
      }),
    );

    const snapshot = await loadMemoryContextSnapshot(prisma, {
      spaceId: "space-a",
      selectedAccountId: "acc-opah",
    });
    expect(snapshot).toContain("<workspace_memory_facts>");
    expect(snapshot).toContain("icp_regiao");
    expect(snapshot).toContain("[account:acc-opah][fact]");
  });

  it("records and queries search logs with sanitized URLs and snippets", async () => {
    const now = new Date("2026-12-01T12:00:00.000Z");
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "log-1",
      ...data,
      createdAt: now,
    }));
    const findMany = vi.fn(async () => [
      {
        id: "log-1",
        spaceId: "space-a",
        botId: "bot-1",
        threadId: "th-1",
        runId: "run-1",
        accountId: "acc-opah",
        signalTypeId: "vagas",
        toolName: "signal_collect",
        query: '"Opah IT" vagas',
        strategy: "trade_name",
        source: "web",
        resultCount: 2,
        urlsVisited: ["https://opah.com.br/vagas"],
        snippets: [
          {
            url: "https://opah.com.br/vagas",
            snippet: "Vaga de 2024",
            discardReason: "fora_da_janela",
          },
        ],
        outcome: "discarded",
        discardReason: "fora_da_janela",
        usefulFacts: ["Consultoria de TI"],
        createdAt: now,
      },
    ]);
    const prisma = { agentSearchLog: { create, findMany } } as never;

    await recordAgentSearchLog(prisma, {
      spaceId: "space-a",
      accountId: "acc-opah",
      signalTypeId: "vagas",
      toolName: "signal_collect",
      query: '"Opah IT" vagas',
      strategy: "trade_name",
      source: "web",
      resultCount: 2,
      urlsVisited: ["https://opah.com.br/vagas", "https://opah.com.br/vagas"],
      snippets: [
        {
          url: "https://opah.com.br/vagas",
          snippet: "Vaga de 2024",
          discardReason: "fora_da_janela",
        },
      ],
      outcome: "discarded",
      discardReason: "fora_da_janela",
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          spaceId: "space-a",
          urlsVisited: ["https://opah.com.br/vagas"],
          outcome: "discarded",
        }),
      }),
    );

    const logs = await queryAgentSearchLogs(prisma, { spaceId: "space-a", accountId: "acc-opah" });
    expect(logs).toHaveLength(1);
    expect(logs[0]?.discardReason).toBe("fora_da_janela");
  });

  it("matches multi-word accent-insensitive memory queries and deletes strictly within spaceId", async () => {
    const now = new Date("2026-12-01T12:00:00.000Z");
    const rows = [
      {
        id: "f-icp",
        spaceId: "space-a",
        scope: "workspace",
        scopeId: "space-a",
        category: "rule",
        key: "icp_regiao",
        content: "Indústrias B2B acima de R$ 50M somente em São Paulo e Paraná.",
        source: "chat",
        confidence: 1,
        updatedAt: now,
      },
      {
        id: "f-other",
        spaceId: "space-a",
        scope: "workspace",
        scopeId: "space-a",
        category: "preference",
        key: "tom_de_voz",
        content: "Direto, executivo e sem emojis.",
        source: "chat",
        confidence: 1,
        updatedAt: new Date("2026-12-01T11:00:00.000Z"),
      },
    ];
    const deleteMany = vi.fn(async () => ({ count: 1 }));
    const prisma = {
      agentMemoryFact: {
        findMany: vi.fn(async () => rows),
        updateMany: vi.fn(async () => ({ count: 1 })),
        deleteMany,
      },
    } as never;

    const hits = await searchAgentMemoryFacts(prisma, {
      spaceId: "space-a",
      query: "ICP regiao Sao Paulo Parana",
    });
    expect(hits).toHaveLength(1);
    expect(hits[0]?.id).toBe("f-icp");

    const { deleteAgentMemoryFact } = await import("./agent-memory-facts.js");
    const removed = await deleteAgentMemoryFact(prisma, { spaceId: "space-a", id: "f-icp" });
    expect(removed).toBe(true);
    expect(deleteMany).toHaveBeenCalledWith({ where: { spaceId: "space-a", id: "f-icp" } });
  });
});
