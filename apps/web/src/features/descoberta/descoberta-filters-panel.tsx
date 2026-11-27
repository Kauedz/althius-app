import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  NativeSelect,
  NativeSelectOption,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Switch,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { BookmarkPlus, Clock, Database, PanelLeftClose, Search, Trash2, X } from "lucide-react";
import type { FormEvent } from "react";
import { useMemo, useState } from "react";
import { IconTooltip } from "../../components/IconTooltip";
import type { DescobertaCatalogData } from "./api";
import { FilterGroupsAdvanced } from "./filter-groups-advanced";
import { FilterGroupsCadastral } from "./filter-groups-cadastral";
import type { DescobertaBaseId, DescobertaUiFilters, SavedDescobertaPreset } from "./filters-model";
import {
  countActiveFilters,
  EMPTY_DESCOBERTA_FILTERS,
  isBasicFiltersActive,
  withBasicFilters,
} from "./filters-model";
import { FilterScribbleIcon, ScribbleUnderline } from "./scribbles";

const GROUP_SEARCH_KEYWORDS: ReadonlyArray<{ id: string; terms: string }> = [
  { id: "nome-cnpj", terms: "nome razao social fantasia cnpj raiz lista massa" },
  { id: "site-dominio", terms: "site dominio url web homepage" },
  { id: "situacao", terms: "situacao cadastral ativa data abertura idade fundacao" },
  { id: "segmento", terms: "segmento setor vertical industria mercado" },
  {
    id: "cnae-primario",
    terms: "cnae primario principal atividade secao divisao grupo classe subclasse",
  },
  { id: "cnae-secundario", terms: "cnae secundario atividades secundarias" },
  { id: "faturamento", terms: "faturamento receita anual brl reais mil milhoes" },
  { id: "funcionarios", terms: "funcionarios colaboradores equipe headcount tamanho" },
  {
    id: "porte",
    terms:
      "porte mei me epp simples nacional filiais matriz capital social natureza juridica privada publica",
  },
  {
    id: "localizacao",
    terms: "localizacao estado uf regiao municipio cidade bairro cep raio distancia km cnpj",
  },
  { id: "socios", terms: "socios quadro societario qsa administrador qualificacao estrangeiro" },
  {
    id: "contatos-redes",
    terms:
      "contatos redes sociais instagram facebook linkedin site x twitter telefone email dominio",
  },
  { id: "dividas", terms: "dividas publicas ativa pgfn fgts previdenciaria uniao fiscal" },
  { id: "comex", terms: "comercio exterior comex importa importador exporta exportador mdic ano" },
  { id: "tributacao", terms: "tributacao anexo simples nacional fator r regime" },
  {
    id: "sinais",
    terms:
      "sinais anuncios meta google linkedin vagas contratando nova empresa filial licitacoes bndes finep",
  },
];

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function DescobertaFiltersPanel({
  filters,
  onChange,
  onReplaceFilters,
  catalog,
  recentSearches,
  savedPresets,
  onSavePreset,
  onDeletePreset,
  onCollapse,
  onRunSignalRound,
  runningSignalRound,
  signalScanCount,
}: {
  filters: DescobertaUiFilters;
  onChange: (patch: Partial<DescobertaUiFilters>) => void;
  onReplaceFilters: (next: DescobertaUiFilters) => void;
  catalog: DescobertaCatalogData | undefined;
  recentSearches: readonly SavedDescobertaPreset[];
  savedPresets: readonly SavedDescobertaPreset[];
  onSavePreset: (name: string) => Promise<void> | void;
  onDeletePreset: (id: string) => void;
  onCollapse?: () => void;
  onRunSignalRound?: () => void;
  runningSignalRound?: boolean;
  signalScanCount?: number | undefined;
}) {
  const { t } = useLingui();
  const [filterSearch, setFilterSearch] = useState("");
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [recentOpen, setRecentOpen] = useState(false);

  const activeCount = useMemo(() => countActiveFilters(filters), [filters]);
  const basicActive = isBasicFiltersActive(filters);

  const receitaDataset = catalog?.datasets.find((ds) => ds.dataset === "receita-cnpj");
  const datasetTooltip = receitaDataset?.period
    ? t`Source: Federal Revenue · Period ${receitaDataset.period}`
    : t`Source: Federal Revenue`;

  const visibleGroupIds = useMemo<ReadonlySet<string> | null>(() => {
    const needle = fold(filterSearch);
    if (!needle) return null;
    const words = needle.split(/\s+/).filter(Boolean);
    const matched = GROUP_SEARCH_KEYWORDS.filter((entry) =>
      words.every((word) => entry.terms.includes(word)),
    ).map((entry) => entry.id);
    return new Set(matched);
  }, [filterSearch]);

  async function submitSavePreset(event: FormEvent) {
    event.preventDefault();
    const trimmed = presetName.trim();
    if (!trimmed) return;
    await onSavePreset(trimmed);
    setPresetName("");
    setSaveDialogOpen(false);
  }

  return (
    <aside
      aria-label={t`Filter panel`}
      data-testid="descoberta-filters-panel"
      className="ui-card flex min-h-0 w-full flex-col overflow-hidden rounded-[14px] lg:w-[300px] lg:shrink-0"
    >
      {/* Top Base Selector */}
      <div className="flex flex-col gap-2.5 border-b border-border/60 p-3">
        <div className="flex items-center gap-1.5">
          <NativeSelect
            aria-label={t`Database`}
            value={filters.base}
            onChange={(event) => onChange({ base: event.target.value as DescobertaBaseId })}
            className="min-w-0 flex-1 text-xs"
          >
            <NativeSelectOption value="receita">
              {t`Base: Companies in Brazil (Federal Revenue)`}
            </NativeSelectOption>
            <NativeSelectOption value="ineditas">
              {t`Base: New to the workspace`}
            </NativeSelectOption>
          </NativeSelect>
          <IconTooltip label={datasetTooltip}>
            <button
              type="button"
              aria-label={datasetTooltip}
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/40 text-muted-foreground hover:text-foreground focus-brand"
            >
              <Database aria-hidden="true" className="size-3.5" />
            </button>
          </IconTooltip>
        </div>

        <div className="flex items-center justify-between gap-2">
          <label htmlFor="descoberta-hide-accounts" className="cursor-pointer text-xs">
            <Trans>Hide companies already in my accounts</Trans>
          </label>
          <Switch
            id="descoberta-hide-accounts"
            data-testid="descoberta-hide-accounts"
            checked={filters.hideAccounts === true}
            onCheckedChange={(checked) => onChange({ hideAccounts: checked })}
          />
        </div>

        {/* Counter "Filtros (n)" + Clear + Collapse */}
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex flex-col">
            <span className="flex items-center gap-1.5 text-sm font-medium text-foreground tabular-nums">
              <FilterScribbleIcon size={15} className="text-primary" />
              {t`Filters (${activeCount})`}
            </span>
            <ScribbleUnderline className="mt-0.5 w-full" />
          </div>

          <div className="flex items-center gap-1">
            {activeCount > 0 ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => onReplaceFilters(EMPTY_DESCOBERTA_FILTERS)}
                className="h-7 px-2 text-xs"
              >
                <Trans>Clear all</Trans>
              </Button>
            ) : null}
            {onCollapse ? (
              <IconTooltip label={t`Collapse filters`}>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={t`Collapse filters`}
                  onClick={onCollapse}
                >
                  <PanelLeftClose aria-hidden="true" className="size-4" />
                </Button>
              </IconTooltip>
            ) : null}
          </div>
        </div>

        {/* Filter Search */}
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label={t`Search filters`}
            placeholder={t`Search filters…`}
            value={filterSearch}
            onChange={(event) => setFilterSearch(event.target.value)}
            className="h-8 pr-7 pl-8 text-xs"
          />
          {filterSearch ? (
            <button
              type="button"
              aria-label={t`Clear filter search`}
              onClick={() => setFilterSearch("")}
              className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          ) : null}
        </div>

        {/* Save search + Recent searches */}
        <div className="grid grid-cols-2 gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => setSaveDialogOpen(true)}
            className="h-7 gap-1 rounded-full text-[11px]"
          >
            <BookmarkPlus aria-hidden="true" className="size-3" />
            <span className="truncate">
              <Trans>Save search</Trans>
            </span>
          </Button>

          <Popover open={recentOpen} onOpenChange={setRecentOpen}>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="h-7 gap-1 rounded-full text-[11px]"
                />
              }
            >
              <Clock aria-hidden="true" className="size-3" />
              <span className="truncate">
                <Trans>Recent</Trans>
              </span>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-72 gap-2 p-2.5">
              {savedPresets.length > 0 ? (
                <div className="flex flex-col gap-1">
                  <span className="px-1.5 text-[11px] font-medium text-muted-foreground">
                    <Trans>Saved searches</Trans>
                  </span>
                  <ul className="flex max-h-40 flex-col gap-0.5 overflow-y-auto">
                    {savedPresets.map((preset) => (
                      <li
                        key={preset.id}
                        className="flex items-center justify-between gap-1 rounded-md px-1.5 py-1 hover:bg-muted"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onReplaceFilters(preset.filters);
                            setRecentOpen(false);
                          }}
                          className="min-w-0 flex-1 truncate text-left text-xs font-medium"
                        >
                          {preset.name}
                        </button>
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          aria-label={t`Exclude ${preset.name}`}
                          onClick={() => onDeletePreset(preset.id)}
                        >
                          <Trash2 aria-hidden="true" className="size-3 text-muted-foreground" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="flex flex-col gap-1">
                <span className="px-1.5 text-[11px] font-medium text-muted-foreground">
                  <Trans>Recent searches</Trans>
                </span>
                {recentSearches.length === 0 ? (
                  <p className="px-1.5 py-2 text-xs text-muted-foreground">
                    <Trans>No recent searches yet.</Trans>
                  </p>
                ) : (
                  <ul className="flex max-h-40 flex-col gap-0.5 overflow-y-auto">
                    {recentSearches.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => {
                            onReplaceFilters(item.filters);
                            setRecentOpen(false);
                          }}
                          className="flex w-full items-center rounded-md px-1.5 py-1 text-left text-xs hover:bg-muted"
                        >
                          <span className="truncate">{item.name}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </PopoverContent>
          </Popover>
        </div>

        {/* Toggle "Filtros básicos" (Ativa, Privada, Matriz por padrão) */}
        <div className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/40 px-2.5 py-2">
          <label
            htmlFor="descoberta-basic-filters"
            className="flex min-w-0 flex-col cursor-pointer"
          >
            <span className="text-xs font-medium text-foreground">
              <Trans>Basic filters</Trans>
            </span>
            <span className="truncate text-[11px] text-muted-foreground">
              <Trans>Active · Private · Head office</Trans>
            </span>
          </label>
          <Switch
            id="descoberta-basic-filters"
            aria-label={t`Basic filters`}
            checked={basicActive}
            onCheckedChange={(on) => onReplaceFilters(withBasicFilters(filters, on))}
          />
        </div>
      </div>

      {/* Scrollable Accordion Filter Groups */}
      <div className="rk-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
        {visibleGroupIds !== null && visibleGroupIds.size === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-muted-foreground">
            <Trans>No filter matches the search.</Trans>
          </p>
        ) : (
          <>
            <FilterGroupsCadastral
              filters={filters}
              onChange={onChange}
              visibleGroupIds={visibleGroupIds}
              forceExpand={Boolean(filterSearch.trim())}
            />
            <FilterGroupsAdvanced
              filters={filters}
              onChange={onChange}
              catalog={catalog}
              visibleGroupIds={visibleGroupIds}
              forceExpand={Boolean(filterSearch.trim())}
              onRunSignalRound={onRunSignalRound}
              runningSignalRound={runningSignalRound}
              signalScanCount={signalScanCount}
            />
          </>
        )}
      </div>

      <Dialog open={saveDialogOpen} onOpenChange={setSaveDialogOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              <Trans>Save search</Trans>
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={(event) => void submitSavePreset(event)} className="flex flex-col gap-3">
            <Input
              aria-label={t`Search name`}
              placeholder={t`E.g. Mid-size industries in the South`}
              value={presetName}
              onChange={(event) => setPresetName(event.target.value)}
              autoFocus
            />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setSaveDialogOpen(false)}>
                <Trans>Cancel</Trans>
              </Button>
              <Button type="submit" disabled={!presetName.trim()}>
                <Trans>Save</Trans>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </aside>
  );
}
