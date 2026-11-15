import { describe, expect, it } from "vitest";
import {
  CURATED_COMPOSIO_CONNECTORS,
  CURATED_MCP_SERVERS,
  CURATED_PLUGINS,
  curatedConnector,
  isPluginVisible,
  sanitizeConnectorName,
} from "./connector-curation.js";
import { PLUGIN_CATEGORIES } from "./plugin-catalog.js";

const slugs = CURATED_COMPOSIO_CONNECTORS.map((connector) => connector.slug);

describe("curated Composio connectors", () => {
  it("lists exactly 99 unique lower-case Composio slugs", () => {
    expect(CURATED_COMPOSIO_CONNECTORS).toHaveLength(99);
    expect(new Set(slugs).size).toBe(99);
    expect(slugs.every((slug) => slug === slug.toLowerCase())).toBe(true);
  });

  it("includes the spec's additions and leaves out unipile and tiktok", () => {
    for (const slug of ["dataforseo", "peec_ai_mcp", "reddit", "googleads", "metaads"]) {
      expect(slugs).toContain(slug);
    }
    expect(slugs).not.toContain("unipile");
    expect(slugs).not.toContain("tiktok");
  });

  it("gives every entry a valid category and a short Portuguese description without raw MCP references", () => {
    for (const connector of CURATED_COMPOSIO_CONNECTORS) {
      expect(PLUGIN_CATEGORIES).toContain(connector.category);
      expect(connector.description.trim()).not.toBe("");
      expect(connector.description.length).toBeLessThanOrEqual(100);
      expect(connector.description).not.toMatch(/\bvia MCP\b/i);
    }
  });

  it("pins a few categories", () => {
    expect(curatedConnector("gmail")?.category).toBe("communication");
    expect(curatedConnector("hubspot")?.category).toBe("sales");
    expect(curatedConnector("googleads")?.category).toBe("marketing");
    expect(curatedConnector("stripe")?.category).toBe("finance");
    expect(curatedConnector("github")?.category).toBe("code");
  });

  it("matches slugs ignoring case and surrounding spaces", () => {
    expect(curatedConnector("GMAIL")?.slug).toBe("gmail");
    expect(curatedConnector("  Gmail ")?.slug).toBe("gmail");
    expect(curatedConnector("naoexiste")).toBeUndefined();
  });
});

describe("curated plugins", () => {
  it("keeps exactly the 12 revenue plugins visible", () => {
    expect(new Set(CURATED_PLUGINS.map((plugin) => plugin.name))).toEqual(
      new Set([
        "profound",
        "juicebox",
        "amplemarket",
        "outreach",
        "highlevel",
        "similarweb",
        "meltwater",
        "pitchbook",
        "circleback",
        "tiktok-for-business",
        "guru",
        "ringcentral-phone",
      ]),
    );
    expect(CURATED_PLUGINS).toHaveLength(12);
  });

  it("hides everything else, normalizing the name", () => {
    expect(isPluginVisible({ name: "TikTok-For-Business" })).toBe(true);
    expect(isPluginVisible({ name: "tiktok for business" })).toBe(true);
    for (const name of ["github", "gmail", "x-ads", "superpowers"]) {
      expect(isPluginVisible({ name })).toBe(false);
    }
  });
});

describe("sanitizeConnectorName", () => {
  it("strips MCP suffix from connector names", () => {
    expect(sanitizeConnectorName("Ahrefs MCP")).toBe("Ahrefs");
    expect(sanitizeConnectorName("Semrush MCP")).toBe("Semrush");
    expect(sanitizeConnectorName("Peec AI MCP")).toBe("Peec AI");
    expect(sanitizeConnectorName("Peec AI (MCP)")).toBe("Peec AI");
    expect(sanitizeConnectorName("notes-mcp")).toBe("notes-mcp");
  });

  it("leaves standard connector names untouched", () => {
    expect(sanitizeConnectorName("Ahrefs")).toBe("Ahrefs");
    expect(sanitizeConnectorName("Google Drive")).toBe("Google Drive");
    expect(sanitizeConnectorName("HubSpot")).toBe("HubSpot");
    expect(sanitizeConnectorName("")).toBe("");
  });
});

describe("curated MCP servers", () => {
  it("lists Higgsfield at its one official address, over https and with no credential in it", () => {
    expect(CURATED_MCP_SERVERS.map((server) => server.slug)).toEqual(["higgsfield"]);
    for (const server of CURATED_MCP_SERVERS) {
      const url = new URL(server.endpoint);
      expect(url.protocol).toBe("https:");
      expect(url.search).toBe("");
      expect(url.username).toBe("");
    }
    expect(CURATED_MCP_SERVERS[0]?.endpoint).toBe("https://mcp.higgsfield.ai/mcp");
  });
});
