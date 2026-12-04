// Copiado do OpenBot: packages/contracts/src/ipc-agent-identity.ts (AGENT_REASONING_EFFORTS).
import { isOneOf } from "./runtime-values";
export const AGENT_REASONING_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"] as const;
export type AgentReasoningEffort = (typeof AGENT_REASONING_EFFORTS)[number];

export function isReasoningEffort(value: unknown): value is AgentReasoningEffort {
  return isOneOf(AGENT_REASONING_EFFORTS, value);
}
