import type { ModelCatalogEntry, ModelCredential, ThinkingLevel } from "@althius/contracts";
import type { ConnectedModelChoice } from "@althius/core";
import { connectedModelChoices, credentialForModel, resolveSelectableModelId } from "@althius/core";
import { i18n } from "@lingui/core";

export { modelOptionKey, parseModelOptionKey } from "@althius/core";

/** The models the connected credentials can run, as one list for a picker. */
export function connectedModelOptions(
  credentials: ModelCredential[],
  catalog: ModelCatalogEntry[],
): ConnectedModelChoice[] {
  return connectedModelChoices(credentials, catalog);
}

export function catalogEntry(
  catalog: ModelCatalogEntry[],
  provider: string | null | undefined,
  modelId: string,
) {
  if (!provider) return undefined;
  return catalog.find((entry) => entry.provider === provider && entry.id === modelId);
}

/**
 * The thinking levels a bot can use with the model it runs on (its own, or the workspace default), and the level it
 * gets when none is chosen. Empty when that model has no levels to choose from.
 */
export function thinkingOptionsFor(
  model: { provider: string | null; modelId: string | null },
  defaults: { defaultProvider: string | null; defaultModel: string | null } | null,
  catalog: ModelCatalogEntry[],
  credentials: ModelCredential[],
): { options: ThinkingLevel[]; defaultLevel: ThinkingLevel } {
  const selected =
    model.provider && model.modelId
      ? {
          provider: model.provider,
          modelId: resolveSelectableModelId(catalog, model.provider, model.modelId),
        }
      : null;
  const provider = selected?.provider ?? defaults?.defaultProvider ?? null;
  const modelId = selected?.modelId ?? defaults?.defaultModel ?? null;
  const entry =
    provider && modelId
      ? catalog.find(
          (item) =>
            item.provider === provider &&
            resolveSelectableModelId(catalog, item.provider, item.id) === modelId,
        )
      : undefined;
  const credential = credentialForModel(credentials, provider, modelId);
  return {
    options: (credential?.thinkingLevels ?? entry?.thinkingLevels ?? []).filter(
      (level) => level !== "off",
    ),
    defaultLevel: credential?.thinkingLevel ?? "medium",
  };
}

export function thinkingLevelLabel(level: ThinkingLevel) {
  if (level === "xhigh") return i18n._({ id: "Extra high", message: "Extra high" });
  if (level === "low") return i18n._({ id: "Low", message: "Low" });
  if (level === "medium") return i18n._({ id: "Medium", message: "Medium" });
  if (level === "high") return i18n._({ id: "High", message: "High" });
  if (level === "minimal") return i18n._({ id: "Minimal", message: "Minimal" });
  if (level === "max") return i18n._({ id: "Max", message: "Max" });
  return `${level.slice(0, 1).toUpperCase()}${level.slice(1)}`;
}
