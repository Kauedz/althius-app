import { cn } from "@althius/ui-web";
import type { ReactNode } from "react";

/**
 * Three cards fanned behind one another with the icon on the front one: the picture an empty list shows in place
 * of its rows. Decorative; the title and the text beside it say what is missing.
 */
export function IconStack({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      aria-hidden="true"
      data-slot="icon-stack"
      className={cn("relative h-24 w-22 text-muted-foreground", className)}
    >
      <span className="absolute start-0 top-0 h-[72px] w-[62px] -rotate-6 rounded-2xl border border-border/50 bg-card/40" />
      <span className="absolute start-2 top-3 h-[72px] w-[62px] -rotate-3 rounded-2xl border border-border/70 bg-card/70" />
      <span className="absolute start-4 top-6 grid h-[72px] w-[62px] place-items-center rounded-2xl border border-border bg-card text-foreground shadow-sm [&_svg]:size-5">
        {children}
      </span>
    </div>
  );
}
