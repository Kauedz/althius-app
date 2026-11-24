import type { SecretStore } from "@althius/adapter-kit";
import { canonicalPiProviderId, usableModelId } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { appliedModelRole } from "@althius/db";
import type { MemberMainModel } from "./model-roles.js";
import type { ModelChoice, ModelCredential } from "./model-selection.js";
import {
  enabledOpenAiCompatibleModelIds,
  findConnectedModelCredential,
  loadStoredModelSecret,
  validateModelAuthAvailability,
} from "./model-selection.js";
import type { ModelCredentialAuthKind } from "./pi-catalog-availability.js";
import {
  listAvailablePiCatalog,
  modelCredentialAuthKindFromPlaintext,
} from "./pi-catalog-availability.js";
import { offeredCatalog } from "./pi-models.js";
import { parseModelSecret } from "./pi-oauth.js";
import { OPENAI_COMPATIBLE_PROVIDER_ID } from "./pi-openai-compatible-provider.js";

/**
 * Curated fast-tier models per provider, verified against the live offered Pi catalog.
 * Only models that exist in the provider's currently offered catalog (and are allowed by
 * the customer's auth kind) are ever returned.
 */
const CURATED_FAST_MODELS: Readonly<Record<string, readonly string[]>> = {
  openai: ["gpt-6-luna", "gpt-5.4-mini", "gpt-5-mini", "gpt-4.1-mini", "gpt-4o-mini"],
  "openai-codex": ["gpt-6-luna", "gpt-5.4-mini", "gpt-5-mini"],
  anthropic: ["claude-haiku-5-5", "claude-haiku-4-5", "claude-3-5-haiku-latest"],
  google: [
    "gemini-3.1-flash-lite",
    "gemini-3.8-flash",
    "gemini-3.7-flash",
    "gemini-3-flash-preview",
  ],
  "google-vertex": [
    "gemini-3.1-flash-lite",
    "gemini-3.8-flash",
    "gemini-3.7-flash",
    "gemini-3-flash-preview",
  ],
  openrouter: [
    "openai/gpt-6-luna",
    "google/gemini-3.8-flash",
    "anthropic/claude-haiku-5.5",
    "google/gemini-3.1-flash-lite",
    "openai/gpt-5.4-mini",
  ],
  groq: ["openai/gpt-oss-20b", "openai/gpt-oss-120b"],
  deepseek: ["deepseek-flash"],
  mistral: ["mistral-small-latest"],
  zai: ["glm-5.3-flash"],
  cerebras: ["gpt-oss-120b"],
  "amazon-bedrock": [
    "us.anthropic.claude-haiku-4-5-20251001-v1:0",
    "anthropic.claude-haiku-4-5-20251001-v1:0",
  ],
  "github-copilot": ["gpt-6-luna", "gpt-5.4-mini", "claude-haiku-5-5", "claude-haiku-4-5"],
};

/** Vendor-specific OpenRouter fast tiers so a customer stays with the same model family when possible. */
const OPENROUTER_VENDOR_FAST_MODELS: Readonly<Record<string, readonly string[]>> = {
  anthropic: ["anthropic/claude-haiku-5.5", "anthropic/claude-haiku-4.5"],
  google: [
    "google/gemini-3.1-flash-lite",
    "google/gemini-3.8-flash",
    "google/gemini-3.7-flash",
    "google/gemini-3-flash-preview",
  ],
  openai: ["openai/gpt-6-luna", "openai/gpt-5.4-mini", "openai/gpt-5-mini", "openai/gpt-4.1-mini"],
  deepseek: ["deepseek/deepseek-v4.1-flash"],
  mistralai: ["mistralai/mistral-small-3.2-24b-instruct"],
};

/** Fallback heuristic for catalog providers without an explicit curated list and OpenAI-compatible servers. */
const FAST_TIER_PATTERN =
  /(?:^|[-_/.:])(flash|mini|haiku|small|fast|nano|lite|micro|instant|turbo|luna)(?:$|[-_/.:\d])/i;

/**
 * Picks a fast-tier model id from the customer's SAME connected provider.
 * Returns null when no known fast-tier model is offered for that provider/auth or
 * enabled on the OpenAI-compatible server, so callers fall back to the bot's usual model
 * with minimal thinking. Never introduces another provider or a platform credential.
 */
export function fastModelIdForConnectedProvider(
  provider: string,
  options: {
    authKind?: ModelCredentialAuthKind;
    currentModelId?: string | null;
    enabledModelIds?: readonly string[];
  } = {},
): string | null {
  const canonical = canonicalPiProviderId(provider);
  if (canonical === OPENAI_COMPATIBLE_PROVIDER_ID) {
    const enabled = (options.enabledModelIds ?? [])
      .map((id) => usableModelId(id))
      .filter((id): id is string => id !== null);
    if (enabled.length === 0) return null;
    const match = enabled.find((id) => FAST_TIER_PATTERN.test(id));
    return match ?? null;
  }

  const authByProvider: Partial<Record<string, ModelCredentialAuthKind>> = options.authKind
    ? { [canonical]: options.authKind }
    : {};
  const offered = offeredCatalog(listAvailablePiCatalog(authByProvider)).filter(
    (entry) => entry.provider === canonical && !entry.placeholder,
  );
  if (offered.length === 0) return null;
  const availableIds = new Set(offered.map((entry) => entry.id));

  if (canonical === "openrouter" && options.currentModelId?.includes("/")) {
    const vendor = options.currentModelId.split("/")[0]?.toLowerCase() ?? "";
    const vendorCandidates = OPENROUTER_VENDOR_FAST_MODELS[vendor];
    if (vendorCandidates) {
      const hit = vendorCandidates.find((id) => availableIds.has(id));
      if (hit) return hit;
    }
  }

  const curated = CURATED_FAST_MODELS[canonical];
  if (curated) {
    const hit = curated.find((id) => availableIds.has(id));
    if (hit) return hit;
  }

  const fastOffered = offered.filter((entry) => FAST_TIER_PATTERN.test(entry.id));
  if (fastOffered.length === 0) return null;
  return (fastOffered.find((entry) => entry.recommended) ?? fastOffered[0])?.id ?? null;
}

