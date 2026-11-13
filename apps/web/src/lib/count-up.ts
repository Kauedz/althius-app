import { useEffect, useState } from "react";

/** Whether motion may play: a browser that can draw frames, and a person who has not asked for less movement. */
function canAnimate() {
  return (
    typeof requestAnimationFrame === "function" &&
    typeof matchMedia === "function" &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * A number that counts up to its value when it first shows, slowing as it arrives. With reduced motion, or where frames
 * cannot be drawn, it is the value from the start.
 */
export function useCountUp(target: number, duration = 700): number {
  const [shown, setShown] = useState(() => (canAnimate() ? 0 : target));
  useEffect(() => {
    if (!canAnimate()) {
      setShown(target);
      return;
    }
    let frame = 0;
    let began: number | undefined;
    const tick = (now: number) => {
      began ??= now;
      const progress = Math.min(1, (now - began) / duration);
      setShown(Math.round(target * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);
  return shown;
}

/**
 * False for the first frame and true after it, so a bar that grows by a CSS transition has a starting point to grow from.
 * It is true from the start when motion may not play.
 */
export function useAfterFirstFrame(): boolean {
  const [ready, setReady] = useState(() => !canAnimate());
  useEffect(() => {
    if (ready) return;
    const frame = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(frame);
  }, [ready]);
  return ready;
}
