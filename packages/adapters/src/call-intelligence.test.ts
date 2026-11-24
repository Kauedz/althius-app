import type { AgentRunModel, AgentRuntime } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import {
  ARTIFACT_MEDIA_PREFIX,
  parseCallSummaryJson,
  processCallIntelligence,
} from "./call-intelligence.js";

const NOW = new Date("2026-11-23T14:00:00.000Z");

/** Builds a tiny valid 16kHz mono PCM WAV fixture (0.1s) so audio-bytes assertions use real WAV headers. */
function makeShortWavFixture(): Uint8Array {
  const sampleRate = 16_000;
  const numSamples = 1600;
  const dataSize = numSamples * 2;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);
  return new Uint8Array(buf);
}

const CLIENT_MODEL: AgentRunModel = {
  provider: "openai",
  id: "gpt-4o-mini",
  apiKey: "client-key-test",
};

function runtimeReturning(text: string): AgentRuntime {
  return {
    describe: () => ({
      id: "test-runtime",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: { streaming: true, tools: false, compaction: true, scripted: false },
    }),
    async *run() {
      yield { type: "done", text };
    },
    abort: async () => undefined,
  };
}

function failingRuntime(message = "Provider timeout"): AgentRuntime {
  return {
    describe: () => ({
      id: "test-runtime",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: { streaming: true, tools: false, compaction: true, scripted: false },
    }),
    run() {
      return {
        [Symbol.asyncIterator]() {
          return {
            async next() {
              throw new Error(message);
            },
          };
        },
      };
    },
    abort: async () => undefined,
  };
}

interface StateHarness {
  interaction: {
    id: string;
    spaceId: string;
    accountId: string;
    contactId: string | null;
    kind: string;
    channel: string | null;
    occurredAt: Date;
    note: string | null;
    mediaUrl: string | null;
    mediaType: string | null;
    createdByUserId: string | null;
    account: {
      id: string;
      name: string;
      archivedAt: Date | null;
      assignedUserId: string | null;
      createdByUserId: string | null;
    };
    contact: {
      id: string;
      name: string;
      email: string | null;
      phone: string | null;
      linkedinUrl: string | null;
    } | null;
  };
  analysis: Record<string, unknown> | null;
  createdSequences: Array<Record<string, unknown>>;
}

function makePrismaHarness(overrides: Partial<StateHarness["interaction"]> = {}) {
  const state: StateHarness = {
    interaction: {
      id: "int-call-1",
      spaceId: "sp-1",
      accountId: "acc-1",
      contactId: "c-1",
      kind: "call",
      channel: "phone",
      occurredAt: NOW,
      note: null,
      mediaUrl: `${ARTIFACT_MEDIA_PREFIX}art-wav-1`,
      mediaType: "audio/wav",
      createdByUserId: "u-1",
      account: {
        id: "acc-1",
        name: "Acme Cargas",
        archivedAt: null,
        assignedUserId: "u-1",
        createdByUserId: "u-1",
      },
      contact: {
        id: "c-1",
        name: "Rita Souza",
        email: "rita@acme.test",
        phone: "(11) 91234-5678",
        linkedinUrl: null,
      },
      ...overrides,
    },
    analysis: null,
    createdSequences: [],
  };

  const prisma = {
    targetInteraction: {
      findFirst: vi.fn(async () => ({
        ...state.interaction,
        callAnalysis: state.analysis,
      })),
      updateMany: vi.fn(async ({ data }: { data: { note?: string | null } }) => {
        if (state.interaction.note === null && data.note !== undefined) {
          state.interaction.note = data.note;
        }
        return { count: 1 };
      }),
    },
    interactionCallAnalysis: {
      findFirst: vi.fn(async () => state.analysis),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.analysis = {
          id: "ca-1",
          attempts: 0,
          noteStatus: "pending",
          acceptedNoteId: null,
          followUpSequenceId: null,
          actionItems: [],
          createdAt: NOW,
          updatedAt: NOW,
          ...data,
        };
        return state.analysis;
      }),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const next: Record<string, unknown> = {
          ...(state.analysis ?? {}),
          ...data,
          updatedAt: NOW,
        };
        if (
          data.attempts &&
          typeof data.attempts === "object" &&
          "increment" in (data.attempts as Record<string, unknown>)
        ) {
          next.attempts =
            Number((state.analysis?.attempts as number | undefined) ?? 0) +
            Number((data.attempts as { increment: number }).increment);
        }
        state.analysis = next;
        return state.analysis;
      }),
    },
    targetAccount: {
      findFirst: vi.fn(async () => state.interaction.account),
    },
    targetContact: {
      findMany: vi.fn(async () => (state.interaction.contact ? [state.interaction.contact] : [])),
    },
    targetSequence: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const seq = {
          id: `seq-${state.createdSequences.length + 1}`,
          ...data,
          steps: [],
          account: { name: state.interaction.account.name, domain: null, archivedAt: null },
          createdByBot: null,
          createdByUser: null,
          createdAt: NOW,
        };
        state.createdSequences.push(seq);
        return seq;
      }),
    },
    spaceMember: {
      findMany: vi.fn(async () => [{ userId: "u-1", role: "owner" }]),
    },
    bot: {
      findFirst: vi.fn(async () => null),
    },
  };

  return { state, prisma: prisma as never };
}

