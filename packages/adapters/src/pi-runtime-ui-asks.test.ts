import type { AgentRuntimeEvent } from "@althius/adapter-kit";
import { beforeEach, describe, expect, it, vi } from "vitest";

type FakeTool = {
  name: string;
  execute: (toolCallId: string, params: Record<string, unknown>) => Promise<unknown>;
};

const fakeAgentState = vi.hoisted(() => ({
  call: { name: "propose_plan", args: {} as Record<string, unknown> },
}));

vi.mock("@earendil-works/pi-agent-core", () => ({
  Agent: class {
    state = { errorMessage: undefined, messages: [] };
    private readonly tools: FakeTool[];

    constructor(options: { initialState: { tools: FakeTool[] } }) {
      this.tools = options.initialState.tools;
    }

    subscribe(_listener: unknown) {}

    async prompt() {
      const tool = this.tools.find((candidate) => candidate.name === fakeAgentState.call.name);
      if (!tool) throw new Error(`${fakeAgentState.call.name} tool missing`);
      await tool.execute("call-ui-1", fakeAgentState.call.args);
    }

    async waitForIdle() {}

    abort() {}
  },
}));

vi.mock("@earendil-works/pi-ai/providers/all", () => ({
  builtinModels: () => ({
    getModel: (_provider: string, modelId: string) =>
      modelId === "ui-pi-model" ? { provider: "test", id: modelId } : undefined,
    streamSimple: () => {
      throw new Error("the fake agent must not call a provider");
    },
  }),
}));

vi.mock("./pi-local-provider.js", () => ({
  registerLocalProvider: (models: unknown) => models,
}));

vi.mock("./pi-openai-compatible-provider.js", () => ({
  OPENAI_COMPATIBLE_PROVIDER_ID: "openai-compatible",
  registerOpenAiCompatibleCatalog: (models: unknown) => models,
  registerOpenAiCompatibleRuntime: (models: unknown) => models,
}));

import { PiAgentRuntime } from "./pi-runtime.js";
import { UI_ASK_TOOL_DEFINITIONS } from "./ui-asks.js";

const runContext = {
  operationId: "ui-pi",
  traceId: "ui-pi",
  spaceId: "space",
  userId: "user",
  signal: new AbortController().signal,
};

const runRequest = {
  botId: "bot",
  threadId: "thread",
  runId: "run",
  prompt: "prospect fintechs",
  instructions: "",
  history: [],
  tools: UI_ASK_TOOL_DEFINITIONS,
  model: { provider: "test", id: "ui-pi-model" },
};

async function run(): Promise<AgentRuntimeEvent[]> {
  const events: AgentRuntimeEvent[] = [];
  for await (const event of new PiAgentRuntime().run(runRequest, runContext)) events.push(event);
  return events;
}

describe("Pi plan, confirm and form cards", () => {
  beforeEach(() => {
    fakeAgentState.call = { name: "propose_plan", args: {} };
  });

  it("pauses on a plan with Approve and Stop", async () => {
    fakeAgentState.call = {
      name: "propose_plan",
      args: { title: "Prospect fintechs", steps: ["Find 30", "Enrich"] },
    };
    const events = await run();
    expect(events).toContainEqual({
      type: "ask",
      text: "Prospect fintechs",
      plan: { items: ["Find 30", "Enrich"] },
      actions: [
        { id: "plan-approve", label: "Approve" },
        { id: "plan-stop", label: "Stop" },
      ],
    });
    expect(events.some((event) => event.type === "text" && event.text.includes("I finished"))).toBe(
      false,
    );
  });

  it("pauses on a form without options", async () => {
    fakeAgentState.call = {
      name: "ask_form",
      args: { title: "New contact", fields: [{ id: "name", kind: "text", label: "Name" }] },
    };
    const events = await run();
    expect(events).toContainEqual({
      type: "ask",
      text: "New contact",
      form: { fields: [{ id: "name", kind: "text", label: "Name" }] },
    });
  });

  it("refuses a form it cannot show before asking", async () => {
    fakeAgentState.call = {
      name: "ask_form",
      args: { title: "x", fields: [{ id: "s", kind: "select", label: "S" }] },
    };
    await expect(run()).rejects.toThrow("needs options");
  });
});
