import { GROK_EXPORT_FORMAT } from "@althius/core";
import { call } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import { createRouter, type RouterDeps } from "./router.js";

describe("F11 Grok Bot import RPC gate and plan resolution", () => {
  const grokContent = JSON.stringify({
    format: GROK_EXPORT_FORMAT,
    version: 1,
    bots: [
      {
        name: "RevOps Helper",
        title: "Account signal tracker",
        instructions: "Track B2B hiring signals.",
        memories: [{ path: "icp.md", content: "B2B SaaS" }],
        skills: [{ name: "Signal Check", description: "Checks signals", content: "# Signal" }],
        routines: [
          {
            name: "Daily sweep",
            cron: "0 9 * * *",
            timezone: "America/Sao_Paulo",
            prompt: "Run sweep",
          },
        ],
        apps: [{ name: "crm-mcp", url: "https://mcp.example.com/crm" }],
      },
    ],
  });

  const makePrisma = () => ({
    memoryDocument: { findMany: vi.fn(async () => [{ path: "icp.md" }]) },
    agentSkill: { findMany: vi.fn(async () => [{ name: "Signal Check" }]) },
    mcpServer: { findMany: vi.fn(async () => [{ slug: "crm-mcp" }]) },
    user: { findUnique: vi.fn(async () => ({ timezone: "America/Sao_Paulo" })) },
  });

  it("returns NOT_FOUND when GROK_BOT_IMPORT_ENABLED is false", async () => {
    const router = createRouter({
      prisma: makePrisma(),
      env: { grokBotImportEnabled: false },
    } as unknown as RouterDeps);

    await expect(
      call(
        router.bots.importPreview,
        { files: [{ path: "grok-bot-export.json", content: grokContent }] },
        { context: { actor: { userId: "u1", spaceId: "s1" } } as never },
      ),
    ).rejects.toThrow();
  });

  it("previews Grok Bot JSON when enabled, renames conflicting items, and keeps routines/skills/apps disabled", async () => {
    const router = createRouter({
      prisma: makePrisma(),
      env: { grokBotImportEnabled: true },
    } as unknown as RouterDeps);

    const plan = await call(
      router.bots.importPreview,
      { files: [{ path: "grok-bot-export.json", content: grokContent }] },
      { context: { actor: { userId: "u1", spaceId: "s1" } } as never },
    );

    expect(plan.source).toBe("grok");
    expect(plan.suggestedName).toBe("RevOps Helper");
    expect(plan.memory[0]?.spacePath).not.toBe("icp.md");
    expect(plan.skills[0]?.name).not.toBe("Signal Check");
    expect(plan.mcpServers[0]?.name).not.toBe("crm-mcp");
    expect(plan.routines[0]?.status.kind).toBe("needs_setup");
    expect(plan.apiKeys).toEqual([]);
  });
});
