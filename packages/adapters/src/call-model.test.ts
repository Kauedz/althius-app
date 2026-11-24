import type { PrismaClient } from "@althius/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { callReplyChoice, fastModelIdForConnectedProvider } from "./call-model.js";
import type { MemberMainModel } from "./model-roles.js";
import type { ModelCredential } from "./model-selection.js";

function makeCredential(
  provider: string,
  overrides: Partial<NonNullable<ModelCredential>> = {},
): NonNullable<ModelCredential> {
  return {
    id: `cred-${provider}`,
    userId: "user-1",
    provider,
    label: provider,
    secretId: `secret-${provider}`,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    defaultModel: null,
    thinkingLevel: null,
    ...overrides,
  };
}

function makeDeps(input: {
  roles?: Partial<
    Record<
      "call" | "fast" | "main",
      { provider: string; modelId: string; thinkingLevel?: string | null; credentialId?: string }
    >
  >;
  spaceOverride?: boolean;
  credentials?: NonNullable<ModelCredential>[];
  secrets?: Record<string, string>;
}) {
  const credentials = input.credentials ?? [];
  const secrets = input.secrets ?? {};
  const roleRow = (role: "call" | "fast" | "main") => {
    const choice = input.roles?.[role];
    return choice
      ? [
          {
            role,
            position: 0,
            provider: choice.provider,
            modelId: choice.modelId,
            thinkingLevel: choice.thinkingLevel ?? null,
            credentialId: choice.credentialId ?? null,
          },
        ]
      : [];
  };
  const prisma = {
    spaceSettingOverride: {
      findUnique: vi.fn(async () => (input.spaceOverride ? { setting: "models" } : null)),
    },
    userModelRoleChoice: {
      findMany: vi.fn(async ({ where }: { where: { role: "call" | "fast" | "main" } }) =>
        input.spaceOverride ? [] : roleRow(where.role),
      ),
    },
    spaceModelRoleChoice: {
      findMany: vi.fn(async ({ where }: { where: { role: "call" | "fast" | "main" } }) =>
        input.spaceOverride ? roleRow(where.role) : [],
      ),
    },
    userModelCredential: {
      findFirst: vi.fn(
        async ({ where }: { where: { id?: string; provider?: string | { in: string[] } } }) => {
          const withPrefs = (entry: NonNullable<ModelCredential> | undefined) =>
            entry ? { ...entry, userPreferences: [] } : null;
          if (where.id) {
            return withPrefs(
              credentials.find(
                (entry) =>
                  entry.id === where.id &&
                  (!where.provider ||
                    (typeof where.provider === "string"
                      ? entry.provider === where.provider
                      : where.provider.in.includes(entry.provider))),
              ),
            );
          }
          if (typeof where.provider === "string") {
            return withPrefs(credentials.find((entry) => entry.provider === where.provider));
          }
          if (where.provider && "in" in where.provider) {
            const allowed = where.provider.in;
            return withPrefs(credentials.find((entry) => allowed.includes(entry.provider)));
          }
          return null;
        },
      ),
      findMany: vi.fn(async ({ where }: { where?: { provider?: string | { in: string[] } } }) => {
        if (!where?.provider) return credentials;
        if (typeof where.provider === "string") {
          return credentials.filter((entry) => entry.provider === where.provider);
        }
        const allowed = where.provider.in;
        return credentials.filter((entry) => allowed.includes(entry.provider));
      }),
    },
    userModelPreference: {
      findMany: vi.fn(async () => []),
      findFirst: vi.fn(async () => null),
    },
    secret: {
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) => {
        const ciphertext = secrets[where.id];
        return ciphertext ? { id: where.id, ciphertext } : null;
      }),
    },
  } as unknown as PrismaClient;

  return {
    prisma,
    secretStore: { load: vi.fn(async (ciphertext: string) => ciphertext) },
  };
}

const baseRun = { userId: "user-1", spaceId: "space-1", trigger: "user", modelPinned: false };
const noBotOverride = { modelProvider: null, modelId: null, thinkingLevel: null };

