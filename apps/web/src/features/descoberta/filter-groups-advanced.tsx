import type { PostedWithin } from "@althius/contracts";
import { BRAZIL_STATES, isoDateDaysAgo, POSTED_WITHIN_VALUES } from "@althius/contracts";
import { discoverableSignalsForSegment, nichesForDiscovery } from "@althius/core/signal-catalog";
import {
  Badge,
  Button,
  Checkbox,
  cn,
  Input,
  NativeSelect,
  NativeSelectOption,
  ToggleGroup,
  ToggleGroupItem,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Play } from "lucide-react";
import { useState } from "react";
import { useCities } from "../../lib/places/use-cities";
import type { DescobertaCatalogData } from "./api";
import { useDescobertaOptions } from "./api";
import { FilterAccordionGroup, TagMultiInput } from "./filter-primitives";
import type {
  BrazilMacroRegion,
  DescobertaUiFilters,
  SocialChannel,
  SocialMatchMode,
  TradeMode,
  TriBool,
} from "./filters-model";
import { BRAZIL_REGION_STATES } from "./filters-model";
import { formatCepDisplay } from "./format";
import { SocialScribbleIcon } from "./scribbles";

const REGIONS: readonly BrazilMacroRegion[] = [
  "Sudeste",
  "Sul",
  "Nordeste",
  "Centro-Oeste",
  "Norte",
];

const LIVE_SIGNAL_IDS = new Set([
  "anuncios-meta",
  "anuncios-google",
  "anuncios-linkedin",
  "abertura-de-vagas",
  "crescimento-de-equipes",
  "licitacoes",
  "financiamento-bndes-finep",
]);

