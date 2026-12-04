// Copiado do OpenBot: packages/contracts/src/agent-providers.ts (AGENT_PROVIDERS, AgentProviderId, isAgentProvider).
import { isOneOf } from "./runtime-values";

export const AGENT_PROVIDERS = [
  "codex",
  "claude",
  "grok",
  "opencode",
  "antigravity",
  "cursor",
  "cline",
  "pi",
  "muse",
  "inception",
  "deepseek",
  "openrouter",
  "hermes",
  "acp",
  "kimi",
  "devin",
  "copilot",
  "mistral",
] as const;
export type AgentProviderId = (typeof AGENT_PROVIDERS)[number];

export function isAgentProvider(value: unknown): value is AgentProviderId {
  return isOneOf(AGENT_PROVIDERS, value);
}