describe("fastModelIdForConnectedProvider", () => {
  it("picks a fast-tier catalog model for OpenAI, Anthropic, Google, and OpenRouter", () => {
    expect(fastModelIdForConnectedProvider("openai", { authKind: "api_key" })).toBe("gpt-6-luna");
    expect(fastModelIdForConnectedProvider("openai-codex", { authKind: "oauth" })).toBe(
      "gpt-6-luna",
    );
    expect(fastModelIdForConnectedProvider("anthropic", { authKind: "api_key" })).toBe(
      "claude-haiku-5-5",
    );
    expect(fastModelIdForConnectedProvider("google", { authKind: "api_key" })).toBe(
      "gemini-3.1-flash-lite",
    );
    // OpenRouter keeps the customer's vendor family when a fast tier exists.
    expect(
      fastModelIdForConnectedProvider("openrouter", {
        authKind: "api_key",
        currentModelId: "anthropic/claude-sonnet-5",
      }),
    ).toBe("anthropic/claude-haiku-5.5");
    expect(
      fastModelIdForConnectedProvider("openrouter", {
        authKind: "api_key",
        currentModelId: "google/gemini-3.8-pro",
      }),
    ).toBe("google/gemini-3.1-flash-lite");
    expect(
      fastModelIdForConnectedProvider("openrouter", {
        authKind: "api_key",
        currentModelId: "openai/gpt-6",
      }),
    ).toBe("openai/gpt-6-luna");
  });

  it("picks only an enabled fast model on an OpenAI-compatible server, never inventing one", () => {
    expect(
      fastModelIdForConnectedProvider("openai-compatible", {
        authKind: "openai_compatible",
        currentModelId: "qwen3-32b",
        enabledModelIds: ["qwen3-32b", "qwen3-4b-fast"],
      }),
    ).toBe("qwen3-4b-fast");
    expect(
      fastModelIdForConnectedProvider("openai-compatible", {
        authKind: "openai_compatible",
        currentModelId: "llama-70b",
        enabledModelIds: ["llama-70b", "deepseek-r1"],
      }),
    ).toBeNull();
  });

  it("returns null for providers without a known fast-tier model", () => {
    expect(fastModelIdForConnectedProvider("xai", { authKind: "api_key" })).toBeNull();
  });
});

