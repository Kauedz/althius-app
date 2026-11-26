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
  signalScanCount,
}: {
  filters: DescobertaUiFilters;
  onChange: (patch: Partial<DescobertaUiFilters>) => void;
  catalog: DescobertaCatalogData | undefined;
  visibleGroupIds: ReadonlySet<string> | null;
  forceExpand: boolean;
  onRunSignalRound?: () => void;
  runningSignalRound?: boolean;
  /** How many of the filtered companies a signal search would check (capped). */
  signalScanCount?: number | undefined;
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

  const receitaSource = t`Federal Revenue`;
  const geoSource = t`Federal Revenue / IBGE / CEPs`;
  const pgfnSource = t`PGFN (Open Data)`;
  const mdicSource = t`MDIC / Siscomex`;
  const estimateSource = t`Estimate (CNAE / Federal Revenue)`;
  const digitalSource = t`Web enrichment and Federal Revenue`;
  const signalsSource = t`Althius Signal Catalog`;

  const socialChannelsList: ReadonlyArray<{ id: SocialChannel; label: string }> = [
    { id: "instagram", label: "Instagram" },
    { id: "facebook", label: "Facebook" },
    { id: "linkedin", label: "LinkedIn" },
    { id: "website", label: t`Website` },
    { id: "x", label: "X" },
  ];

  const annexOptions = [
    { value: 1, label: t`Annex I — Commerce` },
    { value: 2, label: t`Annex II — Industry` },
    { value: 3, label: t`Annex III — Services` },
    { value: 4, label: t`Annex IV — Construction, security and cleaning` },
    { value: 5, label: t`Annex V — Intellectual services` },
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
          title={t`Location`}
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
              <Trans>Region</Trans>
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
              <Trans>State (UF)</Trans>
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
              <Trans>City</Trans>
            </span>
            <TagMultiInput
              label={t`Cities`}
              placeholder={t`Type the city and press Enter…`}
              values={filters.cities}
              onChange={(cities) => onChange({ cities })}
              suggestions={citySuggestions}
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">
              <Trans>District</Trans>
            </span>
            <TagMultiInput
              label={t`Districts`}
              placeholder={t`Type the district and press Enter…`}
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
              placeholder={t`8-digit CEP (e.g. 01310-100)`}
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
              <Trans>Radius (km) from a CNPJ</Trans>
            </span>
            <div className="grid grid-cols-[1fr_5.5rem] gap-1.5">
              <Input
                aria-label={t`Reference CNPJ for the radius`}
                placeholder={t`CNPJ (14 digits)`}
                value={filters.radiusFromCnpj}
                onChange={(event) => onChange({ radiusFromCnpj: event.target.value })}
                className="h-8 text-xs"
              />
              <Input
                aria-label={t`Radius in km`}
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
            <Trans>Exclude cities or districts</Trans>
          </button>
          {showExclusionsLoc ||
          filters.excludeCities.length > 0 ||
          filters.excludeDistricts.length > 0 ? (
            <div className="flex flex-col gap-2 rounded-lg bg-muted/40 p-2">
              <TagMultiInput
                label={t`Exclude cities`}
                placeholder={t`Exclude city…`}
                values={filters.excludeCities}
                onChange={(excludeCities) => onChange({ excludeCities })}
              />
              <TagMultiInput
                label={t`Exclude districts`}
                placeholder={t`Exclude district…`}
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
          title={t`Partners`}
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
            aria-label={t`Partner name`}
            placeholder={t`Partner or administrator name…`}
            value={filters.partnerName}
            onChange={(event) => onChange({ partnerName: event.target.value })}
            className="h-8 text-xs"
          />

          <NativeSelect
            aria-label={t`Partner qualification`}
            value={filters.partnerQualification}
            onChange={(event) => onChange({ partnerQualification: event.target.value })}
            className="w-full text-xs"
          >
            <NativeSelectOption value="">{t`Qualification: all`}</NativeSelectOption>
            {(partnerQualQuery.data ?? []).map((opt) => (
              <NativeSelectOption key={opt.value} value={opt.value}>
                {opt.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">
              <Trans>Number of partners</Trans>
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              <Input
                aria-label={t`Minimum partners`}
                placeholder={t`Min`}
                inputMode="numeric"
                value={filters.partnerCountMinInput}
                onChange={(event) => onChange({ partnerCountMinInput: event.target.value })}
                className="h-8 text-xs"
              />
              <Input
                aria-label={t`Maximum partners`}
                placeholder={t`Max`}
                inputMode="numeric"
                value={filters.partnerCountMaxInput}
                onChange={(event) => onChange({ partnerCountMaxInput: event.target.value })}
                className="h-8 text-xs"
              />
            </div>
          </div>

          <NativeSelect
            aria-label={t`Foreign partner`}
            value={filters.foreignPartner}
            onChange={(event) => onChange({ foreignPartner: event.target.value as TriBool })}
            className="w-full text-xs"
          >
            <NativeSelectOption value="">{t`Foreign partner: all`}</NativeSelectOption>
            <NativeSelectOption value="yes">{t`Has a foreign partner`}</NativeSelectOption>
            <NativeSelectOption value="no">{t`No foreign partner`}</NativeSelectOption>
          </NativeSelect>
        </FilterAccordionGroup>
      ) : null}

      {show("contatos-redes") ? (
        <FilterAccordionGroup
          id="contatos-redes"
          title={t`Contacts and Social Media`}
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
            aria-label={t`Channel matching rule`}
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
              <Trans>Must contain</Trans>
            </ToggleGroupItem>
            <ToggleGroupItem
              value="any"
              className="flex-1 rounded-md px-1.5 py-1 text-[11px] aria-pressed:bg-background aria-pressed:shadow-xs"
            >
              <Trans>Or</Trans>
            </ToggleGroupItem>
            <ToggleGroupItem
              value="all"
              className="flex-1 rounded-md px-1.5 py-1 text-[11px] aria-pressed:bg-background aria-pressed:shadow-xs"
            >
              <Trans>And</Trans>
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
                      <Trans>coming soon</Trans>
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
                <Trans>With phone</Trans>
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
                <Trans>With e-mail</Trans>
              </span>
            </label>
          </div>
        </FilterAccordionGroup>
      ) : null}

      {show("dividas") ? (
        <FilterAccordionGroup
          id="dividas"
          title={t`Public Debts`}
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
            aria-label={t`Tax debt status`}
            value={filters.hasDebt}
            onChange={(event) => onChange({ hasDebt: event.target.value as TriBool })}
            className="w-full text-xs"
          >
            <NativeSelectOption value="">{t`Tax debt: any`}</NativeSelectOption>
            <NativeSelectOption value="yes">{t`Has tax debt`}</NativeSelectOption>
            <NativeSelectOption value="no">{t`No tax debt`}</NativeSelectOption>
          </NativeSelect>

          <NativeSelect
            aria-label={t`Nature of the public debt`}
            value={filters.debtKind}
            onChange={(event) =>
              onChange({ debtKind: event.target.value as DescobertaUiFilters["debtKind"] })
            }
            className="w-full text-xs"
          >
            <NativeSelectOption value="">{t`Total (any nature)`}</NativeSelectOption>
            <NativeSelectOption value="fgts">{t`FGTS`}</NativeSelectOption>
            <NativeSelectOption value="previdenciaria">{t`Social security`}</NativeSelectOption>
            <NativeSelectOption value="naoPrevidenciaria">
              {t`Non-social-security`}
            </NativeSelectOption>
          </NativeSelect>

          <Input
            aria-label={t`Minimum debt amount (R$)`}
            placeholder={t`Minimum amount (e.g. 50K or 1M)`}
            value={filters.debtMinInput}
            onChange={(event) => onChange({ debtMinInput: event.target.value })}
            className="h-8 text-xs"
          />
        </FilterAccordionGroup>
      ) : null}

      {show("comex") ? (
        <FilterAccordionGroup
          id="comex"
          title={t`Foreign Trade`}
          source={mdicSource}
          badge={t`coming soon`}
          unavailable
          unavailableReason={t`Coming soon. The official MDIC list of importers and exporters was discontinued in 2023 for tax secrecy, so this filter does not return companies yet.`}
          forceOpen={forceExpand}
          activeCount={(filters.tradeMode ? 1 : 0) + (filters.tradeYearInput.trim() ? 1 : 0)}
          onClear={() => onChange({ tradeMode: "", tradeYearInput: "" })}
        >
          <NativeSelect
            aria-label={t`Foreign trade operation`}
            value={filters.tradeMode}
            disabled
            onChange={(event) => onChange({ tradeMode: event.target.value as TradeMode })}
            className="w-full text-xs"
          >
            <NativeSelectOption value="">{t`Operation: any`}</NativeSelectOption>
            <NativeSelectOption value="importer">{t`Imports`}</NativeSelectOption>
            <NativeSelectOption value="exporter">{t`Exports`}</NativeSelectOption>
            <NativeSelectOption value="both">{t`Both (imports and exports)`}</NativeSelectOption>
          </NativeSelect>

          <Input
            aria-label={t`Foreign trade reference year`}
            placeholder={t`Year (e.g. 2023)`}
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
          title={t`Taxation`}
          source={estimateSource}
          badge={t`estimated`}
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
          title={t`Signals`}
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
                <Trans>New company window</Trans>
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
                <Trans>Job titles</Trans>
              </span>
              <TagMultiInput
                label={t`Job titles`}
                placeholder={t`E.g. SDR, Account Executive…`}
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

          {filters.signals.length > 0 && onRunSignalRound ? (
            <div
              data-testid="descoberta-signal-scan"
              className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/70 p-2"
            >
              <p className="text-[11px] text-muted-foreground">
                {hasLiveSignalSelected ? (
                  <Trans>
                    Signals are checked only on the companies the other filters left, last night's
                    index first and then live, within your plan credits.
                  </Trans>
                ) : (
                  <Trans>Signals are checked only on the companies the other filters left.</Trans>
                )}
              </p>
              <Button
                type="button"
                size="xs"
                data-testid="descoberta-signal-scan-run"
                disabled={runningSignalRound || !signalScanCount}
                onClick={onRunSignalRound}
                className="w-full gap-1.5 rounded-full"
              >
                <Play aria-hidden="true" className="size-3" />
                {runningSignalRound ? (
                  <Trans>Starting signal search…</Trans>
                ) : signalScanCount ? (
                  <Trans>Find signals in {signalScanCount} companies</Trans>
                ) : (
                  <Trans>Narrow the filters to find signals</Trans>
                )}
              </Button>
            </div>
          ) : null}
        </FilterAccordionGroup>
      ) : null}
    </>
  );
}
