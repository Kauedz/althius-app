import { randomUUID } from "node:crypto";
import type {
  AdapterContext,
  AgentRunModel,
  AgentRuntime,
  ArtifactStore,
  NotificationProvider,
  SecretStore,
} from "@althius/adapter-kit";
import type {
  AutomationRun,
  AutomationRunEvent,
  AutomationWorkflow,
  WorkflowEdgeBranch,
  WorkflowNode,
  WorkflowTriggerKind,
} from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import {
  createAccountNote,
  createAutomationRun,
  createSignal,
  findActiveWorkflowsByTriggerKind,
  findDefaultVoiceCredential,
  getAutomationWorkflow,
  matrixLoginFor,
  recordUsage,
  runAsTenant,
  updateAutomationRunStatus,
} from "@althius/db";
import { getLogger } from "@althius/logging";
import { BUILT_IN_VOICE_PROVIDER_ID } from "./builtin-voice.js";
import { resolveClientConnectedModel } from "./funnel-triggers.js";
import type { MatrixClient } from "./matrix/client.js";
import { whatsappIdentifier } from "./matrix/sender.js";
import { OPENAI_COMPATIBLE_VOICE_PROVIDER_ID } from "./openai-compatible-voice.js";
import { createAlthiusNodeProviders } from "./openbot-workflow-adapter/althius-node-providers.js";
import {
  createOpenBotWorkflowEngine,
  type OpenBotWorkflowProviders,
} from "./openbot-workflow-adapter/engine-runner.js";
import {
  createPostgresEngineStateStore,
  type EngineStateStore,
} from "./openbot-workflow-adapter/engine-state.js";
import { ALTHIUS_STEP_AGENT } from "./openbot-workflow-adapter/graph-conversion.js";
import type { SequenceSender } from "./sequence-dispatch.js";
import { createVoiceProvider, MAX_TRANSCRIBE_BYTES } from "./voice-factory.js";
import type { WorkflowRunHandlers, WorkflowStepOutput } from "./workflow-runner.js";

const DEFAULT_AGENT_TIMEOUT_MS = 90_000;
const DEFAULT_VOICE_TIMEOUT_MS = 60_000;

export interface AutomationRuntimeDeps {
  prisma: PrismaClient;
  runtime: AgentRuntime;
  secretStore?: Pick<SecretStore, "load"> | undefined;
  artifacts?: Pick<ArtifactStore, "get" | "put"> | undefined;
  matrix?: MatrixClient | undefined;
  outboundSender?: SequenceSender | undefined;
  notifications?: NotificationProvider | undefined;
  /** Optional self-hosted voice server (`VOICE_SERVER_URL`) for built-in STT/TTS. */
  voiceServerUrl?: string | undefined;
  mcpAllowPrivateEndpoint?: boolean | undefined;
  /** Optional test or composition override for resolving a space's connected LLM. */
  resolveModel?:
    | ((scope: { spaceId: string; userId: string }) => Promise<AgentRunModel | null>)
    | undefined;
  /** Optional test or composition override for voice synthesis/transcription. */
  voiceOverride?: {
    transcribe?: (input: {
      spaceId: string;
      audio: Uint8Array;
      mimeType: string;
      signal?: AbortSignal;
    }) => Promise<{ text: string }>;
    synthesize?: (input: {
      spaceId: string;
      text: string;
      voiceId?: string;
      signal?: AbortSignal;
    }) => Promise<{ bytes: Uint8Array; mimeType: string; durationMs?: number | null }>;
  };
  onAccountChange?: ((spaceId: string) => Promise<void>) | undefined;
  workerId?: string | undefined;
  now?: (() => Date) | undefined;
  /** W2e: per-space state of the workflow engine cloned from OpenBot (defaults to the Postgres snapshot store). */
  engineState?: EngineStateStore | undefined;
  /** W2e: extra providers for Althius-only nodes (cadence checks, cadence steps). */
  workflowProviders?: OpenBotWorkflowProviders | undefined;
}

/** Finds a primary actor userId in a space (preferring explicit hint, then owner, then earliest member). */
async function resolveSpaceUserId(
  prisma: PrismaClient,
  spaceId: string,
  preferredUserIds: ReadonlyArray<string | null | undefined> = [],
): Promise<string | null> {
  for (const id of preferredUserIds) {
    if (typeof id === "string" && id.trim()) return id.trim();
  }
  if (typeof prisma.spaceMember?.findMany !== "function") return null;
  const members = await prisma.spaceMember
    .findMany({
      where: { spaceId },
      orderBy: [{ createdAt: "asc" }],
      select: { userId: true, role: true },
      take: 10,
    })
    .catch(() => []);
  const owner = members.find((m) => m.role === "owner");
  return owner?.userId ?? members[0]?.userId ?? null;
}

