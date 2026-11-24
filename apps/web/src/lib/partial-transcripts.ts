/** How often a recording in progress is transcribed again, while the caller talks. */
export const PARTIAL_EVERY_MS = 1_500;
/** The most partial transcriptions one recording asks for; past it the final one is awaited. */
export const MAX_PARTIALS = 12;

/**
 * Live text while the caller talks: the recording so far is sent again every little while, one request at a time,
 * and only the newest answer is shown. Stopping drops any answer still on its way, so the final transcript is never
 * overwritten by a late partial. A partial that fails is skipped: the final one still comes.
 */
export function createPartialTranscripts(options: {
  /** The recording so far, or null when there is nothing new to send. */
  recording: () => Blob | null;
  /** Whether partials are wanted right now (the caller, not the bot, has the turn). */
  wanted: () => boolean;
  transcribe: (audio: Blob, signal: AbortSignal) => Promise<string>;
  onPartial: (text: string) => void;
  everyMs?: number;
  max?: number;
}) {
  const everyMs = options.everyMs ?? PARTIAL_EVERY_MS;
  const max = options.max ?? MAX_PARTIALS;
  let timer: ReturnType<typeof setInterval> | undefined;
  let inFlight: AbortController | null = null;
  let sent = 0;
  let lastSize = 0;
  let stopped = false;

  const tick = () => {
    if (stopped || inFlight || sent >= max || !options.wanted()) return;
    const audio = options.recording();
    if (!audio || audio.size <= lastSize) return;
    lastSize = audio.size;
    sent += 1;
    const request = new AbortController();
    inFlight = request;
    void options
      .transcribe(audio, request.signal)
      .then((text) => {
        if (!stopped && !request.signal.aborted && text.trim()) options.onPartial(text.trim());
      })
      .catch(() => undefined)
      .finally(() => {
        if (inFlight === request) inFlight = null;
      });
  };

  return {
    start(): void {
      stopped = false;
      timer = setInterval(tick, everyMs);
    },
    stop(): void {
      stopped = true;
      clearInterval(timer);
      timer = undefined;
      inFlight?.abort();
      inFlight = null;
    },
  };
}
