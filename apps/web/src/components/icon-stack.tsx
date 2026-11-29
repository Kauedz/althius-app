import { cn } from "@althius/ui-web";
import type { ReactNode } from "react";

/**
 * Three sheets stacked one behind the other, each fainter than the one in front, with a soft shadow under the
 * front one, which carries the icon. The caller sizes the icon. Decorative: the title and the text beside it say
 * what it is.
 */
export function IconStack({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      aria-hidden="true"
      data-slot="icon-stack"
      className={cn("relative h-24 w-22 text-muted-foreground", className)}
    >
      <span className="absolute start-8 bottom-1 h-3 w-14 rounded-full bg-foreground/10 blur-md" />
      <span className="absolute start-1 top-0 h-[84px] w-[58px] -skew-y-3 rounded-xl border border-border/40 bg-card/30" />
      <span className="absolute start-4 top-1.5 h-[84px] w-[58px] -skew-y-3 rounded-xl border border-border/60 bg-card/60" />
      <span className="absolute start-7 top-3 grid h-[84px] w-[58px] -skew-y-3 place-items-center rounded-xl border border-border bg-card text-foreground shadow-sm">
        {children}
      </span>
    </div>
  );
}
