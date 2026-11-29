"use client";

import { cn } from "@althius/ui-web/lib/utils";
import { Toggle as TogglePrimitive } from "@base-ui/react/toggle";
import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { useId } from "react";

export interface SegmentedOption {
  value: string;
  label: string;
  /** A mark drawn before the label, such as a connector's logo. */
  icon?: ReactNode;
  /** Still choosable, but drawn quieter: an option that needs a step (such as connecting) before it works. */
  muted?: boolean;
}

const SLIDE = { type: "spring", stiffness: 480, damping: 36, mass: 0.8 } as const;

/** One choice out of a few, side by side; the highlight slides to the chosen one. Arrow keys move between options. */
export function SegmentedControl({
  options,
  value,
  onValueChange,
  label,
  className,
}: {
  options: SegmentedOption[];
  value: string;
  onValueChange: (value: string) => void;
  /** Accessible name of the control. */
  label: string;
  className?: string;
}) {
  const id = useId();
  const reduce = Boolean(useReducedMotion());
  return (
    <LayoutGroup id={id}>
      <ToggleGroupPrimitive
        value={[value]}
        // Pressing the chosen option again would leave nothing chosen; a segmented control always keeps one.
        onValueChange={(next) => {
          const chosen = next[0];
          if (chosen !== undefined) onValueChange(chosen);
        }}
        aria-label={label}
        data-slot="segmented-control"
        className={cn(
          "inline-flex flex-wrap rounded-lg border border-border bg-muted p-0.5",
          className,
        )}
      >
        {options.map((option) => {
          const on = option.value === value;
          return (
            <TogglePrimitive
              key={option.value}
              value={option.value}
              data-slot="segment"
              data-muted={option.muted || undefined}
              className={cn(
                "relative inline-flex h-7 cursor-pointer items-center rounded-md px-2.5 text-xs outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                on ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                option.muted && !on && "opacity-60",
              )}
            >
              {on ? (
                <motion.span
                  layoutId="segment-highlight"
                  aria-hidden="true"
                  className="absolute inset-0 rounded-md border border-border bg-background shadow-xs"
                  transition={reduce ? { duration: 0 } : SLIDE}
                />
              ) : null}
              <span className="relative inline-flex items-center gap-1.5">
                {option.icon}
                {option.label}
              </span>
            </TogglePrimitive>
          );
        })}
      </ToggleGroupPrimitive>
    </LayoutGroup>
  );
}
