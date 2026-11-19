import type { ReactNode } from "react";

/**
 * A KPI tile, after square-ui (templates-baseui/marketing-dashboard/components/dashboard/stats-cards.tsx),
 * flattened to one surface: label and icon on top, the number below, no card inside a card. Numbers use
 * the brand face (Oswald Light) so totals read as Althius; labels stay in the UI sans.
 */
export function KpiTile({
  label,
  icon,
  children,
  testId,
  as = "div",
}: {
  label: ReactNode;
  icon?: ReactNode;
  /** The value; a CountUp, SubtleNumber or plain text. */
  children: ReactNode;
  testId?: string;
  /** "dl-item" renders the label and value as a dt/dd pair, for a tile inside a dl. */
  as?: "div" | "dl-item";
}) {
  const Label = as === "dl-item" ? "dt" : "span";
  const Value = as === "dl-item" ? "dd" : "span";
  return (
    <div
      data-testid={testId}
      className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-border/60 bg-card px-4 py-3"
    >
      <div className="flex items-center justify-between gap-2">
        <Label className="truncate text-[13px] text-muted-foreground">{label}</Label>
        {icon ? (
          <span className="shrink-0 text-muted-foreground/70 [&_svg]:size-3.5">{icon}</span>
        ) : null}
      </div>
      <Value className="truncate font-heading text-[28px] leading-8 font-light tracking-tight text-foreground tabular-nums">
        {children}
      </Value>
    </div>
  );
}
