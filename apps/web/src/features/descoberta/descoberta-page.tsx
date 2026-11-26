import type { CompanyBaseFilter, DescobertaCompany } from "@althius/contracts";
import {
  applyDiscoveryDefaults,
  cnpjRootOf,
  DESCOBERTA_MONTHLY_LIST_QUOTA,
  discoveryCredits,
  ROUND_MAX_RESULTS,
} from "@althius/contracts";
import { Badge, Button, Spinner, Tabs, TabsList, TabsTrigger, toast } from "@althius/ui-web";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { BarChart3, Building2, Map as MapIcon, PanelLeftOpen, UsersRound } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { downloadCsv } from "../../lib/accounts/csv";
import { useAccounts } from "../../lib/accounts/use-accounts";
import { useDiscovery, useLgpd, useRounds } from "../../lib/discovery/use-discovery";
import { rpc, selectedSpaceId } from "../../lib/rpc";
import { LgpdDialog } from "../../pages/accounts/lgpd-dialog";
import { useDescobertaCatalog, useDescobertaSearch, useDescobertaUfAggregates } from "./api";
import { DescobertaDashboard } from "./descoberta-dashboard";
import { DescobertaFiltersPanel } from "./descoberta-filters-panel";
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
  toRoundCriteria,
} from "./filters-model";
import { bareDomain, descobertaCompaniesToCsv, formatCompactCount } from "./format";
import { FilterScribbleIcon } from "./scribbles";

// The map pulls in MapLibre (WebGL); load it only when the Mapa tab opens.
const DescobertaMapaTab = lazy(() =>
  import("./mapa/DescobertaMapaTab").then((module) => ({ default: module.DescobertaMapaTab })),
);

export type DescobertaSubTab = "dashboard" | "mapa" | "empresas" | "pessoas";

const TERM_REQUIRED = "LGPD_ACCEPTANCE_REQUIRED";

