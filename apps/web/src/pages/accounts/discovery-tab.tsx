import type { Candidate, DiscoveryFunnel, Round } from "@althius/contracts";
import {
  applyDiscoveryDefaults,
  biggestFunnelLoss,
  discoveryCredits,
  discoverySearchAgentContext,
  filtersToSearchRequest,
  isReviewCandidate,
  segmentById,
} from "@althius/contracts";
import { newClientId } from "@althius/core";
import type { RoleCnaeCheck } from "@althius/core/signal-catalog";
import { checkRoleCnaePlausibility, discoveryChoices } from "@althius/core/signal-catalog";
import {
  BotAvatar,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  RadioGroup,
  RadioGroupItem,
  Spinner,
  toast,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { Bot, List, Map as MapIcon, PanelLeft, SlidersHorizontal } from "lucide-react";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IconTooltip } from "../../components/IconTooltip";
import { preconnectMapHost } from "../../components/maps/map-host";
import { OverLimitDialog } from "../../components/OverLimitDialog";
import type { DiscoveryFilters } from "../../lib/discovery/filters";
import {
  anyFilter,
  criteriaOf,
  describesSearch,
  filtersOf,
  fits,
  NO_FILTERS,
  validateDiscoveryFilters,
} from "../../lib/discovery/filters";
import {
  overLimitMessage,
  useDiscovery,
  useLgpd,
  useRounds,
  useSearchRunner,
} from "../../lib/discovery/use-discovery";
import { lazyComponent } from "../../lib/preload-recovery";
import { useSpaceQueries } from "../../lib/query";
import { rpc } from "../../lib/rpc";
import { BotDock } from "./bot-dock";
import { byRankedScore } from "./candidate-evidence";
import { CnpjLookup } from "./cnpj-lookup";
import type { CandidateActions, CompanyPanelEmptyState } from "./company-panel";
import { CompanyPanel } from "./company-panel";
import { DiscoveryFiltersPanel } from "./discovery-filters";
import { DiscoveryProfileCard } from "./discovery-profile";
import { DiscoveryProgress, DiscoveryResultTabs } from "./discovery-progress";
import { DiscoveryQueryChips, type DiscoveryQueryChipsHandle } from "./discovery-query-chips";
import { ExclusionsSheet } from "./exclusions-sheet";
import { LgpdDialog } from "./lgpd-dialog";
import { SaveSearchDialog } from "./save-search-dialog";
import { ActiveSearch, SavedSearches, useRoundLabels } from "./saved-searches";
import { SearchLauncher } from "./search-launcher";
import { usePins } from "./use-pins";

// The map library is large and only this tab draws a map, so it comes when the tab opens and not with the app.
const DiscoveryMap = lazyComponent(() =>
  import("./discovery-map").then((module) => module.DiscoveryMap),
);

const TERM_REQUIRED = "LGPD_ACCEPTANCE_REQUIRED";

const WIDE = "(min-width: 1024px)";