describe("call intelligence worker", () => {
  it("transcribes locally with Whisper, summarizes with the client model, and queues follow-up as a proposed approval draft (never sent)", async () => {
    const { state, prisma } = makePrismaHarness();
    const wav = makeShortWavFixture();
    const transcribeLocal = vi.fn(async () => ({
      text: "Conversamos com a Rita da Acme Cargas. Ela pediu uma proposta de 15 licenças até quinta-feira e topou reunião na terça às 10h.",
    }));
    const onAccountChange = vi.fn(async () => undefined);
    const runtime = runtimeReturning(
      JSON.stringify({
        summary:
          "Rita Souza da Acme Cargas solicitou proposta para 15 licenças até quinta-feira e confirmou reunião para terça às 10h.",
        actionItems: [
          "Enviar proposta comercial de 15 licenças até quinta-feira",
          "Confirmar pauta da reunião de terça-feira às 10h",
        ],
        suggestedNote:
          "Ligação com Rita Souza: interesse em 15 licenças; enviar proposta até quinta e reunião combinada para terça às 10h.",
        suggestedNextStep: "Enviar proposta de 15 licenças até quinta-feira",
        meetingAgreed: true,
        followUpDraft: {
          channel: "whatsapp",
          subject: null,
          body: "Oi Rita, obrigado pela conversa! Até quinta-feira te envio a proposta para as 15 licenças.",
        },
      }),
    );

    const outcome = await processCallIntelligence(
      {
        prisma,
        runtime,
        artifacts: { get: vi.fn(async () => wav) },
        transcribeLocal,
        resolveModel: async () => CLIENT_MODEL,
        onAccountChange,
      },
      "int-call-1",
      { now: NOW },
    );

    expect(outcome.status).toBe("completed");
    expect(transcribeLocal).toHaveBeenCalledTimes(1);
    expect(transcribeLocal).toHaveBeenCalledWith(
      expect.objectContaining({ mimeType: "audio/wav", language: "pt" }),
    );
    expect(state.analysis?.transcriptStatus).toBe("completed");
    expect(state.analysis?.summaryStatus).toBe("completed");
    expect(state.analysis?.meetingAgreed).toBe(true);
    expect(state.analysis?.actionItems).toHaveLength(2);
    expect(state.interaction.note).toContain("Rita da Acme Cargas");
    // Follow-up goes to Approvals as a `proposed` sequence — never auto-sent.
    expect(state.createdSequences).toHaveLength(1);
    expect(state.createdSequences[0]?.status).toBe("proposed");
    expect(state.analysis?.followUpSequenceId).toBe("seq-1");
    expect(onAccountChange).toHaveBeenCalledWith("sp-1");

    // Idempotency: running the job a second time does not re-transcribe, re-summarize, or duplicate the proposal.
    const second = await processCallIntelligence(
      {
        prisma,
        runtime,
        artifacts: { get: vi.fn(async () => wav) },
        transcribeLocal,
        resolveModel: async () => CLIENT_MODEL,
        onAccountChange,
      },
      "int-call-1",
      { now: NOW },
    );
    expect(second).toEqual({ status: "already_completed" });
    expect(transcribeLocal).toHaveBeenCalledTimes(1);
    expect(state.createdSequences).toHaveLength(1);
  });

  it("keeps the local transcript when no client model is connected, and summarizes later without re-running Whisper", async () => {
    const { state, prisma } = makePrismaHarness();
    const wav = makeShortWavFixture();
    const transcribeLocal = vi.fn(async () => ({
      text: "Oi, podemos falar novamente na semana que vem sobre o piloto.",
    }));

    const first = await processCallIntelligence(
      {
        prisma,
        runtime: runtimeReturning("{}"),
        artifacts: { get: vi.fn(async () => wav) },
        transcribeLocal,
        resolveModel: async () => null,
      },
      "int-call-1",
      { now: NOW },
    );

    expect(first.status).toBe("no_model");
    expect(state.analysis?.transcriptStatus).toBe("completed");
    expect(state.analysis?.transcript).toContain("semana que vem");
    expect(state.analysis?.summaryStatus).toBe("no_model");

    // Once the client connects a model and reprocesses, Whisper is NOT called again.
    const second = await processCallIntelligence(
      {
        prisma,
        runtime: runtimeReturning(
          JSON.stringify({
            summary: "Contato pediu para retomar conversa sobre o piloto na próxima semana.",
            actionItems: ["Retomar contato na próxima semana sobre o piloto"],
            suggestedNote: "Retomar conversa sobre piloto na próxima semana.",
            suggestedNextStep: "Falar na próxima semana sobre o piloto",
            meetingAgreed: false,
            followUpDraft: null,
          }),
        ),
        artifacts: { get: vi.fn(async () => wav) },
        transcribeLocal,
        resolveModel: async () => CLIENT_MODEL,
      },
      "int-call-1",
      { now: NOW },
    );

    expect(second.status).toBe("completed");
    expect(transcribeLocal).toHaveBeenCalledTimes(1);
    expect(state.analysis?.summaryStatus).toBe("completed");
    expect(state.createdSequences).toHaveLength(0);
  });

  it("preserves the interaction and local transcript if the client model fails", async () => {
    const { state, prisma } = makePrismaHarness();
    const wav = makeShortWavFixture();
    const outcome = await processCallIntelligence(
      {
        prisma,
        runtime: failingRuntime("Upstream 503"),
        artifacts: { get: vi.fn(async () => wav) },
        transcribeLocal: async () => ({ text: "Transcrição local preservada." }),
        resolveModel: async () => CLIENT_MODEL,
      },
      "int-call-1",
      { now: NOW },
    );

    expect(outcome.status).toBe("summary_failed");
    expect(state.analysis?.transcriptStatus).toBe("completed");
    expect(state.analysis?.transcript).toBe("Transcrição local preservada.");
    expect(state.analysis?.summaryStatus).toBe("failed");
  });

  it("records transcript failure cleanly without deleting the interaction when local Whisper fails", async () => {
    const { state, prisma } = makePrismaHarness();
    const outcome = await processCallIntelligence(
      {
        prisma,
        runtime: runtimeReturning("{}"),
        artifacts: { get: vi.fn(async () => makeShortWavFixture()) },
        transcribeLocal: async () => {
          throw new Error("Voice server unavailable");
        },
        resolveModel: async () => CLIENT_MODEL,
      },
      "int-call-1",
      { now: NOW },
    );

    expect(outcome.status).toBe("transcript_failed");
    expect(state.analysis?.transcriptStatus).toBe("failed");
    expect(state.analysis?.summaryStatus).toBe("skipped");
  });

  it("handles a call interaction without audio gracefully (no error 500)", async () => {
    const { prisma } = makePrismaHarness({ mediaUrl: null, mediaType: null });
    const transcribeLocal = vi.fn();
    const outcome = await processCallIntelligence(
      {
        prisma,
        runtime: runtimeReturning("{}"),
        transcribeLocal,
        resolveModel: async () => CLIENT_MODEL,
      },
      "int-call-1",
      { now: NOW },
    );

    expect(outcome).toEqual({ status: "no_audio" });
    expect(transcribeLocal).not.toHaveBeenCalled();
  });

  it("parses fenced JSON safely and rejects malformed output", () => {
    const parsed = parseCallSummaryJson(
      '```json\n{"summary":"Resumo curto.","actionItems":["Ligar quinta"],"suggestedNote":"Nota.","suggestedNextStep":null,"meetingAgreed":null,"followUpDraft":null}\n```',
    );
    expect(parsed?.summary).toBe("Resumo curto.");
    expect(parsed?.actionItems).toEqual(["Ligar quinta"]);
    expect(parseCallSummaryJson("not json at all")).toBeNull();
  });
});