/** Filters wait this long after the last change before they search, so typing does not fire a search per key. */
const FILTER_DEBOUNCE_MS = 450;
/** The most filtered companies one signal search checks. */
export const SIGNAL_SCAN_MAX = 200;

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
  onOpenAccount,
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
  // The signal search over the filtered companies: which round, and which CNPJs it checks.
  const [signalScan, setSignalScan] = useState<{ roundId: string; cnpjs: string[] } | null>(null);

  const [recentSearches, setRecentSearches] = useState<SavedDescobertaPreset[]>(() =>
    loadRecentSearches(spaceKey),
  );
  const [savedPresets, setSavedPresets] = useState<SavedDescobertaPreset[]>(() =>
    loadSavedPresets(spaceKey),
  );
  const [tagsByCnpj, setTagsByCnpj] = useState<Record<string, string[]>>(() =>
    loadCompanyTags(spaceKey),
  );

  // Pending LGPD-gated operation (send to accounts or enrich)
  const [pendingLgpdAction, setPendingLgpdAction] = useState<{
    kind: "send" | "enrich";
    companies: readonly DescobertaCompany[];
  } | null>(null);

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

  const rounds = useRounds();
  const scanRound = signalScan
    ? rounds.rounds.find((round) => round.id === signalScan.roundId)
    : undefined;
  const scanRunning = Boolean(signalScan && (!scanRound || scanRound.runRequested));
  const discovery = useDiscovery({ live: scanRunning });
  const signalHits = useMemo(() => {
    const hits = new Set<string>();
    if (!signalScan) return hits;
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
    const set = new Set<string>();
    for (const list of Object.values(tagsByCnpj)) {
      for (const tag of list) set.add(tag);
    }
    return [...set].sort();
  }, [tagsByCnpj]);

  const filteredItems = filterInvalid ? [] : (searchQuery.data?.items ?? []);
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
    const trimmed = tag.trim();
    if (!trimmed || cnpjs.length === 0) return;
    setTagsByCnpj((prev) => {
      const next = { ...prev };
      for (const cnpj of cnpjs) {
        const current = next[cnpj] ?? [];
        if (!current.includes(trimmed)) {
          next[cnpj] = [...current, trimmed];
        }
      }
      setCompanyTagsMap(spaceKey, next);
      return next;
    });
    toast.success(t`Tag "${trimmed}" applied.`);
  }

  function removeTagFromCompany(cnpj: string, tag: string) {
    setTagsByCnpj((prev) => {
      const current = prev[cnpj] ?? [];
      const updated = current.filter((item) => item !== tag);
      const next = { ...prev };
      if (updated.length > 0) next[cnpj] = updated;
      else delete next[cnpj];
      setCompanyTagsMap(spaceKey, next);
      return next;
    });
  }

  async function savePreset(name: string) {
    // Saved only as a filter preset: it does not create a Discovery search (that is "Buscar sinais").
    setSavedPresets(saveFilterPreset(spaceKey, name, filters));
    toast.success(t`Search "${name}" saved.`);
  }

  function deletePreset(id: string) {
    setSavedPresets(deleteSavedPreset(spaceKey, id));
  }

  async function sendOrEnrichCompanies(
    companies: readonly DescobertaCompany[],
    mode: "send" | "enrich",
  ) {
    if (busy || companies.length === 0) return;
    setBusy(true);
    try {
      const createdAccountIds: Array<{ accountId: string; company: DescobertaCompany }> = [];
      for (const idx of companies.keys()) {
        const company = companies[idx]!;
        const added = await discovery.add(candidateInputOfCompany(company));
        if (added.result === "in_accounts") {
          const domain = bareDomain(company.website);
          const match = accountsData.accounts.find(
            (acc) =>
              (domain && acc.domain?.toLowerCase() === domain) ||
              acc.name.toLowerCase() ===
                (company.tradeName ?? company.legalName ?? "").trim().toLowerCase(),
          );
          if (match) createdAccountIds.push({ accountId: match.id, company });
          continue;
        }
        const candId =
          added.candidate?.id ??
          discovery.candidates.find((cand) => cnpjRootOf(cand.legalIdentifier) === company.root)
            ?.id;
        if (!candId) continue;
        try {
          const accountId = await discovery.send(candId);
          createdAccountIds.push({ accountId, company });
        } catch (error) {
          if ((error as { message?: string }).message === TERM_REQUIRED) {
            setPendingLgpdAction({ kind: mode, companies: companies.slice(idx) });
            return;
          }
          throw error;
        }
      }

      setPicked(new Set());
      if (createdAccountIds.length === 1 && companies.length === 1) {
        toast.success(
          mode === "enrich"
            ? t`Company sent to Accounts and enrichment started.`
            : t`Company added to My Accounts.`,
        );
        onOpenAccount(createdAccountIds[0]!.accountId);
      } else if (createdAccountIds.length > 0) {
        toast.success(
          mode === "enrich"
            ? t`Enrichment started for ${createdAccountIds.length} companies.`
            : t`${createdAccountIds.length} companies sent to My Accounts.`,
        );
      }
    } catch {
      toast.error(t`Could not complete the action on the selected companies.`);
    } finally {
      setBusy(false);
    }
  }

  function requestSendOrEnrich(companies: readonly DescobertaCompany[], mode: "send" | "enrich") {
    if (companies.length === 0) return;
    if (lgpd.remembered) {
      void sendOrEnrichCompanies(companies, mode);
    } else {
      setPendingLgpdAction({ kind: mode, companies });
    }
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

  async function addCompaniesToList(companies: readonly DescobertaCompany[]) {
    if (busy || companies.length === 0) return;
    setBusy(true);
    try {
      const result = await rpc.descoberta.addToList({
        source: { kind: "cnpjs", cnpjs: companies.map((company) => company.cnpj) },
        max: Math.min(companies.length, DESCOBERTA_MONTHLY_LIST_QUOTA),
      });
      setPicked(new Set());
      if (result.added === result.requested) {
        toast.success(
          t`${plural(result.added, { one: "# company added to the list.", other: "# companies added to the list." })}`,
        );
      } else if (result.overQuota > 0) {
        toast.warning(
          t`${result.added} of ${result.requested} added. The monthly quota is used up (${result.monthlyQuota} per month).`,
        );
      } else {
        toast.warning(
          t`${result.added} of ${result.requested} added. The rest were already on the list, are already accounts or were excluded.`,
        );
      }
    } catch {
      toast.error(t`Error adding companies to the list.`);
    } finally {
      setBusy(false);
    }
  }

  // Enrichment runs on the server's queue (site and social profiles, no paid provider), one request for
  // the whole selection: no chat message per company.
  async function enqueueEnrichment(companies: readonly DescobertaCompany[]) {
    if (busy || companies.length === 0) return;
    setBusy(true);
    try {
      const result = await rpc.descoberta.enqueueEnrichment({
        cnpjs: companies.map((company) => company.cnpj).slice(0, 200),
      });
      setPicked(new Set());
      if (result.queued > 0) {
        toast.success(
          t`${plural(result.queued, {
            one: "# company queued for enrichment (website and social profiles).",
            other: "# companies queued for enrichment (website and social profiles).",
          })}`,
        );
      } else {
        toast.info(t`These companies were enriched recently or are already in the queue.`);
      }
    } catch {
      toast.error(t`Could not queue the companies for enrichment.`);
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
   * Signals are checked only over the companies the cadastral and contact filters left: up to
   * {@link SIGNAL_SCAN_MAX} of them go to a prospecting round that keeps only those CNPJs, and each
   * row is marked as the round confirms it.
   */
  async function handleRunSignalRound() {
    if (runningSignalRound || filterInvalid) return;
    setRunningSignalRound(true);
    try {
      const page = await rpc.descoberta.search({ filters: searchFilters, limit: SIGNAL_SCAN_MAX });
      const cnpjs = page.items.map((company) => company.cnpj).slice(0, SIGNAL_SCAN_MAX);
      if (cnpjs.length === 0) {
        toast.info(t`No companies to check: widen the filters.`);
        return;
      }
      const criteria = { ...applyDiscoveryDefaults(toRoundCriteria(filters)), cnpjs };
      const cost = discoveryCredits({ requested: ROUND_MAX_RESULTS, criteria }).estimate;
      const summary = summarizeFilters(filters) || t`Signal search`;
      const created = await rounds.create({
        name: t`Signals in ${cnpjs.length} companies · ${summary}`.slice(0, 80),
        criteria,
        frequency: "manual",
        maxResults: ROUND_MAX_RESULTS,
        enabled: true,
      });
      await rounds.run(created.id, cost);
      setSignalScan({ roundId: created.id, cnpjs });
      void discovery.reload();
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
      {/* Top Bar with Sub-tabs: Dashboard · Mapa · Lista de Empresas (27,3M) · Lista de Pessoas (em breve) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2">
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

          <Tabs
            value={subTab}
            onValueChange={(next) => {
              if (next === "dashboard" || next === "mapa" || next === "empresas") {
                setSubTab(next);
              }
            }}
          >
            <TabsList variant="line">
              <TabsTrigger value="dashboard" data-testid="descoberta-tab-dashboard">
                <BarChart3 aria-hidden="true" className="size-3.5" />
                <Trans>Dashboard</Trans>
              </TabsTrigger>

              <TabsTrigger value="mapa" data-testid="descoberta-tab-mapa">
                <MapIcon aria-hidden="true" className="size-3.5" />
                <Trans>Map</Trans>
              </TabsTrigger>

              <TabsTrigger value="empresas" data-testid="descoberta-tab-empresas">
                <Building2 aria-hidden="true" className="size-3.5" />
                <Trans>Company list</Trans>
                {displayTotal !== undefined ? (
                  <Badge
                    variant="secondary"
                    data-testid="descoberta-total-badge"
                    className="ml-1 h-5 rounded-full px-2 text-[11px] font-medium tabular-nums"
                  >
                    {formatCompactCount(displayTotal, locale)}
                  </Badge>
                ) : null}
              </TabsTrigger>

              <TabsTrigger
                value="pessoas"
                disabled
                data-testid="descoberta-tab-pessoas"
                className="gap-1.5"
              >
                <UsersRound aria-hidden="true" className="size-3.5" />
                <Trans>People list</Trans>
                <Badge variant="neutral" className="h-4 px-1.5 text-[10px] font-normal">
                  <Trans>coming soon</Trans>
                </Badge>
              </TabsTrigger>
            </TabsList>
          </Tabs>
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
                  className="min-h-[32rem] flex-1"
                  onOpenCompany={(company) => {
                    replaceFilters({ ...EMPTY_DESCOBERTA_FILTERS, nameInput: company.cnpj });
                    setSubTab("empresas");
                  }}
                />
              )}
            </Suspense>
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
              onEnrichCompanies={(rows) => void enqueueEnrichment(rows)}
              onSendCompaniesToAccounts={(rows) => requestSendOrEnrich(rows, "send")}
              onAddCompaniesToList={(rows) => void addCompaniesToList(rows)}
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
          await sendOrEnrichCompanies(pending.companies, pending.kind);
        }}
      />
    </div>
  );
}
