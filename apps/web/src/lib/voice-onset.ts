/**
 * Tells the caller starting to talk over the bot from the microphone's loudness alone, so the reply is cut the moment
 * they speak instead of after their whole sentence is transcribed.
 *
 * The microphone runs with echo cancellation, which removes most of the bot's own voice; what leaks through is
 * measured during the first moments of each reply and the bar is set above it. Only loudness above that bar, held
 * for a short while, counts: a cough, a click or the bot's own echo does not.
 */
export type VoiceOnsetOptions = {
  onOnset: () => void;
  /** How long the start of a reply is listened to before anything counts, to learn its echo. */
  calibrateMs?: number;
  /** How long the voice must stay above the bar. */
  holdMs?: number;
  /** How far above the echo the voice must be. */
  margin?: number;
  /** The quietest level that ever counts as a voice (0 to 1). */
  minLevel?: number;
};

export const VOICE_ONSET_CALIBRATE_MS = 400;
export const VOICE_ONSET_HOLD_MS = 280;
export const VOICE_ONSET_MARGIN = 2.5;
export const VOICE_ONSET_MIN_LEVEL = 0.18;

export function createVoiceOnset(options: VoiceOnsetOptions) {
  const calibrateMs = options.calibrateMs ?? VOICE_ONSET_CALIBRATE_MS;
  const holdMs = options.holdMs ?? VOICE_ONSET_HOLD_MS;
  const margin = options.margin ?? VOICE_ONSET_MARGIN;
  const minLevel = options.minLevel ?? VOICE_ONSET_MIN_LEVEL;
  let startedAt: number | null = null;
  let echo = 0;
  let loudSince: number | null = null;
  let fired = false;

  return {
    /** A new reply started: learn its echo again and allow one more cut. */
    reset(): void {
      startedAt = null;
      echo = 0;
      loudSince = null;
      fired = false;
    },
    /** One loudness reading of the microphone, 0 to 1, taken at `now` (milliseconds). */
    hear(level: number, now: number = Date.now()): void {
      if (fired) return;
      if (startedAt === null) startedAt = now;
      if (now - startedAt < calibrateMs) {
        echo = Math.max(echo, level);
        return;
      }
      const bar = Math.max(minLevel, echo * margin);
      if (level < bar) {
        loudSince = null;
        return;
      }
      if (loudSince === null) loudSince = now;
      if (now - loudSince < holdMs) return;
      fired = true;
      options.onOnset();
    },
  };
}
