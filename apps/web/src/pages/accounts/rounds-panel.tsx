import type { Round } from "@althius/contracts";
import { PLATFORM_ACTION_CREDITS, segmentById } from "@althius/contracts";
import { Button, cn, NativeSelect, NativeSelectOption, Switch } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import type { RoundsData } from "../../lib/discovery/use-discovery";

/** What a round looks for, in a few words: the description, the industry or technology, and the place. */
function summaryOf(round: Round): string {
  const { segment, query, industry, technology, city, cities, state } = round.criteria;
  const what = segmentById(segment)?.pt ?? query ?? industry ?? technology;
  const places = [city, ...(cities ?? [])].filter(Boolean).join(", ");
  return [what, places, state].filter(Boolean).join(" · ");
}

function useRoundLabels() {
  const { t } = useLingui();
  const frequency = (round: Round) =>
    round.frequency === "daily"
      ? t`Once a day`
      : round.frequency === "twice_daily"
        ? t`Twice a day`
        : t`Only when I ask`;
  const status = (round: Round): { text: string; problem: boolean } | null => {
    if (round.runRequested) return { text: t`Waiting to run`, problem: false };
    switch (round.lastRunStatus) {
      case "ok":
      case "empty": {
        const found = round.lastRunFound;
        const seen = round.lastRunStats;
        if (found > 0) {
          return {
            text:
              found === 1 ? t`Last run: ${found} new company` : t`Last run: ${found} new companies`,
            problem: false,
          };
        }
        // Nothing new: say where the companies were lost, so the person knows what to change.
        if (seen && seen.returned > 0 && seen.inPlace === 0) {
          const returned = seen.returned;
          return {
            text: t`Nothing found: ${returned} returned, none in the chosen place`,
            problem: false,
          };
        }
        if (seen && seen.inPlace > 0) {
          const known = seen.inPlace;
          return { text: t`Nothing new: all ${known} found were already known`, problem: false };
        }
        return { text: t`Nothing found: the service returned no companies`, problem: false };
      }
      case "no_credits":
        return { text: t`Out of credits`, problem: true };
      case "no_key":
        return { text: t`Search service not set up`, problem: true };
      case "error":
        return { text: t`Last run failed`, problem: true };
      default:
        return null;
    }
  };
  // An automatic search spends on its own, so what it costs a day is shown where it is turned on.
  const perDay = (round: Round) => {
    const credits =
      PLATFORM_ACTION_CREDITS["discovery.search"] * (round.frequency === "twice_daily" ? 2 : 1);
    return t`about ${credits} credits a day`;
  };
  return { frequency, status, perDay };
}

function RoundRow({
  round,
  busy,
  failed,
  selected,
  bots,
  onSelect,
  onToggle,
  onAsk,
  onRemove,
}: {
  round: Round;
  busy: boolean;
  failed: boolean;
  selected: boolean;
  bots: { id: string; name: string }[];
  /** Shows what the search looks for, and the companies it found. */
  onSelect: () => void;
  onToggle: (enabled: boolean) => void;
  /** Hands the search to a bot, which asks the person to approve the run. */
  onAsk: (botId: string) => void;
  onRemove: () => void;
}) {
  const { t } = useLingui();
  const labels = useRoundLabels();
  const status = labels.status(round);
  return (
    <li
      className={cn(
        "flex flex-col gap-1.5 rounded-lg px-2 py-2",
        selected ? "bg-muted" : "hover:bg-muted/50",
      )}
    >
      <button
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        className="flex min-w-0 flex-col text-left"
      >
        <span className="truncate text-sm font-medium">{round.name}</span>
        <span className="truncate text-xs text-muted-foreground">
          {summaryOf(round)} · {labels.frequency(round)}
          {round.enabled && round.frequency !== "manual" ? ` · ${labels.perDay(round)}` : ""}
        </span>
        {status ? (
          <span
            className={status.problem ? "text-xs text-warning" : "text-xs text-muted-foreground"}
          >
            {status.text}
          </span>
        ) : null}
      </button>
      <div className="flex items-center gap-2">
        <Switch
          aria-label={t`Turn on ${round.name}`}
          checked={round.enabled}
          disabled={busy}
          onCheckedChange={onToggle}
        />
        {bots.length > 0 ? (
          <NativeSelect
            size="sm"
            className="min-w-0 flex-1"
            aria-label={t`Run ${round.name} with a bot`}
            value=""
            disabled={busy || round.runRequested}
            onChange={(event) => {
              if (event.target.value) onAsk(event.target.value);
            }}
          >
            <NativeSelectOption value="">{t`Run with…`}</NativeSelectOption>
            {bots.map((bot) => (
              <NativeSelectOption key={bot.id} value={bot.id}>
                {bot.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        ) : null}
        <Button
          size="icon-sm"
          variant="ghost"
          disabled={busy}
          aria-label={t`Delete ${round.name}`}
          onClick={onRemove}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
      {failed ? (
        <p role="alert" className="w-full text-[13px] text-destructive">
          <Trans>Couldn't do that. Try again.</Trans>
        </p>
      ) : null}
    </li>
  );
}

/**
 * The saved searches: what each looks for, how often and whether it is on. Picking one shows its choices and the
 * companies it found. A run is handed to a bot, which says what it costs and asks the person to approve it; a search a
 * bot drafted waits here off.
 */
export function RoundsPanel({
  data,
  bots,
  selectedId,
  onSelect,
  onAsk,
}: {
  data: RoundsData;
  bots: { id: string; name: string }[];
  selectedId: string | null;
  onSelect: (round: Round | null) => void;
  /** Hands a search to a bot, which asks the person to approve the run. */
  onAsk: (botId: string, searchName: string) => Promise<void>;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);

  async function act(id: string, action: () => Promise<void>) {
    if (busyId) return;
    setBusyId(id);
    setFailedId(null);
    try {
      await action();
    } catch {
      setFailedId(id);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="flex flex-col gap-1">
      <h3 className="px-2 text-sm font-medium">
        <Trans>Searches</Trans>
      </h3>
      {!data.loading && data.rounds.length === 0 ? (
        <p className="px-2 text-sm text-muted-foreground">
          <Trans>No saved searches</Trans>
        </p>
      ) : (
        <ul className="flex flex-col">
          {data.rounds.map((round) => (
            <RoundRow
              key={round.id}
              round={round}
              busy={busyId !== null}
              failed={failedId === round.id}
              selected={selectedId === round.id}
              onSelect={() => onSelect(selectedId === round.id ? null : round)}
              onToggle={(enabled) =>
                void act(round.id, () => data.update({ id: round.id, enabled }))
              }
              bots={bots}
              onAsk={(botId) => void act(round.id, () => onAsk(botId, round.name))}
              onRemove={() => void act(round.id, () => data.remove(round.id))}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