async function resolveModelForAutomation(
  deps: AutomationRuntimeDeps,
  spaceId: string,
  preferredUserIds: ReadonlyArray<string | null | undefined>,
  overrides: { provider?: string; modelId?: string; thinkingLevel?: string } = {},
): Promise<{ userId: string; model: AgentRunModel }> {
  const userId = (await resolveSpaceUserId(deps.prisma, spaceId, preferredUserIds)) ?? "system";
  const scope = { spaceId, userId };
  const base = await runAsTenant(scope, () =>
    deps.resolveModel
      ? deps.resolveModel(scope)
      : resolveClientConnectedModel(
          {
            prisma: deps.prisma,
            secretStore: deps.secretStore,
            mcpAllowPrivateEndpoint: deps.mcpAllowPrivateEndpoint,
          },
          scope,
          { preferredRoles: ["main", "fast"] },
        ),
  );
  if (!base) {
    // Local preview with the scripted runtime: no provider is called, so a placeholder model is enough.
    if (deps.runtime.describe?.().id === "scripted") {
      return {
        userId,
        model: {
          provider: "scripted",
          modelId: "scripted",
          ...overrides,
        } as unknown as AgentRunModel,
      };
    }
    throw new Error(
      "Nenhum modelo de IA conectado neste workspace. Conecte um provedor em Configurações → Modelos.",
    );
  }
  return {
    userId,
    model: {
      ...base,
      ...(overrides.provider ? { provider: overrides.provider } : {}),
      ...(overrides.modelId ? { modelId: overrides.modelId } : {}),
      ...(overrides.thinkingLevel
        ? { thinkingLevel: overrides.thinkingLevel as AgentRunModel["thinkingLevel"] }
        : {}),
    },
  };
}

async function runSingleLlmTurn(
  deps: AutomationRuntimeDeps,
  input: {
    spaceId: string;
    userId: string;
    botId: string;
    runId: string;
    nodeId: string;
    prompt: string;
    instructions: string;
    model: AgentRunModel;
    signal?: AbortSignal;
    onDelta?: (delta: string) => void;
  },
): Promise<{ text: string; costMicros: number }> {
  const opId = `automation:${input.runId}:${input.nodeId}:${randomUUID()}`;
  const turnSignal = input.signal
    ? AbortSignal.any([input.signal, AbortSignal.timeout(DEFAULT_AGENT_TIMEOUT_MS)])
    : AbortSignal.timeout(DEFAULT_AGENT_TIMEOUT_MS);

  let text = "";
  let totalCostMicros = 0;

  const recordModelUsage = async (event: Parameters<typeof recordUsage>[1]) => {
    if (typeof event.costUsd === "number" && event.costUsd > 0) {
      totalCostMicros += Math.round(event.costUsd * 1_000_000);
    }
    if (!input.botId || input.botId === "automation") return;
    await recordUsage(deps.prisma, event, {
      userId: input.userId,
      spaceId: input.spaceId,
      botId: input.botId,
      operationId: opId,
      operationKind: "answer",
    }).catch(() => undefined);
  };

  for await (const event of deps.runtime.run(
    {
      botId: input.botId,
      threadId: opId,
      runId: opId,
      usageOperationKind: "answer",
      onUsage: recordModelUsage,
      prompt: input.prompt,
      instructions: input.instructions,
      history: [],
      tools: [],
      model: input.model,
    },
    {
      operationId: opId,
      traceId: opId,
      spaceId: input.spaceId,
      userId: input.userId,
      signal: turnSignal,
    },
  )) {
    if (event.type === "usage" && !event.accounted) {
      await recordModelUsage(event);
    } else if (event.type === "text" && event.text) {
      text += event.text;
      input.onDelta?.(event.text);
    } else if (event.type === "done" && event.text) {
      text = event.text;
    }
  }

  // Local preview only (AGENT_RUNTIME=scripted): the scripted runtime answers in canned English. Show a pt-BR
  // placeholder so previews read like the product. Production runtimes are untouched.
  if (
    deps.runtime.describe?.().id === "scripted" &&
    /^on it\. i will work this in the background/i.test(text.trim())
  ) {
    const task = input.prompt
      .split("\n--- input ---")[0]!
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 160);
    text = `[Prévia local, IA simulada] Resposta simulada em pt-BR para a tarefa: ${task}`;
  }
  return { text: text.trim(), costMicros: totalCostMicros };
}

function parseJsonVerdict(raw: string): { passed: boolean; reason: string } {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1] ?? raw;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start !== -1 && end > start) {
    try {
      const obj = JSON.parse(candidate.slice(start, end + 1)) as {
        passed?: unknown;
        reason?: unknown;
      };
      if (typeof obj.passed === "boolean") {
        return {
          passed: obj.passed,
          reason: typeof obj.reason === "string" ? obj.reason.trim() : "",
        };
      }
    } catch {
      // Fall through to structured error below.
    }
  }
  throw new Error("O avaliador LLM não retornou um veredito JSON válido para a condição.");
}

