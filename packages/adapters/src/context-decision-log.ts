import type { PiAgentRuntimeOptions } from "./pi-runtime.js";

type ContextDecisionListener = NonNullable<PiAgentRuntimeOptions["onContextDecision"]>;

/**
 * Logs, for every model call, how the context was selected: numbers and names only, never message
 * text, instructions, tool arguments or credentials. The fields are copied one by one, so a field
 * added to the decision later does not reach the log by accident.
 */
export function logContextDecision(logger: {
  info(message: string, fields: Record<string, unknown>): void;
}): ContextDecisionListener {
  return (decision) => {
    logger.info("agent.context", {
      runId: decision.runId,
      strategy: decision.strategy,
      predictedCache: decision.predictedCache,
      estimatedInputTokens: decision.estimatedInputTokens,
      droppedMessages: decision.droppedMessages,
      historyMessages: decision.historyMessages,
      truncatedToolResults: decision.truncatedToolResults,
      contextWindow: decision.contextWindow,
      inputTokens: decision.usage?.inputTokens ?? null,
      outputTokens: decision.usage?.outputTokens ?? null,
    });
  };
}
