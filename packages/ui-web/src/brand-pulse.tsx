import { cn } from "@althius/ui-web/lib/utils";
import type * as React from "react";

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
 * Hand-drawn Althius pulse loader ("O Pulso", Brand Manual v2.0):
 * a signal-pink center point emitting two open hand-wobbled rings.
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
      <svg
        viewBox="0 0 36 36"
        width={px}
        height={px}
        fill="none"
        aria-hidden="true"
        className="overflow-visible"
      >
        {/* Outer open hand-wobbled ring */}
        <path
          d="M 8.2 9.4 C 13.6 4.1 22.8 4.4 27.9 9.7 C 32.6 14.8 32.1 23.1 26.8 27.8 C 21.7 32.3 13.4 31.8 8.7 26.6"
          stroke="currentColor"
          strokeWidth={1.6}
          strokeLinecap="round"
          className="text-muted-foreground/55 origin-center animate-[althius-pulse-outer_1.8s_var(--ease-out-soft)_infinite] motion-reduce:animate-none"
        />
        {/* Inner open hand-wobbled ring */}
        <path
          d="M 24.4 11.8 C 21.1 8.4 15.2 8.6 11.9 12.1 C 8.7 15.5 9.1 21.2 12.6 24.3 C 15.9 27.1 21.2 26.6 24.1 23.2"
          stroke="var(--primary)"
          strokeWidth={1.8}
          strokeLinecap="round"
          className="origin-center animate-[althius-pulse-inner_1.8s_var(--ease-out-soft)_infinite] motion-reduce:animate-none"
        />
        {/* Signal pink origin dot */}
        <circle cx="18" cy="18" r="3" fill="var(--primary)" />
      </svg>
    </span>
  );
}
