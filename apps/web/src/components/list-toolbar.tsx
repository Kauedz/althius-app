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