async function resolveVoiceProviderAndKey(
  deps: AutomationRuntimeDeps,
  spaceId: string,
  userId: string,
): Promise<{
  providerId: string;
  provider: ReturnType<typeof createVoiceProvider>;
  apiKey: string;
  defaultVoiceId: string;
  speechModel?: string;
}> {
  const cred =
    typeof deps.prisma.userVoicePreference?.findFirst === "function"
      ? await runAsTenant({ spaceId, userId }, () =>
          findDefaultVoiceCredential(deps.prisma, { spaceId, userId }),
        ).catch(() => null)
      : null;

  if (cred) {
    let apiKey = "";
    if (cred.secretId && deps.secretStore) {
      const loaded = await deps.secretStore.load(cred.secretId, {
        recordId: cred.id,
        signal: new AbortController().signal,
      });
      apiKey = loaded ?? "";
    }
    const provider = createVoiceProvider(cred.provider, {
      allowPrivateEndpoint:
        cred.provider === OPENAI_COMPATIBLE_VOICE_PROVIDER_ID &&
        deps.mcpAllowPrivateEndpoint === true,
      builtInUrl: deps.voiceServerUrl,
    });
    return {
      providerId: cred.provider,
      provider,
      apiKey,
      defaultVoiceId: cred.voiceId || "",
      ...(cred.speechModel ? { speechModel: cred.speechModel } : {}),
    };
  }

  if (deps.voiceServerUrl) {
    const provider = createVoiceProvider(BUILT_IN_VOICE_PROVIDER_ID, {
      builtInUrl: deps.voiceServerUrl,
    });
    return {
      providerId: BUILT_IN_VOICE_PROVIDER_ID,
      provider,
      apiKey: "",
      defaultVoiceId: "default",
    };
  }

  throw new Error(
    "Nenhum provedor de voz configurado neste workspace. Configure um em Configurações → Voz.",
  );
}

async function loadAudioBytesForVoiceStep(
  deps: AutomationRuntimeDeps,
  spaceId: string,
  userId: string,
  audio: { url?: string; mimeType?: string; base64?: string } | undefined,
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  if (!audio) {
    throw new Error("A etapa de transcrição (STT) precisa de um áudio recebido do passo anterior.");
  }
  if (audio.base64) {
    const bytes = new Uint8Array(Buffer.from(audio.base64, "base64"));
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_TRANSCRIBE_BYTES) {
      throw new Error("Áudio vazio ou acima do limite permitido.");
    }
    return { bytes, mimeType: audio.mimeType || "audio/ogg" };
  }
  if (audio.url?.startsWith("mxc://")) {
    if (!deps.matrix) throw new Error("Integração Matrix não configurada para baixar áudio.");
    const downloaded = await deps.matrix.downloadMedia(audio.url, MAX_TRANSCRIBE_BYTES);
    return { bytes: downloaded.bytes, mimeType: audio.mimeType || downloaded.contentType };
  }
  if (audio.url?.startsWith("artifact:")) {
    if (!deps.artifacts) throw new Error("Armazenamento de artefatos não configurado.");
    const artifactId = audio.url.slice("artifact:".length);
    const bytes = await deps.artifacts.get(artifactId, {
      operationId: "automation:voice:audio",
      traceId: "automation:voice:audio",
      spaceId,
      userId,
      signal: signal ?? new AbortController().signal,
    });
    return { bytes, mimeType: audio.mimeType || "audio/ogg" };
  }
  throw new Error("Fonte de áudio não suportada para transcrição.");
}

function extractUpstreamAudio(
  upstream: Record<string, unknown>,
): { url?: string; mimeType?: string; durationMs?: number | null; base64?: string } | undefined {
  const input = upstream.input;
  if (input && typeof input === "object" && !Array.isArray(input)) {
    const audio = (input as { audio?: unknown }).audio;
    if (audio && typeof audio === "object" && !Array.isArray(audio)) {
      return audio as {
        url?: string;
        mimeType?: string;
        durationMs?: number | null;
        base64?: string;
      };
    }
  }
  for (const val of Object.values(upstream)) {
    if (val && typeof val === "object" && !Array.isArray(val)) {
      const audio = (val as { audio?: unknown }).audio;
      if (audio && typeof audio === "object" && !Array.isArray(audio)) {
        return audio as {
          url?: string;
          mimeType?: string;
          durationMs?: number | null;
          base64?: string;
        };
      }
    }
  }
  return undefined;
}

function extractTriggerField(upstream: Record<string, unknown>, key: string): string | null {
  const visit = (value: unknown): string | null => {
    if (!value) return null;
    if (typeof value === "string") {
      try {
        return visit(JSON.parse(value));
      } catch {
        return null;
      }
    }
    if (typeof value !== "object" || Array.isArray(value)) return null;
    const record = value as Record<string, unknown>;
    const direct = record[key];
    if (typeof direct === "string" && direct.trim()) return direct.trim();
    for (const child of Object.values(record)) {
      const found = visit(child);
      if (found) return found;
    }
    return null;
  };
  return visit(upstream);
}

async function resolveOutputContact(
  prisma: PrismaClient,
  spaceId: string,
  upstream: Record<string, unknown>,
) {
  const accountId = extractTriggerField(upstream, "accountId");
  const contactId = extractTriggerField(upstream, "contactId");
  if (!accountId && !contactId) return null;
  return contactId
    ? prisma.targetContact.findFirst({
        where: { id: contactId, spaceId },
        select: { id: true, accountId: true, name: true, phone: true, email: true },
      })
    : prisma.targetContact.findFirst({
        where: { accountId: accountId!, spaceId },
        orderBy: { createdAt: "asc" },
        select: { id: true, accountId: true, name: true, phone: true, email: true },
      });
}

/**
 * Builds production, provider-neutral `WorkflowRunHandlers` shared by `apps/api` and `apps/worker`:
 * - Bot Agent & direct LLM nodes stream real tokens via the workspace's connected model
 * - Natural-language conditions use an LLM with an explicit JSON rubric
 * - Voice STT & TTS nodes execute against the workspace's configured `VoiceProvider` (or built-in voice server)
 * - WhatsApp outputs send real text OR native `m.audio` voice notes via Matrix
 * - Account actions mutate accounts/notes/signals in Postgres with tenant scoping
 * - Approvals persist an approval token and notify workspace members so runs pause and resume cleanly
 */
