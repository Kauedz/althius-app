import type { AgentRuntimeEvent } from "@althius/adapter-kit";
import { createStreamingRedactor } from "@althius/core";
import { createLogger, createTestSink, installLogger } from "@althius/logging";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RunContext } from "./run-context.js";
import {
  completeRun,
  computeRunTurnMetrics,
  consumeRunEvents,
  ensureReplyMetrics,
  failRun,
  recordRunToolDuration,
  STREAM_TEXT_FLUSH_INTERVAL_MS,
} from "./run-turn.js";

const sink = createTestSink();

beforeEach(() => {
  sink.events.length = 0;
  installLogger(createLogger({ service: "test", sinks: [sink] }));
});

afterEach(() => {
  vi.useRealTimers();
});

function makeContext(overrides: { fence?: number; now?: number } = {}) {
  const now = overrides.now ?? Date.now();
  const appended: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const finalizeRun = vi.fn(async () => ({ continuationRunId: null }));
  const ctx = {
    deps: {
      prisma: {
        run: {
          findUnique: vi.fn(async () => ({
            status: "running",
            leaseOwner: "worker-1",
            leaseFence: overrides.fence ?? 1,
            checkpoint: null,
          })),
          updateMany: vi.fn(async () => ({ count: 1 })),
        },
        thread: {
          findUniqueOrThrow: vi.fn(async () => ({
            nextMessageSeq: 2,
            historyCompactedUpToSeq: null,
          })),
        },
      },
      events: {
        append: vi.fn(async (event: { type: string; payload: Record<string, unknown> }) => {
          appended.push({ type: event.type, payload: event.payload });
        }),
        finalizeRun,
      },
      jobs: { enqueue: vi.fn(async () => undefined) },
    },
    run: {
      id: "run-1",
      spaceId: "space-1",
      threadId: "thread-1",
      botId: "bot-1",
      userId: "user-1",
      taskId: "task-1",
      trigger: "user",
      routineId: null,
      sourceMessageId: "msg-1",
      createdAt: new Date(now - 200),
      startedAt: new Date(now - 50),
    },
    runId: "run-1",
    workerId: "worker-1",
    fence: overrides.fence ?? 1,
    attempt: { id: "attempt-1" },
    bot: { id: "bot-1", name: "Bot", notifyOnFinish: false },
    thread: { id: "thread-1", groupId: null },
    task: { id: "task-1", prompt: "Responda rapido" },
    abortController: new AbortController(),
    secrets: [],
    source: {
      voiceCall: false,
      callEndRun: false,
      peerMessage: undefined,
    },
    computer: {
      stored: { id: "comp-1" },
      lazy: { throwIfFailed: vi.fn() },
      checkpoint: { flush: vi.fn(async () => true) },
      heldForTakeover: false,
    },
    tools: {
      approvedReplays: { assertDrained: vi.fn() },
    },
    scripted: false,
    script: undefined,
    allowSilentEmptyRun: false,
    emptyResponseText: undefined,
    settleRunningHelpers: vi.fn(async () => undefined),
    stopHeartbeatAfterCompletion: vi.fn(),
    state: {
      lease: { valid: true, completed: false, lastCheckAt: now, retainComputer: false },
      computerUse: { reason: "none", tool: undefined, screenRelease: undefined },
      runningHelpers: new Map(),
      approval: { pausePending: false, request: undefined, proposalInFlight: false },
      toolCallStreak: { key: undefined, count: 0 },
      handedOff: false,
      terminalCheckpointComplete: false,
      reply: {
        assembled: "",
        currentTextSegment: "",
        messageSegments: [],
        publishedTerminalSubagent: false,
        publishedMidTurnUserMessage: false,
        discardedMidTurnNarration: false,
        lastDiscardedMidTurnNarration: "",
        explicitNoResponse: false,
        assistantTurnText: "",
        midTurnUserTexts: [],
        midTurnProgressCount: 0,
        turnStartedAtMs: now - 50,
        progressBudgetStart: 0,
        steeringReplyPending: false,
        steeringResets: 0,
        lastSteeringResetAt: Number.NEGATIVE_INFINITY,
        workingNotes: [],
        narrationSoFar: "",
        textSinceLastStep: "",
        narrationStatusShowing: false,
        pendingToolNames: [],
        pendingProgress: "",
        lastProgressAt: 0,
        hasStreamedText: false,
        firstWordLogged: false,
        assistantTurnBreakPending: false,
        redactor: createStreamingRedactor([]),
        metrics: {
          queueWaitMs: 150,
          executionStartedAtMs: now - 50,
          preparationMs: 50,
          turnStreamStartedAtMs: now,
          firstTokenAtMs: undefined,
          firstTokenMs: undefined,
          firstModelOutputAtMs: undefined,
          firstModelOutputMs: undefined,
          toolsDurationMs: 0,
          toolCallsCount: 0,
          retriesCount: Math.max(0, (overrides.fence ?? 1) - 1),
          completionStartedAtMs: undefined,
          completionMs: undefined,
        },
      },
    },
  } as unknown as RunContext;
  return { ctx, appended, finalizeRun };
}

