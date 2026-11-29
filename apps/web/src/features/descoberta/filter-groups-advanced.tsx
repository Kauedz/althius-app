import { BRAZIL_STATES } from "@althius/contracts";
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
import { trafficBandOptions, WEB_TECH_OPTIONS } from "./web-signals";

const REGIONS: readonly BrazilMacroRegion[] = [
  "Sudeste",
  "Sul",
  "Nordeste",
  "Centro-Oeste",
  "Norte",
];

export function FilterGroupsAdvanced({
  filters,
  onChange,
  catalog,
  visibleGroupIds,
  forceExpand,
}: {
  filters: DescobertaUiFilters;
  onChange: (patch: Partial<DescobertaUiFilters>) => void;
  catalog: DescobertaCatalogData | undefined;
  visibleGroupIds: ReadonlySet<string> | null;
  forceExpand: boolean;
}) {
  const { t } = useLingui();
  const [showExclusionsLoc, setShowExclusionsLoc] = useState(false);

  const show = (id: string) => visibleGroupIds === null || visibleGroupIds.has(id);
  // Once the catalog has loaded, a debt base that was never imported says so, instead of a filter that matches nothing.
  const debtsMissing =
    catalog !== undefined &&
    !catalog.datasets.some((dataset) => dataset.dataset === "pgfn" && dataset.rows > 0);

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

  const receitaSource = t`Federal Revenue`;
  const geoSource = t`Federal Revenue / IBGE / CEPs`;
  const pgfnSource = t`PGFN (Open Data)`;
  const mdicSource = t`MDIC / Siscomex`;
  const estimateSource = t`Estimate (CNAE / Federal Revenue)`;
  const digitalSource = t`Web enrichment and Federal Revenue`;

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
            <span className="text-xs text-muted-foreground">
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
                    className="h-6 rounded-full px-2.5 text-xs"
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
            <span className="text-xs text-muted-foreground">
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
                      "flex h-6 items-center justify-center rounded-md border text-xs font-medium transition-colors",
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
            <span className="text-xs text-muted-foreground">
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
            <span className="text-xs text-muted-foreground">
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
            <span className="text-xs text-muted-foreground">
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
            <span className="text-xs text-muted-foreground">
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
            <span className="text-xs text-muted-foreground">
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
            filters.trafficBands.length +
            filters.techs.length +
            (filters.hasPhone ? 1 : 0) +
            (filters.hasEmailDomain ? 1 : 0)
          }
          onClear={() =>
            onChange({
              socialChannels: [],
              socialMatchMode: "must_contain",
              trafficBands: [],
              techs: [],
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
              className="flex-1 rounded-md px-1.5 py-1 text-xs aria-pressed:bg-background aria-pressed:shadow-xs"
            >
              <Trans>Must contain</Trans>
            </ToggleGroupItem>
            <ToggleGroupItem
              value="any"
              className="flex-1 rounded-md px-1.5 py-1 text-xs aria-pressed:bg-background aria-pressed:shadow-xs"
            >
              <Trans>Or</Trans>
            </ToggleGroupItem>
            <ToggleGroupItem
              value="all"
              className="flex-1 rounded-md px-1.5 py-1 text-xs aria-pressed:bg-background aria-pressed:shadow-xs"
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
                    <Badge variant="neutral" className="h-4 px-1.5 text-xs font-normal">
                      <Trans>coming soon</Trans>
                    </Badge>
                  ) : null}
                </label>
              );
            })}
          </div>

          <fieldset className="flex flex-col gap-1.5 border-t border-border/50 pt-2">
            <legend className="mb-1 text-xs font-medium text-muted-foreground">
              <Trans>Site audience</Trans>
            </legend>
            {trafficBandOptions().map((band) => (
              <label
                key={band.value}
                htmlFor={`descoberta-traffic-${band.value}`}
                className="flex cursor-pointer items-center gap-2 text-xs"
              >
                <Checkbox
                  id={`descoberta-traffic-${band.value}`}
                  checked={filters.trafficBands.includes(band.value)}
                  onCheckedChange={(on) =>
                    onChange({
                      trafficBands: on
                        ? [...filters.trafficBands, band.value]
                        : filters.trafficBands.filter((item) => item !== band.value),
                    })
                  }
                />
                <span>{band.label}</span>
              </label>
            ))}
          </fieldset>

          <fieldset className="grid grid-cols-2 gap-1.5 border-t border-border/50 pt-2">
            <legend className="col-span-2 mb-1 text-xs font-medium text-muted-foreground">
              <Trans>Site technologies</Trans>
            </legend>
            {WEB_TECH_OPTIONS.map((tech) => (
              <label
                key={tech.value}
                htmlFor={`descoberta-tech-${tech.value}`}
                className="flex cursor-pointer items-center gap-1.5 text-xs"
              >
                <Checkbox
                  id={`descoberta-tech-${tech.value}`}
                  checked={filters.techs.includes(tech.value)}
                  onCheckedChange={(on) =>
                    onChange({
                      techs: on
                        ? [...filters.techs, tech.value]
                        : filters.techs.filter((item) => item !== tech.value),
                    })
                  }
                />
                <span className="truncate">{tech.label}</span>
              </label>
            ))}
          </fieldset>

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
          {...(debtsMissing
            ? {
                unavailable: true,
                unavailableReason: t`The tax debt data has not been loaded into this base yet, so this filter cannot find companies.`,
              }
            : {})}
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
    </>
  );
}