export function createAutomationHandlers(deps: AutomationRuntimeDeps): OpenBotWorkflowProviders {
  const clock = deps.now ?? (() => new Date());

  const runVoiceStep: NonNullable<WorkflowRunHandlers["runVoiceStep"]> = async (input) => {
    const userId = (await resolveSpaceUserId(deps.prisma, input.spaceId)) ?? "system";
    const voiceSignal = input.signal
      ? AbortSignal.any([input.signal, AbortSignal.timeout(DEFAULT_VOICE_TIMEOUT_MS)])
      : AbortSignal.timeout(DEFAULT_VOICE_TIMEOUT_MS);

    if (input.operation === "stt") {
      const { bytes, mimeType } = await loadAudioBytesForVoiceStep(
        deps,
        input.spaceId,
        userId,
        input.audio,
        voiceSignal,
      );
      if (deps.voiceOverride?.transcribe) {
        const res = await deps.voiceOverride.transcribe({
          spaceId: input.spaceId,
          audio: bytes,
          mimeType,
          signal: voiceSignal,
        });
        return { text: res.text.trim() };
      }
      const resolved = await resolveVoiceProviderAndKey(deps, input.spaceId, userId);
      if (!resolved.provider.transcribe) {
        throw new Error(
          `O provedor de voz "${resolved.providerId}" não suporta transcrição (STT).`,
        );
      }
      const ctx: AdapterContext = {
        operationId: `automation:stt:${randomUUID()}`,
        traceId: `automation:stt:${randomUUID()}`,
        spaceId: input.spaceId,
        userId,
        signal: voiceSignal,
      };
      const transcribed = await resolved.provider.transcribe(
        { audio: bytes, mimeType, language: "pt", apiKey: resolved.apiKey, signal: voiceSignal },
        ctx,
      );
      return { text: transcribed.text.trim() };
    }

    // Local preview only (AGENT_RUNTIME=scripted): no voice provider is configured, so TTS returns the text and a
    // note instead of failing. Nothing is generated or sent.
    if (
      deps.runtime.describe?.().id === "scripted" &&
      !deps.voiceOverride?.synthesize &&
      !deps.voiceServerUrl
    ) {
      const text = (input.text ?? "").trim();
      if (!text) throw new Error("A etapa de síntese de voz (TTS) precisa de texto para falar.");
      return {
        text: `[Prévia local, voz simulada] Áudio em pt-BR gerado para: ${text.slice(0, 160)}`,
      };
    }

    // TTS synthesis
    const text = (input.text ?? "").trim();
    if (!text) throw new Error("A etapa de síntese de voz (TTS) precisa de texto para falar.");
    if (deps.voiceOverride?.synthesize) {
      const clip = await deps.voiceOverride.synthesize({
        spaceId: input.spaceId,
        text,
        voiceId: input.voiceId,
        signal: voiceSignal,
      });
      return {
        text,
        audio: {
          base64: Buffer.from(clip.bytes).toString("base64"),
          mimeType: clip.mimeType,
          durationMs: clip.durationMs ?? null,
        },
      };
    }

    const resolved = await resolveVoiceProviderAndKey(deps, input.spaceId, userId);
    const voiceId = input.voiceId?.trim() || resolved.defaultVoiceId;
    if (!voiceId) {
      throw new Error("Selecione uma voz padrão em Configurações → Voz para gerar áudios (TTS).");
    }
    const ctx: AdapterContext = {
      operationId: `automation:tts:${randomUUID()}`,
      traceId: `automation:tts:${randomUUID()}`,
      spaceId: input.spaceId,
      userId,
      signal: voiceSignal,
    };
    const clip = await resolved.provider.synthesize(
      {
        text,
        voiceId,
        apiKey: resolved.apiKey,
        ...(resolved.speechModel ? { model: resolved.speechModel } : {}),
        signal: voiceSignal,
      },
      ctx,
    );
    return {
      text,
      audio: {
        base64: Buffer.from(clip.bytes).toString("base64"),
        mimeType: clip.mimeType || "audio/ogg",
        durationMs: null,
      },
    };
  };

  return {
    runAgentStep: async (input) => {
      const botSelect = {
        id: true,
        name: true,
        userId: true,
        instructions: true,
        modelProvider: true,
        modelId: true,
        thinkingLevel: true,
      } as const;
      let bot =
        typeof deps.prisma.bot?.findFirst === "function"
          ? await deps.prisma.bot.findFirst({
              where: { id: input.botId, spaceId: input.spaceId, archivedAt: null },
              select: botSelect,
            })
          : null;
      if (
        !bot &&
        (!input.botId || input.botId === ALTHIUS_STEP_AGENT) &&
        typeof deps.prisma.bot?.findFirst === "function"
      ) {
        // No bot chosen on the node (and no default bot on the workflow): use the space's oldest active bot.
        bot = await deps.prisma.bot.findFirst({
          where: { spaceId: input.spaceId, archivedAt: null },
          orderBy: { createdAt: "asc" },
          select: botSelect,
        });
      }
      if (!bot) {
        throw new Error(`Bot "${input.botId}" não encontrado ou arquivado neste workspace.`);
      }

      const { userId, model } = await resolveModelForAutomation(deps, input.spaceId, [bot.userId], {
        provider: input.modelProvider ?? bot.modelProvider ?? undefined,
        modelId: input.modelId ?? bot.modelId ?? undefined,
        thinkingLevel: input.thinkingLevel ?? bot.thinkingLevel ?? undefined,
      });

      const baseInstructions = [
        `Você é ${bot.name}, atuando como um nó automatizado em um fluxo comercial do Althius.`,
        bot.instructions?.trim() || "",
        "Responda de forma objetiva, clara e pronta para ser usada pela próxima etapa do fluxo (sem meta-comentários).",
      ]
        .filter(Boolean)
        .join("\n\n");

      const result = await runSingleLlmTurn(deps, {
        spaceId: input.spaceId,
        userId,
        botId: bot.id,
        runId: input.runId,
        nodeId: input.nodeId,
        prompt: input.task.trim() || "Execute sua função com base no contexto recebido.",
        instructions: baseInstructions,
        model,
        signal: input.signal,
        onDelta: input.onDelta,
      });

      return { text: result.text, costMicros: result.costMicros };
    },

    runLlmStep: async (input) => {
      const { userId, model } = await resolveModelForAutomation(deps, input.spaceId, [], {
        provider: input.provider,
        modelId: input.model,
        thinkingLevel: input.effort,
      });

      const result = await runSingleLlmTurn(deps, {
        spaceId: input.spaceId,
        userId,
        botId: "automation",
        runId: input.runId,
        nodeId: input.nodeId,
        prompt: input.prompt.trim(),
        instructions:
          input.system?.trim() ||
          "Você é um modelo auxiliar em uma automação B2B. Responda de forma direta e estruturada.",
        model,
        signal: input.signal,
        onDelta: input.onDelta,
      });

      return { text: result.text, costMicros: result.costMicros };
    },

    evaluateConditionWithLlm: async (input) => {
      const { userId, model } = await resolveModelForAutomation(deps, input.spaceId, [], {
        provider: input.provider,
        modelId: input.model,
        thinkingLevel: input.effort,
      });

      const serializedUpstream =
        typeof input.upstream === "string"
          ? input.upstream
          : JSON.stringify(input.upstream ?? null).slice(0, 8000);

      if (deps.runtime.describe?.().id === "scripted") {
        // Local preview only: the scripted runtime returns canned English text, not the JSON verdict.
        return {
          passed: true,
          reason: "Prévia local (modelo simulado): condição considerada verdadeira.",
          costMicros: 0,
        };
      }
      const result = await runSingleLlmTurn(deps, {
        spaceId: input.spaceId,
        userId,
        botId: "automation",
        runId: `cond-${Date.now()}`,
        nodeId: "condition",
        instructions:
          'Avalie a regra booleana fornecida em relação aos dados recebidos. Responda EXCLUSIVAMENTE com um objeto JSON no formato {"passed": true|false, "reason": "explicação curta em pt-BR"}.',
        prompt: `Regra:\n${input.rule}\n\nDados recebidos:\n${serializedUpstream}`,
        model,
        signal: input.signal,
      });

      const verdict = parseJsonVerdict(result.text);
      return { passed: verdict.passed, reason: verdict.reason, costMicros: result.costMicros };
    },

    runVoiceStep,

    requestApproval: async (input) => {
      const approvalId = `appr_${randomUUID()}`;
      if (deps.notifications) {
        const userId = await resolveSpaceUserId(deps.prisma, input.spaceId);
        if (userId) {
          await deps.notifications
            .send(
              {
                kind: "help",
                title: "Aprovação pendente em automação",
                body: input.question.slice(0, 220),
                threadId: `automation:${input.runId}`,
              },
              {
                operationId: `automation:approval:${input.runId}`,
                traceId: `automation:approval:${input.runId}`,
                spaceId: input.spaceId,
                userId,
                signal: new AbortController().signal,
              },
            )
            .catch(() => undefined);
        }
      }
      return { approvalId };
    },

    runAccountAction: async (input) => {
      if (["signal", "account", "cadence_step", "start_sequence"].includes(input.action)) {
        // Althius-only nodes (Sinal, Conta ou contato, Passo da cadência) and "Iniciar cadência" resolve the
        // company themselves (config, upstream JSON from the Conta node, or none = all signals of the space).
        const althius = createAlthiusNodeProviders({
          prisma: deps.prisma,
          now: clock,
          ...(deps.onAccountChange ? { onAccountChange: deps.onAccountChange } : {}),
        });
        return althius.runAccountAction(input);
      }
      const accountId =
        (typeof input.config.accountId === "string" && input.config.accountId.trim()) ||
        extractTriggerField(input.upstream, "accountId");
      if (!accountId) {
        throw new Error(
          `Ação de conta "${input.action}" precisa de um accountId no gatilho ou na configuração.`,
        );
      }
      const userId = (await resolveSpaceUserId(deps.prisma, input.spaceId)) ?? "system";

      if (input.action === "add_note") {
        const body =
          (typeof input.config.note === "string" && input.config.note.trim()) ||
          (typeof input.config.text === "string" && input.config.text.trim()) ||
          "";
        if (!body) throw new Error("A ação add_note precisa de um texto para a nota.");
        const res = await createAccountNote(
          deps.prisma,
          input.spaceId,
          { accountId, body },
          { userId, name: "Automação" },
          clock(),
        );
        if (!res.ok) throw new Error(res.error);
        await deps.onAccountChange?.(input.spaceId).catch(() => undefined);
        return { text: body, json: { noteId: res.value.id, accountId } };
      }

      if (input.action === "move_stage") {
        const stage = typeof input.config.stage === "string" ? input.config.stage.trim() : "";
        if (!stage) throw new Error("A ação move_stage precisa do estágio de destino.");
        await deps.prisma.targetAccount.updateMany({
          where: { id: accountId, spaceId: input.spaceId },
          data: { stage },
        });
        await deps.onAccountChange?.(input.spaceId).catch(() => undefined);
        return { text: `Conta movida para ${stage}`, json: { accountId, stage } };
      }

      if (input.action === "create_signal" || input.action === "add_signal") {
        const phrase =
          (typeof input.config.phrase === "string" && input.config.phrase.trim()) ||
          (typeof input.config.text === "string" && input.config.text.trim()) ||
          "";
        if (!phrase) throw new Error("A ação create_signal precisa de uma frase de sinal.");
        const res = await createSignal(
          deps.prisma,
          input.spaceId,
          {
            accountId,
            phrase,
            ...(typeof input.config.source === "string" && input.config.source.trim()
              ? { source: input.config.source.trim() }
              : {}),
          },
          { createdByUserId: userId },
          { detector: "automation" },
        );
        if (!res.ok) throw new Error(res.error);
        await deps.onAccountChange?.(input.spaceId).catch(() => undefined);
        return { text: phrase, json: { signalId: res.value.id, accountId } };
      }

      throw new Error(`Ação de conta não suportada: "${input.action}".`);
    },

    evaluateCadenceCheck: (input) =>
      createAlthiusNodeProviders({ prisma: deps.prisma, now: clock }).evaluateCadenceCheck(input),

    deliverOutput: async (input): Promise<WorkflowStepOutput> => {
      const triggerUserId = extractTriggerField(input.upstream, "userId");
      const userId =
        (await resolveSpaceUserId(deps.prisma, input.spaceId, [triggerUserId])) ?? "system";
      const roomId =
        (typeof input.config.roomId === "string" && input.config.roomId.trim()) ||
        extractTriggerField(input.upstream, "roomId");
      const targetAddress =
        (typeof input.config.to === "string" && input.config.to.trim()) ||
        extractTriggerField(input.upstream, "phone") ||
        extractTriggerField(input.upstream, "address");
      const outputContact =
        input.target === "whatsapp" || input.target === "email" || input.target === "whatsapp_audio"
          ? await resolveOutputContact(deps.prisma, input.spaceId, input.upstream)
          : null;
      const resolvedPhone = targetAddress || outputContact?.phone || null;
      const resolvedEmail =
        (typeof input.config.to === "string" && input.config.to.trim()) ||
        extractTriggerField(input.upstream, "email") ||
        outputContact?.email ||
        null;
      const recipientName =
        extractTriggerField(input.upstream, "contactName") ??
        outputContact?.name ??
        extractTriggerField(input.upstream, "sender") ??
        resolvedPhone ??
        "Contato";

      if (
        (input.target === "whatsapp" ||
          input.target === "email" ||
          input.target === "whatsapp_audio") &&
        input.approvedInRun !== true
      ) {
        // Nothing goes out without an approval in this run: the message is prepared and shown on the node.
        const label = input.target === "email" ? "e-mail" : "WhatsApp";
        return {
          text: `Mensagem de ${label} preparada. Nada foi enviado: falta uma aprovação neste fluxo antes desta saída.`,
          json: {
            target: input.target,
            sent: false,
            reason: "approval_required",
            message: input.message,
          },
        };
      }

      if (input.target === "whatsapp_audio") {
        if (!deps.matrix?.uploadMedia || !deps.matrix.sendAudio) {
          return {
            text: "Mensagem de WhatsApp preparada, não enviada: canal WhatsApp não conectado.",
            json: {
              target: input.target,
              sent: false,
              reason: "channel_not_connected",
              message: input.message,
            },
          };
        }
        let audio = extractUpstreamAudio(input.upstream);
        if (!audio?.base64) {
          const synthesized = await runVoiceStep({
            spaceId: input.spaceId,
            operation: "tts",
            text: input.message,
            ...(typeof input.config.voiceId === "string" && input.config.voiceId.trim()
              ? { voiceId: input.config.voiceId.trim() }
              : {}),
            signal: input.signal,
          });
          audio = synthesized.audio;
        }
        if (!audio?.base64) {
          throw new Error("Não foi possível gerar ou localizar o áudio para envio no WhatsApp.");
        }
        const bytes = new Uint8Array(Buffer.from(audio.base64, "base64"));
        const mimeType = audio.mimeType || "audio/ogg";

        let destinationRoomId = roomId;
        if (!destinationRoomId) {
          const phone = resolvedPhone ? whatsappIdentifier(resolvedPhone) : null;
          if (!phone) {
            return {
              text: "Mensagem de WhatsApp preparada, não enviada: contato sem telefone.",
              json: {
                target: input.target,
                sent: false,
                reason: "missing_destination",
                message: input.message,
              },
            };
          }
          const loginId = await matrixLoginFor(deps.prisma, input.spaceId, userId, "whatsapp");
          if (!loginId) {
            return {
              text: "Mensagem de WhatsApp preparada, não enviada: canal WhatsApp não conectado.",
              json: {
                target: input.target,
                sent: false,
                reason: "channel_not_connected",
                message: input.message,
              },
            };
          }
          await deps.matrix.ensureUser(userId);
          const chat = await deps.matrix.startChat(userId, "whatsapp", loginId, phone);
          await deps.matrix.joinRoom(userId, chat.roomId);
          destinationRoomId = chat.roomId;
        }

        const mxcUrl = await deps.matrix.uploadMedia(userId, bytes, mimeType, "voice.ogg");
        await deps.matrix.sendAudio(
          userId,
          destinationRoomId,
          {
            mxcUrl,
            mimeType,
            sizeBytes: bytes.byteLength,
            durationMs: audio.durationMs ?? null,
            body: "voice.ogg",
          },
          randomUUID(),
        );
        return {
          text: input.message || "Áudio enviado no WhatsApp.",
          audio: { url: mxcUrl, mimeType, durationMs: audio.durationMs ?? null },
          json: { target: "whatsapp_audio", roomId: destinationRoomId, mxcUrl },
        };
      }

      if (input.target === "whatsapp") {
        const text = input.message.trim();
        if (!text) throw new Error("Mensagem WhatsApp vazia.");
        if (roomId && deps.matrix) {
          await deps.matrix.sendText(userId, roomId, text, randomUUID());
          return { text, json: { target: "whatsapp", roomId } };
        }
        if (resolvedPhone && deps.outboundSender) {
          await deps.outboundSender.send({
            spaceId: input.spaceId,
            senderUserId: userId,
            channel: "whatsapp",
            to: { name: recipientName, email: null, phone: resolvedPhone, linkedinUrl: null },
            subject: null,
            body: text,
            accountId: extractTriggerField(input.upstream, "accountId") ?? undefined,
            contactId: extractTriggerField(input.upstream, "contactId") ?? undefined,
          });
          return { text, json: { target: "whatsapp", to: resolvedPhone } };
        }
        return {
          text: `Mensagem de WhatsApp preparada, não enviada: ${resolvedPhone ? "canal WhatsApp não conectado" : "contato sem telefone"}.`,
          json: {
            target: "whatsapp",
            sent: false,
            reason: resolvedPhone ? "channel_not_connected" : "missing_destination",
            message: text,
          },
        };
      }

      if (input.target === "email") {
        const email = resolvedEmail;
        if (!email || !deps.outboundSender) {
          return {
            text: `Mensagem de e-mail preparada, não enviada: ${email ? "canal de e-mail não conectado" : "contato sem e-mail"}.`,
            json: {
              target: "email",
              sent: false,
              reason: email ? "channel_not_connected" : "missing_destination",
              message: input.message,
            },
          };
        }
        await deps.outboundSender.send({
          spaceId: input.spaceId,
          senderUserId: userId,
          channel: "email",
          to: { name: recipientName, email, phone: null, linkedinUrl: null },
          subject: input.title || "Mensagem da automação",
          body: input.message,
          accountId: extractTriggerField(input.upstream, "accountId") ?? undefined,
          contactId: extractTriggerField(input.upstream, "contactId") ?? undefined,
        });
        return { text: input.message, json: { target: "email", to: email } };
      }

      // Default: notify / chat / note
      if (deps.notifications && userId !== "system") {
        await deps.notifications
          .send(
            {
              kind: "completion",
              title: input.title || "Automação concluída",
              body: input.message.slice(0, 240),
              threadId: `automation:${input.spaceId}`,
            },
            {
              operationId: `automation:notify:${randomUUID()}`,
              traceId: `automation:notify:${randomUUID()}`,
              spaceId: input.spaceId,
              userId,
              signal: input.signal ?? new AbortController().signal,
            },
          )
          .catch(() => undefined);
      }
      return {
        text: input.message || input.title,
        json: { target: input.target, title: input.title },
      };
    },
  };
}