describe("streaming text flush interval and split latency metrics", () => {
  it("reduces non-voice text flush interval from 250 ms to 100 ms while preserving streaming deltas", async () => {
    expect(STREAM_TEXT_FLUSH_INTERVAL_MS).toBe(100);

    vi.useFakeTimers();
    const baseTime = 1_700_000_000_000;
    vi.setSystemTime(baseTime);
    const { ctx, appended } = makeContext({ now: baseTime });

    async function* events(): AsyncIterable<AgentRuntimeEvent> {
      // Chunk 1 arrives at t + 40 ms -> flushed immediately (first chunk)
      vi.advanceTimersByTime(40);
      yield { type: "text", text: "Ola " };
      // Chunk 2 arrives 50 ms later (t + 90 ms) -> buffered (< 100 ms)
      vi.advanceTimersByTime(50);
      yield { type: "text", text: "mundo" };
      // Chunk 3 arrives 60 ms later (t + 150 ms, 110 ms since last flush) -> flushed at >= 100 ms (before old 250 ms threshold!)
      vi.advanceTimersByTime(60);
      yield { type: "text", text: "!" };
      yield { type: "done" };
    }

    await consumeRunEvents(ctx, events());

    const progressFlushes = appended.filter(
      (event) => event.type === "thread.progress" && event.payload.streaming === true,
    );
    expect(progressFlushes).toHaveLength(2);
    expect(progressFlushes[0]?.payload).toEqual({ text: "Ola ", streaming: true });
    expect(progressFlushes[1]?.payload).toEqual({ delta: "mundo!", streaming: true });
    expect(ensureReplyMetrics(ctx.state.reply).firstTokenMs).toBe(40);
  });

  it("measures queue, preparation, first token, tools, retries, and completion separately on success", async () => {
    vi.useFakeTimers();
    const baseTime = 1_700_000_000_000;
    vi.setSystemTime(baseTime);
    const { ctx } = makeContext({ fence: 2, now: baseTime });

    async function* events(): AsyncIterable<AgentRuntimeEvent> {
      vi.advanceTimersByTime(35);
      yield { type: "tool", name: "accounts_import", args: {}, executionId: "exec-1" };
      recordRunToolDuration(ctx.state.reply, 420);
      vi.advanceTimersByTime(25);
      yield { type: "text", text: "Importacao concluida." };
      yield { type: "done" };
    }

    await consumeRunEvents(ctx, events());
    vi.advanceTimersByTime(15);
    await completeRun(ctx);

    const metricsLog = sink.events.find((entry) => entry.message === "run.turn_metrics");
    expect(metricsLog).toBeDefined();
    expect(metricsLog).toMatchObject({
      "run.outcome": "completed",
      "run.queue_ms": 150,
      "run.preparation_ms": 50,
      "run.first_model_output_ms": 35,
      "run.ttft_ms": 60,
      "run.tools_ms": 420,
      "run.tool_calls": 1,
      "run.retries": 1,
    });
    expect(typeof metricsLog?.["run.completion_ms"]).toBe("number");
    expect(typeof metricsLog?.["run.total_ms"]).toBe("number");
  });

  it("keeps failures observable and logs split metrics on failure without increasing retries", async () => {
    vi.useFakeTimers();
    const baseTime = 1_700_000_000_000;
    vi.setSystemTime(baseTime);
    const { ctx } = makeContext({ fence: 1, now: baseTime });

    recordRunToolDuration(ctx.state.reply, 180);
    await failRun(ctx, new Error("Provider timeout"), {
      ownCredential: false,
      active: { "model.provider": "openai", "model.id": "gpt-5" },
    });

    const metricsLog = sink.events.find((entry) => entry.message === "run.turn_metrics");
    const failureLog = sink.events.find((entry) => entry.message === "run.failed");
    expect(metricsLog).toMatchObject({
      "run.outcome": "failed",
      "run.queue_ms": 150,
      "run.preparation_ms": 50,
      "run.tools_ms": 180,
      "run.retries": 0,
    });
    expect(failureLog).toBeDefined();
    expect(computeRunTurnMetrics(ctx, "failed", baseTime + 10)["run.retries"]).toBe(0);
  });
});
