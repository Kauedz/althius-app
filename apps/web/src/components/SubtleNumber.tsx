import { cn } from "@althius/ui-web";
import type { CSSProperties } from "react";
import { useEffect, useRef, useState } from "react";

/**
 * Adapted from `transitions.dev/skills/transitions-dev/36-number-subtle-change.md`:
 * Animates only digits that change between renders using tabular numerals and prefers-reduced-motion support.
 */
export function SubtleNumber({
  value,
  format = (n: number) => n.toLocaleString(),
  className,
}: {
  value: number;
  format?: (n: number) => string;
  className?: string;
}) {
  const formatted = format(value);
  const prevValueRef = useRef(value);
  const prevFormattedRef = useRef(formatted);
  const [animState, setAnimState] = useState<{
    prev: string;
    curr: string;
    dir: 1 | -1;
    key: number;
  }>({
    prev: formatted,
    curr: formatted,
    dir: 1,
    key: 0,
  });

  useEffect(() => {
    const nextFormatted = format(value);
    if (prevValueRef.current !== value || prevFormattedRef.current !== nextFormatted) {
      const dir: 1 | -1 = value >= prevValueRef.current ? 1 : -1;
      setAnimState((state) => ({
        prev: prevFormattedRef.current,
        curr: nextFormatted,
        dir,
        key: state.key + 1,
      }));
      prevValueRef.current = value;
      prevFormattedRef.current = nextFormatted;
    }
  }, [format, value]);

  const sameLength = animState.prev.length === animState.curr.length;
  const isAnimating = animState.key > 0;

  return (
    <span
      key={animState.key}
      style={{ "--subtle-dir": animState.dir } as CSSProperties}
      className={cn(
        "t-subtle-number inline-flex items-baseline tabular-nums",
        isAnimating && "is-animating",
        className,
      )}
    >
      <span className="sr-only">{animState.curr}</span>
      <span aria-hidden="true" className="inline-flex items-baseline">
        {[...animState.curr].map((ch, idx) => {
          if (sameLength && animState.prev[idx] === ch) {
            return <span key={`${idx}-${ch}`}>{ch}</span>;
          }
          return (
            <span key={`${idx}-${ch}-${animState.key}`} className="t-subtle-slot">
              {sameLength && animState.key > 0 ? (
                <span className="t-subtle-old">{animState.prev[idx]}</span>
              ) : null}
              <span className="t-subtle-new">{ch}</span>
            </span>
          );
        })}
      </span>
    </span>
  );
}
