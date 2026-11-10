/** Marker that splits the human-facing routine text from private model instructions in storage. */
export const ROUTINE_AGENT_CONTEXT_MARK = "\n\n<!--althius-agent-context-->\n";

/** Persist visible prompt text and optional private agentContext in the single prompt column. */
export function packRoutinePrompt(text: string, agentContext?: string | null): string {
  const visible = text.trimEnd();
  const context = agentContext?.trim();
  if (!context) return visible;
  return `${visible}${ROUTINE_AGENT_CONTEXT_MARK}${context}`;
}

/** Split a stored routine prompt into what the person sees and what only the model should get. */
export function unpackRoutinePrompt(prompt: string): { text: string; agentContext?: string } {
  const index = prompt.indexOf(ROUTINE_AGENT_CONTEXT_MARK);
  if (index < 0) return { text: prompt };
  const text = prompt.slice(0, index);
  const agentContext = prompt.slice(index + ROUTINE_AGENT_CONTEXT_MARK.length);
  return agentContext ? { text, agentContext } : { text };
}
