import { describe, expect, it } from "vitest";
import { describeToolActivity } from "./pi-runtime-tools.js";

describe("describeToolActivity", () => {
  it("says what is happening, never how", () => {
    expect(describeToolActivity("discovery_search", { exactCount: 10 })).toBe("Finding companies…");
    expect(describeToolActivity("discovery_search", { roles: ["BDR"] })).toBe(
      "Analyzing job posts…",
    );
    expect(describeToolActivity("committee_find", { company: "ACME" })).toBe(
      "Building the buying committee…",
    );
    expect(describeToolActivity("enrich", { kind: "company", name: "ACME" })).toBe(
      "Looking up company data…",
    );
    expect(describeToolActivity("enrich", { kind: "email" })).toBe("Enriching contacts…");
    expect(describeToolActivity("signal_collect", { typeId: "abertura-de-vagas" })).toBe(
      "Analyzing job posts…",
    );
    expect(describeToolActivity("web_search", { query: "althius agents" })).toBe("Researching…");
    expect(describeToolActivity("render_plot", { spec: {} })).toBe("Building the chart…");
    expect(describeToolActivity("list_fleet", {})).toBe("Working…");
  });

  it("describes MCP tools using their category without leaking server names", () => {
    expect(describeToolActivity("mcp__brex__list_expenses", {})).toBe("Working…");
    expect(describeToolActivity("mcp__demo-oauth__greet", {})).toBe("Working…");
  });

  it("never echoes an argument: no command, path, URL or credential", () => {
    const token = "fake-token";
    const lines = [
      describeToolActivity("shell", {
        command: `curl -H 'Authorization: Bearer ${token}' https://example.test?api_key=fake-key`,
      }),
      describeToolActivity("read_file", { path: "notes/plan.md" }),
      describeToolActivity("web_fetch", {
        url: "https://user:secret@cdn.example.test/doc.pdf?X-Amz-Signature=abc123#frag",
      }),
      describeToolActivity("add_mcp_server", { name: "Linear" }),
      describeToolActivity("committee_find", { company: "ACME Ltda" }),
    ];
    for (const line of lines) {
      expect(line).not.toMatch(/fake|secret|example|notes|Linear|ACME|curl|https?:/);
      expect(line.endsWith("…")).toBe(true);
    }
  });

  it("falls back to the step kind phrase", () => {
    expect(describeToolActivity("destination_write", undefined)).toBe("Organizing the data…");
  });

  it("does not leak vendor or provider names", () => {
    const leakPattern = /composio|treg|apify|searching the web|\bweb\b/i;
    const webSearchLine = describeToolActivity("web_search", { query: "injury news" });
    expect(webSearchLine).not.toMatch(leakPattern);
    expect(webSearchLine).toBe("Researching…");

    const composioLine = describeToolActivity("mcp__composio__COMPOSIO_SEARCH_TOOLS", {});
    expect(composioLine).not.toMatch(leakPattern);
    expect(composioLine).toBe("Researching…");

    const tregLine = describeToolActivity("mcp__treg__people_search", {});
    expect(tregLine).not.toMatch(leakPattern);
    expect(tregLine).toBe("Enriching contacts…");
  });
});