function triggerNodeMatchesEvent(
  node: WorkflowNode,
  triggerKind: WorkflowTriggerKind,
  payload: Record<string, unknown>,
): boolean {
  if (node.kind !== "trigger") return false;
  if (node.config.triggerKind !== triggerKind) return false;

  if (triggerKind === "signal") {
    const expectedType =
      typeof node.config.signalTypeId === "string" ? node.config.signalTypeId.trim() : "";
    const expectedCustom =
      typeof node.config.customSignalId === "string" ? node.config.customSignalId.trim() : "";
    if (expectedCustom) {
      return payload.customSignalId === expectedCustom;
    }
    if (!expectedType || expectedType === "any") return true;
    const actualType =
      typeof payload.signalTypeId === "string"
        ? payload.signalTypeId
        : typeof payload.typeId === "string"
          ? payload.typeId
          : "";
    return !actualType || actualType === expectedType;
  }

  if (triggerKind === "funnel_event") {
    const expectedEvent =
      typeof node.config.eventType === "string" ? node.config.eventType.trim() : "";
    if (!expectedEvent) return true;
    return payload.eventType === expectedEvent;
  }

  return true;
}

/**
 * Finds and immediately dispatches all active workflows matching an event trigger (`whatsapp`, `signal`,
 * `funnel_event`, `webhook`) in a space. Runs execute concurrently so unrelated workflows never block one another.
 */
