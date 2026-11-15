import type { ModelCatalogEntry } from "@althius/contracts";
import { t } from "@lingui/core/macro";

/** Localize known provider auth hint fallbacks; pass through catalog `authHint` as-is. */
export function localizedProviderHint(entry: ModelCatalogEntry): string {
  if (entry.authHint) return entry.authHint;
  if (entry.signIn !== undefined) return t`Sign in`;
  if (entry.auth === "oauth") return t`Skip or deploy key`;
  return t`API key`;
}

/**
 * Name subscription connections by the plan people pay for. `auth` is how the provider
 * connects: an onboarding option ("sign-in") or a saved credential's kind ("oauth").
 */
export function providerDisplayName(provider: string, name: string, auth?: string): string {
  if (provider === "openai-codex") return t`ChatGPT subscription`;
  if (provider === "anthropic" && (auth === "sign-in" || auth === "oauth")) {
    return t`Claude subscription`;
  }
  return name;
}

/**
 * The provider-row subtitle, shown only when a provider is the exception:
 * sign-in, subscription, or custom-server auth. Plain API-key providers get none.
 */
export function providerRowHint(entry: ModelCatalogEntry): string | null {
  if (!entry.authHint && entry.signIn === undefined && entry.auth !== "oauth") return null;
  return localizedProviderHint(entry);
}

/**
 * Neutral product labels for models, providers, and voices.
 * Known model IDs map to neutral tiers ("Orb — default", "Orb — fast", "Orb — reasoning").
 * Known voice IDs map to "Orb voice".
 * Known provider IDs map to "Orb".
 * Any unknown ID falls back to generic "Orb" — never the raw ID.
 */
export function neutralProductLabel(
  id?: string | null,
  kind?: "model" | "provider" | "voice",
  customLabel?: string,
): string {
  if (!id) return t`Orb`;
  const lower = id.toLowerCase().trim();
  if (lower === "althius") return t`Althius voices`;

  // Voice context or known voice providers
  if (
    kind === "voice" ||
    lower === "elevenlabs" ||
    lower === "cartesia" ||
    lower === "fish-audio"
  ) {
    if (lower === "openai-compatible") return t`Self-hosted voice`;
    return t`Orb voice`;
  }

  // If kind is provider or id matches a known provider
  if (
    kind === "provider" ||
    lower === "openai-codex" ||
    lower === "groq" ||
    lower === "openai" ||
    lower === "anthropic" ||
    lower === "google" ||
    lower === "openrouter" ||
    lower === "deepseek" ||
    lower === "minimax" ||
    lower === "azure" ||
    lower === "opencode"
  ) {
    return t`Orb`;
  }

  // If a non-vendor customLabel was provided (like "Jev 1.14" or "Chat" in tests)
  if (
    customLabel &&
    !/gpt-|claude|gemini|deepseek|llama|minimax|openai|groq|anthropic|google|codex|elevenlabs/i.test(
      customLabel,
    )
  ) {
    return customLabel;
  }

  // Model matching:
  // 1. Reasoning models:
  if (
    lower.includes("reasoning") ||
    lower.includes("codex") ||
    lower.includes("thinking") ||
    /\b(o1|o3|r1)\b/.test(lower) ||
    lower.includes("gpt-5.3-codex")
  ) {
    return t`Orb — reasoning`;
  }

  // 2. Fast models:
  if (
    lower.includes("fast") ||
    lower.includes("flash") ||
    lower.includes("haiku") ||
    lower.includes("mini") ||
    lower.includes("nano") ||
    lower.includes("lite") ||
    lower.includes("instant") ||
    lower.includes("8b")
  ) {
    return t`Orb — fast`;
  }

  // 3. Default models:
  if (
    lower.includes("luna") ||
    lower.includes("default") ||
    lower.includes("pro") ||
    lower.includes("plus") ||
    lower.includes("sonnet") ||
    lower.includes("opus") ||
    lower.includes("120b") ||
    lower.includes("chat") ||
    lower.includes("gpt-4o") ||
    lower.includes("gpt-5.6") ||
    lower.includes("gpt-6") ||
    lower.includes("gpt-oss")
  ) {
    return t`Orb — default`;
  }

  // Generic fallback for any unknown id — never the raw id
  return t`Orb`;
}
