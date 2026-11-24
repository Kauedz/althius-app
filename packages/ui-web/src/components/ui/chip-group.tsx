"use client";

import { cn } from "@althius/ui-web/lib/utils";
import { Toggle as TogglePrimitive } from "@base-ui/react/toggle";
import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group";
import { motion, useReducedMotion } from "motion/react";

export interface ChipOption {
  value: string;
  label: string;
  /** Shown on hover: what the chip stands for, when the label alone does not say it. */
  title?: string;
}

// The check grows on a light spring, and the chip's edge, and its neighbours, follow it frame by frame.
const GROW = { type: "spring", stiffness: 520, damping: 34, mass: 0.7 } as const;
const INSTANT = { duration: 0 } as const;

/**
 * Filter chips people toggle on and off. Selecting one draws a check in, which pushes the label over; arrow keys move
 * between chips and Space or Enter toggles, and each chip is a pressed or unpressed button.
 */
export function ChipGroup({
  options,
  value,
  onValueChange,
  label,
  className,
}: {
  options: ChipOption[];
  value: string[];
  onValueChange: (value: string[]) => void;
  /** Accessible name of the group. */
  label: string;
  className?: string;
}) {
  const reduce = Boolean(useReducedMotion());
  return (
    <ToggleGroupPrimitive
      multiple
      value={value}
      onValueChange={(next) =>
        onValueChange(options.map((o) => o.value).filter((v) => next.includes(v)))
      }
      aria-label={label}
      data-slot="chip-group"
      className={cn("flex flex-wrap gap-2", className)}
    >
      {options.map((option) => {
        const on = value.includes(option.value);
        return (
          <TogglePrimitive
            key={option.value}
            value={option.value}
            title={option.title}
            data-slot="chip"
            className={cn(
              "inline-flex h-8 cursor-pointer items-center rounded-full border px-3 text-[13px] text-foreground outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
              on
                ? "border-foreground/30 bg-foreground/[0.07]"
                : "border-border bg-transparent hover:bg-muted",
            )}
          >
            <motion.span
              aria-hidden="true"
              className="inline-flex shrink-0 justify-start overflow-hidden"
              initial={false}
              animate={{ width: on ? 14 : 0, marginRight: on ? 6 : 0, opacity: on ? 1 : 0 }}
              transition={reduce ? INSTANT : GROW}
            >
              <svg
                width={14}
                height={14}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="shrink-0"
              >
                <motion.path
                  d="M4 12.5 9.5 18 20 6.5"
                  initial={false}
                  animate={{ pathLength: on ? 1 : 0 }}
                  transition={reduce ? INSTANT : GROW}
                />
              </svg>
            </motion.span>
            {option.label}
          </TogglePrimitive>
        );
      })}
    </ToggleGroupPrimitive>
  );
}
