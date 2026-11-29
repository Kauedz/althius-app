import { Button } from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { useState } from "react";

const SEEN_PREFIX = "althius:tip-seen:";

function seenThisSession(id: string): boolean {
  try {
    return sessionStorage.getItem(SEEN_PREFIX + id) === "1";
  } catch {
    return false;
  }
}

function markSeen(id: string): void {
  try {
    sessionStorage.setItem(SEEN_PREFIX + id, "1");
  } catch {
    // Without session storage the tip comes back on the next visit, which is harmless.
  }
}

/**
 * A short note the first time someone opens an area in a session, so they know what it is for. It goes away with a
 * click and does not come back until the next session.
 */
export function FirstVisitTip({ id, children }: { id: string; children: ReactNode }) {
  const [open, setOpen] = useState(() => !seenThisSession(id));
  if (!open) return null;
  return (
    <aside
      role="note"
      data-testid={`first-visit-tip-${id}`}
      className="menu-surface mx-6 mb-3 flex max-w-xl flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-border/70 px-4 py-3 text-[13px] text-muted-foreground animate-in fade-in-0 slide-in-from-top-1 duration-200 motion-reduce:animate-none"
    >
      <p className="min-w-0 flex-1">{children}</p>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          markSeen(id);
          setOpen(false);
        }}
      >
        <Trans>Got it</Trans>
      </Button>
    </aside>
  );
}