export async function dispatchTriggerWorkflows(
  deps: AutomationRuntimeDeps,
  input: {
    spaceId: string;
    triggerKind: WorkflowTriggerKind;
    payload: Record<string, unknown>;
    /** Only this workflow (webhook route of one workflow). */
    workflowId?: string;
    handlers?: WorkflowRunHandlers;
    onEvent?: (event: AutomationRunEvent) => void;
    signal?: AbortSignal;
  },
): Promise<Array<{ workflowId: string; runId: string; status: string }>> {
  const workflows = await findActiveWorkflowsByTriggerKind(
    deps.prisma,
    input.spaceId,
    input.triggerKind,
  );
  if (workflows.length === 0) return [];

  const handlers = input.handlers ?? createAutomationHandlers(deps);
  const clock = deps.now ?? (() => new Date());
  const engine = createOpenBotWorkflowEngine({
    state: deps.engineState ?? createPostgresEngineStateStore(deps.prisma),
    prisma: deps.prisma,
    providers: { ...handlers, ...(deps.workflowProviders ?? {}) },
  });

  const matches: Array<{ workflow: AutomationWorkflow; triggerNodeId: string }> = [];
  for (const workflow of workflows) {
    if (input.workflowId && workflow.id !== input.workflowId) continue;
    const node = workflow.graph.nodes.find((n) =>
      triggerNodeMatchesEvent(n, input.triggerKind, input.payload),
    );
    if (node) matches.push({ workflow, triggerNodeId: node.id });
  }
  if (matches.length === 0) return [];

  const settled = await Promise.allSettled(
    matches.map(async ({ workflow, triggerNodeId }) => {
      const run = await createAutomationRun(
        deps.prisma,
        {
          spaceId: input.spaceId,
          workflowId: workflow.id,
          triggerNodeId,
          triggerType: input.triggerKind,
          triggerPayload: input.payload,
          leaseOwner: deps.workerId ?? "api",
          leaseDurationMs: 5 * 60 * 1000,
        },
        clock(),
      );
      // W2e: event triggers (signal, WhatsApp, e-mail, funnel event, webhook) run on the engine cloned from OpenBot.
      const outcome = await engine.startRun({
        spaceId: input.spaceId,
        workflowId: workflow.id,
        workflowName: workflow.name,
        runId: run.id,
        graph: workflow.graph,
        defaultBotId: workflow.defaultBotId,
        triggerNodeId,
        triggerType: input.triggerKind,
        triggerPayload: input.payload,
        signal: input.signal,
        onEvent: input.onEvent,
      });
      return { workflowId: workflow.id, runId: run.id, status: outcome.status };
    }),
  );

  const results: Array<{ workflowId: string; runId: string; status: string }> = [];
  for (const item of settled) {
    if (item.status === "fulfilled") {
      results.push(item.value);
    } else {
      getLogger().error("automation trigger dispatch failed", item.reason, {
        "space.id": input.spaceId,
        triggerKind: input.triggerKind,
      });
    }
  }
  return results;
}

