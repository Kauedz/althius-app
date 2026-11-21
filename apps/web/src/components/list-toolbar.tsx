import { cn, Input } from "@althius/ui-web";
import { Search } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

/**
 * List chrome ported from square-ui (templates-baseui/leads/components/dashboard/leads-table.tsx toolbar,
 * filter-section.tsx and files/components/files/file-list.tsx empty state): one toolbar row with the search
 * and filters at the start and the actions at the end, quiet 36px controls, and a centred empty state.
 */
export function ListToolbar({
  children,
  actions,
  className,
  testId,
}: {
  /** Search, filters and counts, at the start. */
  children: ReactNode;
  /** Buttons and view switches, pushed to the end. */
  actions?: ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <div
      data-slot="list-toolbar"
      data-testid={testId}
      className={cn("flex flex-wrap items-center gap-2", className)}
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/** The toolbar search: a leading icon inside a 36px field (square-ui leads-table search). */
export function ToolbarSearch({ className, ...props }: ComponentProps<typeof Input>) {
  return (
    <div className="relative w-full sm:w-[240px]">
      <Search
        size={15}
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
      />
      <Input {...props} className={cn("h-9 rounded-full pl-9 text-[13px]", className)} />
    </div>
  );
}

/** A thin vertical rule between toolbar groups. */
export function ToolbarDivider() {
  return <span aria-hidden="true" className="mx-1 hidden h-5 w-px bg-border sm:block" />;
}

/**
 * The square-ui empty state: an icon tile, a title and an optional line and action. With `hand` the title
 * is the Althius hand-lettered note.
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
  hand = false,
  align = "center",
  testId,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  hand?: boolean;
  align?: "center" | "start";
  testId?: string;
  className?: string;
}) {
  return (
    <div
      data-slot="empty-state"
      data-testid={testId}
      className={cn(
        "flex flex-col gap-1 py-12",
        align === "center" ? "items-center px-6 text-center" : "items-start",
        className,
      )}
    >
      {icon ? (
        <div className="mb-3 grid size-12 place-items-center rounded-2xl bg-foreground/[0.05] text-muted-foreground [&_svg]:size-5">
          {icon}
        </div>
      ) : null}
      <p
        className={
          hand
            ? "font-hand text-lg text-muted-foreground"
            : "text-[14px] font-medium text-foreground"
        }
      >
        {title}
      </p>
      {description ? (
        <p className="max-w-sm text-[13px] text-muted-foreground">{description}</p>
      ) : null}
      {action ? <div className="mt-3 flex flex-wrap items-center gap-2">{action}</div> : null}
    </div>
  );
}

/** One option of a filter chip row. */
export type FilterChipOption<V extends string> = {
  readonly value: V;
  readonly label: ReactNode;
  readonly count?: number;
  readonly icon?: ReactNode;
};

/**
 * A single-choice row of filter chips (square-ui leads filter, as pills): the current chip is filled, the
 * others are quiet, each with its count.
 */
export function FilterChips<V extends string>({
  label,
  value,
  options,
  onChange,
  testId,
}: {
  /** The accessible name of the row. */
  label: string;
  value: V;
  options: readonly FilterChipOption<V>[];
  onChange: (value: V) => void;
  testId?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} data-testid={testId} className="flex flex-wrap gap-1">
      {options.map((option) => {
        const checked = option.value === value;
        return (
          // biome-ignore lint/a11y/useSemanticElements: a chip row, styled as pills; radio semantics without inputs.
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={checked}
            data-filter-chip={option.value}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[13px] transition-colors duration-[120ms] motion-reduce:transition-none focus-brand",
              checked
                ? "bg-foreground text-background"
                : "bg-foreground/[0.05] text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground",
            )}
          >
            {option.icon}
            {option.label}
            {option.count !== undefined ? (
              <span
                className={cn(
                  "text-xs tabular-nums",
                  checked ? "text-background/70" : "text-muted-foreground/80",
                )}
              >
                {option.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** A quiet section header above a group of list items: 13px label and its count (OpenMausBot SidebarSectionHeader). */
export function ListSectionHeader({ children, count }: { children: ReactNode; count?: number }) {
  return (
    <h2 className="flex h-[30px] items-center gap-1.5 px-1 font-sans text-[13px] leading-[18px] font-medium text-muted-foreground">
      {children}
      {count !== undefined ? (
        <span className="text-xs text-muted-foreground/70 tabular-nums">{count}</span>
      ) : null}
    </h2>
  );
}
