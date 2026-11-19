import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

/**
 * What can be done with the rows that are ticked. It floats at the bottom of the list instead of pushing the table
 * down, so ticking a row never makes the page jump under the pointer.
 */
export function SelectionBar({
  count,
  onClear,
  children,
}: {
  count: number;
  onClear: () => void;
  children: ReactNode;
}) {
  const { t } = useLingui();
  return (
    <section
      aria-label={t`Selection`}
      data-testid="selection-bar"
      className="menu-surface t-badge-pop sticky bottom-2 z-4 mx-auto mt-3 flex h-11 w-fit max-w-full flex-wrap items-center gap-2 rounded-full px-2 ps-4 text-popover-foreground"
    >
      <span className="pr-1 text-[13px] text-muted-foreground tabular-nums">
        {t`${count} selected`}
      </span>
      {children}
      <Button size="sm" variant="ghost" onClick={onClear}>
        <Trans>Clear</Trans>
      </Button>
    </section>
  );
}