export type CallModelResolutionSource = "call_role" | "fast_role" | "auto_fast";

export interface CallReplySelection {
  choice: ModelChoice;
  source: CallModelResolutionSource;
}

/**
 * Resolves the model for a simple live voice-call reply, strictly on the customer's own
 * connected credentials (never a platform/deployment key):
 *
 *   1. Customer's `call` role (space override or user default), if connected.
 *   2. Customer's `fast` role (space override or user default), if connected.
 *   3. Automatic fast-tier model of the customer's connected provider (bot override or main).
 *   4. Null — caller keeps the bot's usual model with minimal thinking.
 */
export async function callReplyChoice(
  deps: { prisma: PrismaClient; secretStore: Pick<SecretStore, "load"> },
  input: {
    run: { userId: string; spaceId: string; trigger: string; modelPinned?: boolean | null };
    /** The bot/run model override, if any. */
    current: ModelChoice;
    /** Connected user credential serving `current`, if any (never a deployment key). */
    currentCredential?: ModelCredential;
    /** The member's main model and its own connected credential, if any. */
    main: MemberMainModel | null;
    guest: boolean;
  },
): Promise<CallReplySelection | null> {
  const { run, current, currentCredential, main } = input;
  if ((run.trigger !== "user" && run.trigger !== "follow_up") || run.modelPinned || input.guest) {
    return null;
  }

  // 1. Explicit `call` role chosen by the customer (Space override or account default).
  const callRole = await appliedModelRole(deps.prisma, run, "call");
  if (callRole.primary) {
    const credential = await findConnectedModelCredential(
      deps.prisma,
      deps.secretStore,
      run,
      callRole.primary.provider,
      callRole.primary.modelId,
      { credentialId: callRole.primary.credentialId },
    ).catch(() => null);
    if (credential) {
      return {
        source: "call_role",
        choice: {
          modelProvider: callRole.primary.provider,
          modelId: callRole.primary.modelId,
          thinkingLevel: callRole.primary.thinkingLevel ?? "minimal",
          credentialId: credential.id,
        },
      };
    }
  }

  // 2. Customer's `fast` role, if configured and connected.
  const fastRole = await appliedModelRole(deps.prisma, run, "fast");
  if (fastRole.primary) {
    const credential = await findConnectedModelCredential(
      deps.prisma,
      deps.secretStore,
      run,
      fastRole.primary.provider,
      fastRole.primary.modelId,
      { credentialId: fastRole.primary.credentialId },
    ).catch(() => null);
    if (credential) {
      return {
        source: "fast_role",
        choice: {
          modelProvider: fastRole.primary.provider,
          modelId: fastRole.primary.modelId,
          thinkingLevel: "minimal",
          credentialId: credential.id,
        },
      };
    }
  }

  // 3. Automatic fast-tier model of the customer's SAME connected provider.
  // Never run this without a real customer-owned UserModelCredential (no platform keys).
  const active =
    current.modelProvider && usableModelId(current.modelId) && currentCredential
      ? {
          provider: current.modelProvider,
          modelId: usableModelId(current.modelId),
          credential: currentCredential,
        }
      : main?.credential
        ? {
            provider: main.provider,
            modelId: main.modelId,
            credential: main.credential,
          }
        : null;
  if (!active) return null;

  const secretRead = await loadStoredModelSecret(
    deps.prisma,
    deps.secretStore,
    run.userId,
    active.credential.secretId,
  ).catch(() => ({ status: "unreadable" as const, ciphertext: "" }));
  const plaintext = secretRead.status === "loaded" ? secretRead.plaintext : undefined;

  let authKind: ModelCredentialAuthKind | undefined;
  let enabledModelIds: string[] | undefined;
  if (plaintext) {
    try {
      authKind = modelCredentialAuthKindFromPlaintext(plaintext);
      if (canonicalPiProviderId(active.provider) === OPENAI_COMPATIBLE_PROVIDER_ID) {
        enabledModelIds = enabledOpenAiCompatibleModelIds(
          parseModelSecret(plaintext),
          active.credential.defaultModel,
        );
      }
    } catch {
      return null;
    }
  } else if (canonicalPiProviderId(active.provider) === OPENAI_COMPATIBLE_PROVIDER_ID) {
    return null;
  }

  const fastModelId = fastModelIdForConnectedProvider(active.provider, {
    authKind,
    currentModelId: active.modelId,
    enabledModelIds,
  });
  if (!fastModelId) return null;

  if (plaintext && validateModelAuthAvailability(active.provider, fastModelId, plaintext)) {
    return null;
  }

  return {
    source: "auto_fast",
    choice: {
      modelProvider: active.provider,
      modelId: fastModelId,
      thinkingLevel: "minimal",
      credentialId: active.credential.id,
    },
  };
}
