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
  /** Left out when the tab above already names the block. */
  title?: ReactNode;
  count?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={title ? `section-${id}` : undefined}
      className={cn(
        "flex scroll-mt-4 flex-col gap-3 border-b-[0.5px] border-border py-6",
        className,
      )}
    >
      {title ? (
        <div className="flex items-center justify-between gap-3">
          <h3
            id={`section-${id}`}
            className="flex items-baseline gap-2 font-sans text-[13px] leading-[18px] font-medium text-foreground"
          >
            {title}
            {count !== undefined ? (
              <span className="text-xs font-normal text-muted-foreground tabular-nums">
                {count}
              </span>
            ) : null}
          </h3>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function SectionEmpty({ children }: { children: ReactNode }) {
  return <p className="font-hand text-base text-muted-foreground">{children}</p>;
}

export function NotFound() {
  return (
    <p className="text-sm text-muted-foreground">
      <Trans>Account not found</Trans>
    </p>
  );
}
