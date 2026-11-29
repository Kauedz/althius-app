import { discoveryCredits } from "@althius/contracts";
import { Button, Popover, PopoverContent, PopoverTrigger, Spinner } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Play, Search } from "lucide-react";
import { useState } from "react";
import type { DiscoveryFilters } from "../../lib/discovery/filters";
import { criteriaOf, describesSearch, validateDiscoveryFilters } from "../../lib/discovery/filters";

const EXACT_COUNTS = [5, 10, 20];

/**
 * Primary Discovery search trigger in the top bar: opens a compact count & credit confirmation
 * popover and runs directly in Discovery without forcing a bot chat handoff.
 */
export function SearchLauncher({
  filters,
  exactCount,
  onExactCountChange,
  onStartDirect,
  waiting = false,
}: {
  filters: DiscoveryFilters;
  exactCount: number;
  onExactCountChange: (count: number) => void;
  onStartDirect: () => void;
  waiting?: boolean;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const canSearch = describesSearch(filters);
  const validation = validateDiscoveryFilters(filters);
  const canStart = canSearch && validation.valid;
  const estimate = discoveryCredits({
    requested: exactCount,
    criteria: criteriaOf(filters),
  }).estimate;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button size="sm" className="shrink-0 gap-1.5 rounded-full px-3.5" />}
      >
        {waiting ? (
          <Spinner aria-hidden="true" className="size-3.5" />
        ) : (
          <Search aria-hidden="true" className="size-3.5" />
        )}
        <Trans>Buscar</Trans>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 gap-3 p-3">
        <span className="text-xs font-medium text-muted-foreground">{t`Exact company count`}</span>
        <div className="flex gap-1.5">
          {EXACT_COUNTS.map((count) => (
            <Button
              key={count}
              type="button"
              size="xs"
              variant={exactCount === count ? "default" : "outline"}
              onClick={() => onExactCountChange(count)}
            >
              {t`${count} companies`}
            </Button>
          ))}
        </div>
        <span
          key={exactCount}
          className="text-xs text-muted-foreground tabular-nums animate-in fade-in-0 zoom-in-95 duration-200 motion-reduce:animate-none"
        >
          {t`Up to ${estimate} credits, qualified companies only. If credits don't cover the total, the search uses what's left and stops when they run out.`}
        </span>
        {!canSearch ? (
          <p className="text-xs leading-snug text-muted-foreground">
            <Trans>Type a niche or choose an activity or signal to start searching.</Trans>
          </p>
        ) : null}
        {!validation.valid ? (
          <p role="alert" className="text-xs leading-snug text-destructive">
            {validation.message}
          </p>
        ) : null}
        <Button
          size="sm"
          data-testid="discovery-confirm-search"
          disabled={!canStart || waiting}
          onClick={() => {
            onStartDirect();
            setOpen(false);
          }}
        >
          <Play aria-hidden="true" className="size-3.5" />
          <Trans>Buscar</Trans>
        </Button>
      </PopoverContent>
    </Popover>
  );
}