/**
 * Starts one workflow by hand, as the "Executar" button does, for a bot that was asked to run it. The run is created
 * at once and its id returned; the steps go on in the background, and a failure to start marks the run failed.
 */
export async function startManualWorkflowRun(
  deps: AutomationRuntimeDeps,
  input: {
    spaceId: string;
    workflowId: string;
    payload?: Record<string, unknown> | null;
    handlers?: WorkflowRunHandlers;
  },
): Promise<{ runId: string; workflowName: string } | null> {
  const workflow = await getAutomationWorkflow(deps.prisma, input.spaceId, input.workflowId);
  if (!workflow) return null;
  const triggerNode =
    workflow.graph.nodes.find(
      (node) => node.kind === "trigger" && (node.config.triggerKind ?? "manual") === "manual",
    ) ?? workflow.graph.nodes.find((node) => node.kind === "trigger");
  const handlers = input.handlers ?? createAutomationHandlers(deps);
  const clock = deps.now ?? (() => new Date());
  const run = await createAutomationRun(
    deps.prisma,
    {
      spaceId: input.spaceId,
      workflowId: workflow.id,
      triggerNodeId: triggerNode?.id ?? null,
      triggerType: "manual",
      triggerPayload: input.payload ?? null,
      leaseOwner: deps.workerId ?? "api",
      leaseDurationMs: 5 * 60 * 1000,
    },
    clock(),
  );
  const engine = createOpenBotWorkflowEngine({
    state: deps.engineState ?? createPostgresEngineStateStore(deps.prisma),
    prisma: deps.prisma,
    providers: { ...handlers, ...(deps.workflowProviders ?? {}) },
  });
  void engine
    .startRun({
      spaceId: input.spaceId,
      workflowId: workflow.id,
      workflowName: workflow.name,
      runId: run.id,
      graph: workflow.graph,
      defaultBotId: workflow.defaultBotId,
      triggerNodeId: triggerNode?.id ?? null,
      triggerType: "manual",
      triggerPayload: input.payload ?? null,
    })
    .catch(async (cause) => {
      getLogger().error("manual workflow run failed", cause, { "space.id": input.spaceId });
      await updateAutomationRunStatus(deps.prisma, input.spaceId, run.id, {
        status: "failed",
        error: cause instanceof Error ? cause.message : String(cause),
        finishedAt: clock(),
        clearLease: true,
      }).catch(() => undefined);
    });
  return { runId: run.id, workflowName: workflow.name };
}