describe("callReplyChoice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("follows strict priority: call role -> fast role -> auto fast -> bot fallback", async () => {
    const openaiCred = makeCredential("openai");
    const anthropicCred = makeCredential("anthropic");
    const groqCred = makeCredential("groq");
    const main: MemberMainModel = {
      provider: "anthropic",
      modelId: "claude-sonnet-5",
      credential: anthropicCred,
    };

    // 1. Customer's `call` role wins first, preserving pinned credentialId.
    const withCall = makeDeps({
      roles: {
        call: { provider: "groq", modelId: "openai/gpt-oss-20b", credentialId: groqCred.id },
        fast: { provider: "openai", modelId: "gpt-6-luna", credentialId: openaiCred.id },
      },
      credentials: [openaiCred, anthropicCred, groqCred],
    });
    await expect(
      callReplyChoice(withCall, { run: baseRun, current: noBotOverride, main, guest: false }),
    ).resolves.toEqual({
      source: "call_role",
      choice: {
        modelProvider: "groq",
        modelId: "openai/gpt-oss-20b",
        thinkingLevel: "minimal",
        credentialId: groqCred.id,
      },
    });

    // 2. When `call` is unset (or disconnected), customer's `fast` role wins next.
    const withFast = makeDeps({
      roles: {
        fast: { provider: "openai", modelId: "gpt-6-luna", credentialId: openaiCred.id },
      },
      credentials: [openaiCred, anthropicCred],
    });
    await expect(
      callReplyChoice(withFast, { run: baseRun, current: noBotOverride, main, guest: false }),
    ).resolves.toEqual({
      source: "fast_role",
      choice: {
        modelProvider: "openai",
        modelId: "gpt-6-luna",
        thinkingLevel: "minimal",
        credentialId: openaiCred.id,
      },
    });

    // 3. When both `call` and `fast` are unset, automatically picks a fast model on the customer's connected provider.
    const autoOnly = makeDeps({
      credentials: [anthropicCred],
      secrets: { [anthropicCred.secretId]: "sk-ant-customer-key" },
    });
    await expect(
      callReplyChoice(autoOnly, { run: baseRun, current: noBotOverride, main, guest: false }),
    ).resolves.toEqual({
      source: "auto_fast",
      choice: {
        modelProvider: "anthropic",
        modelId: "claude-haiku-5-5",
        thinkingLevel: "minimal",
        credentialId: anthropicCred.id,
      },
    });
  });

  it("supports space-level override for the call role", async () => {
    const compatCred = makeCredential("openai-compatible", {
      id: "cred-custom-url",
      secretId: "secret-custom-url",
      defaultModel: "llama-3.2-3b-fast",
    });
    const deps = makeDeps({
      spaceOverride: true,
      roles: {
        call: {
          provider: "openai-compatible",
          modelId: "llama-3.2-3b-fast",
          credentialId: compatCred.id,
        },
      },
      credentials: [compatCred],
      secrets: {
        [compatCred.secretId]: JSON.stringify({
          kind: "openai_compatible",
          baseUrl: "https://llm.customer.example/v1",
          apiKey: "customer-token",
          enabledModelIds: ["llama-3.2-3b-fast"],
        }),
      },
    });

    const result = await callReplyChoice(deps, {
      run: baseRun,
      current: noBotOverride,
      main: null,
      guest: false,
    });
    expect(result).toEqual({
      source: "call_role",
      choice: {
        modelProvider: "openai-compatible",
        modelId: "llama-3.2-3b-fast",
        thinkingLevel: "minimal",
        credentialId: "cred-custom-url",
      },
    });
  });

  it("auto-selects fast models for connected OpenAI-compatible servers with custom base URLs", async () => {
    const compatCred = makeCredential("openai-compatible", {
      id: "cred-compat",
      secretId: "secret-compat",
      defaultModel: "qwen3-32b",
    });
    const deps = makeDeps({
      credentials: [compatCred],
      secrets: {
        [compatCred.secretId]: JSON.stringify({
          kind: "openai_compatible",
          baseUrl: "https://vllm.customer.example/v1",
          enabledModelIds: ["qwen3-32b", "qwen3-4b-mini"],
        }),
      },
    });
    const main: MemberMainModel = {
      provider: "openai-compatible",
      modelId: "qwen3-32b",
      credential: compatCred,
    };

    const result = await callReplyChoice(deps, {
      run: baseRun,
      current: noBotOverride,
      main,
      guest: false,
    });
    expect(result).toEqual({
      source: "auto_fast",
      choice: {
        modelProvider: "openai-compatible",
        modelId: "qwen3-4b-mini",
        thinkingLevel: "minimal",
        credentialId: "cred-compat",
      },
    });
  });

  it("returns null when the connected provider has no known fast model (falls back to bot model)", async () => {
    const xaiCred = makeCredential("xai");
    const deps = makeDeps({
      credentials: [xaiCred],
      secrets: { [xaiCred.secretId]: "xai-customer-key" },
    });
    const main: MemberMainModel = {
      provider: "xai",
      modelId: "grok-4.6",
      credential: xaiCred,
    };

    await expect(
      callReplyChoice(deps, { run: baseRun, current: noBotOverride, main, guest: false }),
    ).resolves.toBeNull();
  });

  it("never uses a platform or deployment credential when the customer has no connected credential", async () => {
    const deps = makeDeps({
      roles: {
        // Even if a role row references a provider, without a customer credential it is ignored.
        call: { provider: "openrouter", modelId: "openai/gpt-6-luna" },
      },
      credentials: [],
    });
    // `main.credential` is null when a space only has a deployment/platform model.
    const deploymentOnlyMain: MemberMainModel = {
      provider: "openrouter",
      modelId: "openai/gpt-6",
      credential: null,
    };

    await expect(
      callReplyChoice(deps, {
        run: baseRun,
        current: noBotOverride,
        currentCredential: null,
        main: deploymentOnlyMain,
        guest: false,
      }),
    ).resolves.toBeNull();
  });

  it("does not run for guests, pinned runs, or non-conversational triggers", async () => {
    const openaiCred = makeCredential("openai");
    const deps = makeDeps({
      credentials: [openaiCred],
      secrets: { [openaiCred.secretId]: "sk-openai-customer" },
    });
    const main: MemberMainModel = {
      provider: "openai",
      modelId: "gpt-6",
      credential: openaiCred,
    };

    await expect(
      callReplyChoice(deps, { run: baseRun, current: noBotOverride, main, guest: true }),
    ).resolves.toBeNull();
    await expect(
      callReplyChoice(deps, {
        run: { ...baseRun, modelPinned: true },
        current: noBotOverride,
        main,
        guest: false,
      }),
    ).resolves.toBeNull();
    await expect(
      callReplyChoice(deps, {
        run: { ...baseRun, trigger: "call_end" },
        current: noBotOverride,
        main,
        guest: false,
      }),
    ).resolves.toBeNull();
  });
});
