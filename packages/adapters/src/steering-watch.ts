/**
 * Polls, while a reply streams, for a message the person wrote to the run, and says so once per message so the
 * caller can decide whether it is safe to cut the reply short. A failed read is "don't know": it never interrupts.
 */
export function watchSteering(input: {
  hasPending: () => Promise<boolean>;
  onPending: () => void;
  intervalMs?: number;
}): { stop(): void } {
  let reading = false;
  let reported = false;
  let stopped = false;
  const timer = setInterval(() => {
    if (reading || stopped) return;
    reading = true;
    input
      .hasPending()
      .then((pending) => {
        if (stopped) return;
        if (!pending) {
          reported = false;
          return;
        }
        if (reported) return;
        reported = true;
        input.onPending();
      })
      .catch(() => undefined)
      .finally(() => {
        reading = false;
      });
  }, input.intervalMs ?? 350);
  timer.unref?.();
  return {
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}
