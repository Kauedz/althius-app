import type { CompanyBaseFilter, DescobertaCompany, PostedWithin } from "@althius/contracts";
import {
  cnpjRootOf,
  DESCOBERTA_MONTHLY_LIST_QUOTA,
  DESCOBERTA_SIGNAL_SCAN_MAX,
  DESCOBERTA_TAG_BATCH_MAX,
  DESCOBERTA_TAG_MAX_LENGTH,
} from "@althius/contracts";
import { Button, Spinner, ToggleGroup, ToggleGroupItem, toast } from "@althius/ui-web";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQueryClient } from "@tanstack/react-query";
import { PanelLeftOpen } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { downloadCsv } from "../../lib/accounts/csv";
import { useAccounts } from "../../lib/accounts/use-accounts";
import { useDiscovery, useLgpd, useRounds } from "../../lib/discovery/use-discovery";
import { rpc, selectedSpaceId } from "../../lib/rpc";
import { LgpdDialog } from "../../pages/accounts/lgpd-dialog";
import {
  descobertaApi,
  useDescobertaCatalog,
  useDescobertaSearch,
  useDescobertaTags,
  useDescobertaUfAggregates,
} from "./api";
import { DescobertaDashboard } from "./descoberta-dashboard";
import { DescobertaFiltersPanel } from "./descoberta-filters-panel";
import { DescobertaPeopleList } from "./descoberta-people";
import { DescobertaCompaniesTable } from "./descoberta-table";
import type { DescobertaUiFilters, SavedDescobertaPreset } from "./filters-model";
import {
  buildCompanyBaseFilter,
  candidateInputOfCompany,
  countActiveFilters,
  DEFAULT_DESCOBERTA_FILTERS,
  deleteSavedPreset,
  EMPTY_DESCOBERTA_FILTERS,
  loadCompanyTags,
  loadRecentSearches,
  loadSavedPresets,
  pushRecentSearch,
  saveFilterPreset,
  setCompanyTagsMap,
} from "./filters-model";
import { descobertaCompaniesToCsv, formatCompactCount } from "./format";
import type { DescobertaAddToListInput, DescobertaAddToListOutput } from "./mapa/types";
import { FilterScribbleIcon } from "./scribbles";

// The map pulls in MapLibre (WebGL); load it only when the Mapa tab opens.
const DescobertaMapaTab = lazy(() =>
  import("./mapa/DescobertaMapaTab").then((module) => ({ default: module.DescobertaMapaTab })),
);

export type DescobertaSubTab = "dashboard" | "mapa" | "empresas" | "pessoas";

const TERM_REQUIRED = "LGPD_ACCEPTANCE_REQUIRED";

/** The same quiet selector items as the Table / Kanban switch on Minhas contas. */
const VIEW_ITEM = "rounded-full text-[13px] aria-pressed:bg-panel aria-pressed:shadow-sm";

/** Filters wait this long after the last change before they search, so typing does not fire a search per key. */
const FILTER_DEBOUNCE_MS = 450;
/** The most filtered companies one signal search checks. */
export const SIGNAL_SCAN_MAX = DESCOBERTA_SIGNAL_SCAN_MAX;

/** The value, once it has stayed the same for `delayMs` (compared by content, not identity). */
function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  const key = JSON.stringify(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [key, delayMs]);
  return settled;
}

function summarizeFilters(ui: DescobertaUiFilters): string {
  const parts: string[] = [];
  if (ui.nameInput.trim()) parts.push(ui.nameInput.trim());
  if (ui.names[0]) parts.push(ui.names[0]);
  if (ui.primaryCnaes[0]) parts.push(`CNAE ${ui.primaryCnaes[0]}`);
  if (ui.segments[0]) parts.push(ui.segments[0]);
  if (ui.regions.length > 0) parts.push(ui.regions.join(", "));
  if (ui.states.length > 0) parts.push(ui.states.slice(0, 3).join(", "));
  if (ui.cities[0]) parts.push(ui.cities[0]);
  if (ui.revenueMinInput || ui.revenueMaxInput) {
    parts.push(`R$ ${ui.revenueMinInput || "0"}–${ui.revenueMaxInput || "∞"}`);
  }
  if (ui.signals[0]) parts.push(ui.signals[0]);
  return parts.join(" · ");
}

