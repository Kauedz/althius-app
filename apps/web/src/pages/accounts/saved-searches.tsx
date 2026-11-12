import type { Round } from "@althius/contracts";
import { segmentById } from "@althius/contracts";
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
import { Bookmark, Play, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { RoundsData, RunnerBot } from "../../lib/discovery/use-discovery";

/** What a round looks for, in a few words: the description, the industry or technology, and the place. */
function summaryOf(round: Round): string {
  const { segment, query, industry, technology, city, cities, state } = round.criteria;
  const what = segmentById(segment)?.pt ?? query ?? industry ?? technology;
  const places = [city, ...(cities ?? [])].filter(Boolean).join(", ");
  return [what, places, state].filter(Boolean).join(" · ");
}

export function useRoundLabels() {
  const { t } = useLingui();
  const status = (round: Round): { text: string; problem: boolean } | null => {
    if (round.runRequested) {
      return { text: round.running ? t`Searching…` : t`Waiting to run`, problem: false };
    }
    switch (round.lastRunStatus) {
      case "ok":
      case "empty": {
        const found = round.lastRunFound;
        const seen = round.lastRunStats;
        // What the run really cost: the companies delivered, and what was given back for the rest.
        const charged = seen?.creditsCharged;
        const refunded = seen?.creditsRefunded ?? 0;
        const spent =
          charged === undefined
            ? ""
            : refunded > 0
              ? ` · ${t`${charged} credits (${refunded} given back)`}`
              : ` · ${t`${charged} credits`}`;
        if (found > 0) {
          return {
            text:
              (found === 1
                ? t`Last run: ${found} new company`
                : t`Last run: ${found} new companies`) + spent,
            problem: false,
          };
        }
        // Nothing new, but the run found companies the workspace already had: they were moved to this search.
        if (seen?.known && seen.known > 0) {
          const known = seen.known;
          return {
            text:
              known === 1
                ? t`${known} already-known company was updated in this search`
                : t`${known} already-known companies were updated in this search`,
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
        if (seen && seen.inPlace > 0 && seen.confirmed === 0) {
          const inPlace = seen.inPlace;
          return {
            text: t`Nothing found: ${inPlace} in the place, none matched the registry filters`,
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
  const line = (round: Round) =>
    [summaryOf(round), t`${round.maxResults} companies`].filter(Boolean).join(" · ");
  return { status, line };
}

function Status({ round }: { round: Round }) {
  const labels = useRoundLabels();
  const status = labels.status(round);
  if (!status) return null;
  return (
    <span className={status.problem ? "text-xs text-warning" : "text-xs text-muted-foreground"}>
      {status.text}
    </span>
  );
}

/**
 * Hands a search to a bot: the person picks the bot, then sends. The bot then shows a card with the cost to confirm.
 */
export function RunWithBot({
  round,
  bots,
  onRun,
}: {
  round: Round;
  bots: RunnerBot[];
  onRun: (botId: string) => Promise<void>;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [botId, setBotId] = useState<string | null>(
    bots.length === 1 ? (bots[0]?.id ?? null) : null,
  );
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  if (bots.length === 0) return null;

  async function send() {
    if (!botId || sending) return;
    setSending(true);
    setFailed(false);
    try {
      await onRun(botId);
      setOpen(false);
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        disabled={round.runRequested}
        render={<Button size="sm" className="w-full" />}
      >
        <Play aria-hidden="true" />
        <Trans>Run with…</Trans>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 gap-3 p-3">
        <p className="text-sm font-medium">{t`Which bot runs “${round.name}”?`}</p>
        <RadioGroup
          aria-label={t`Bot`}
          value={botId ?? ""}
          onValueChange={(value) => setBotId(String(value))}
          className="gap-1"
        >
          {bots.map((bot) => (
            // biome-ignore lint/a11y/noLabelWithoutControl: the wrapped RadioGroupItem is the control.
            <label
              key={bot.id}
              className={cn(
                "flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-muted",
                botId === bot.id && "bg-muted",
              )}
            >
              <RadioGroupItem value={bot.id} aria-label={bot.name} />
              <BotAvatar color={bot.color} avatarSet={bot.avatarSet} identity={bot.id} size={22} />
              <span className="truncate text-sm">{bot.name}</span>
            </label>
          ))}
        </RadioGroup>
        {failed ? (
          <p role="alert" className="text-[13px] text-destructive">
            <Trans>Couldn't do that. Try again.</Trans>
          </p>
        ) : null}
        <Button size="sm" disabled={!botId || sending} onClick={() => void send()}>
          <Trans>Send</Trans>
        </Button>
      </PopoverContent>
    </Popover>
  );
}

/** The saved search being looked at: what it looks for, how its last run went, and running it with a bot. */
export function ActiveSearch({
  round,
  bots,
  onRun,
  onClose,
}: {
  round: Round;
  bots: RunnerBot[];
  onRun: (botId: string) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const labels = useRoundLabels();
  return (
    <section
      aria-label={round.name}
      className="flex flex-col gap-2.5 rounded-xl border border-border bg-card p-3"
    >
      <div className="flex items-start gap-2">
        <Bookmark aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">{round.name}</span>
          <span className="text-xs text-muted-foreground">{labels.line(round)}</span>
          <Status round={round} />
        </div>
        <Button size="icon-xs" variant="ghost" aria-label={t`Close search`} onClick={onClose}>
          <X aria-hidden="true" />
        </Button>
      </div>
      <RunWithBot round={round} bots={bots} onRun={onRun} />
    </section>
  );
}

/**
 * The saved searches, behind one button: each says what it looks for and how its last run went, and opens on a click.
 * Each can be turned on or off, or deleted, from the list.
 */
export function SavedSearches({
  data,
  selectedId,
  onSelect,
  onRun,
}: {
  data: RoundsData;
  selectedId: string | null;
  onSelect: (round: Round) => void;
  onRun?: (round: Round) => void;
}) {
  const { t } = useLingui();
  const labels = useRoundLabels();
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const count = data.rounds.length;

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
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="outline" size="sm" className="w-full justify-between" />}
      >
        <span className="flex items-center gap-2">
          <Bookmark aria-hidden="true" />
          <Trans>Saved searches</Trans>
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 gap-1 p-1.5">
        {!data.loading && count === 0 ? (
          <p className="px-2 py-3 text-sm text-muted-foreground">
            <Trans>No saved searches</Trans>
          </p>
        ) : (
          <ul className="flex max-h-96 flex-col overflow-auto">
            {data.rounds.map((round) => (
              <li
                key={round.id}
                className={cn(
                  "flex items-start gap-2 rounded-lg px-2 py-2",
                  selectedId === round.id ? "bg-muted" : "hover:bg-muted/60",
                )}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelect(round);
                    setOpen(false);
                  }}
                  className="flex min-w-0 flex-1 flex-col text-left"
                >
                  <span className="truncate text-sm font-medium">{round.name}</span>
                  <span className="text-xs text-muted-foreground">{labels.line(round)}</span>
                  <Status round={round} />
                  {failedId === round.id ? (
                    <span role="alert" className="text-[13px] text-destructive">
                      <Trans>Couldn't do that. Try again.</Trans>
                    </span>
                  ) : null}
                </button>
                {onRun ? (
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    disabled={busyId !== null}
                    aria-label={t`Run ${round.name}`}
                    onClick={() => {
                      onRun(round);
                      setOpen(false);
                    }}
                  >
                    <Play aria-hidden="true" className="size-3.5" />
                  </Button>
                ) : null}
                <Button
                  size="icon-xs"
                  variant="ghost"
                  disabled={busyId !== null}
                  aria-label={t`Delete ${round.name}`}
                  onClick={() => void act(round.id, () => data.remove(round.id))}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
