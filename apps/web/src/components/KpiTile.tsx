import type { ReactNode } from "react";

/**
 * A KPI tile, ported from square-ui (templates-baseui/marketing-dashboard/components/dashboard/stats-cards.tsx):
 * a tinted outer tile with the label and a small icon, and an inset card holding the number. Numbers use
 * the brand face (Oswald Light) so totals read as Althius; labels stay in the UI sans.
 */
export function KpiTile({
  label,
  icon,
  children,
  testId,
}: {
  label: ReactNode;
  icon?: ReactNode;
  /** The value; a CountUp, SubtleNumber or plain text. */
  children: ReactNode;
  testId?: string;
}) {
  return (
    <div
      data-testid={testId}
      className="flex min-w-0 flex-col gap-2 rounded-xl border border-border/60 bg-foreground/[0.02] p-2.5"
    >
      <div className="flex items-center justify-between gap-2 px-1 pt-0.5">
        <span className="truncate text-[13px] text-muted-foreground">{label}</span>
        {icon ? (
          <span className="shrink-0 text-muted-foreground/70 [&_svg]:size-3.5">{icon}</span>
        ) : null}
      </div>
      <div className="flex min-w-0 items-center rounded-lg border border-border/50 bg-card px-3 py-2.5">
        <span className="truncate font-heading text-[28px] leading-8 font-light tracking-tight text-foreground tabular-nums">
          {children}
        </span>
      </div>
    </div>
  );
}
