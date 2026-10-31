import { describe, expect, it, vi } from "vitest";
import { logContextDecision } from "./context-decision-log.js";

const decision = {
  strategy: "retrieval" as const,
  predictedCache: "likely-cold" as const,
  estimatedInputTokens: 12_345,
  droppedMessages: 7,
  truncatedToolResults: 2,
  observedReuse: false,
  contextWindow: 272_000,
  historyMessages: 91,
  runId: "run-1",
  usage: { inputTokens: 12_000, outputTokens: 321 },
};

describe("logContextDecision", () => {
  it("logs the selection numbers under agent.context", () => {
    const info = vi.fn();
    logContextDecision({ info })(decision);
    expect(info).toHaveBeenCalledExactlyOnceWith("agent.context", {
      runId: "run-1",
      strategy: "retrieval",
      predictedCache: "likely-cold",
      estimatedInputTokens: 12_345,
      droppedMessages: 7,
      historyMessages: 91,
      truncatedToolResults: 2,
      contextWindow: 272_000,
      inputTokens: 12_000,
      outputTokens: 321,
    });
  });

  it("never logs anything outside the allowed fields", () => {
    const info = vi.fn();
    logContextDecision({ info })({
      ...decision,
      prompt: "secret question",
      instructions: "secret instructions",
      apiKey: "sk-secret",
    } as never);
    const fields = JSON.stringify(info.mock.calls[0]);
    expect(fields).not.toContain("secret");
    expect(fields).not.toContain("apiKey");
  });

  it("tolerates a missing usage", () => {
    const info = vi.fn();
    const { usage: _usage, ...withoutUsage } = decision;
    logContextDecision({ info })(withoutUsage as never);
    expect(info.mock.calls[0]?.[1]).toMatchObject({ inputTokens: null, outputTokens: null });
  });
});
