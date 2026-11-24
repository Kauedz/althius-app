import { discoveryCredits } from "@althius/contracts";
import { Button, Popover, PopoverContent, PopoverTrigger } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Play, Search } from "lucide-react";
import { useState } from "react";
import { IconTooltip } from "../../components/IconTooltip";
import {
  criteriaOf,
  type DiscoveryFilters,
  describesSearch,
  validateDiscoveryFilters,
} from "../../lib/discovery/filters";

const EXACT_COUNTS = [5, 10, 20];

/**
 * The search button at the top of Discovery filters: runs directly in the Discovery interface
 * without opening a bot drawer. Bot-assisted search lives inside "Customize filters" when the
 * person writes a custom company profile prompt.
 */
export function SearchLauncher({
  filters,
  exactCount,
  onExactCountChange,
  onStartDirect,
}: {
  filters: DiscoveryFilters;
  exactCount: number;
  onExactCountChange: (count: number) => void;
  onStartDirect: () => void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const canSearch = describesSearch(filters);
  const validation = validateDiscoveryFilters(filters);
  const canStart = canSearch && validation.valid;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <IconTooltip label={t`Start search`}>
        <PopoverTrigger render={<Button size="icon-sm" aria-label={t`Start search`} />}>
          <Search aria-hidden="true" />
        </PopoverTrigger>
      </IconTooltip>
      <PopoverContent align="start" className="w-72 gap-3 p-3">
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
          {t`Estimate: ${discoveryCredits({ requested: exactCount, criteria: criteriaOf(filters) }).estimate} credits, only for companies delivered.`}
        </span>
        {!validation.valid ? (
          <p role="alert" className="text-xs leading-snug text-destructive">
            {validation.message}
          </p>
        ) : null}
        <Button
          size="sm"
          disabled={!canStart}
          onClick={() => {
            onStartDirect();
            setOpen(false);
          }}
        >
          <Play aria-hidden="true" className="size-3.5" />
          <Trans>Start search</Trans>
        </Button>
      </PopoverContent>
    </Popover>
  );
}
