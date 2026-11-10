import { randomUUID } from "node:crypto";
import type { AgentRunRequest, AgentRuntimeEvent } from "@althius/adapter-kit";
import { PiAgentRuntime } from "@althius/adapters";
import { afterEach, describe, expect, it } from "vitest";
import type { ModelEmulatorRequest } from "./model-emulator.js";
import { startModelEmulator } from "./model-emulator.js";

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

async function collect(stream: AsyncIterable<AgentRuntimeEvent>) {
  const events: AgentRuntimeEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

function request(
  model: AgentRunRequest["model"],
  overrides: Partial<AgentRunRequest>,
): AgentRunRequest {
  return {
    botId: "fixture-bot",
    threadId: "fixture-thread",
    runId: randomUUID(),
    prompt: "Plan the launch.",
    instructions: "Be brief.",
    history: [],
    tools: [],
    model,
    ...overrides,
  };
}

function textOf(message: ModelEmulatorRequest["messages"][number] | undefined): string {
  const content = message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content))
    return content.map((part) => (part as { text?: string }).text ?? "").join("");
  return "";
}

describe("a new message while the bot is writing", () => {
  it("cuts the reply short, keeps what was written, and answers the new message in the same run", async () => {
    let pending = false;
    let claimed = false;
    const server = await startModelEmulator({
      steps: [
        {
          expect() {},
          // The reply stays open after its first words, as a long answer does.
          response: {
            type: "hold",
            text: "Starting on plan A",
            onOpen: () => {
              setTimeout(() => {
                pending = true;
              }, 50);
            },
          },
        },
        {
          expect(second) {
            const roles = second.messages.map((message) => message.role);
            const assistant = second.messages.findLast((message) => message.role === "assistant");
            expect(textOf(assistant)).toBe("Starting on plan A");
            expect(roles.at(-1)).toBe("user");
            expect(textOf(second.messages.at(-1))).toContain("Do plan B instead");
            expect(textOf(second.messages.at(-1))).toContain("newest instruction");
          },
          response: { type: "text", text: "Switching to plan B" },
        },
      ],
    });
    cleanups.push(() => server.close());

    const events = await collect(
      new PiAgentRuntime().run(
        request(server.model, {
          hasPendingSteering: async () => pending && !claimed,
          claimSteering: async () => {
            if (!pending || claimed) return [];
            claimed = true;
            return [{ id: "s1", messageId: "m1", text: "Do plan B instead", origin: "user" }];
          },
        }),
      ),
    );

    server.assertComplete();
    expect(events.some((event) => event.type === "error")).toBe(false);
    const written = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("");
    expect(written).toContain("Starting on plan A");
    expect(written).toContain("Switching to plan B");
    expect(events.at(-1)).toMatchObject({ type: "done" });
  });

  it("does not cut anything when nobody wrote", async () => {
    const server = await startModelEmulator({
      steps: [{ expect() {}, response: { type: "text", text: "All done" } }],
    });
    cleanups.push(() => server.close());

    const events = await collect(
      new PiAgentRuntime().run(
        request(server.model, {
          hasPendingSteering: async () => false,
          claimSteering: async () => [],
        }),
      ),
    );

    server.assertComplete();
    expect(events.at(-1)).toMatchObject({ type: "done", text: "All done" });
  });
});
