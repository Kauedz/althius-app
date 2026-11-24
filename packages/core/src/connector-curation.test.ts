import { describe, expect, it } from "vitest";
import {
  CURATED_COMPOSIO_CONNECTORS,
  CURATED_PLUGINS,
  curatedConnector,
  isPluginVisible,
  sanitizeConnectorName,
} from "./connector-curation.js";
import { PLUGIN_CATEGORIES } from "./plugin-catalog.js";

const slugs = CURATED_COMPOSIO_CONNECTORS.map((connector) => connector.slug);

describe("curated Composio connectors", () => {
  it("lists exactly 101 unique lower-case Composio slugs", () => {
    expect(CURATED_COMPOSIO_CONNECTORS).toHaveLength(101);
    expect(new Set(slugs).size).toBe(101);
    expect(slugs.every((slug) => slug === slug.toLowerCase())).toBe(true);
  });

  it("includes the spec's additions (including lusha, tomba, apify) and leaves out unipile and tiktok", () => {
    for (const slug of [
      "dataforseo",
      "peec_ai_mcp",
      "reddit",
      "googleads",
      "metaads",
      "lusha",
      "tomba",
      "apify",
    ]) {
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
    expect(curatedConnector("tomba")?.category).toBe("sales");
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

describe("Higgsfield", () => {
  it("is a Composio app, connected with the account's API key, not an MCP server", () => {
    expect(CURATED_COMPOSIO_CONNECTORS.map((connector) => connector.slug)).toContain("higgsfield");
    expect(CURATED_COMPOSIO_CONNECTORS.map((connector) => connector.slug)).not.toContain(
      "higgsfield_mcp",
    );
  });
});