export function DescobertaPage({
  initialSignal,
  initialCnaes,
  initialState,
  initialQuery,
  initialSubTab = "empresas",
}: {
  onOpenAccount: (accountId: string) => void;
  onOpenBot?: (botId: string) => void;
  initialSignal?: string | undefined;
  initialCnaes?: string[] | undefined;
  initialState?: string | undefined;
  initialQuery?: string | undefined;
  initialSubTab?: DescobertaSubTab;
}) {
  const { t, i18n } = useLingui();
  const locale = i18n.locale || "pt-BR";
  const spaceKey = selectedSpaceId() ?? "default";

  const [subTab, setSubTab] = useState<DescobertaSubTab>(initialSubTab);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [filters, setFilters] = useState<DescobertaUiFilters>(() => ({
    ...DEFAULT_DESCOBERTA_FILTERS,
    ...(initialSignal ? { signals: [initialSignal] } : {}),
    ...(initialCnaes && initialCnaes.length > 0 ? { primaryCnaes: initialCnaes.slice(0, 10) } : {}),
    ...(initialState ? { states: [initialState] } : {}),
    ...(initialQuery ? { nameInput: initialQuery.slice(0, 120) } : {}),
  }));

  const [pageSize, setPageSize] = useState(50);
  const [cursors, setCursors] = useState<Array<string | undefined>>([undefined]);
  const [pageIndex, setPageIndex] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [runningSignalRound, setRunningSignalRound] = useState(false);
  // The signal search over up to 200 filtered companies: index hits arrive immediately and live hits follow from roundId.
  const [signalScan, setSignalScan] = useState<{
    roundId: string | null;
    cnpjs: string[];
    indexHitCnpjs: string[];
  } | null>(null);

  const [recentSearches, setRecentSearches] = useState<SavedDescobertaPreset[]>(() =>
    loadRecentSearches(spaceKey),
  );
  const [savedPresets, setSavedPresets] = useState<SavedDescobertaPreset[]>(() =>
    loadSavedPresets(spaceKey),
  );
  const [tagsByCnpj, setTagsByCnpj] = useState<Record<string, string[]>>({});
  const [serverAvailableTags, setServerAvailableTags] = useState<string[]>([]);
  const migratedTagsSpaceRef = useRef<string | null>(null);

  // Adding to Minhas Contas waits for the LGPD term when it was not accepted with "don't show again".
  const [pendingLgpdAction, setPendingLgpdAction] = useState<{
    source: DescobertaAddToListInput["source"];
    max: number;
  } | null>(null);
  const queryClient = useQueryClient();

  const filterResult = useMemo(() => buildCompanyBaseFilter(filters), [filters]);
  const filterFieldLabel = (field: string): string =>
    ({
      cnaes: t`Activity (CNAE)`,
      states: t`States`,
      cities: t`Cities`,
      excludeCities: t`Excluded cities`,
      districts: t`Districts`,
      excludeDistricts: t`Excluded districts`,
      postalCodes: t`CEPs`,
      cnpjs: t`CNPJs`,
      names: t`Names`,
      partnerName: t`Partner name`,
      partnerQualification: t`Partner qualification`,
      openedFrom: t`Opening date`,
      openedTo: t`Opening date`,
      capitalMin: t`Share capital`,
      capitalMax: t`Share capital`,
      domain: t`Domain`,
      radiusKm: t`Radius`,
      radiusFromCnpj: t`Radius reference CNPJ`,
      tradeYear: t`Foreign trade year`,
    })[field] ?? field;
  const filterInvalid = !filterResult.ok;
  // An invalid filter never widens to the whole base: nothing is searched until it is fixed.
  const apiFilters = useMemo<CompanyBaseFilter>(
    () => (filterResult.ok ? filterResult.filter : {}),
    [filterResult],
  );
  const activeFilterCount = useMemo(() => countActiveFilters(filters), [filters]);
  // Filters apply on their own, a moment after the last change: no button.
  const searchFilters = useDebouncedValue(apiFilters, FILTER_DEBOUNCE_MS);

  const catalogQuery = useDescobertaCatalog();
  const currentCursor = cursors[pageIndex];
  const searchQuery = useDescobertaSearch({
    filters: searchFilters,
    limit: pageSize,
    cursor: currentCursor,
    enabled: !filterInvalid,
  });
  const ufQuery = useDescobertaUfAggregates(
    searchFilters,
    subTab === "dashboard" && !filterInvalid,
  );

  const filteredItems = filterInvalid ? [] : (searchQuery.data?.items ?? []);
  const visibleCnpjs = useMemo(() => filteredItems.map((company) => company.cnpj), [filteredItems]);
  const tagsQuery = useDescobertaTags(visibleCnpjs, !filterInvalid && visibleCnpjs.length > 0);

  useEffect(() => {
    if (!tagsQuery.data) return;
    setTagsByCnpj(tagsQuery.data.tagsByCnpj);
    setServerAvailableTags(tagsQuery.data.availableTags);
  }, [tagsQuery.data]);

  // One-time silent migration of legacy browser-only tags onto the workspace server store.
  useEffect(() => {
    if (!tagsQuery.isSuccess || migratedTagsSpaceRef.current === spaceKey) return;
    migratedTagsSpaceRef.current = spaceKey;
    const legacy = loadCompanyTags(spaceKey);
    const byTag = new Map<string, string[]>();
    for (const [rawCnpj, list] of Object.entries(legacy)) {
      const cnpj = rawCnpj.replace(/\D/g, "");
      if (cnpj.length !== 14) continue;
      for (const raw of list) {
        const tag = raw.trim().slice(0, DESCOBERTA_TAG_MAX_LENGTH);
        if (!tag) continue;
        const bucket = byTag.get(tag) ?? [];
        if (!bucket.includes(cnpj)) bucket.push(cnpj);
        byTag.set(tag, bucket);
      }
    }
    if (byTag.size === 0) {
      if (Object.keys(legacy).length > 0) setCompanyTagsMap(spaceKey, {});
      return;
    }
    void (async () => {
      try {
        for (const [tag, cnpjs] of byTag) {
          for (let i = 0; i < cnpjs.length; i += DESCOBERTA_TAG_BATCH_MAX) {
            await descobertaApi.addTag({
              cnpjs: cnpjs.slice(i, i + DESCOBERTA_TAG_BATCH_MAX),
              tag,
            });
          }
        }
        setCompanyTagsMap(spaceKey, {});
        void queryClient.invalidateQueries({ queryKey: ["descoberta", "tags", spaceKey] });
      } catch {
        // Keep legacy tags intact to retry on next load if the network request fails.
        migratedTagsSpaceRef.current = null;
      }
    })();
  }, [queryClient, spaceKey, tagsQuery.isSuccess]);

  const rounds = useRounds();
  const scanRound = signalScan?.roundId
    ? rounds.rounds.find((round) => round.id === signalScan.roundId)
    : undefined;
  const scanRunning = Boolean(signalScan?.roundId && (!scanRound || scanRound.runRequested));
  const discovery = useDiscovery({ live: scanRunning });
  const signalHits = useMemo(() => {
    const hits = new Set<string>(signalScan?.indexHitCnpjs ?? []);
    if (!signalScan?.roundId) return hits;
    const scanned = new Set(signalScan.cnpjs);
    for (const candidate of discovery.candidates) {
      const cnpj = candidate.legalIdentifier;
      if (candidate.roundId === signalScan.roundId && cnpj && scanned.has(cnpj)) hits.add(cnpj);
    }
    return hits;
  }, [discovery.candidates, signalScan]);
  const lgpd = useLgpd("discovery_send");
  const accountsData = useAccounts();

  const knownAccountKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const acc of accountsData.accounts) {
      if (acc.domain) keys.add(acc.domain.toLowerCase());
    }
    for (const cand of discovery.candidates) {
      if (cand.status === "sent") {
        const root = cnpjRootOf(cand.legalIdentifier);
        if (root) keys.add(root);
        if (cand.domain) keys.add(cand.domain.toLowerCase());
      }
    }
    return keys;
  }, [accountsData.accounts, discovery.candidates]);

  const availableTags = useMemo(() => {
    const set = new Set<string>(serverAvailableTags);
    for (const list of Object.values(tagsByCnpj)) {
      for (const tag of list) set.add(tag);
    }
    return [...set].sort();
  }, [serverAvailableTags, tagsByCnpj]);
  const searchTimedOut =
    searchQuery.isError && (searchQuery.error as { code?: string } | null)?.code === "TIMEOUT";
  const listError = filterInvalid
    ? {
        title: t`Some filters are not valid.`,
        detail: t`Check: ${filterResult.fields.map(filterFieldLabel).join(", ")}. Nothing was searched, so the whole base is not shown.`,
      }
    : searchTimedOut
      ? {
          title: t`The search took too long.`,
          detail: t`Add a state, a city or an activity (CNAE) to narrow it down.`,
        }
      : searchQuery.isError
        ? { title: t`Could not load the company list.` }
        : undefined;

  const receitaDataset = catalogQuery.data?.datasets.find((ds) => ds.dataset === "receita-cnpj");
  // The whole-base row count only stands in when nothing narrows the search; a filtered search whose
  // count timed out shows no number rather than the size of the whole base.
  const displayTotal = filterInvalid
    ? undefined
    : searchQuery.data?.total !== undefined
      ? searchQuery.data.total
      : Object.keys(searchFilters).length === 0
        ? receitaDataset?.rows
        : undefined;

  // Debounced recent search recording when user narrows beyond default
  const recentTimerRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    const summary = summarizeFilters(filters);
    if (!summary) return;
    window.clearTimeout(recentTimerRef.current);
    recentTimerRef.current = window.setTimeout(() => {
      setRecentSearches(pushRecentSearch(spaceKey, summary, filters));
    }, 1200);
    return () => window.clearTimeout(recentTimerRef.current);
  }, [filters, spaceKey]);

  function resetPagination() {
    setCursors([undefined]);
    setPageIndex(0);
    setPicked(new Set());
  }

  function updateFilters(patch: Partial<DescobertaUiFilters>) {
    setFilters((prev) => ({ ...prev, ...patch }));
    resetPagination();
  }

  function replaceFilters(next: DescobertaUiFilters) {
    setFilters(next);
    resetPagination();
  }

  function addTagToCompanies(cnpjs: readonly string[], tag: string) {
    const trimmed = tag.trim().slice(0, DESCOBERTA_TAG_MAX_LENGTH);
    if (!trimmed || cnpjs.length === 0) return;
    const previous = tagsByCnpj;
    setTagsByCnpj((prev) => {
      const next = { ...prev };
      for (const cnpj of cnpjs) {
        const current = next[cnpj] ?? [];
        if (!current.includes(trimmed)) {
          next[cnpj] = [...current, trimmed];
        }
      }
      return next;
    });
    void (async () => {
      try {
        for (let i = 0; i < cnpjs.length; i += DESCOBERTA_TAG_BATCH_MAX) {
          await descobertaApi.addTag({
            cnpjs: cnpjs.slice(i, i + DESCOBERTA_TAG_BATCH_MAX),
            tag: trimmed,
          });
        }
        toast.success(t`Tag "${trimmed}" applied.`);
        void queryClient.invalidateQueries({ queryKey: ["descoberta", "tags", spaceKey] });
      } catch {
        setTagsByCnpj(previous);
        toast.error(t`Could not save the tag.`);
      }
    })();
  }

  function removeTagFromCompany(cnpj: string, tag: string) {
    const previous = tagsByCnpj;
    setTagsByCnpj((prev) => {
      const current = prev[cnpj] ?? [];
      const updated = current.filter((item) => item !== tag);
      const next = { ...prev };
      if (updated.length > 0) next[cnpj] = updated;
      else delete next[cnpj];
      return next;
    });
    void (async () => {
      try {
        await descobertaApi.removeTag({ cnpj, tag });
        void queryClient.invalidateQueries({ queryKey: ["descoberta", "tags", spaceKey] });
      } catch {
        setTagsByCnpj(previous);
        toast.error(t`Could not remove the tag.`);
      }
    })();
  }

  async function savePreset(name: string) {
    // Saved only as a filter preset: it does not create a Discovery search (that is "Buscar sinais").
    setSavedPresets(saveFilterPreset(spaceKey, name, filters));
    toast.success(t`Search "${name}" saved.`);
  }

  function deletePreset(id: string) {
    setSavedPresets(deleteSavedPreset(spaceKey, id));
  }

  function reportAccountsAdd(result: DescobertaAddToListOutput) {
    const already = result.alreadyInAccounts ?? 0;
    if (result.added > 0 && result.added === result.requested) {
      toast.success(
        t`${plural(result.added, { one: "# company added to My Accounts.", other: "# companies added to My Accounts." })}`,
      );
    } else if (result.overQuota > 0) {
      toast.warning(
        t`${result.added} of ${result.requested} added to My Accounts. The monthly quota is used up (${result.monthlyQuota} per month).`,
      );
    } else if (result.added === 0 && already > 0 && already === result.requested) {
      toast.info(t`These companies are already in your accounts.`);
    } else {
      toast.warning(
        t`${result.added} of ${result.requested} added to My Accounts. ${already} were already there; the rest were excluded or could not be added.`,
      );
    }
  }

  /** The one Descoberta action: companies become accounts, counted against the monthly quota on the server. */
  async function addToAccounts(source: DescobertaAddToListInput["source"], max: number) {
    if (busy || max <= 0) return;
    if (!lgpd.remembered) {
      setPendingLgpdAction({ source, max });
      return;
    }
    setBusy(true);
    try {
      const result = await rpc.descoberta.addToList({ source, max });
      setPicked(new Set());
      reportAccountsAdd(result);
    } catch (error) {
      if ((error as { message?: string }).message === TERM_REQUIRED) {
        setPendingLgpdAction({ source, max });
        return;
      }
      toast.error(t`Error adding companies to My Accounts.`);
    } finally {
      setBusy(false);
      void queryClient.invalidateQueries({ queryKey: ["descoberta"] });
    }
  }

  function addCompaniesToAccounts(companies: readonly DescobertaCompany[]) {
    const cnpjs = companies.filter((company) => company.inAccounts !== true).map((c) => c.cnpj);
    if (cnpjs.length === 0) return;
    void addToAccounts(
      { kind: "cnpjs", cnpjs: cnpjs.slice(0, DESCOBERTA_MONTHLY_LIST_QUOTA) },
      Math.min(cnpjs.length, DESCOBERTA_MONTHLY_LIST_QUOTA),
    );
  }

  async function excludeCompanies(companies: readonly DescobertaCompany[]) {
    if (busy || companies.length === 0) return;
    setBusy(true);
    let excludedCount = 0;
    try {
      for (const company of companies) {
        const added = await discovery.add(candidateInputOfCompany(company));
        const candId =
          added.candidate?.id ??
          discovery.candidates.find((cand) => cnpjRootOf(cand.legalIdentifier) === company.root)
            ?.id;
        if (candId) {
          await discovery.exclude(candId);
          excludedCount += 1;
        }
      }
      setPicked(new Set());
      if (excludedCount > 0) {
        toast.success(t`${excludedCount} companies added to the exclusion list.`);
        void searchQuery.refetch();
      }
    } catch {
      toast.error(t`Could not add to the exclusion list.`);
    } finally {
      setBusy(false);
    }
  }

  function exportCompanies(companies: readonly DescobertaCompany[]) {
    if (companies.length === 0) return;
    const csv = descobertaCompaniesToCsv(companies, tagsByCnpj);
    downloadCsv(`descoberta-empresas-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  }

  const signalScanCount =
    filterInvalid || displayTotal === undefined
      ? undefined
      : Math.min(displayTotal, SIGNAL_SCAN_MAX);

  /**
   * Calls the dedicated server-side signal scan over up to {@link SIGNAL_SCAN_MAX} filtered companies:
   * checks the nightly 04:00 index and Receita registry first, then queues live checks for the rest.
   */
  async function handleRunSignalRound() {
    if (runningSignalRound || filterInvalid || filters.signals.length === 0) return;
    setRunningSignalRound(true);
    try {
      const summary = summarizeFilters(filters);
      const scanInput = {
        filters: searchFilters,
        signals: filters.signals.slice(0, 6),
        ...(filters.allSignalsRequired ? { allSignalsRequired: true } : {}),
        ...(filters.jobRoles.length > 0 ? { jobRoles: filters.jobRoles.slice(0, 6) } : {}),
        ...(filters.postedWithin ? { postedWithin: filters.postedWithin as PostedWithin } : {}),
        ...(filters.newCompanyDays ? { signalWindowDays: filters.newCompanyDays } : {}),
        limit: SIGNAL_SCAN_MAX,
        ...(summary ? { summary: summary.slice(0, 120) } : {}),
      };
      let result: Awaited<ReturnType<typeof descobertaApi.scanSignals>>;
      try {
        result = await descobertaApi.scanSignals(scanInput);
      } catch (error) {
        const data = (error as { data?: { code?: string } } | null)?.data;
        if (data?.code !== "member_credit_limit") throw error;
        const message =
          error instanceof Error ? error.message : t`This search exceeds your monthly limit.`;
        if (typeof window === "undefined" || !window.confirm(message)) return;
        result = await descobertaApi.scanSignals({ ...scanInput, confirmOverLimit: true });
      }
      if (result.cnpjs.length === 0) {
        toast.info(t`No companies to check: widen the filters.`);
        return;
      }
      setSignalScan({
        roundId: result.roundId,
        cnpjs: result.cnpjs,
        indexHitCnpjs: result.indexHits.map((hit) => hit.cnpj),
      });
      if (result.roundId) {
        void rounds.reload();
        void discovery.reload();
      }
    } catch {
      toast.error(t`Could not start the signal search.`);
    } finally {
      setRunningSignalRound(false);
    }
  }

  const signalScanBanner = signalScan ? (
    <div
      data-testid="descoberta-signal-progress"
      className="flex flex-col gap-1.5 border-b border-border/60 bg-primary/5 px-4 py-2"
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-2">
          {scanRunning ? <Spinner className="size-3.5" aria-hidden="true" /> : null}
          {scanRunning
            ? t`Finding signals in ${signalScan.cnpjs.length} companies… ${signalHits.size} with a signal so far.`
            : scanRound?.lastRunStatus === "no_credits" || scanRound?.lastRunStatus === "limit"
              ? t`Your plan credits ran out before the end. ${signalHits.size} of ${signalScan.cnpjs.length} companies with a signal.`
              : scanRound?.lastRunStatus === "error" || scanRound?.lastRunStatus === "no_key"
                ? t`The signal search stopped before the end. ${signalHits.size} of ${signalScan.cnpjs.length} companies with a signal.`
                : t`${signalHits.size} of ${signalScan.cnpjs.length} companies with a signal.`}
        </span>
        {!scanRunning ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-6 rounded-full px-2 text-[11px]"
            onClick={() => setSignalScan(null)}
          >
            <Trans>Clear marks</Trans>
          </Button>
        ) : null}
      </div>
      {scanRunning ? (
        <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full w-1/3 animate-pulse rounded-full bg-primary" />
        </div>
      ) : null}
    </div>
  ) : null;

  return (
    <div
      data-testid="descoberta-page"
      className="flex min-h-[36rem] flex-1 flex-col gap-3 pb-2 lg:h-full"
    >
      {/* Top bar: filters toggle and the view selector (Dashboard · Mapa · Lista de Empresas · Lista de Pessoas) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {!filtersOpen ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setFiltersOpen(true)}
              aria-label={t`Show filters`}
              className="h-8 gap-1.5 rounded-full px-3 text-xs"
            >
              <PanelLeftOpen aria-hidden="true" className="size-3.5" />
              <FilterScribbleIcon size={13} className="text-primary" />
              <span>{t`Filters (${activeFilterCount})`}</span>
            </Button>
          ) : null}

          <ToggleGroup
            aria-label={t`View`}
            value={[subTab]}
            onValueChange={([next]) => {
              if (
                next === "dashboard" ||
                next === "mapa" ||
                next === "empresas" ||
                next === "pessoas"
              ) {
                setSubTab(next);
              }
            }}
            className="rounded-full border border-border/60 bg-muted/60 p-1"
          >
            <ToggleGroupItem
              value="dashboard"
              data-testid="descoberta-tab-dashboard"
              className={VIEW_ITEM}
            >
              <Trans>Dashboard</Trans>
            </ToggleGroupItem>
            <ToggleGroupItem value="mapa" data-testid="descoberta-tab-mapa" className={VIEW_ITEM}>
              <Trans>Map</Trans>
            </ToggleGroupItem>
            <ToggleGroupItem
              value="empresas"
              data-testid="descoberta-tab-empresas"
              className={VIEW_ITEM}
            >
              <Trans>Company list</Trans>
              {displayTotal !== undefined ? (
                <span
                  data-testid="descoberta-total-badge"
                  className="ml-1.5 text-[11px] text-muted-foreground tabular-nums"
                >
                  {formatCompactCount(displayTotal, locale)}
                </span>
              ) : null}
            </ToggleGroupItem>
            <ToggleGroupItem
              value="pessoas"
              data-testid="descoberta-tab-pessoas"
              className={VIEW_ITEM}
            >
              <Trans>People list</Trans>
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>

      {/* Main Split Area: Left ~300px Collapsible Filter Panel + Active Tab Surface */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
        {filtersOpen ? (
          <DescobertaFiltersPanel
            filters={filters}
            onChange={updateFilters}
            onReplaceFilters={replaceFilters}
            catalog={catalogQuery.data}
            recentSearches={recentSearches}
            savedPresets={savedPresets}
            onSavePreset={savePreset}
            onDeletePreset={deletePreset}
            onCollapse={() => setFiltersOpen(false)}
            onRunSignalRound={() => void handleRunSignalRound()}
            runningSignalRound={runningSignalRound}
            signalScanCount={signalScanCount}
          />
        ) : null}

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {subTab === "dashboard" ? (
            <DescobertaDashboard
              total={displayTotal}
              activeFilterCount={activeFilterCount}
              catalog={catalogQuery.data}
              ufBuckets={ufQuery.data ?? []}
              loadingUfs={ufQuery.isPending}
              onOpenList={() => setSubTab("empresas")}
              onPickState={(uf) => {
                updateFilters({
                  states: filters.states.includes(uf) ? filters.states : [...filters.states, uf],
                });
                setSubTab("empresas");
              }}
            />
          ) : subTab === "mapa" ? (
            <Suspense
              fallback={
                <div className="flex min-h-[28rem] flex-1 items-center justify-center">
                  <Spinner className="size-5" aria-hidden="true" />
                </div>
              }
            >
              {filterInvalid ? (
                <div
                  data-testid="descoberta-mapa-invalid-filters"
                  className="flex min-h-[28rem] flex-1 flex-col items-center justify-center gap-1 text-center"
                >
                  <p className="text-sm font-medium text-destructive">{listError?.title}</p>
                  <p className="max-w-md text-xs text-muted-foreground">{listError?.detail}</p>
                </div>
              ) : (
                <DescobertaMapaTab
                  filters={searchFilters}
                  onAddRadarToList={({ anchor, radiusKm, limit }) =>
                    addToAccounts(
                      {
                        kind: "radar",
                        latitude: anchor.latitude,
                        longitude: anchor.longitude,
                        radiusKm,
                        ...(searchFilters ? { filters: searchFilters } : {}),
                      },
                      limit,
                    )
                  }
                  onAddCompanyToAccounts={(company) => addCompaniesToAccounts([company])}
                  className="min-h-[32rem] flex-1"
                  onOpenCompany={(company) => {
                    replaceFilters({ ...EMPTY_DESCOBERTA_FILTERS, nameInput: company.cnpj });
                    setSubTab("empresas");
                  }}
                />
              )}
            </Suspense>
          ) : subTab === "pessoas" ? (
            <DescobertaPeopleList
              filters={searchFilters}
              disabled={filterInvalid}
              busy={busy}
              onAddCompany={(cnpj) => void addToAccounts({ kind: "cnpjs", cnpjs: [cnpj] }, 1)}
              onOpenCompany={(cnpj) => {
                replaceFilters({ ...EMPTY_DESCOBERTA_FILTERS, nameInput: cnpj });
                setSubTab("empresas");
              }}
            />
          ) : (
            <DescobertaCompaniesTable
              items={filteredItems}
              loading={!filterInvalid && searchQuery.isPending}
              error={Boolean(listError)}
              errorTitle={listError?.title}
              errorDetail={listError?.detail}
              total={displayTotal}
              totalIsExact={searchQuery.data?.totalIsExact ?? false}
              totalIsLowerBound={searchQuery.data?.totalIsLowerBound ?? false}
              receitaPeriod={receitaDataset?.period}
              picked={picked}
              onPickedChange={setPicked}
              knownAccountKeys={knownAccountKeys}
              tagsByCnpj={tagsByCnpj}
              availableTags={availableTags}
              onAddTagToCompanies={addTagToCompanies}
              onRemoveTagFromCompany={removeTagFromCompany}
              onAddCompaniesToAccounts={addCompaniesToAccounts}
              onExcludeCompanies={(rows) => void excludeCompanies(rows)}
              onExportCompanies={exportCompanies}
              exclusions={discovery.exclusions}
              onRestoreExclusion={discovery.restoreExclusion}
              busy={busy}
              pageSize={pageSize}
              onPageSizeChange={(next) => {
                setPageSize(next);
                resetPagination();
              }}
              pageIndex={pageIndex}
              hasNextPage={Boolean(searchQuery.data?.nextCursor)}
              onPrevPage={() => {
                if (pageIndex > 0) {
                  setPageIndex(pageIndex - 1);
                  setPicked(new Set());
                }
              }}
              onNextPage={() => {
                const nextCursor = searchQuery.data?.nextCursor;
                if (!nextCursor) return;
                setCursors((prev) => {
                  const copy = prev.slice(0, pageIndex + 1);
                  copy[pageIndex + 1] = nextCursor;
                  return copy;
                });
                setPageIndex(pageIndex + 1);
                setPicked(new Set());
              }}
              onClearFilters={() => replaceFilters(EMPTY_DESCOBERTA_FILTERS)}
              signalHits={signalHits}
              signalScanBanner={signalScanBanner}
            />
          )}
        </div>
      </div>

      <LgpdDialog
        open={pendingLgpdAction !== null}
        onCancel={() => setPendingLgpdAction(null)}
        onAgree={async (remember) => {
          const pending = pendingLgpdAction;
          if (!pending) return;
          await lgpd.accept(remember);
          setPendingLgpdAction(null);
          setBusy(true);
          try {
            const result = await rpc.descoberta.addToList(pending);
            setPicked(new Set());
            reportAccountsAdd(result);
          } catch {
            toast.error(t`Error adding companies to My Accounts.`);
          } finally {
            setBusy(false);
            void queryClient.invalidateQueries({ queryKey: ["descoberta"] });
          }
        }}
      />
    </div>
  );
}
