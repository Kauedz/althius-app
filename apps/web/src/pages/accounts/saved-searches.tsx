import type { DiscoveryCriteria, Round } from "@althius/contracts";
import { metroRegionOf, segmentById } from "@althius/contracts";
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
import { Bookmark, BookmarkPlus, Play, Trash2, X } from "lucide-react";
import { useState } from "react";
import { IconTooltip } from "../../components/IconTooltip";
import type { RoundsData, RunnerBot } from "../../lib/discovery/use-discovery";

/** What a round looks for, in a few words: the description, the industry or technology, and the place. */
function summaryOf(round: Round): string {
  const { segment, query, industry, technology, city, cities, state } = round.criteria;
  const what = segmentById(segment)?.pt ?? query ?? industry ?? technology;
  const places = [city, ...(cities ?? [])].filter(Boolean).join(", ");
  return [what, places, state].filter(Boolean).join(" · ");
}

/** The reason that left the most companies out, when the run told. */
function topCut(
  left: Record<string, number> | undefined,
): { reason: string; count: number } | null {
  const [reason, count] =
    Object.entries(left ?? {})
      .filter(([, value]) => value > 0)
      .sort((a, b) => b[1] - a[1])[0] ?? [];
  return reason && count ? { reason, count } : null;
}

/** The first city a round names, where a short run can widen from. */
function firstCity(criteria: DiscoveryCriteria): string | undefined {
  return criteria.city ?? criteria.cities?.[0];
}

/** The one change a short run suggests, and the criteria it runs with. */
export type RoundNextStep = { label: string; criteria: DiscoveryCriteria };

