import type { SignalTemperature } from "@althius/contracts";
import { cn } from "./lib/utils.js";

/** The pulse sizes the mock fixes: 16px in rows, 20px on cards, 34px while loading. */
export type SignalPulseSize = 16 | 20 | 34;

/** The dot for each size, as the mock draws it (8px on the 20px pulse, 11px on the 34px one). */
const DOT_PX: Record<SignalPulseSize, number> = { 16: 7, 20: 8, 34: 11 };
/** The ring stroke for each size: 1.5px, 1.8px on the large one. */
const RING_PX: Record<SignalPulseSize, number> = { 16: 1.5, 20: 1.5, 34: 1.8 };

/** How many rings each temperature emits: hot 3, warm 2, cold 1 (Manual v2.0, cap. 08). */
const RING_COUNT: Record<SignalTemperature, number> = { hot: 3, warm: 2, cold: 1 };

/** The colour of each temperature, from the tokens: hot pink, warm orange, cold mist. */
const TEMPERATURE_CLASS: Record<SignalTemperature, string> = {
  hot: "text-primary",
  warm: "text-brand-warm",
  cold: "text-muted-foreground",
};

export interface SignalPulseProps {
  /** Hot, warm or cold; hot by default. */
  temperature?: SignalTemperature;
  /** Pixel size; without it the pulse fills its parent. */
  size?: SignalPulseSize;
  className?: string;
  /** With a label the pulse is an image; without one it is decorative. */
  label?: string;
}

/**
 * The brand pulse (Manual v2.0, cap. 09): a dot emitting hand-drawn rings — 3 for hot, 2 for
 * warm, 1 for cold. The colour is the temperature, so the number of signals captured always
 * sits beside it in words. Rings stop with reduced motion; the dot and a faint ring stay.
 */
export function SignalPulse({ temperature = "hot", size, className, label }: SignalPulseProps) {
  const rings = RING_COUNT[temperature];
  // With a label the pulse is an image; without one it is decorative. The role and the label
  // stay together in one object, so aria-label only ever renders with role="img".
  const semantics = label
    ? { role: "img" as const, "aria-label": label }
    : { "aria-hidden": true as const };
  return (
    <span
      {...semantics}
      data-temperature={temperature}
      className={cn(
        "signal-pulse relative inline-flex shrink-0",
        TEMPERATURE_CLASS[temperature],
        className,
      )}
      style={size ? { width: size, height: size } : undefined}
    >
      {Array.from({ length: rings }, (_, index) => (
        <span
          key={index}
          aria-hidden="true"
          className="signal-pulse-ring"
          style={{ borderWidth: size ? RING_PX[size] : 1.5 }}
        />
      ))}
      <span
        aria-hidden="true"
        className="signal-pulse-dot"
        style={
          size ? { width: DOT_PX[size], height: DOT_PX[size] } : { width: "40%", height: "40%" }
        }
      />
    </span>
  );
}
