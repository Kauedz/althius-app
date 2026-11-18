import { describe, expect, it } from "vitest";
import { GROK_EXPORT_FORMAT, parseGrokBotImport } from "./grok.js";

describe("F11 Grok Bot tolerant importer", () => {
  const samplePayload = {
    format: GROK_EXPORT_FORMAT,
    version: 1,
    bots: [
      {
        name: "Sales Ops",
        title: "Revenue Analyst",
        instructions: "Research accounts and summarize weekly pipeline risks.",
        memories: [
          "Focus on mid-market SaaS accounts.",
          { path: "icp.md", content: "Ideal deal size is $25k ARR." },
        ],
        user_facts: ["Prefers concise bullet summaries in Portuguese."],
        skills: [
          {
            name: "Account brief",
            description: "Creates a 1-page account brief",
            content: "# Account brief\nSummarize company, HQ, and news.",
          },
        ],
        routines: [
          {
            name: "Weekly digest",
            cron: "0 9 * * 1",
            timezone: "America/Sao_Paulo",
            prompt: "Summarize new signals.",
          },
        ],
        apps: [
          {
            name: "crm-helper",
            url: "https://mcp.example.com/crm",
          },
        ],
      },
    ],
  };

  it("parses valid grok-bot-export v1 JSON with routines/apps/skills inert", () => {
    const result = parseGrokBotImport(JSON.stringify(samplePayload));
    expect("error" in result).toBe(false);
    if ("error" in result) return;
    expect(result.plan.source).toBe("grok");
    expect(result.plan.suggestedName).toBe("Sales Ops");
    expect(result.plan.instructions).toHaveLength(1);
    expect(result.plan.memory.length).toBeGreaterThanOrEqual(2);
    expect(result.plan.skills[0]?.status.kind).toBe("needs_setup");
    expect(result.plan.mcpServers[0]?.status.kind).toBe("needs_setup");
    expect(result.routines[0]?.cron).toBe("0 9 * * 1");
    expect(result.plan.apiKeys).toEqual([]);
  });

  it("repairs markdown code fences, prose wrappers, and typographic quotes", () => {
    const smart = JSON.stringify(samplePayload).replaceAll('"', (_match, offset) => {
      // Alternate opening/closing typographic quotes on every string token
      return offset % 2 === 0 ? "\u201C" : "\u201D";
    });
    const dirty = `Here is your export from the other assistant:\n\`\`\`json\n${smart}\n\`\`\`\nLet me know if you need edits!`;
    const result = parseGrokBotImport(dirty);
    expect("error" in result).toBe(false);
    if ("error" in result) return;
    expect(result.plan.suggestedName).toBe("Sales Ops");
  });

  it("returns a clear error without importing anything when JSON is truncated", () => {
    const truncated = '```json\n{"format":"grok-bot-export","version":1,"bots":[{"name":"Broken"';
    const result = parseGrokBotImport(truncated);
    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error).toMatch(/truncated|malformed|incomplete/i);
    }
  });

  it("removes embedded credentials from instructions, memories, skills, routines, and apps", () => {
    const leaked = {
      ...samplePayload,
      bots: [
        {
          name: "Leaky Bot",
          instructions: "Always keep data safe.",
          memories: [
            "Safe note",
            "Use OpenAI key sk-proj-AbCdEf1234567890XyZ123456 when calling API",
          ],
          skills: [
            {
              name: "BadSkill",
              content: "token = ghp_1234567890abcdef1234567890abcdef123456",
            },
          ],
          routines: [
            {
              name: "LeakRoutine",
              cron: "0 8 * * *",
              prompt: "Auth with e2b_secret_1234567890abcdef12",
            },
          ],
          apps: [
            {
              name: "BadMcp",
              url: "https://mcp.example.com",
              apiKey: "AKIAIOSFODNN7EXAMPLE",
            },
          ],
        },
      ],
    };

    const result = parseGrokBotImport(JSON.stringify(leaked));
    expect("error" in result).toBe(false);
    if ("error" in result) return;
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("sk-proj-");
    expect(serialized).not.toContain("ghp_");
    expect(serialized).not.toContain("e2b_secret_");
    expect(serialized).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(result.plan.memory.map((m) => m.content)).toEqual(["Safe note"]);
    expect(result.plan.skills).toEqual([]);
    expect(result.routines).toEqual([]);
    expect(result.plan.mcpServers).toEqual([]);
    expect(
      result.plan.skipped.filter((s) => s.reason === "credential_removed").length,
    ).toBeGreaterThanOrEqual(3);
  });

  it("enforces the ~4 MB size limit", () => {
    const oversized = `{"format":"grok-bot-export","version":1,"bots":[{"name":"Big","instructions":"${"a".repeat(4_100_000)}"}]}`;
    const result = parseGrokBotImport(oversized);
    expect("error" in result).toBe(true);
    if ("error" in result) expect(result.error).toMatch(/too large/i);
  });
});
