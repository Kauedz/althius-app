import type { CompanyBaseFilter, DescobertaCompany } from "@althius/contracts";
import {
  applyDiscoveryDefaults,
  cnpjRootOf,
  DESCOBERTA_MONTHLY_LIST_QUOTA,
  discoveryCredits,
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
      cnaes: t`Atividade (CNAE)`,
      states: t`Estados`,
      cities: t`Cidades`,
      excludeCities: t`Cidades excluídas`,
      districts: t`Bairros`,
      excludeDistricts: t`Bairros excluídos`,
      postalCodes: t`CEPs`,
      cnpjs: t`CNPJs`,
      names: t`Nomes`,
      partnerName: t`Nome do sócio`,
      partnerQualification: t`Qualificação do sócio`,
      openedFrom: t`Data de abertura`,
      openedTo: t`Data de abertura`,
      capitalMin: t`Capital social`,
      capitalMax: t`Capital social`,
      domain: t`Domínio`,
      radiusKm: t`Raio`,
      radiusFromCnpj: t`CNPJ de referência do raio`,
      tradeYear: t`Ano de comércio exterior`,
    })[field] ?? field;
  const filterInvalid = !filterResult.ok;
  // An invalid filter never widens to the whole base: nothing is searched until it is fixed.
  const apiFilters = useMemo<CompanyBaseFilter>(
    () => (filterResult.ok ? filterResult.filter : {}),
    [filterResult],
  );
  const activeFilterCount = useMemo(() => countActiveFilters(filters), [filters]);

  const catalogQuery = useDescobertaCatalog();
  const currentCursor = cursors[pageIndex];
  const searchQuery = useDescobertaSearch({
    filters: apiFilters,
    limit: pageSize,
    cursor: currentCursor,
    enabled: !filterInvalid,
  });
  const ufQuery = useDescobertaUfAggregates(apiFilters, subTab === "dashboard" && !filterInvalid);

  const discovery = useDiscovery();
  const rounds = useRounds();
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
        title: t`Alguns filtros não são válidos.`,
        detail: t`Revise: ${filterResult.fields.map(filterFieldLabel).join(", ")}. Nada foi buscado para não mostrar a base inteira.`,
      }
    : searchTimedOut
      ? {
          title: t`A busca demorou demais.`,
          detail: t`Adicione um estado, uma cidade ou uma atividade (CNAE) para refinar.`,
        }
      : searchQuery.isError
        ? { title: t`Não foi possível carregar a lista de empresas.` }
        : undefined;

  const receitaDataset = catalogQuery.data?.datasets.find((ds) => ds.dataset === "receita-cnpj");
  // The whole-base row count only stands in when nothing narrows the search; a filtered search whose
  // count timed out shows no number rather than the size of the whole base.
  const displayTotal = filterInvalid
    ? undefined
    : searchQuery.data?.total !== undefined
      ? searchQuery.data.total
      : Object.keys(apiFilters).length === 0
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
    toast.success(t`Etiqueta "${trimmed}" aplicada.`);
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
    toast.success(t`Pesquisa "${name}" salva.`);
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
            ? t`Empresa enviada para Contas e enriquecimento iniciado.`
            : t`Empresa adicionada em Minhas Contas.`,
        );
        onOpenAccount(createdAccountIds[0]!.accountId);
      } else if (createdAccountIds.length > 0) {
        toast.success(
          mode === "enrich"
            ? t`Enriquecimento iniciado para ${createdAccountIds.length} empresas.`
            : t`${createdAccountIds.length} empresas enviadas para Minhas Contas.`,
        );
      }
    } catch {
      toast.error(t`Não foi possível concluir a ação nas empresas selecionadas.`);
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
        toast.success(t`${excludedCount} empresas adicionadas à lista de exclusão.`);
        void searchQuery.refetch();
      }
    } catch {
      toast.error(t`Não foi possível adicionar à lista de exclusão.`);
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
          t`${plural(result.added, { one: "# empresa adicionada à lista.", other: "# empresas adicionadas à lista." })}`,
        );
      } else if (result.overQuota > 0) {
        toast.warning(
          t`${result.added} de ${result.requested} adicionadas. A cota do mês acabou (${result.monthlyQuota} por mês).`,
        );
      } else {
        toast.warning(
          t`${result.added} de ${result.requested} adicionadas. As demais já estavam na lista, já são contas ou foram excluídas.`,
        );
      }
    } catch {
      toast.error(t`Erro ao adicionar empresas à lista.`);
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
            one: "# empresa na fila de enriquecimento (site e redes sociais).",
            other: "# empresas na fila de enriquecimento (site e redes sociais).",
          })}`,
        );
      } else {
        toast.info(t`Essas empresas já foram enriquecidas recentemente ou já estão na fila.`);
      }
    } catch {
      toast.error(t`Não foi possível colocar as empresas na fila de enriquecimento.`);
    } finally {
      setBusy(false);
    }
  }

  function exportCompanies(companies: readonly DescobertaCompany[]) {
    if (companies.length === 0) return;
    const csv = descobertaCompaniesToCsv(companies, tagsByCnpj);
    downloadCsv(`descoberta-empresas-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  }

  async function handleRunSignalRound() {
    if (runningSignalRound) return;
    setRunningSignalRound(true);
    try {
      const criteria = applyDiscoveryDefaults(toRoundCriteria(filters));
      const cost = discoveryCredits({ requested: 10, criteria }).estimate;
      const summary = summarizeFilters(filters) || t`Busca por sinais`;
      const created = await rounds.create({
        name: summary.slice(0, 80),
        criteria,
        frequency: "manual",
        maxResults: 10,
        enabled: true,
      });
      await rounds.run(created.id, cost);
      toast.success(t`Busca por sinais iniciada em segundo plano.`);
    } catch {
      toast.error(t`Não foi possível iniciar a busca por sinais.`);
    } finally {
      setRunningSignalRound(false);
    }
  }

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
              aria-label={t`Mostrar filtros`}
              className="h-8 gap-1.5 rounded-full px-3 text-xs"
            >
              <PanelLeftOpen aria-hidden="true" className="size-3.5" />
              <FilterScribbleIcon size={13} className="text-primary" />
              <span>{t`Filtros (${activeFilterCount})`}</span>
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
                <Trans>Mapa</Trans>
              </TabsTrigger>

              <TabsTrigger value="empresas" data-testid="descoberta-tab-empresas">
                <Building2 aria-hidden="true" className="size-3.5" />
                <Trans>Lista de Empresas</Trans>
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
                <Trans>Lista de Pessoas</Trans>
                <Badge variant="neutral" className="h-4 px-1.5 text-[10px] font-normal">
                  <Trans>em breve</Trans>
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
                  filters={apiFilters}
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
