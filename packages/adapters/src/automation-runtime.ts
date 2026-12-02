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
  claimAutomationRunForResume,
  claimDueAutomationWorkflows,
  createAccountNote,
  createAutomationRun,
  createSignal,
  findActiveWorkflowsByTriggerKind,
  findDefaultVoiceCredential,
  getAutomationRun,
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
import type { SequenceSender } from "./sequence-dispatch.js";
import { createVoiceProvider, MAX_TRANSCRIBE_BYTES } from "./voice-factory.js";
import type { WorkflowRunHandlers, WorkflowStepOutput } from "./workflow-runner.js";
import { executeWorkflowRun } from "./workflow-runner.js";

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
  const trigger = upstream.trigger;
  if (trigger && typeof trigger === "object" && !Array.isArray(trigger)) {
    const val = (trigger as Record<string, unknown>)[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return null;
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
export function createAutomationHandlers(deps: AutomationRuntimeDeps): WorkflowRunHandlers {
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
      const bot =
        typeof deps.prisma.bot?.findFirst === "function"
          ? await deps.prisma.bot.findFirst({
              where: { id: input.botId, spaceId: input.spaceId, archivedAt: null },
              select: {
                id: true,
                name: true,
                userId: true,
                instructions: true,
                modelProvider: true,
                modelId: true,
                thinkingLevel: true,
              },
            })
          : null;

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

      if (input.action === "create_signal") {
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
      const recipientName =
        extractTriggerField(input.upstream, "contactName") ??
        extractTriggerField(input.upstream, "sender") ??
        targetAddress ??
        "Contato";

      if (input.target === "whatsapp_audio") {
        if (!deps.matrix?.uploadMedia || !deps.matrix.sendAudio) {
          throw new Error("Canal WhatsApp (Matrix) não está configurado para envio de áudio.");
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
          const phone = targetAddress ? whatsappIdentifier(targetAddress) : null;
          if (!phone) {
            throw new Error(
              "Saída whatsapp_audio precisa de uma conversa ativa (roomId) ou telefone.",
            );
          }
          const loginId = await matrixLoginFor(deps.prisma, input.spaceId, userId, "whatsapp");
          if (!loginId) {
            throw new Error("Nenhuma conta WhatsApp conectada para enviar áudio.");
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
        if (targetAddress && deps.outboundSender) {
          await deps.outboundSender.send({
            spaceId: input.spaceId,
            senderUserId: userId,
            channel: "whatsapp",
            to: { name: recipientName, email: null, phone: targetAddress, linkedinUrl: null },
            subject: null,
            body: text,
            accountId: extractTriggerField(input.upstream, "accountId") ?? undefined,
            contactId: extractTriggerField(input.upstream, "contactId") ?? undefined,
          });
          return { text, json: { target: "whatsapp", to: targetAddress } };
        }
        throw new Error(
          "Saída WhatsApp precisa de uma conversa ativa (roomId) ou número de destino.",
        );
      }

      if (input.target === "email") {
        const email =
          (typeof input.config.to === "string" && input.config.to.trim()) ||
          extractTriggerField(input.upstream, "email");
        if (!email || !deps.outboundSender) {
          throw new Error("Saída e-mail precisa de destinatário e conta de envio conectada.");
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

  const matches: Array<{ workflow: AutomationWorkflow; triggerNodeId: string }> = [];
  for (const workflow of workflows) {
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
      const outcome = await executeWorkflowRun({
        prisma: deps.prisma,
        spaceId: input.spaceId,
        workflowId: workflow.id,
        runId: run.id,
        graph: workflow.graph,
        defaultBotId: workflow.defaultBotId,
        triggerNodeId,
        triggerType: input.triggerKind,
        triggerPayload: input.payload,
        handlers,
        signal: input.signal,
        onEvent: input.onEvent,
        now: clock,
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
 * Worker reconciliation pass for scheduled visual automations (`triggerKind: "schedule"`).
 * Claims due workflows atomically via Postgres compare-and-swap on `nextRunAt` and executes them concurrently.
 */
export async function reconcileScheduledAutomationWorkflows(
  deps: AutomationRuntimeDeps,
  options: { workerId?: string; limit?: number; now?: Date; signal?: AbortSignal } = {},
): Promise<{ claimed: number; completed: number; failed: number }> {
  const now = options.now ?? (deps.now ? deps.now() : new Date());
  const workerId = options.workerId ?? deps.workerId ?? "worker";
  const claimed = await claimDueAutomationWorkflows(deps.prisma, {
    workerId,
    now,
    limit: options.limit ?? 10,
  });
  if (claimed.length === 0) return { claimed: 0, completed: 0, failed: 0 };

  const handlers = createAutomationHandlers(deps);
  let completed = 0;
  let failed = 0;

  await Promise.allSettled(
    claimed.map(async ({ workflow, run }) => {
      const outcome = await executeWorkflowRun({
        prisma: deps.prisma,
        spaceId: workflow.spaceId,
        workflowId: workflow.id,
        runId: run.id,
        graph: workflow.graph,
        defaultBotId: workflow.defaultBotId,
        triggerNodeId: run.triggerNodeId,
        triggerType: "schedule",
        triggerPayload: { firedAt: now.toISOString() },
        handlers,
        signal: options.signal,
        now: deps.now,
      });
      if (outcome.status === "failed") failed += 1;
      else completed += 1;
    }),
  );

  return { claimed: claimed.length, completed, failed };
}

/**
 * Atomically claims a paused `waiting_approval` automation run and resumes execution from the approval
 * node along the chosen `approved` or `rejected` branch, reusing all previously completed step outputs.
 */
export async function resumeAutomationApprovalRun(
  deps: AutomationRuntimeDeps,
  input: {
    spaceId: string;
    runId: string;
    decision: "approved" | "rejected";
    handlers?: WorkflowRunHandlers;
    onEvent?: (event: AutomationRunEvent) => void;
    signal?: AbortSignal;
  },
): Promise<AutomationRun> {
  const clock = deps.now ?? (() => new Date());
  const existing = await getAutomationRun(deps.prisma, input.spaceId, input.runId);
  if (!existing) {
    throw new Error("Execução da automação não encontrada.");
  }
  if (existing.status !== "waiting_approval") {
    throw new Error("Esta execução não está aguardando aprovação.");
  }
  const workflow = await getAutomationWorkflow(deps.prisma, input.spaceId, existing.workflowId);
  if (!workflow) {
    throw new Error("Automação não encontrada.");
  }

  const waitingStep = existing.steps?.find((step) => step.status === "waiting_approval");
  const approvalNodeId =
    waitingStep?.nodeId ?? workflow.graph.nodes.find((n) => n.kind === "approval")?.id;
  if (!approvalNodeId) {
    throw new Error("Nó de aprovação não encontrado na automação.");
  }

  const claimed = await claimAutomationRunForResume(deps.prisma, input.spaceId, input.runId, {
    leaseOwner: deps.workerId ?? "api",
    now: clock(),
  });
  if (!claimed) {
    throw new Error("Esta aprovação já está sendo processada ou foi decidida.");
  }

  const seedOutputs = new Map<string, unknown>();
  const seedBranches = new Map<string, WorkflowEdgeBranch | null>();
  for (const step of existing.steps ?? []) {
    if (step.status === "completed") {
      seedOutputs.set(step.nodeId, step.output ?? null);
      if (step.branchTaken) seedBranches.set(step.nodeId, step.branchTaken);
    }
  }

  const handlers = input.handlers ?? createAutomationHandlers(deps);
  try {
    await executeWorkflowRun({
      prisma: deps.prisma,
      spaceId: input.spaceId,
      workflowId: workflow.id,
      runId: existing.id,
      graph: workflow.graph,
      defaultBotId: workflow.defaultBotId,
      triggerNodeId: existing.triggerNodeId,
      triggerType: existing.triggerType,
      fromNodeId: approvalNodeId,
      seedOutputs,
      seedBranches,
      approvalResolution: { nodeId: approvalNodeId, decision: input.decision },
      handlers,
      signal: input.signal,
      onEvent: input.onEvent,
      now: clock,
    });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    await updateAutomationRunStatus(deps.prisma, input.spaceId, existing.id, {
      status: "failed",
      error: message,
      finishedAt: clock(),
      clearLease: true,
    }).catch(() => undefined);
    throw cause;
  }

  const updated = await getAutomationRun(deps.prisma, input.spaceId, existing.id);
  return updated ?? existing;
}
