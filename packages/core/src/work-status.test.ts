import { BUILTIN_TOOL_NAMES } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import {
  BUILTIN_TOOL_WORK_STATUS,
  WORK_STATUS_FORBIDDEN,
  WORK_STATUS_LINE,
  WORK_STATUSES,
  workStatusForToolCall,
  workStatusLineForToolCall,
  workStatusOf,
} from "./work-status.js";

describe("work status", () => {
  it("gives every built-in tool a status", () => {
    for (const name of BUILTIN_TOOL_NAMES) {
      expect(BUILTIN_TOOL_WORK_STATUS[name], name).toBeDefined();
      expect(WORK_STATUSES).toContain(workStatusOf(name));
    }
  });

  it("reads a tool name, its step label and a status line the same way", () => {
    expect(workStatusOf("discovery_search")).toBe("discovery");
    expect(workStatusOf("Discovery search")).toBe("discovery");
    expect(workStatusOf("Finding companies…")).toBe("discovery");
    expect(workStatusOf("committee_find")).toBe("committee");
    expect(workStatusOf("Committee find")).toBe("committee");
    for (const status of WORK_STATUSES) expect(workStatusOf(WORK_STATUS_LINE[status])).toBe(status);
  });

  it("reads tools the app does not own by their words and falls back to plain working", () => {
    expect(workStatusOf("COMPOSIO_SEARCH_TOOLS")).toBe("research");
    expect(workStatusOf("APIFY_RUN_ACTOR")).toBe("research");
    expect(workStatusOf("linkedin_jobs")).toBe("jobs");
    expect(workStatusOf("mcp__treg__people_search")).toBe("contacts");
    expect(workStatusOf("mcp__brex__list_expenses")).toBe("working");
    expect(workStatusOf("")).toBe("working");
  });

  it("refines a tool that does more than one kind of work by its arguments", () => {
    expect(workStatusForToolCall("enrich", { kind: "company" })).toBe("company");
    expect(workStatusForToolCall("enrich", { kind: "person" })).toBe("contacts");
    expect(workStatusForToolCall("signal_collect", { typeId: "abertura-de-vagas" })).toBe("jobs");
    expect(workStatusForToolCall("signal_collect", { typeId: "nova-filial" })).toBe("signals");
    expect(workStatusForToolCall("discovery_search", { roles: ["BDR"] })).toBe("jobs");
    expect(workStatusForToolCall("discovery_search", { roles: [] })).toBe("discovery");
  });

  it("never shows a provider, a tool, a model or how the work is done", () => {
    for (const status of WORK_STATUSES) {
      expect(WORK_STATUS_LINE[status], status).not.toMatch(WORK_STATUS_FORBIDDEN);
      expect(WORK_STATUS_LINE[status].endsWith("…"), status).toBe(true);
    }
    // Whatever the tool is called and whatever it is given, the line is one of the status lines.
    const lines = new Set(Object.values(WORK_STATUS_LINE));
    const calls: [string, unknown][] = [
      ["mcp__composio__APIFY_RUN_ACTOR", { actorId: "apify/web-scraper" }],
      ["TREG_PEOPLE_SEARCH", { url: "https://treg.example/x" }],
      ["web_search", { query: "DuckDuckGo gpt-5 internet" }],
      ["shell", { command: "curl https://api.apify.com" }],
      ["some_unknown_tool", {}],
    ];
    for (const [name, args] of calls) {
      const line = workStatusLineForToolCall(name, args);
      expect(lines.has(line), name).toBe(true);
      expect(line, name).not.toMatch(WORK_STATUS_FORBIDDEN);
    }
  });

  it("catches the names it forbids", () => {
    for (const leak of [
      "Indo no Composio…",
      "Chamando discovery_search…",
      "Pesquisando na internet…",
      "Usando Apify actor…",
      "Asking gpt-5…",
      "Opening https://example.com",
    ])
      expect(leak).toMatch(WORK_STATUS_FORBIDDEN);
  });
});
