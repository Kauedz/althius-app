import { cn } from "@althius/ui-web/lib/utils";
import type * as React from "react";
import { AlthiusMark } from "./althius-logo.js";

type BrandPulseSize = "sm" | "md" | "lg";

const BRAND_PULSE_SIZES = {
  sm: 18,
  md: 28,
  lg: 36,
} as const satisfies Record<BrandPulseSize, number>;

type BrandPulseProps = Omit<React.ComponentProps<"span">, "children"> & {
  size?: number | BrandPulseSize;
  label?: string;
};

/**
 * The wait indicator: the Althius symbol itself, breathing softly. It is the company's mark rather than a loader of its
 * own, so a wait looks like the product and not like a generic spinner.
 */
export function BrandPulse({
  size = "md",
  label = "Loading…",
  className,
  ...props
}: BrandPulseProps) {
  const px = typeof size === "number" ? size : BRAND_PULSE_SIZES[size];
  return (
    <span
      role="status"
      aria-label={label}
      data-slot="brand-pulse"
      className={cn("inline-flex shrink-0 items-center justify-center", className)}
      style={{ width: px, height: px }}
      {...props}
    >
      <span aria-hidden="true" className="inline-flex h-full items-center justify-center">
        <AlthiusMark className="h-full w-auto animate-[althius-mark-breathe_1.8s_var(--ease-out-soft)_infinite] motion-reduce:animate-none" />
      </span>
    </span>
  );
}
