import { RevealGroup } from "@althius/ui-web";
import type { ReactNode } from "react";
import { familyIcon } from "./signal-card";

/**
 * One family of the catalog: its icon, name and how many signals it has, over a grid that fills the width. The cards
 * come in one after another as the section scrolls into view.
 */
export function SignalFamilySection({
  id,
  familyId,
  title,
  count,
  children,
}: {
  id: string;
  familyId: string;
  title: string;
  count: number;
  children: ReactNode;
}) {
  const Icon = familyIcon(familyId);
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex flex-col gap-4">
      <header className="flex items-center gap-3 border-b border-border/60 pb-3">
        <Icon
          aria-hidden="true"
          strokeWidth={1.4}
          className="size-5 shrink-0 text-muted-foreground"
        />
        <h2
          id={`${id}-title`}
          className="text-[15px] font-light tracking-wide text-foreground uppercase"
        >
          {title}
        </h2>
        <span className="ms-auto text-label text-muted-foreground tabular-nums">{count}</span>
      </header>
      <RevealGroup className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-4">
        {children}
      </RevealGroup>
    </section>
  );
}
