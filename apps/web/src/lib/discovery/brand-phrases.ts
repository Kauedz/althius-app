/** Rotating lines shown while a search runs. FDP is Fábrica de Pipeline. */
export const DISCOVERY_BRAND_PHRASES = [
  "Fábrica de Pipeline ligada…",
  "Cruzando 28 milhões de CNPJs…",
  "Pipeline cheio não cai do céu. Cai da Althius.",
  "Caçando sinal, não lista telefônica…",
  "Qualificando empresa por empresa…",
] as const;

export function discoveryBrandPhraseAt(nowMs: number, intervalMs = 3200): string {
  const index = Math.floor(nowMs / intervalMs) % DISCOVERY_BRAND_PHRASES.length;
  return DISCOVERY_BRAND_PHRASES[index] ?? DISCOVERY_BRAND_PHRASES[0];
}
