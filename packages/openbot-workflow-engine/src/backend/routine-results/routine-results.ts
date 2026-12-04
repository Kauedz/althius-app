// Copiado do OpenBot: src/backend/routine-results/routine-results.ts (resultText).

export function resultText(routineName: string, answer: string): string {
  return `**${routineName}**\n\n${answer}`;
}
