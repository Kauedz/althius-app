const USER_INPUT_EVENTS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/**
 * Puts a scroll area at its end and keeps it there for a moment while its content settles (images, fonts, cards and
 * markdown that grow after the first paint), so a chat that was just opened shows its last message with the composer.
 * The person scrolling or typing in it ends the pin. Returns a function that ends it too.
 */
export function pinToEnd(element: HTMLElement, durationMs = 1500): () => void {
  let stopped = false;
  let frame = 0;
  const startedAt = performance.now();
  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    for (const type of USER_INPUT_EVENTS) element.removeEventListener(type, stop);
  };
  for (const type of USER_INPUT_EVENTS) element.addEventListener(type, stop, { passive: true });
  const tick = () => {
    if (stopped) return;
    if (element.scrollHeight - element.scrollTop - element.clientHeight > 1) {
      element.scrollTop = element.scrollHeight;
    }
    if (performance.now() - startedAt >= durationMs) stop();
    else frame = requestAnimationFrame(tick);
  };
  tick();
  return stop;
}