export function FilterGroupsAdvanced({
  filters,
  onChange,
  catalog: _catalog,
  visibleGroupIds,
  forceExpand,
  onRunSignalRound,
  runningSignalRound = false,
}: {
  filters: DescobertaUiFilters;
  onChange: (patch: Partial<DescobertaUiFilters>) => void;
  catalog: DescobertaCatalogData | undefined;
  visibleGroupIds: ReadonlySet<string> | null;
  forceExpand: boolean;
  onRunSignalRound?: () => void;
  runningSignalRound?: boolean;
}) {
  const { t } = useLingui();
  const [showExclusionsLoc, setShowExclusionsLoc] = useState(false);

  const show = (id: string) => visibleGroupIds === null || visibleGroupIds.has(id);

  const singleState = filters.states.length === 1 ? filters.states[0] : undefined;
  const cityOptionsQuery = useDescobertaOptions({
    field: "cities",
    state: singleState,
    limit: 120,
    enabled: Boolean(singleState),
  });
  const localCities = useCities(singleState ?? "");
  const citySuggestions =
    cityOptionsQuery.data && cityOptionsQuery.data.length > 0
      ? cityOptionsQuery.data
      : localCities.slice(0, 120).map((name) => ({ value: name, label: name }));

  const partnerQualQuery = useDescobertaOptions({
    field: "partnerQualifications",
    limit: 80,
  });

  const signalsCatalog = discoverableSignalsForSegment(filters.segments[0], filters.primaryCnaes);
  const nicheRoles = nichesForDiscovery(filters.segments[0], filters.primaryCnaes);
  const suggestedRoles = [
    ...new Set(nicheRoles.recommended.flatMap((niche) => niche.suggestedRoles)),
  ].slice(0, 10);

  const jobsSelected =
    filters.signals.includes("abertura-de-vagas") ||
    filters.signals.includes("crescimento-de-equipes");
  const newCompanySelected = filters.signals.includes("nova-empresa-aberta");
  const hasLiveSignalSelected = filters.signals.some((id) => LIVE_SIGNAL_IDS.has(id));

  const receitaSource = t`Receita Federal`;
  const geoSource = t`Receita Federal / IBGE / CEPs`;
  const pgfnSource = t`PGFN (Dados Abertos)`;
  const mdicSource = t`MDIC / Siscomex`;
  const estimateSource = t`Estimativa (CNAE / Receita Federal)`;
  const digitalSource = t`Enriquecimento web e Receita Federal`;
  const signalsSource = t`Catálogo de Sinais Althius`;

  const socialChannelsList: ReadonlyArray<{ id: SocialChannel; label: string }> = [
    { id: "instagram", label: "Instagram" },
    { id: "facebook", label: "Facebook" },
    { id: "linkedin", label: "LinkedIn" },
    { id: "website", label: t`Site` },
    { id: "x", label: "X" },
  ];

  const annexOptions = [
    { value: 1, label: t`Anexo I — Comércio` },
    { value: 2, label: t`Anexo II — Indústria` },
    { value: 3, label: t`Anexo III — Serviços` },
    { value: 4, label: t`Anexo IV — Construção, vigilância e limpeza` },
    { value: 5, label: t`Anexo V — Serviços intelectuais` },
  ] as const;

  const postedLabels: Record<PostedWithin, string> = {
    "24h": "24h",
    "48h": "48h",
    "3d": "3d",
    "7d": "7d",
    "30d": "30d",
  };

  return (
    <>
      {show("localizacao") ? (
        <FilterAccordionGroup
          id="localizacao"
          title={t`Localização`}
          source={geoSource}
          forceOpen={forceExpand}
          activeCount={
            filters.regions.length +
            filters.states.length +
            filters.cities.length +
            filters.excludeCities.length +
            filters.districts.length +
            filters.excludeDistricts.length +
            filters.postalCodes.length +
            (filters.radiusFromCnpj.replace(/\D/g, "").length === 14 && filters.radiusKmInput.trim()
              ? 1
              : 0)
          }
          onClear={() =>
            onChange({
              regions: [],
              states: [],
              cities: [],
              excludeCities: [],
              districts: [],
              excludeDistricts: [],
              postalCodes: [],
              radiusFromCnpj: "",
              radiusKmInput: "",
            })
          }
        >
          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">
              <Trans>Região</Trans>
            </span>
            <div className="flex flex-wrap gap-1">
              {REGIONS.map((region) => {
                const active = filters.regions.includes(region);
                return (
                  <Button
                    key={region}
                    type="button"
                    size="xs"
                    variant={active ? "default" : "outline"}
                    aria-pressed={active}
                    className="h-6 rounded-full px-2.5 text-[11px]"
                    onClick={() =>
                      onChange({
                        regions: active
                          ? filters.regions.filter((item) => item !== region)
                          : [...filters.regions, region],
                      })
                    }
                  >
                    {region}
                  </Button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">
              <Trans>UF (Estado)</Trans>
            </span>
            <div className="grid grid-cols-6 gap-1">
              {BRAZIL_STATES.map((uf) => {
                const viaRegion = filters.regions.some((reg) =>
                  BRAZIL_REGION_STATES[reg].includes(uf.code),
                );
                const selected = filters.states.includes(uf.code);
                return (
                  <button
                    key={uf.code}
                    type="button"
                    title={uf.name}
                    aria-label={`${uf.name} (${uf.code})`}
                    aria-pressed={selected || viaRegion}
                    onClick={() =>
                      onChange({
                        states: selected
                          ? filters.states.filter((code) => code !== uf.code)
                          : [...filters.states, uf.code],
                      })
                    }
                    className={cn(
                      "flex h-6 items-center justify-center rounded-md border text-[11px] font-medium transition-colors",
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : viaRegion
                          ? "border-primary/40 bg-primary/15 text-foreground"
                          : "border-border/70 bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {uf.code}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">
              <Trans>Município</Trans>
            </span>
            <TagMultiInput
              label={t`Municípios`}
              placeholder={t`Digite o município e tecle Enter…`}
              values={filters.cities}
              onChange={(cities) => onChange({ cities })}
              suggestions={citySuggestions}
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">
              <Trans>Bairro</Trans>
            </span>
            <TagMultiInput
              label={t`Bairros`}
              placeholder={t`Digite o bairro e tecle Enter…`}
              values={filters.districts}
              onChange={(districts) => onChange({ districts })}
              maxItems={20}
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">
              <Trans>CEP</Trans>
            </span>
            <TagMultiInput
              label={t`CEPs`}
              placeholder={t`CEP de 8 dígitos (ex: 01310-100)`}
              values={filters.postalCodes.map(formatCepDisplay)}
              normalizeItem={(raw) => {
                const digits = raw.replace(/\D/g, "");
                return digits.length === 8 ? formatCepDisplay(digits) : undefined;
              }}
              onChange={(formatted) =>
                onChange({
                  postalCodes: formatted.map((item) => item.replace(/\D/g, "")),
                })
              }
              maxItems={50}
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">
              <Trans>Raio (km) a partir de um CNPJ</Trans>
            </span>
            <div className="grid grid-cols-[1fr_5.5rem] gap-1.5">
              <Input
                aria-label={t`CNPJ de referência para raio`}
                placeholder={t`CNPJ (14 dígitos)`}
                value={filters.radiusFromCnpj}
                onChange={(event) => onChange({ radiusFromCnpj: event.target.value })}
                className="h-8 text-xs"
              />
              <Input
                aria-label={t`Raio em km`}
                placeholder={t`km`}
                inputMode="numeric"
                value={filters.radiusKmInput}
                onChange={(event) => onChange({ radiusKmInput: event.target.value })}
                className="h-8 text-xs"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowExclusionsLoc((open) => !open)}
            className="self-start text-xs text-muted-foreground underline underline-offset-3 hover:text-foreground"
          >
            <Trans>Excluir municípios ou bairros</Trans>
          </button>
          {showExclusionsLoc ||
          filters.excludeCities.length > 0 ||
          filters.excludeDistricts.length > 0 ? (
            <div className="flex flex-col gap-2 rounded-lg bg-muted/40 p-2">
              <TagMultiInput
                label={t`Excluir municípios`}
                placeholder={t`Excluir município…`}
                values={filters.excludeCities}
                onChange={(excludeCities) => onChange({ excludeCities })}
              />
              <TagMultiInput
                label={t`Excluir bairros`}
                placeholder={t`Excluir bairro…`}
                values={filters.excludeDistricts}
                onChange={(excludeDistricts) => onChange({ excludeDistricts })}
              />
            </div>
          ) : null}
        </FilterAccordionGroup>
      ) : null}

      {show("socios") ? (
        <FilterAccordionGroup
          id="socios"
          title={t`Sócios`}
          source={receitaSource}
          forceOpen={forceExpand}
          activeCount={
            (filters.partnerName.trim() ? 1 : 0) +
            (filters.partnerQualification ? 1 : 0) +
            (filters.partnerCountMinInput.trim() || filters.partnerCountMaxInput.trim() ? 1 : 0) +
            (filters.foreignPartner ? 1 : 0)
          }
          onClear={() =>
            onChange({
              partnerName: "",
              partnerQualification: "",
              partnerCountMinInput: "",
              partnerCountMaxInput: "",
              foreignPartner: "",
            })
          }
        >
          <Input
            aria-label={t`Nome do sócio`}
            placeholder={t`Nome do sócio ou administrador…`}
            value={filters.partnerName}
            onChange={(event) => onChange({ partnerName: event.target.value })}
            className="h-8 text-xs"
          />

          <NativeSelect
            aria-label={t`Qualificação do sócio`}
            value={filters.partnerQualification}
            onChange={(event) => onChange({ partnerQualification: event.target.value })}
            className="w-full text-xs"
          >
            <NativeSelectOption value="">{t`Qualificação: todas`}</NativeSelectOption>
            {(partnerQualQuery.data ?? []).map((opt) => (
              <NativeSelectOption key={opt.value} value={opt.value}>
                {opt.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">
              <Trans>Quantidade de sócios</Trans>
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              <Input
                aria-label={t`Sócios mínimo`}
                placeholder={t`Mín`}
                inputMode="numeric"
                value={filters.partnerCountMinInput}
                onChange={(event) => onChange({ partnerCountMinInput: event.target.value })}
                className="h-8 text-xs"
              />
              <Input
                aria-label={t`Sócios máximo`}
                placeholder={t`Máx`}
                inputMode="numeric"
                value={filters.partnerCountMaxInput}
                onChange={(event) => onChange({ partnerCountMaxInput: event.target.value })}
                className="h-8 text-xs"
              />
            </div>
          </div>

          <NativeSelect
            aria-label={t`Sócio estrangeiro`}
            value={filters.foreignPartner}
            onChange={(event) => onChange({ foreignPartner: event.target.value as TriBool })}
            className="w-full text-xs"
          >
            <NativeSelectOption value="">{t`Sócio estrangeiro: todos`}</NativeSelectOption>
            <NativeSelectOption value="yes">{t`Possui sócio estrangeiro`}</NativeSelectOption>
            <NativeSelectOption value="no">{t`Sem sócio estrangeiro`}</NativeSelectOption>
          </NativeSelect>
        </FilterAccordionGroup>
      ) : null}

      {show("contatos-redes") ? (
        <FilterAccordionGroup
          id="contatos-redes"
          title={t`Contatos e Redes Sociais`}
          source={digitalSource}
          forceOpen={forceExpand}
          activeCount={
            filters.socialChannels.length +
            (filters.hasPhone ? 1 : 0) +
            (filters.hasEmailDomain ? 1 : 0)
          }
          onClear={() =>
            onChange({
              socialChannels: [],
              socialMatchMode: "must_contain",
              hasPhone: "",
              hasEmailDomain: "",
            })
          }
        >
          <ToggleGroup
            aria-label={t`Regra de combinação de canais`}
            value={[filters.socialMatchMode]}
            onValueChange={([next]) => {
              if (next === "must_contain" || next === "any" || next === "all") {
                onChange({ socialMatchMode: next as SocialMatchMode });
              }
            }}
            className="flex w-full rounded-lg bg-muted p-0.5"
          >
            <ToggleGroupItem
              value="must_contain"
              className="flex-1 rounded-md px-1.5 py-1 text-[11px] aria-pressed:bg-background aria-pressed:shadow-xs"
            >
              <Trans>Deve conter</Trans>
            </ToggleGroupItem>
            <ToggleGroupItem
              value="any"
              className="flex-1 rounded-md px-1.5 py-1 text-[11px] aria-pressed:bg-background aria-pressed:shadow-xs"
            >
              <Trans>Ou</Trans>
            </ToggleGroupItem>
            <ToggleGroupItem
              value="all"
              className="flex-1 rounded-md px-1.5 py-1 text-[11px] aria-pressed:bg-background aria-pressed:shadow-xs"
            >
              <Trans>E</Trans>
            </ToggleGroupItem>
          </ToggleGroup>

          <div className="flex flex-col gap-1.5">
            {socialChannelsList.map((channel) => {
              // X is not collected by the enrichment yet: shown as "em breve", never applied.
              const soon = channel.id === "x";
              const checked = !soon && filters.socialChannels.includes(channel.id);
              const inputId = `descoberta-social-${channel.id}`;
              return (
                <label
                  key={channel.id}
                  htmlFor={inputId}
                  className="flex cursor-pointer items-center gap-2 text-xs"
                >
                  <Checkbox
                    id={inputId}
                    checked={checked}
                    disabled={soon}
                    onCheckedChange={(on) =>
                      onChange({
                        socialChannels: on
                          ? [...filters.socialChannels, channel.id]
                          : filters.socialChannels.filter((item) => item !== channel.id),
                      })
                    }
                  />
                  <SocialScribbleIcon kind={channel.id} active={checked} size={14} />
                  <span>{channel.label}</span>
                  {soon ? (
                    <Badge variant="neutral" className="h-4 px-1.5 text-[10px] font-normal">
                      <Trans>em breve</Trans>
                    </Badge>
                  ) : null}
                </label>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-1.5 border-t border-border/50 pt-2">
            <label
              htmlFor="descoberta-has-phone"
              className="flex cursor-pointer items-center gap-1.5 text-xs"
            >
              <Checkbox
                id="descoberta-has-phone"
                checked={filters.hasPhone === "yes"}
                onCheckedChange={(on) => onChange({ hasPhone: on ? "yes" : "" })}
              />
              <span>
                <Trans>Com telefone</Trans>
              </span>
            </label>
            <label
              htmlFor="descoberta-has-email"
              className="flex cursor-pointer items-center gap-1.5 text-xs"
            >
              <Checkbox
                id="descoberta-has-email"
                checked={filters.hasEmailDomain === "yes"}
                onCheckedChange={(on) => onChange({ hasEmailDomain: on ? "yes" : "" })}
              />
              <span>
                <Trans>Com e-mail</Trans>
              </span>
            </label>
          </div>
        </FilterAccordionGroup>
      ) : null}

      {show("dividas") ? (
        <FilterAccordionGroup
          id="dividas"
          title={t`Dívidas Públicas`}
          source={pgfnSource}
          forceOpen={forceExpand}
          activeCount={
            (filters.hasDebt ? 1 : 0) +
            (filters.debtKind ? 1 : 0) +
            (filters.debtMinInput.trim() ? 1 : 0)
          }
          onClear={() => onChange({ hasDebt: "", debtKind: "", debtMinInput: "" })}
        >
          <NativeSelect
            aria-label={t`Situação de dívida ativa`}
            value={filters.hasDebt}
            onChange={(event) => onChange({ hasDebt: event.target.value as TriBool })}
            className="w-full text-xs"
          >
            <NativeSelectOption value="">{t`Dívida ativa: qualquer`}</NativeSelectOption>
            <NativeSelectOption value="yes">{t`Possui dívida ativa`}</NativeSelectOption>
            <NativeSelectOption value="no">{t`Sem dívida ativa`}</NativeSelectOption>
          </NativeSelect>

          <NativeSelect
            aria-label={t`Natureza da dívida pública`}
            value={filters.debtKind}
            onChange={(event) =>
              onChange({ debtKind: event.target.value as DescobertaUiFilters["debtKind"] })
            }
            className="w-full text-xs"
          >
            <NativeSelectOption value="">{t`Total (qualquer natureza)`}</NativeSelectOption>
            <NativeSelectOption value="fgts">{t`FGTS`}</NativeSelectOption>
            <NativeSelectOption value="previdenciaria">{t`Previdenciária`}</NativeSelectOption>
            <NativeSelectOption value="naoPrevidenciaria">
              {t`Não previdenciária`}
            </NativeSelectOption>
          </NativeSelect>

          <Input
            aria-label={t`Valor mínimo da dívida (R$)`}
            placeholder={t`Valor mínimo (ex: 50K ou 1M)`}
            value={filters.debtMinInput}
            onChange={(event) => onChange({ debtMinInput: event.target.value })}
            className="h-8 text-xs"
          />
        </FilterAccordionGroup>
      ) : null}

      {show("comex") ? (
        <FilterAccordionGroup
          id="comex"
          title={t`Comércio Exterior`}
          source={mdicSource}
          badge={t`em breve`}
          unavailable
          unavailableReason={t`Em breve. A lista oficial do MDIC de importadores e exportadores foi descontinuada em 2023 por sigilo fiscal, então este filtro ainda não traz empresas.`}
          forceOpen={forceExpand}
          activeCount={(filters.tradeMode ? 1 : 0) + (filters.tradeYearInput.trim() ? 1 : 0)}
          onClear={() => onChange({ tradeMode: "", tradeYearInput: "" })}
        >
          <NativeSelect
            aria-label={t`Operação de comércio exterior`}
            value={filters.tradeMode}
            disabled
            onChange={(event) => onChange({ tradeMode: event.target.value as TradeMode })}
            className="w-full text-xs"
          >
            <NativeSelectOption value="">{t`Operação: qualquer`}</NativeSelectOption>
            <NativeSelectOption value="importer">{t`Importa`}</NativeSelectOption>
            <NativeSelectOption value="exporter">{t`Exporta`}</NativeSelectOption>
            <NativeSelectOption value="both">{t`Ambos (importa e exporta)`}</NativeSelectOption>
          </NativeSelect>

          <Input
            aria-label={t`Ano de referência Comex`}
            placeholder={t`Ano (ex: 2023)`}
            inputMode="numeric"
            value={filters.tradeYearInput}
            disabled
            onChange={(event) => onChange({ tradeYearInput: event.target.value })}
            className="h-8 text-xs"
          />
        </FilterAccordionGroup>
      ) : null}

      {show("tributacao") ? (
        <FilterAccordionGroup
          id="tributacao"
          title={t`Tributação`}
          source={estimateSource}
          badge={t`estimado`}
          forceOpen={forceExpand}
          activeCount={filters.simplesAnnex.length}
          onClear={() => onChange({ simplesAnnex: [] })}
        >
          <div className="flex flex-col gap-1.5">
            {annexOptions.map((item) => {
              const annexId = `descoberta-annex-${item.value}`;
              return (
                <label
                  key={item.value}
                  htmlFor={annexId}
                  className="flex cursor-pointer items-center gap-2 text-xs"
                >
                  <Checkbox
                    id={annexId}
                    checked={filters.simplesAnnex.includes(item.value)}
                    onCheckedChange={(on) =>
                      onChange({
                        simplesAnnex: on
                          ? [...filters.simplesAnnex, item.value]
                          : filters.simplesAnnex.filter((annex) => annex !== item.value),
                      })
                    }
                  />
                  <span>{item.label}</span>
                </label>
              );
            })}
          </div>
        </FilterAccordionGroup>
      ) : null}

      {show("sinais") ? (
        <FilterAccordionGroup
          id="sinais"
          title={t`Sinais`}
          source={signalsSource}
          forceOpen={forceExpand}
          activeCount={filters.signals.length}
          onClear={() =>
            onChange({
              signals: [],
              allSignalsRequired: false,
              jobRoles: [],
              postedWithin: "",
              newCompanyDays: null,
            })
          }
        >
          <div className="flex flex-col gap-1.5">
            {signalsCatalog.map((signal) => {
              const checked = filters.signals.includes(signal.id);
              const sigId = `descoberta-signal-${signal.id}`;
              return (
                <label
                  key={signal.id}
                  htmlFor={sigId}
                  className="flex cursor-pointer items-start gap-2 text-xs leading-snug"
                >
                  <Checkbox
                    id={sigId}
                    checked={checked}
                    onCheckedChange={(on) => {
                      const nextSignals = on
                        ? [...filters.signals, signal.id].slice(0, 6)
                        : filters.signals.filter((id) => id !== signal.id);
                      onChange({
                        signals: nextSignals,
                        ...(signal.id === "nova-empresa-aberta" && on && !filters.newCompanyDays
                          ? {
                              newCompanyDays: 30,
                              openedFrom: isoDateDaysAgo(new Date(), 30),
                            }
                          : {}),
                      });
                    }}
                    className="mt-0.5 shrink-0"
                  />
                  <span>{signal.name}</span>
                </label>
              );
            })}
          </div>

          {newCompanySelected ? (
            <div className="flex flex-col gap-1 rounded-lg bg-muted/50 p-2">
              <span className="text-[11px] text-muted-foreground">
                <Trans>Janela de nova empresa</Trans>
              </span>
              <div className="flex gap-1">
                {([30, 60, 90] as const).map((days) => (
                  <Button
                    key={days}
                    type="button"
                    size="xs"
                    variant={filters.newCompanyDays === days ? "default" : "outline"}
                    className="h-6 flex-1 rounded-full text-[11px]"
                    onClick={() =>
                      onChange({
                        newCompanyDays: days,
                        openedFrom: isoDateDaysAgo(new Date(), days),
                        openedTo: "",
                      })
                    }
                  >
                    {t`${days}d`}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          {jobsSelected ? (
            <div className="flex flex-col gap-2 rounded-lg bg-muted/50 p-2">
              <span className="text-[11px] text-muted-foreground">
                <Trans>Cargos das vagas</Trans>
              </span>
              <TagMultiInput
                label={t`Cargos das vagas`}
                placeholder={t`Ex: SDR, Executivo de Contas…`}
                values={filters.jobRoles}
                onChange={(jobRoles) => onChange({ jobRoles })}
                maxItems={6}
                suggestions={suggestedRoles.map((role) => ({ value: role, label: role }))}
              />
              <div className="flex flex-wrap gap-1">
                {POSTED_WITHIN_VALUES.map((windowVal) => (
                  <Button
                    key={windowVal}
                    type="button"
                    size="xs"
                    variant={(filters.postedWithin || "30d") === windowVal ? "default" : "outline"}
                    className="h-6 rounded-full px-2 text-[11px]"
                    onClick={() => onChange({ postedWithin: windowVal === "30d" ? "" : windowVal })}
                  >
                    {postedLabels[windowVal]}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          {hasLiveSignalSelected && onRunSignalRound ? (
            <div className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/70 p-2">
              <p className="text-[11px] text-muted-foreground">
                <Trans>
                  Sinais ao vivo (anúncios, vagas, licitações, BNDES) rodam em rodada dedicada de
                  prospecção.
                </Trans>
              </p>
              <Button
                type="button"
                size="xs"
                disabled={runningSignalRound}
                onClick={onRunSignalRound}
                className="w-full gap-1.5 rounded-full"
              >
                <Play aria-hidden="true" className="size-3" />
                {runningSignalRound ? (
                  <Trans>Iniciando busca por sinais…</Trans>
                ) : (
                  <Trans>Buscar empresas com este sinal</Trans>
                )}
              </Button>
            </div>
          ) : null}
        </FilterAccordionGroup>
      ) : null}
    </>
  );
}
