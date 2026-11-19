import { cn } from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";

/** A titled block of the account page; `id` is also its anchor (`#contacts`). */
export function AccountSection({
  id,
  title,
  count,
  action,
  className,
  children,
}: {
  id: string;
  title: ReactNode;
  count?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`section-${id}`}
      className={cn("flex scroll-mt-4 flex-col gap-3 border-b border-border/60 py-6", className)}
    >
      <div className="flex items-center justify-between gap-3">
        <h3 id={`section-${id}`} className="label-brand flex items-baseline gap-2">
          {title}
          {count !== undefined ? (
            <span className="text-sm font-normal tracking-normal text-muted-foreground tabular-nums normal-case">
              {count}
            </span>
          ) : null}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export function SectionEmpty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

export function NotFound() {
  return (
    <p className="text-sm text-muted-foreground">
      <Trans>Account not found</Trans>
    </p>
  );
}
