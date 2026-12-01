import { useEffect, useState } from "react";
import { dictation } from "../../lib/dictation";

const BARS = 28;
const FRAME_MS = 70;
const QUIET = 0.04;

/**
 * Shows the person they are being heard while they dictate: a row of bars that follows the voice, the newest on the
 * right. It reads the microphone level the dictation already measures; when the browser listens by itself and there
 * is no level, the bars rest as dots.
 */
export function DictationWaveform() {
  const [levels, setLevels] = useState<number[]>(() => Array.from({ length: BARS }, () => 0));
  useEffect(() => {
    let latest = 0;
    const off = dictation.subscribeLevel((level) => {
      latest = level;
    });
    const timer = setInterval(() => {
      setLevels((current) => [...current.slice(1), latest]);
      latest = 0;
    }, FRAME_MS);
    return () => {
      off();
      clearInterval(timer);
    };
  }, []);
  return (
    <div
      data-testid="dictation-waveform"
      role="img"
      aria-hidden="true"
      className="flex h-8 items-center gap-[3px] px-1"
    >
      {levels.map((level, index) => {
        const scale = level > QUIET ? Math.min(1, (4 + Math.round(level * 20)) / 24) : 3 / 24;
        return (
          <span
            // The position is the identity: bars only ever shift left.
            key={index}
            className="h-6 w-[3px] origin-center rounded-full bg-foreground/55 transition-transform duration-75"
            style={{ transform: `scaleY(${scale})` }}
          />
        );
      })}
    </div>
  );
}
