import type { AgentRunRequest } from "@althius/adapter-kit";
import type { Api, Context, Message, Model } from "@earendil-works/pi-ai";
import { describe, expect, it } from "vitest";
import { createRuntimeContextPolicy } from "./runtime-context.js";

/**
 * Recall battery: a conversation where turn 2 states a fact the final question depends on. For each
 * strategy, size and window it checks what the model would still be able to see or reach. It needs no
 * model: whether the information is in the context is a property of how the context is built.
 */
const NEEDLE = "The client's ICP is logistics companies in Brazil with more than 200 employees.";
const NEEDLE_INDEX = 2;
const OUTPUT_RESERVE = 4096;
/** A generous upper bound for one filler turn, in tokens. */
const TURN_TOKENS = 400;
/** The share of the input budget a conversation that "fits" may take, leaving room for tool work. */
const FITS_SHARE = 0.4;

const WINDOWS = [32_000, 128_000, 272_000];
const SIZES = [20, 60, 200, 600];

function text(message: Message): string {
  return typeof message.content === "string"
    ? message.content
    : message.content
        .map((block) => ("text" in block ? (block as { text: string }).text : ""))
        .join("");
}

function conversation(turns: number, strategy: AgentRunRequest["contextStrategy"], window: number) {
  const history = Array.from({ length: turns }, (_, index) => ({
    id: `message-${index}`,
    createdAt: "2026-01-01T00:00:00Z",
    role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
    content:
      index === NEEDLE_INDEX
        ? NEEDLE
        : `Turn ${index}: ${"ordinary discussion about outreach and tools. ".repeat(25)}`,
  }));
  const request: AgentRunRequest = {
    botId: "bot",
    threadId: "thread",
    runId: "run",
    instructions: "Stable instructions",
    prompt: "Which companies is the ICP about?",
    history,
    tools: ["read_history", "search_history"].map((name) => ({
      name,
      description: name,
      inputSchema: { type: "object" },
    })),
    executeTool: async () => ({}),
    model: { provider: "synthetic-provider", id: "synthetic-model" },
    ...(strategy ? { contextStrategy: strategy } : {}),
  };
  const messages = history.map((item) =>
    item.role === "user"
      ? ({
          role: "user",
          content: item.content,
          timestamp: 0,
          althiusHistory: true,
          althiusMessageId: item.id,
        } as Message)
      : ({
          role: "assistant",
          content: [{ type: "text", text: item.content }],
          api: "openai-responses",
          provider: "synthetic-provider",
          model: "synthetic-model",
          usage: {
            input: 0,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            totalTokens: 0,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
          },
          stopReason: "stop",
          timestamp: 0,
          althiusHistory: true,
          althiusMessageId: item.id,
        } as unknown as Message),
  );
  messages.push({ role: "user", content: request.prompt, timestamp: 100 });
  const context: Context = { systemPrompt: request.instructions, tools: [], messages };
  const model = {
    id: "synthetic-model",
    provider: "synthetic-provider",
    baseUrl: "https://synthetic.invalid",
    contextWindow: window,
    maxTokens: OUTPUT_RESERVE,
  } as Model<Api>;
  const prepared = createRuntimeContextPolicy(request).prepareContext(context, model).messages;
  return { prepared, history: turns };
}

function wholeHistoryFits(turns: number, window: number): boolean {
  return turns * TURN_TOKENS <= FITS_SHARE * (window - OUTPUT_RESERVE);
}

describe.each(["retrieval", "current"] as const)(
  "context recall with the %s strategy",
  (strategy) => {
    describe.each(WINDOWS)("in a %i token window", (window) => {
      it.each(SIZES)("keeps the original of every turn when %i turns fit", (turns) => {
        if (!wholeHistoryFits(turns, window)) return;
        const { prepared } = conversation(turns, strategy, window);
        const all = prepared.map(text).join("\n");
        for (let index = 0; index < turns; index += 1) {
          const marker = index === NEEDLE_INDEX ? NEEDLE : `Turn ${index}:`;
          expect(all, `turn ${index} of ${turns}`).toContain(marker);
        }
      });

      it.each(SIZES)("keeps the fact reachable with %i turns", (turns) => {
        const { prepared } = conversation(turns, strategy, window);
        const all = prepared.map(text).join("\n");
        const verbatim = all.includes(NEEDLE);
        const pointsToHistory = all.includes("search_history") && all.includes("read_history");
        expect(verbatim || pointsToHistory).toBe(true);
      });
    });
  },
);
