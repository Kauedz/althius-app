import { discoveryCredits } from "@althius/contracts";
import {
  BotAvatar,
  Button,
  cn,
  Popover,
  PopoverContent,
  PopoverTrigger,
  RadioGroup,
  RadioGroupItem,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Bot, Play, Search } from "lucide-react";
import { useState } from "react";
import { IconTooltip } from "../../components/IconTooltip";
import { criteriaOf, type DiscoveryFilters, describesSearch } from "../../lib/discovery/filters";
import type { RunnerBot } from "../../lib/discovery/use-discovery";

const EXACT_COUNTS = [5, 10, 20];

/**
 * The search button at the top of Discovery filters: runs directly in Discovery without needing to
 * ask a bot (removing chat friction), while still allowing an optional handoff to a bot beside the
 * map when the person wants conversational refinement.
 */
export function SearchLauncher({
  filters,
  exactCount,
  onExactCountChange,
  bots,
  onStartDirect,
  onStart,
}: {
  filters: DiscoveryFilters;
  exactCount: number;
  onExactCountChange: (count: number) => void;
  bots: RunnerBot[];
  onStartDirect?: () => void;
  onStart: (botId: string) => void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [botId, setBotId] = useState<string | null>(null);
  // The main bot comes first and is the one picked unless the person picks another.
  const chosenBot = botId ?? bots[0]?.id ?? null;
  const canSearch = describesSearch(filters);
  const canStartPrimary = canSearch && (Boolean(onStartDirect) || Boolean(chosenBot));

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
        <Button
          size="sm"
          disabled={!canStartPrimary}
          onClick={() => {
            if (onStartDirect) {
              onStartDirect();
              setOpen(false);
              return;
            }
            if (!chosenBot) return;
            onStart(chosenBot);
            setOpen(false);
          }}
        >
          <Play aria-hidden="true" className="size-3.5" />
          <Trans>Start search</Trans>
        </Button>
        {onStartDirect && bots.length > 0 ? (
          <div className="flex flex-col gap-2 border-t border-border pt-2">
            {bots.length > 1 ? (
              <RadioGroup
                aria-label={t`Bot`}
                value={chosenBot ?? ""}
                onValueChange={(value) => setBotId(String(value))}
                className="gap-1"
              >
                {bots.map((bot) => (
                  // biome-ignore lint/a11y/noLabelWithoutControl: the wrapped RadioGroupItem is the control.
                  <label
                    key={bot.id}
                    className={cn(
                      "flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-muted",
                      chosenBot === bot.id && "bg-muted",
                    )}
                  >
                    <RadioGroupItem value={bot.id} aria-label={bot.name} />
                    <BotAvatar
                      color={bot.color}
                      avatarSet={bot.avatarSet}
                      identity={bot.id}
                      size={22}
                    />
                    <span className="truncate text-sm">{bot.name}</span>
                  </label>
                ))}
              </RadioGroup>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              disabled={!canSearch || !chosenBot}
              onClick={() => {
                if (!chosenBot) return;
                onStart(chosenBot);
                setOpen(false);
              }}
            >
              <Bot aria-hidden="true" className="size-3.5" />
              <Trans>Run with bot</Trans>
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
