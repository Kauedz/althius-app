// Copiado do OpenBot: src/backend/agent/routine-quiet-runs.ts (marcadores e isNoUpdateAnswer).

export const ROUTINE_NO_UPDATE_MARKER = "[[no-update]]";

const HERMES_SILENT_MARKER = "[silent]";

export function isNoUpdateAnswer(text: string): boolean {
  const answer = text.trim();
  return answer === ROUTINE_NO_UPDATE_MARKER || answer.toLowerCase() === HERMES_SILENT_MARKER;
}
