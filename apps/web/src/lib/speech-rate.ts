/** The speeds a reply can be read aloud at, slowest first. */
export const SPEECH_RATES = [0.75, 1, 1.25, 1.5, 2] as const;
export type SpeechRate = (typeof SPEECH_RATES)[number];

const KEY = "althius.speechRate";

/** Each signed-in user keeps their own speed in this browser. */
export function speechRateKey(userId: string): string {
  return `${KEY}.${userId}`;
}

function isSpeechRate(value: number): value is SpeechRate {
  return (SPEECH_RATES as readonly number[]).includes(value);
}

/** The speed this user chose, or normal speed when there is none or storage is unavailable. */
export function readSpeechRate(userId: string | null | undefined): SpeechRate {
  if (!userId) return 1;
  try {
    const saved = Number(globalThis.localStorage?.getItem(speechRateKey(userId)));
    return isSpeechRate(saved) ? saved : 1;
  } catch {
    return 1;
  }
}

export function saveSpeechRate(userId: string | null | undefined, rate: SpeechRate): void {
  if (!userId) return;
  try {
    if (rate === 1) globalThis.localStorage?.removeItem(speechRateKey(userId));
    else globalThis.localStorage?.setItem(speechRateKey(userId), String(rate));
  } catch {
    // Storage blocked: the speed still applies until the page reloads.
  }
}

/** "1.25×" in the person's own number format. */
export function speechRateLabel(rate: SpeechRate, locale?: string): string {
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(rate)}×`;
}
