import type { ConnectionCatalogItem, PluginMarketplaceEntry } from "@althius/contracts";
import type { PluginCategory } from "./plugin-catalog.js";
import { OTHER_PLUGINS, PLUGIN_CATEGORIES } from "./plugin-catalog.js";

export type IntegrationTile =
  | { kind: "plugin"; entry: PluginMarketplaceEntry }
  | { kind: "app"; item: ConnectionCatalogItem };

export type IntegrationSection = {
  category: PluginCategory | typeof OTHER_PLUGINS;
  tiles: IntegrationTile[];
};

function asCategory(value: string | null | undefined): PluginCategory | null {
  return PLUGIN_CATEGORIES.find((category) => category === value) ?? null;
}

function append<T>(groups: Map<string, T[]>, key: string, value: T) {
  groups.set(key, [...(groups.get(key) ?? []), value]);
}

/**
 * One section per category, in the order of PLUGIN_CATEGORIES with the uncategorized last. Managed
 * apps come before plugins; each group is sorted by name. An app without a category of its own
 * takes the one `fallbackCategory` gives it (the plugin it stands in for), else lands in "other".
 */
export function groupIntegrationsByCategory(input: {
  plugins: readonly PluginMarketplaceEntry[];
  apps: readonly ConnectionCatalogItem[];
  fallbackCategory?: (item: ConnectionCatalogItem) => PluginCategory | null;
}): IntegrationSection[] {
  const apps = new Map<string, ConnectionCatalogItem[]>();
  const plugins = new Map<string, PluginMarketplaceEntry[]>();
  for (const item of input.apps) {
    const category = asCategory(item.category) ?? input.fallbackCategory?.(item) ?? OTHER_PLUGINS;
    append(apps, category, item);
  }
  for (const entry of input.plugins) {
    append(plugins, asCategory(entry.category) ?? OTHER_PLUGINS, entry);
  }
  const order: readonly IntegrationSection["category"][] = [...PLUGIN_CATEGORIES, OTHER_PLUGINS];
  return order.flatMap((category) => {
    const tiles: IntegrationTile[] = [
      ...(apps.get(category) ?? [])
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((item) => ({ kind: "app" as const, item })),
      ...(plugins.get(category) ?? [])
        .sort((a, b) => a.displayName.localeCompare(b.displayName))
        .map((entry) => ({ kind: "plugin" as const, entry })),
    ];
    return tiles.length ? [{ category, tiles }] : [];
  });
}