export function useRoundLabels() {
  const { t } = useLingui();
  /** What a running search is doing, in words: where it looks, or that it checks the registry. */
  const running = (round: Round): string => {
    if (!round.running) return t`Waiting to run`;
    const seen = round.lastRunStats;
    if (seen?.stage === "registry" || seen?.stage === "match") {
      return t`Checking the registry…`;
    }
    if (seen?.stage === "validate") return t`Applying filters…`;
    if (seen?.stage === "scrape") {
      return seen.place ? t`Searching companies for ${seen.place}…` : t`Searching companies…`;
    }
    if (seen?.stage === "map" && seen.place) {
      // Several cities at once are the neighbors of the one named.
      if (seen.place.includes(",")) return t`Looking in the nearby cities…`;
      const place = seen.place;
      return t`Looking for companies in ${place}…`;
    }
    return t`Searching…`;
  };
  /** A short run in a few words: how many of the number asked came (at least the `shown` ones on screen). */
  const short = (round: Round, shown = 0): string | null => {
    if (round.runRequested || (round.lastRunStatus !== "ok" && round.lastRunStatus !== "empty")) {
      return null;
    }
    const found = Math.max(shown, round.lastRunFound + (round.lastRunStats?.known ?? 0));
    const max = round.maxResults;
    if (found >= max) return null;
    return found === 0 ? t`Found none of ${max}` : t`Found ${found} of ${max}`;
  };
  /**
   * The one next step for a short run: widen to the metropolitan region when the search kept to its cities, else
   * loosen the filter that left the most companies out. None when nothing simple would help.
   */
  const nextStep = (round: Round, shown = 0): RoundNextStep | null => {
    if (!short(round, shown)) return null;
    const { criteria } = round;
    const region = metroRegionOf(firstCity(criteria), criteria.state);
    if (criteria.strictPlace && region) {
      const { strictPlace: _kept, ...rest } = criteria;
      const name = region.name;
      return { label: t`Widen to ${name}`, criteria: rest as DiscoveryCriteria };
    }
    // The reasons that left companies out, most first: the first one a filter of the search caused is loosened.
    const reasons = Object.entries(round.lastRunStats?.left ?? {})
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([reason]) => reason);
    for (const reason of reasons) {
      if (reason === "size" && criteria.sizes?.length) {
        const { sizes: _sizes, ...rest } = criteria;
        return { label: t`Include every size`, criteria: rest as DiscoveryCriteria };
      }
      if (reason === "no_site" && criteria.hasWebsite) {
        const { hasWebsite: _site, ...rest } = criteria;
        return {
          label: t`Include companies without a website`,
          criteria: rest as DiscoveryCriteria,
        };
      }
      if (
        (reason === "rating" || reason === "reviews") &&
        (criteria.minRating !== undefined || criteria.minReviews !== undefined)
      ) {
        const { minRating: _rating, minReviews: _reviews, ...rest } = criteria;
        return { label: t`Remove the minimum rating`, criteria: rest as DiscoveryCriteria };
      }
    }
    return null;
  };
  const sourceFailureLabel = (code: string): string => {
    switch (code) {
      case "meta_ad_library_blocked":
        return t`The Meta Ad Library could not be read from this server. Add an official Ad Library API token to find companies running ads.`;
      case "meta_ad_library_token_unverified":
      case "Token do Meta sem acesso à Biblioteca: conclua a verificação em facebook.com/ads/library/api":
        return t`Token do Meta sem acesso à Biblioteca: conclua a verificação em facebook.com/ads/library/api`;
      case "meta_ad_library_empty":
        return t`No companies running Meta ads were found for these filters.`;
      case "google_ads_transparency_unavailable":
        return t`The Google Ads Transparency Center could not be read from this server.`;
      case "linkedin_ads_unavailable":
        return t`LinkedIn ads discovery is not available yet.`;
      case "signal_source_missing":
        return t`This signal has no search source in this deployment.`;
      case "jobs_source_missing":
        return t`The job listings source is not set up in this deployment.`;
      default:
        return t`Nothing found with these filters in the chosen place`;
    }
  };

  const status = (round: Round): { text: string; problem: boolean } | null => {
    if (round.runRequested) {
      return { text: running(round), problem: false };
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
        // The filter that left the most companies out, so a short or empty run says what to loosen.
        const cut = topCut(seen?.left);
        const cutText = cut ? leftLabel(cut.reason, cut.count) : undefined;
        if (found > 0) {
          return {
            text:
              (found === 1
                ? t`Last run: ${found} new company`
                : t`Last run: ${found} new companies`) +
              (found < round.maxResults && cutText ? ` · ${cutText}` : "") +
              spent,
            problem: false,
          };
        }
        if (seen?.sourceFailure) {
          return { text: sourceFailureLabel(seen.sourceFailure), problem: true };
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
        // Nothing new: say which filter left the companies out, so the person knows what to change.
        if (seen && seen.returned > 0 && cutText) {
          const returned = seen.returned;
          return { text: t`Nothing found: of ${returned} listed, ${cutText}`, problem: false };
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
        return { text: t`Nothing found with these filters in the chosen place`, problem: false };
      }
      case "no_credits":
        return { text: t`Out of credits`, problem: true };
      case "no_key":
        return { text: t`Search service not set up`, problem: true };
      case "limit":
        return { text: t`Monthly data limit reached`, problem: true };
      case "error":
        return { text: t`Last run failed`, problem: true };
      default:
        return null;
    }
  };
  /** What a reason for leaving companies out reads as, with how many it left out. */
  const leftLabel = (reason: string, count: number): string | undefined => {
    switch (reason) {
      case "no_site":
        return t`${count} had no website`;
      case "rating":
        return t`${count} had a lower rating than asked`;
      case "reviews":
        return t`${count} had fewer reviews than asked`;
      case "not_in_registry":
        return t`${count} could not be confirmed in the registry`;
      case "size":
        return t`${count} are registered with another size`;
      case "simples":
        return t`${count} did not fit the Simples filter`;
      case "mei":
        return t`${count} did not fit the MEI filter`;
      case "opened":
        return t`${count} opened outside the dates asked`;
      case "branch":
        return t`${count} are not the kind of office asked`;
      case "activity":
        return t`${count} have another activity`;
      case "place":
        return t`${count} are outside the chosen place`;
      case "known":
        return t`${count} are already in your workspace`;
      case "closed":
        return t`${count} are closed at the registry`;
      default:
        return undefined;
    }
  };
  const line = (round: Round) =>
    [summaryOf(round), t`${round.maxResults} companies`].filter(Boolean).join(" · ");
  return { status, line, short, nextStep };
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
  onRunDirect,
  onClose,
}: {
  round: Round;
  bots: RunnerBot[];
  onRun: (botId: string) => Promise<void>;
  onRunDirect?: () => void | Promise<void>;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const labels = useRoundLabels();
  return (
    <section aria-label={round.name} className="ui-card flex flex-col gap-2.5 p-3">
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
      {onRunDirect ? (
        <Button
          size="sm"
          className="w-full"
          disabled={round.runRequested}
          onClick={() => void onRunDirect()}
        >
          <Play aria-hidden="true" />
          {round.runRequested ? <Trans>Searching…</Trans> : <Trans>Start search</Trans>}
        </Button>
      ) : (
        <RunWithBot round={round} bots={bots} onRun={onRun} />
      )}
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
  onSave,
}: {
  data: RoundsData;
  selectedId: string | null;
  onSelect: (round: Round) => void;
  onRun?: (round: Round) => void;
  /** Saves the choices made; absent while they describe no search. */
  onSave?: (() => void) | undefined;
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
      <IconTooltip label={t`Saved searches`}>
        <PopoverTrigger
          render={<Button variant="outline" size="icon-sm" aria-label={t`Saved searches`} />}
        >
          <Bookmark aria-hidden="true" />
        </PopoverTrigger>
      </IconTooltip>
      <PopoverContent align="start" className="w-80 gap-1 p-1.5">
        {onSave ? (
          <Button
            size="sm"
            variant="ghost"
            className="justify-start"
            onClick={() => {
              setOpen(false);
              onSave();
            }}
          >
            <BookmarkPlus aria-hidden="true" />
            <Trans>Save search</Trans>
          </Button>
        ) : null}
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
                  "flex items-start gap-2 rounded-[8px] px-2 py-2 transition-colors duration-[120ms] motion-reduce:transition-none",
                  selectedId === round.id ? "bg-foreground/[0.07]" : "hover:bg-foreground/[0.04]",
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
