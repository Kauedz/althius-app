import type { ConnectionCatalogItem, PluginMarketplaceEntry } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { groupIntegrationsByCategory } from "./integration-sections.js";

function app(overrides: Partial<ConnectionCatalogItem> & { slug: string }): ConnectionCatalogItem {
  return {
    connectorId: "composio",
    name: overrides.slug,
    logo: null,
    connected: false,
    noAuth: false,
    category: null,
    ...overrides,
  };
}

function plugin(
  overrides: Partial<PluginMarketplaceEntry> & { name: string },
): PluginMarketplaceEntry {
  return {
    id: `Cursor:${overrides.name}`,
    displayName: overrides.name,
    description: "",
    keywords: [],
    category: null,
    logo: null,
    homepage: null,
    domains: [],
    registry: "Cursor",
    source: `https://github.com/example/${overrides.name}`,
    installedSource: `https://github.com/example/${overrides.name}`,
    hasConnector: true,
    skillCount: 0,
    ...overrides,
  };
}

describe("groupIntegrationsByCategory", () => {
  it("puts apps and plugins of the same category in one section", () => {
    const sections = groupIntegrationsByCategory({
      apps: [app({ slug: "hubspot", name: "HubSpot", category: "sales" })],
      plugins: [plugin({ name: "outreach", category: "sales" })],
    });

    expect(sections).toHaveLength(1);
    expect(sections[0]?.category).toBe("sales");
    expect(sections[0]?.tiles.map((tile) => tile.kind)).toEqual(["app", "plugin"]);
  });

  it("orders sections like PLUGIN_CATEGORIES and drops empty ones", () => {
    const sections = groupIntegrationsByCategory({
      apps: [
        app({ slug: "googleads", category: "marketing" }),
        app({ slug: "hubspot", category: "sales" }),
        app({ slug: "gmail", category: "communication" }),
      ],
      plugins: [],
    });

    expect(sections.map((section) => section.category)).toEqual([
      "communication",
      "sales",
      "marketing",
    ]);
  });

  it("uses the app's own category, then the fallback, then 'other'", () => {
    const sections = groupIntegrationsByCategory({
      apps: [
        app({ slug: "own", category: "sales" }),
        app({ slug: "lent", category: null }),
        app({ slug: "none", category: null }),
      ],
      plugins: [],
      fallbackCategory: (item) => (item.slug === "lent" ? "marketing" : null),
    });

    const byCategory = Object.fromEntries(
      sections.map((section) => [
        section.category,
        section.tiles.map((tile) => (tile.kind === "app" ? tile.item.slug : tile.entry.name)),
      ]),
    );
    expect(byCategory).toEqual({ sales: ["own"], marketing: ["lent"], other: ["none"] });
    expect(sections.at(-1)?.category).toBe("other");
  });

  it("ignores an unknown category string from the server", () => {
    const sections = groupIntegrationsByCategory({
      apps: [app({ slug: "weird", category: "nope" })],
      plugins: [],
    });

    expect(sections.map((section) => section.category)).toEqual(["other"]);
  });

  it("lists apps before plugins inside a section, each sorted by name", () => {
    const sections = groupIntegrationsByCategory({
      apps: [
        app({ slug: "zoho", name: "Zoho", category: "sales" }),
        app({ slug: "attio", name: "Attio", category: "sales" }),
      ],
      plugins: [
        plugin({ name: "outreach", displayName: "Outreach", category: "sales" }),
        plugin({ name: "amplemarket", displayName: "Amplemarket", category: "sales" }),
      ],
    });

    const names = sections[0]?.tiles.map((tile) =>
      tile.kind === "app" ? tile.item.name : tile.entry.displayName,
    );
    expect(names).toEqual(["Attio", "Zoho", "Amplemarket", "Outreach"]);
  });
});