function FunnelPanel({ funnel }: { funnel: DiscoveryFunnel }) {
  const { t } = useLingui();
  const rows = [
    { label: t`Scraped`, value: funnel.scraped },
    { label: t`Outside the dates`, value: funnel.dateCut },
    { label: t`Outside the place`, value: funnel.placeCut },
    { label: t`With a matching title`, value: funnel.titleOk },
    { label: t`In the sector`, value: funnel.sectorOk },
    { label: t`Matched in the registry`, value: funnel.matched },
    { label: t`Shown`, value: funnel.shown },
  ];
  const sourceName = (name: string) => {
    switch (name) {
      case "map":
        return t`Map`;
      case "jobs":
        return t`Jobs`;
      case "ads":
        return t`Ads`;
      case "registry":
        return t`Registry`;
      case "public_tenders":
        return t`Public tenders`;
      case "public_financing":
        return t`Public financing`;
      case "data":
        return t`Data service`;
      default:
        return name;
    }
  };
  const statusName = (status: string) => {
    switch (status) {
      case "ok":
        return t`ok`;
      case "empty":
        return t`empty`;
      case "error":
        return t`error`;
      case "skipped":
        return t`skipped`;
      default:
        return status;
    }
  };
  const lossName = (loss: ReturnType<typeof biggestFunnelLoss>) => {
    switch (loss) {
      case "source_error":
        return t`a source error`;
      case "no_postings":
        return t`the sources listed no postings`;
      case "date":
        return t`the date filter`;
      case "place":
        return t`the place filter`;
      case "title":
        return t`the title filter`;
      case "sector":
        return t`the sector filter`;
      case "registry":
        return t`registry matching`;
      case "shown":
        return t`the shown limit`;
      case "no_site":
        return t`companies without a website`;
      case "rating":
        return t`the rating filter`;
      case "reviews":
        return t`the reviews filter`;
      case "not_in_registry":
        return t`registry confirmation`;
      case "size":
        return t`the company size filter`;
      case "simples":
        return t`the Simples Nacional filter`;
      case "mei":
        return t`the MEI filter`;
      case "branch":
        return t`the branch filter`;
      case "activity":
        return t`the activity filter`;
      case "closed":
        return t`closed companies`;
      case "known":
        return t`companies already in the workspace`;
      case "filter":
        return t`a source filter`;
    }
  };
  return (
    <div className="rounded-md border border-border bg-muted/40 p-3 text-[12px]">
      <p className="font-medium">{t`Last run funnel`}</p>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
        {rows.map((row) => (
          <div className="flex justify-between gap-2" key={row.label}>
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="font-medium tabular-nums">{row.value}</dd>
          </div>
        ))}
      </dl>
      {funnel.shown === 0 ? (
        <p className="mt-2 text-muted-foreground">
          {t`Biggest loss: ${lossName(biggestFunnelLoss(funnel))}.`}
        </p>
      ) : null}
      {funnel.actors.length > 0 ? (
        <div className="mt-2 border-t border-border pt-2">
          <p className="font-medium">{t`Sources`}</p>
          <div className="mt-1 flex flex-col gap-1">
            {funnel.actors.map((actor, index) => (
              <div className="flex justify-between gap-2" key={`${actor.name}-${index.toString()}`}>
                <span className="text-muted-foreground">{sourceName(actor.name)}</span>
                <span className="text-right tabular-nums">
                  {actor.rows} · {statusName(actor.status)} · {(actor.seconds ?? 0).toFixed(2)}s
                  {actor.costMicros !== undefined
                    ? ` · $${(actor.costMicros / 1_000_000).toFixed(2)}`
                    : ""}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Whether the screen is wide enough for the panel to float over the map. */
function useWide() {
  const query = () => typeof window !== "undefined" && window.matchMedia?.(WIDE).matches === true;
  const [wide, setWide] = useState(query);
  useEffect(() => {
    const media = window.matchMedia?.(WIDE);
    if (!media) return;
    const update = () => setWide(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return wide;
}

/**
 * Discovery as a map: on the left a narrow column with the choices that describe a search and narrow what was found,
 * and above them the search, the saved searches and every filter at once; the rest is a street map with a pin on each
 * company; floating over it the companies, grouped by niche, to open, tick and send to Accounts, and the bot a search
 * was handed to, at work, without leaving the map. Sending needs the term; excluding drops the company and its branches
 * for good. Company data only; no person appears here.
 */
export function DiscoveryTab({
  onOpenAccount,
  onOpenBot,
  initialSignal,
  initialCnaes,
  initialState,
  initialQuery,
}: {
  onOpenAccount: (accountId: string) => void;
  /** Goes to the whole chat with the bot a search was handed to. */
  onOpenBot: (botId: string) => void;
  initialSignal?: string | undefined;
  /** The activities and the state to start from, as the onboarding chose them. */
  initialCnaes?: string[] | undefined;
  initialState?: string | undefined;
  /** Free text from outside, e.g. "Buscar pelo ICP" on the Memória page. */
  initialQuery?: string | undefined;
}) {
  const { t, i18n } = useLingui();
  const rounds = useRounds();
  const [overLimit, setOverLimit] = useState<{ message: string; id: string; cost: number } | null>(
    null,
  );
  const queries = useSpaceQueries();
  // Until the first import of the Federal Revenue data finishes, a search by activity has nothing to read.
  const registry = useQuery(queries.discovery.registryBase.queryOptions());
  const registryLoading = registry.isSuccess && registry.data.states.length === 0;
  // The bot a search was handed to, and its message: the conversation from there on shows beside the map.
  const [dock, setDock] = useState<{ botId: string; sinceSeq: number } | null>(null);
  const [dockMinimized, setDockMinimized] = useState(false);
  const [botWorking, setBotWorking] = useState(false);
  const [startingDirect, setStartingDirect] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filtersRailOpen, setFiltersRailOpen] = useState(true);
  const [customizeBotId, setCustomizeBotId] = useState<string | null>(null);
  // The companies can fold into a corner so the map shows whole; opening one brings them back.
  const [listMinimized, setListMinimized] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [resultTab, setResultTab] = useState<"qualified" | "review">("qualified");
  const [phraseNow, setPhraseNow] = useState(() => Date.now());
  // While a search runs, its companies show as they are confirmed; when it finishes, the rest are read in.
  const waiting = rounds.rounds.some((round) => round.runRequested) || startingDirect || botWorking;
  const discovery = useDiscovery({ live: waiting });
  const lgpd = useLgpd("discovery_send");
  const runner = useSearchRunner();
  const roundLabels = useRoundLabels();
  const wide = useWide();
  // The map's tiles come from another host: open the connection while the map's code is still loading.
  useEffect(preconnectMapHost, []);
  const wasWaiting = useRef(false);
  useEffect(() => {
    if (wasWaiting.current && !waiting) void discovery.reload();
    wasWaiting.current = waiting;
  }, [waiting, discovery.reload]);
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => setPhraseNow(Date.now()), 3200);
    return () => window.clearInterval(timer);
  }, [waiting]);
  const [filters, setFilters] = useState<DiscoveryFilters>(() => ({
    ...NO_FILTERS,
    ...(initialSignal ? { signal: initialSignal } : {}),
    ...(initialCnaes && initialCnaes.length > 0 ? { cnaes: initialCnaes.slice(0, 10) } : {}),
    ...(initialState ? { state: initialState } : {}),
    ...(initialQuery ? { query: initialQuery.slice(0, 200) } : {}),
  }));
  const [queryDraft, setQueryDraft] = useState("");
  const filtersForSearch: DiscoveryFilters = {
    ...filters,
    query: filters.query.trim() || queryDraft.trim(),
  };
  const [roundId, setRoundId] = useState<string | null>(null);
  // Read from the list, so its last run and whether it waits to run stay current.
  const round = rounds.rounds.find((item) => item.id === roundId) ?? null;
  const [exactCount, setExactCount] = useState(10);
  const [saveOpen, setSaveOpen] = useState(false);
  // "Personalizar filtros": the person's own description of the companies, sent with the search.
  const [customProfile, setCustomProfile] = useState("");
  const [blockedCheck, setBlockedCheck] = useState<RoleCnaeCheck | null>(null);
  const plausibility = useMemo(
    () =>
      checkRoleCnaePlausibility({
        signal: filters.signal,
        roles: filters.roles,
        cnaes: filters.cnaes,
        segment: filters.segment,
      }),
    [filters],
  );
  const shownPlausibility = plausibility?.status === "implausible" ? plausibility : blockedCheck;
  const filterValidation = useMemo(() => validateDiscoveryFilters(filters), [filters]);
  const chosenCustomizeBot = customizeBotId ?? runner.bots[0]?.id ?? null;

  // Notify once when the active round finishes running so empty or errored searches never go silent.
  const activeRoundWasRunning = useRef(false);
  const notifiedRunKey = useRef<string | null>(null);
  useEffect(() => {
    if (!round) {
      activeRoundWasRunning.current = false;
      return;
    }
    if (round.runRequested) {
      activeRoundWasRunning.current = true;
      return;
    }
    if (!activeRoundWasRunning.current || !round.lastRunStatus) return;
    activeRoundWasRunning.current = false;
    const key = `${round.id}:${round.lastRunAt ?? ""}:${round.lastRunStatus}`;
    if (notifiedRunKey.current === key) return;
    notifiedRunKey.current = key;
    const status = roundLabels.status(round);
    if (!status) return;
    if (status.problem) toast.error(status.text);
    else if (round.lastRunFound === 0 && !(round.lastRunStats?.known ?? 0))
      toast.warning(status.text);
    else toast.success(status.text);
  }, [round, roundLabels]);

  const chipsRef = useRef<DiscoveryQueryChipsHandle>(null);

  async function startDirectSearch(options?: {
    targetRound?: Round | null;
    proceedDespiteImplausible?: boolean;
    overrideFilters?: DiscoveryFilters;
  }) {
    const targetRound = options?.targetRound;
    const proceedDespiteImplausible = options?.proceedDespiteImplausible ?? false;
    let overrideFilters = options?.overrideFilters;
    if (!overrideFilters && !targetRound) {
      const committed = chipsRef.current?.commitDraft();
      if (committed !== undefined && committed !== filters.query) {
        overrideFilters = { ...filters, query: committed };
      }
    }
    const roundToUse = overrideFilters ? null : (targetRound ?? round);
    const searchFilters =
      overrideFilters ?? (targetRound ? filtersOf(targetRound.criteria) : filters);
    const validation = validateDiscoveryFilters(searchFilters);
    if (!validation.valid) {
      toast.error(validation.message);
      return;
    }
    const searchPlausibility = checkRoleCnaePlausibility({
      signal: searchFilters.signal || undefined,
      roles: searchFilters.roles,
      cnaes: searchFilters.cnaes,
      segment: searchFilters.segment || undefined,
    });
    if (searchPlausibility?.status === "implausible" && !proceedDespiteImplausible) {
      setBlockedCheck(searchPlausibility);
      return;
    }
    setBlockedCheck(null);

    const criteria = applyDiscoveryDefaults(
      roundToUse ? roundToUse.criteria : criteriaOf(searchFilters),
    );
    const maxResults = roundToUse?.maxResults ?? exactCount;
    const cost = discoveryCredits({ requested: maxResults, criteria }).estimate;
    setStartingDirect(true);
    try {
      let id = roundToUse?.id;
      if (!id) {
        const segment = segmentById(searchFilters.segment);
        const signalChoice = discoveryChoices().find((c) => c.id === searchFilters.signal);
        const labelParts = [
          searchFilters.query.trim() ||
            (segment
              ? i18n.locale?.startsWith("en")
                ? segment.industry
                : segment.pt
              : searchFilters.cnaes.length > 0
                ? `CNAE ${searchFilters.cnaes.slice(0, 2).join(", ")}`
                : signalChoice?.name),
          searchFilters.cities.length > 0
            ? searchFilters.cities.slice(0, 2).join(", ")
            : searchFilters.state || undefined,
        ].filter(Boolean);
        const created = await rounds.create({
          name: (labelParts.join(" · ") || t`Discovery search`).slice(0, 80),
          criteria,
          frequency: "manual",
          maxResults,
          enabled: true,
        });
        id = created.id;
        setRoundId(created.id);
      }
      activeRoundWasRunning.current = true;
      try {
        await rounds.run(id, cost);
      } catch (error) {
        const message = overLimitMessage(error);
        if (message === null) throw error;
        // Past the person's own monthly limit: ask first, and run it only if they say so.
        activeRoundWasRunning.current = false;
        setOverLimit({ message, id, cost });
        return;
      }
      toast.info(t`Search started — companies will appear on the map as they are confirmed.`);
      await discovery.reload();
    } catch {
      activeRoundWasRunning.current = false;
      toast.error(t`Could not start search`);
    } finally {
      setStartingDirect(false);
    }
  }
  async function runOverLimit() {
    const pending = overLimit;
    setOverLimit(null);
    if (!pending) return;
    setStartingDirect(true);
    activeRoundWasRunning.current = true;
    try {
      await rounds.run(pending.id, pending.cost, true);
      toast.info(t`Search started — companies will appear on the map as they are confirmed.`);
      await discovery.reload();
    } catch {
      activeRoundWasRunning.current = false;
      toast.error(t`Could not start search`);
    } finally {
      setStartingDirect(false);
    }
  }
  const startDirectSearchRef = useRef(startDirectSearch);
  startDirectSearchRef.current = startDirectSearch;

  async function startSearch(
    botId: string,
    targetRound?: Round | null,
    proceedDespiteImplausible = false,
  ) {
    const roundToUse = targetRound ?? round;
    const searchFilters = targetRound ? filtersOf(targetRound.criteria) : filters;
    const segment = segmentById(searchFilters.segment);
    const segmentLabel = segment
      ? i18n.locale?.startsWith("en")
        ? segment.industry
        : segment.pt
      : undefined;
    const signalChoice = discoveryChoices().find((c) => c.id === searchFilters.signal);
    const signalLabel = signalChoice?.name;

    const request = filtersToSearchRequest(searchFilters, {
      exactCount: roundToUse?.maxResults ?? exactCount,
      segmentLabel,
      signalLabel,
      ...(roundToUse ? { savedSearchId: roundToUse.id, savedSearchName: roundToUse.name } : {}),
      alreadyConfirmed: true,
      proceedDespiteImplausible,
      customProfile,
      excludeAlreadyInAccounts: true,
      excludeDismissedAndSimilar: true,
    });

    const searchPlausibility = checkRoleCnaePlausibility({
      signal: request.signalId,
      roles: request.jobRoles,
      cnaes: request.cnaes,
      segment: request.segmentId,
    });
    if (searchPlausibility?.status === "implausible") {
      if (!proceedDespiteImplausible) {
        setBlockedCheck(searchPlausibility);
        return;
      }
    } else {
      setBlockedCheck(null);
    }

    const count = request.exactCount;
    const parts: string[] = [t`${count} companies`];
    if (request.state) {
      if (request.cities?.length) {
        parts.push(`${request.state} (${request.cities.join(", ")})`);
      } else {
        parts.push(request.state);
      }
    } else if (request.cities?.length) {
      parts.push(request.cities.join(", "));
    }
    if (request.segmentLabel) {
      parts.push(request.segmentLabel);
    } else if (request.query) {
      parts.push(request.query);
    }
    if (request.jobRoles?.length) {
      const roles = request.jobRoles.join(", ");
      parts.push(t`${roles} job openings`);
    } else if (request.signalLabel) {
      parts.push(request.signalLabel);
    } else if (request.cnaes?.length) {
      const cnaes = request.cnaes.join(", ");
      parts.push(t`CNAE ${cnaes}`);
    }
    const detail = parts.join(" · ");
    const text = t`Search: ${detail}`;

    const sent = await rpc.threads.send({
      botId,
      text,
      agentContext: discoverySearchAgentContext(request),
      // The click, with what the button showed: the server turns it into the proof the cost card is skipped on.
      spendConfirmation: {
        kind: "discovery",
        credits: discoveryCredits({ requested: count, criteria: criteriaOf(searchFilters) })
          .estimate,
      },
      clientNonce: newClientId(),
    });
    // The person stays on the map; the bot works beside it.
    setDock({ botId, sinceSeq: sent?.seq ?? 0 });
    setDockMinimized(false);
  }
  function changeFilters(next: DiscoveryFilters) {
    // Changing the choices makes another search than the saved one.
    setRoundId(null);
    setBlockedCheck(null);
    setFilters(next);
  }
  const dockBot = dock ? runner.bots.find((bot) => bot.id === dock.botId) : undefined;
  const closeDock = useCallback(() => {
    setDock(null);
    setBotWorking(false);
  }, []);

  // The ids waiting for the term to be agreed to; sending goes on with them once it is.
  const [asking, setAsking] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | undefined>(undefined);

  const belongsToRound = (candidate: Candidate, target: Round) =>
    candidate.roundId === target.id || candidate.reason === target.name;
  const shown = discovery.candidates
    .filter((candidate) => {
      if (round) {
        if (!belongsToRound(candidate, round)) return false;
        // Never hide companies delivered by this round's open-source fallback due to signal mismatch.
        return fits(candidate, { ...filters, signal: "" });
      }
      return fits(candidate, filters);
    })
    .sort(byRankedScore);
  const reviewCandidates = shown.filter((candidate) => isReviewCandidate(candidate.profile));
  const qualifiedCandidates = shown.filter(
    (candidate) =>
      !isReviewCandidate(candidate.profile) &&
      candidate.profile?.qualification?.bucket !== "rejected",
  );
  const visible = resultTab === "review" ? reviewCandidates : qualifiedCandidates;
  const stats = round?.lastRunStats;
  const analyzedCount = stats?.analyzed ?? shown.length;
  const approvedCount = stats?.added ?? qualifiedCandidates.length;
  const rejectedCount = stats?.rejected ?? 0;
  const pendingCount = stats?.review ?? reviewCandidates.length;
  // How many of the companies found are head offices and how many branches, whatever the choice on that is.
  const branchCounts = (() => {
    const counts = { matriz: 0, filial: 0 };
    for (const candidate of discovery.candidates) {
      if (round) {
        if (!belongsToRound(candidate, round)) continue;
        if (!fits(candidate, { ...filters, branch: "", signal: "" })) continue;
      } else if (!fits(candidate, { ...filters, branch: "" })) {
        continue;
      }
      const branch = candidate.profile?.branch;
      if (branch) counts[branch] += 1;
    }
    return counts;
  })();
  const { pins, pinned } = usePins(shown);
  const opened = discovery.candidates.find((candidate) => candidate.id === openId);
  const listFolded = wide && showMap && listMinimized && !opened;
  const count = shown.length;

  const roundStatus = round ? roundLabels.status(round) : null;
  const roundNextStep = round ? roundLabels.nextStep(round, count) : null;
  const emptyState = useMemo<CompanyPanelEmptyState | undefined>(() => {
    if (discovery.loading) return undefined;
    if (waiting) {
      return { title: t`Searching for companies…` };
    }
    if (round && roundStatus) {
      return {
        title: roundStatus.text,
        ...(round.lastRunStatus === "no_credits"
          ? { description: t`Add credits to run new company searches.` }
          : {}),
        problem: roundStatus.problem,
        ...(roundNextStep
          ? {
              actionLabel: roundNextStep.label,
              onAction: () => {
                const nextFilters = filtersOf(roundNextStep.criteria);
                changeFilters(nextFilters);
                void startDirectSearchRef.current({ overrideFilters: nextFilters });
              },
            }
          : anyFilter(filters)
            ? {
                actionLabel: t`Clear filters`,
                onAction: () => {
                  setRoundId(null);
                  setBlockedCheck(null);
                  setFilters(NO_FILTERS);
                },
              }
            : {}),
      };
    }
    if (anyFilter(filters) && discovery.candidates.length > 0) {
      const hiddenCount = discovery.candidates.length;
      return {
        title: t`No companies match these filters`,
        description:
          hiddenCount === 1
            ? t`1 company is hidden by your current filters.`
            : t`${hiddenCount} companies are hidden by your current filters.`,
        actionLabel: t`Clear filters`,
        onAction: () => changeFilters(NO_FILTERS),
      };
    }
    return undefined;
  }, [
    discovery.loading,
    discovery.candidates.length,
    waiting,
    round,
    roundStatus,
    roundNextStep,
    filters,
    t,
  ]);

  /** Runs the action on each id, one after the other; the ones that fail are marked so they can be tried again. */
  async function act(ids: string[], action: (id: string) => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setFailed(new Set());
    const bad = new Set<string>();
    for (const id of ids) {
      try {
        await action(id);
      } catch (error) {
        // The term changed or was never agreed to: the server says so, and the person is asked.
        if ((error as { message?: string }).message === TERM_REQUIRED) {
          setAsking(ids.slice(ids.indexOf(id)));
          break;
        }
        bad.add(id);
      }
    }
    setFailed(bad);
    setPicked((current) => new Set([...current].filter((id) => bad.has(id))));
    setBusy(false);
    if (openId && ids.includes(openId) && !bad.has(openId)) setOpenId(null);
  }

  const send = (ids: string[]) =>
    act(ids, async (id) => {
      const accountId = await discovery.send(id);
      // One company sent on its own opens the account it became; several stay on the map.
      if (ids.length === 1) onOpenAccount(accountId);
    });

  function ask(ids: string[]) {
    if (lgpd.remembered) void send(ids);
    else setAsking(ids);
  }

  const actionsOf = (candidate: Candidate): CandidateActions => ({
    busy,
    failed: failed.has(candidate.id),
    onSend: isReviewCandidate(candidate.profile)
      ? () =>
          void act([candidate.id], async (id) => {
            await discovery.includeReview(id);
          })
      : () => ask([candidate.id]),
    onDismiss: () => void act([candidate.id], (id) => discovery.dismiss(id)),
    onExclude: () => void act([candidate.id], (id) => discovery.exclude(id)),
  });

  if (discovery.error) {
    return <p className="text-sm text-muted-foreground">{t`Couldn't load the companies`}</p>;
  }

  const hasAlerts =
    registryLoading ||
    shownPlausibility?.status === "implausible" ||
    shownPlausibility?.status === "low" ||
    !filterValidation.valid;

  return (
    <div className="flex min-h-[36rem] flex-1 flex-col gap-3 pb-4 lg:h-full">
      <OverLimitDialog
        message={overLimit?.message ?? null}
        onCancel={() => setOverLimit(null)}
        onConfirm={() => void runOverLimit()}
      />
      <div className="flex flex-wrap items-center gap-2">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (describesSearch(filtersForSearch) && filterValidation.valid && !waiting) {
              void startDirectSearch();
            }
          }}
          className="relative min-w-[14rem] flex-1"
        >
          <DiscoveryQueryChips
            ref={chipsRef}
            query={filters.query}
            onChange={(query) => changeFilters({ ...filters, query })}
            onDraftChange={setQueryDraft}
          />
        </form>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={filtersRailOpen ? "secondary" : "outline"}
            aria-expanded={filtersRailOpen}
            aria-label={t`Toggle filters`}
            onClick={() => setFiltersRailOpen((open) => !open)}
            className="hidden shrink-0 gap-1.5 rounded-full lg:inline-flex"
          >
            <PanelLeft aria-hidden="true" className="size-3.5" />
            <Trans>More filters</Trans>
          </Button>
          <SearchLauncher
            filters={filtersForSearch}
            exactCount={exactCount}
            onExactCountChange={setExactCount}
            onStartDirect={() => void startDirectSearch()}
            waiting={waiting}
          />
          <SavedSearches
            data={rounds}
            selectedId={round?.id ?? null}
            onSelect={(next) => {
              setRoundId(next.id);
              setBlockedCheck(null);
              setFilters(filtersOf(next.criteria));
            }}
            onRun={(targetRound) => {
              setRoundId(targetRound.id);
              setFilters(filtersOf(targetRound.criteria));
              void startDirectSearch({ targetRound });
            }}
            onSave={describesSearch(filters) ? () => setSaveOpen(true) : undefined}
          />
          <IconTooltip label={t`More filters`}>
            <Button
              size="icon-sm"
              variant="outline"
              aria-label={t`More filters`}
              onClick={() => setFiltersOpen(true)}
              className="relative"
            >
              <SlidersHorizontal aria-hidden="true" />
              {customProfile.trim() ? (
                <span
                  aria-hidden="true"
                  data-testid="discovery-profile-dot"
                  className="absolute end-0.5 top-0.5 size-1.5 rounded-full bg-primary"
                />
              ) : null}
            </Button>
          </IconTooltip>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <DiscoveryProgress
          round={round}
          waiting={waiting}
          nowMs={phraseNow}
          analyzed={analyzedCount}
          approved={approvedCount}
          rejected={rejectedCount}
          pending={pendingCount}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <DiscoveryResultTabs
            tab={resultTab}
            onChange={setResultTab}
            approved={qualifiedCandidates.length}
            pending={reviewCandidates.length}
          />
          <Button
            type="button"
            size="sm"
            variant={showMap ? "secondary" : "outline"}
            className="rounded-full"
            onClick={() => setShowMap((open) => !open)}
          >
            <MapIcon aria-hidden="true" className="size-3.5" />
            <Trans>View on map</Trans>
          </Button>
        </div>
      </div>

      {hasAlerts ? (
        <div className="flex flex-col gap-2">
          {registryLoading ? (
            <p className="ui-card px-3.5 py-2 text-[13px] leading-5 text-muted-foreground">
              <Trans>
                The Federal Revenue data is still loading. Searches by activity are complete once it
                finishes.
              </Trans>
            </p>
          ) : null}
          {shownPlausibility?.status === "implausible" ? (
            <p role="alert" className="ui-card px-3.5 py-2 text-[13px] leading-5 text-destructive">
              <Trans>
                This job title does not fit the selected CNAE. Choose another title or CNAE before
                searching.
              </Trans>{" "}
              <Trans>Suggestions:</Trans> {shownPlausibility.suggestions.join(", ")}{" "}
              <Button
                type="button"
                size="xs"
                variant="link"
                className="px-0 text-destructive underline"
                onClick={() => {
                  void startDirectSearch({ proceedDespiteImplausible: true });
                }}
              >
                <Trans>Search anyway</Trans>
              </Button>
            </p>
          ) : shownPlausibility?.status === "low" ? (
            <p className="ui-card px-3.5 py-2 text-[13px] leading-5 text-muted-foreground">
              <Trans>Expected fit is low; results may be scarce.</Trans>
            </p>
          ) : null}
          {!filterValidation.valid ? (
            <p role="alert" className="ui-card px-3.5 py-2 text-[13px] leading-5 text-destructive">
              {filterValidation.message} {filterValidation.guidance}
            </p>
          ) : null}
        </div>
      ) : null}

      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col gap-4 lg:grid lg:grid-rows-[minmax(0,1fr)]",
          filtersRailOpen ? "lg:grid-cols-[minmax(20rem,22.5rem)_minmax(0,1fr)]" : "lg:grid-cols-1",
        )}
      >
        {/* The column scrolls up and down only; its padding keeps the fields' focus ring from being cut at its edges. */}
        <aside
          className={cn(
            "flex min-h-0 min-w-0 flex-col gap-3 lg:overflow-x-hidden lg:overflow-y-auto lg:p-1 lg:pr-2",
            !filtersRailOpen && "lg:hidden",
          )}
        >
          <DiscoveryFiltersPanel
            filters={filters}
            onChange={changeFilters}
            branchCounts={branchCounts}
          >
            <div className="flex flex-col gap-3 pb-2">
              <CnpjLookup
                onAdd={async (cnpj) => {
                  const result = await discovery.addByCnpj(cnpj);
                  if (result.candidate) setOpenId(result.candidate.id);
                  return result.result;
                }}
              />
              {round ? (
                <ActiveSearch
                  round={round}
                  bots={runner.bots}
                  onRunDirect={() => void startDirectSearch({ targetRound: round })}
                  onRun={async (botId) => {
                    await startSearch(botId, round);
                  }}
                  onClose={() => {
                    setRoundId(null);
                    setBlockedCheck(null);
                    setFilters(NO_FILTERS);
                  }}
                />
              ) : null}
              {round?.lastRunStats?.funnel ? (
                <FunnelPanel funnel={round.lastRunStats.funnel} />
              ) : null}
            </div>
          </DiscoveryFiltersPanel>
          <ExclusionsSheet
            exclusions={discovery.exclusions}
            onRestore={discovery.restoreExclusion}
          />
        </aside>
        <section className="ui-card relative flex min-h-[26rem] flex-1 flex-col overflow-hidden rounded-[14px] lg:min-h-[32rem]">
          <div
            className={cn(
              "relative shrink-0",
              showMap
                ? cn("border-b border-border", listFolded ? "min-h-0 flex-1" : "h-64 lg:h-[38%]")
                : "hidden",
            )}
          >
            <Suspense fallback={<div aria-hidden="true" className="size-full bg-muted" />}>
              <div className="size-full">
                <DiscoveryMap
                  candidates={visible}
                  pins={pins}
                  active={activeId ?? openId ?? undefined}
                  focus={openId ?? undefined}
                  inset={0}
                  actionsOf={actionsOf}
                  onOpen={setOpenId}
                  onHover={setActiveId}
                />
              </div>
            </Suspense>
            {waiting && !dock && (listFolded || count > 0) ? (
              <div
                role="status"
                data-testid="discovery-running-banner"
                className="menu-surface absolute top-3 right-3 z-20 inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium text-foreground shadow-sm"
              >
                <Spinner className="size-3.5" aria-hidden="true" />
                <Trans>Searching for companies…</Trans>
              </div>
            ) : null}
            {listFolded ? (
              <Button
                variant="outline"
                className="menu-surface absolute top-3 left-3 z-10 h-8 rounded-full border-0 px-3 text-[13px]"
                onClick={() => setListMinimized(false)}
              >
                <List aria-hidden="true" />
                {count === 1 ? t`${count} company` : t`${count} companies`}
              </Button>
            ) : null}
          </div>
          {waiting && !dock && !showMap && count > 0 ? (
            <div
              role="status"
              data-testid="discovery-running-banner"
              className="menu-surface absolute top-3 right-3 z-20 inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium text-foreground shadow-sm"
            >
              <Spinner className="size-3.5" aria-hidden="true" />
              <Trans>Searching for companies…</Trans>
            </div>
          ) : null}
          <CompanyPanel
            onMinimize={wide && showMap ? () => setListMinimized(true) : undefined}
            className={cn(
              "t-panel-reveal min-h-0 flex-1 border-t border-border bg-background",
              listFolded && "hidden",
            )}
            candidates={discovery.loading ? [] : visible}
            pinned={pinned}
            picked={picked}
            active={activeId}
            opened={opened}
            busy={busy}
            actionsOf={actionsOf}
            emptyState={emptyState}
            notice={roundStatus?.problem && !waiting ? roundStatus : undefined}
            onPickedChange={setPicked}
            onPick={(id, on) =>
              setPicked((current) => {
                const next = new Set(current);
                if (on) next.add(id);
                else next.delete(id);
                return next;
              })
            }
            onPickAll={(on) => setPicked(on ? new Set(visible.map((item) => item.id)) : new Set())}
            onSendPicked={() => ask([...picked])}
            onDismissPicked={() => void act([...picked], (id) => discovery.dismiss(id))}
            onOpen={setOpenId}
            onHover={setActiveId}
            onLocate={discovery.locate}
          />
          {dock && dockBot ? (
            // Beside the map's zoom buttons, so both stay in reach.
            <div className="absolute right-14 bottom-3 z-10 flex max-h-[calc(100%-1.5rem)] justify-end max-lg:static max-lg:p-3">
              <BotDock
                bot={dockBot}
                sinceSeq={dock.sinceSeq}
                minimized={dockMinimized}
                onMinimizedChange={setDockMinimized}
                onClose={closeDock}
                onOpenChat={() => onOpenBot(dockBot.id)}
                onWorkingChange={setBotWorking}
              />
            </div>
          ) : null}
        </section>
      </div>
      <Dialog open={filtersOpen} onOpenChange={setFiltersOpen}>
        <DialogContent
          className="max-h-[calc(100dvh-4rem)] gap-5 overflow-y-auto sm:max-w-4xl"
          data-testid="discovery-customize"
        >
          <DialogHeader>
            <DialogTitle>{t`More filters`}</DialogTitle>
          </DialogHeader>
          <DiscoveryProfileCard
            prompt={customProfile}
            onPromptChange={setCustomProfile}
            filters={filters}
            onApply={changeFilters}
          />
          <h2 className="-mb-2 text-[13px] font-medium text-muted-foreground">
            <Trans>Detailed filters</Trans>
          </h2>
          <DiscoveryFiltersPanel
            layout="dialog"
            filters={filters}
            onChange={changeFilters}
            branchCounts={branchCounts}
          />
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
            {runner.bots.length > 0 ? (
              <div className="flex flex-wrap items-center gap-3">
                {runner.bots.length > 1 ? (
                  <RadioGroup
                    aria-label={t`Bot`}
                    value={chosenCustomizeBot ?? ""}
                    onValueChange={(value) => setCustomizeBotId(String(value))}
                    className="flex flex-wrap gap-1.5"
                  >
                    {runner.bots.map((bot) => (
                      // biome-ignore lint/a11y/noLabelWithoutControl: the wrapped RadioGroupItem is the control.
                      <label
                        key={bot.id}
                        className={cn(
                          "flex cursor-pointer items-center gap-1.5 rounded-full border border-border/70 px-2.5 py-1 text-xs hover:bg-muted",
                          chosenCustomizeBot === bot.id && "border-primary/50 bg-primary/10",
                        )}
                      >
                        <RadioGroupItem value={bot.id} aria-label={bot.name} />
                        <BotAvatar
                          color={bot.color}
                          avatarSet={bot.avatarSet}
                          identity={bot.id}
                          size={18}
                        />
                        <span className="truncate">{bot.name}</span>
                      </label>
                    ))}
                  </RadioGroup>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-full"
                  disabled={
                    !chosenCustomizeBot ||
                    !filterValidation.valid ||
                    (!describesSearch(filters) && !customProfile.trim())
                  }
                  onClick={() => {
                    if (!chosenCustomizeBot) return;
                    setFiltersOpen(false);
                    void startSearch(chosenCustomizeBot);
                  }}
                >
                  <Bot aria-hidden="true" className="size-3.5" />
                  <Trans>Run with bot</Trans>
                </Button>
              </div>
            ) : (
              <span />
            )}
            <Button type="button" className="rounded-full" onClick={() => setFiltersOpen(false)}>
              <Trans>Done</Trans>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <SaveSearchDialog
        key={saveOpen ? "open" : "closed"}
        open={saveOpen}
        filters={filters}
        onOpenChange={setSaveOpen}
        onCreate={rounds.create}
      />
      <LgpdDialog
        open={asking !== null}
        onCancel={() => setAsking(null)}
        onAgree={async (remember) => {
          const ids = asking;
          if (!ids) return;
          await lgpd.accept(remember);
          setAsking(null);
          await send(ids);
        }}
      />
    </div>
  );
}
