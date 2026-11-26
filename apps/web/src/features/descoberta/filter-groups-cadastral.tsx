import type { CompanySize, DiscoverySegmentId } from "@althius/contracts";
import { DISCOVERY_SEGMENTS, isoDateDaysAgo } from "@althius/contracts";
import { Button, Checkbox, Input, NativeSelect, NativeSelectOption, Switch } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { FilterAccordionGroup, FiveLevelCnaePicker, ValueChips } from "./filter-primitives";
import type { DescobertaUiFilters, TriBool } from "./filters-model";
import {
  formatCnpjDisplay,
  formatCompactBrl,
  parseBulkIdentifiers,
  parseCompactNumber,
} from "./format";

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function FilterGroupsCadastral({
  filters,
  onChange,
  visibleGroupIds,
  forceExpand,
}: {
  filters: DescobertaUiFilters;
  onChange: (patch: Partial<DescobertaUiFilters>) => void;
  visibleGroupIds: ReadonlySet<string> | null;
  forceExpand: boolean;
}) {
  const { t, i18n } = useLingui();
  const locale = i18n.locale || "pt-BR";
  const [bulkOpen, setBulkOpen] = useState(false);
  const [segmentQuery, setSegmentQuery] = useState("");

  const show = (id: string) => visibleGroupIds === null || visibleGroupIds.has(id);
  const bulkParsed = parseBulkIdentifiers(filters.bulkText);

  const parsedRevMin = parseCompactNumber(filters.revenueMinInput);
  const parsedRevMax = parseCompactNumber(filters.revenueMaxInput);

  function addNameOrCnpj() {
    const raw = filters.nameInput.trim();
    if (!raw) return;
    const digits = raw.replace(/\D/g, "");
    const looksCnpj = /^[\d.\-/\s]+$/.test(raw) && (digits.length === 8 || digits.length === 14);
    if (looksCnpj) {
      if (!filters.cnpjs.includes(digits)) {
        onChange({ cnpjs: [...filters.cnpjs, digits], nameInput: "" });
      } else {
        onChange({ nameInput: "" });
      }
      return;
    }
    if (raw.length >= 2 && !filters.names.includes(raw)) {
      onChange({ names: [...filters.names, raw], nameInput: "" });
    } else {
      onChange({ nameInput: "" });
    }
  }

  const receitaSource = t`Receita Federal`;
  const estimateSource = t`Estimativa (Receita Federal / IBGE)`;
  const siteSource = t`Enriquecimento web`;

  const sizeOptions: ReadonlyArray<{ id: CompanySize; label: string }> = [
    { id: "mei", label: t`MEI` },
    { id: "me", label: t`Microempresa (ME)` },
    { id: "epp", label: t`Pequeno Porte (EPP)` },
    { id: "demais", label: t`Demais (Médio/Grande)` },
  ];

  const matchingSegments = DISCOVERY_SEGMENTS.filter(
    (seg) => !segmentQuery.trim() || fold(seg.pt).includes(fold(segmentQuery)),
  );

  return (
    <>
      {show("nome-cnpj") ? (
        <FilterAccordionGroup
          id="nome-cnpj"
          title={t`Nome ou CNPJ`}
          source={receitaSource}
          forceOpen={forceExpand}
          activeCount={
            filters.names.length +
            filters.cnpjs.length +
            bulkParsed.cnpjs.length +
            bulkParsed.names.length +
            (filters.nameInput.trim() ? 1 : 0)
          }
          onClear={() => onChange({ nameInput: "", names: [], cnpjs: [], bulkText: "" })}
        >
          <ValueChips
            values={filters.cnpjs}
            formatLabel={formatCnpjDisplay}
            onRemove={(code) => onChange({ cnpjs: filters.cnpjs.filter((item) => item !== code) })}
          />
          <ValueChips
            values={filters.names}
            onRemove={(name) => onChange({ names: filters.names.filter((item) => item !== name) })}
          />
          <form
            onSubmit={(event) => {
              event.preventDefault();
              addNameOrCnpj();
            }}
            className="flex items-center gap-1.5"
          >
            <Input
              aria-label={t`Nome fantasia, razão social ou CNPJ`}
              placeholder={t`Ex: Acme ou 12.345.678/0001-95`}
              value={filters.nameInput}
              onChange={(event) => onChange({ nameInput: event.target.value })}
              className="h-8 flex-1 text-xs"
            />
            <Button type="submit" size="xs" variant="outline" className="h-8 px-2.5">
              <Trans>Adicionar</Trans>
            </Button>
          </form>

          <div className="flex flex-col gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => setBulkOpen((open) => !open || Boolean(filters.bulkText))}
              className="self-start text-xs font-medium text-muted-foreground underline underline-offset-3 hover:text-foreground"
            >
              <Trans>Busca em massa (lista de CNPJs ou nomes)</Trans>
            </button>
            {bulkOpen || filters.bulkText ? (
              <div className="flex flex-col gap-1">
                <textarea
                  aria-label={t`Busca em massa de CNPJs ou nomes`}
                  placeholder={t`Cole CNPJs (8 ou 14 dígitos) ou nomes, um por linha…`}
                  value={filters.bulkText}
                  onChange={(event) => onChange({ bulkText: event.target.value })}
                  className="min-h-20 w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs outline-none focus-brand"
                />
                {bulkParsed.cnpjs.length > 0 || bulkParsed.names.length > 0 ? (
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {t`${bulkParsed.cnpjs.length} CNPJs · ${bulkParsed.names.length} nomes reconhecidos`}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        </FilterAccordionGroup>
      ) : null}

      {show("site-dominio") ? (
        <FilterAccordionGroup
          id="site-dominio"
          title={t`Site/Domínio`}
          source={siteSource}
          forceOpen={forceExpand}
          activeCount={(filters.hasWebsiteOnly ? 1 : 0) + (filters.domainQuery.trim() ? 1 : 0)}
          onClear={() => onChange({ hasWebsiteOnly: false, domainQuery: "" })}
        >
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="filter-has-website" className="cursor-pointer text-xs">
              <Trans>Apenas empresas com site</Trans>
            </label>
            <Switch
              id="filter-has-website"
              checked={filters.hasWebsiteOnly}
              onCheckedChange={(checked) => onChange({ hasWebsiteOnly: checked })}
            />
          </div>
          <Input
            aria-label={t`Filtrar por domínio`}
            placeholder={t`Ex: empresa.com.br`}
            value={filters.domainQuery}
            onChange={(event) => onChange({ domainQuery: event.target.value })}
            className="h-8 text-xs"
          />
        </FilterAccordionGroup>
      ) : null}

      {show("situacao") ? (
        <FilterAccordionGroup
          id="situacao"
          title={t`Situação`}
          source={receitaSource}
          forceOpen={forceExpand}
          activeCount={filters.situations.length + (filters.openedFrom || filters.openedTo ? 1 : 0)}
          onClear={() =>
            onChange({ situations: [], openedFrom: "", openedTo: "", newCompanyDays: null })
          }
        >
          <label
            htmlFor="descoberta-situacao-02"
            className="flex cursor-pointer items-center gap-2 text-xs"
          >
            <Checkbox
              id="descoberta-situacao-02"
              checked={filters.situations.includes("02")}
              onCheckedChange={(on) =>
                onChange({
                  situations: on
                    ? [...new Set(["02", ...filters.situations])]
                    : filters.situations.filter((item) => item !== "02"),
                })
              }
            />
            <span>
              <Trans>Ativa (02)</Trans>
            </span>
          </label>
          <p className="text-[11px] text-muted-foreground">
            <Trans>A base pré-carregada da Receita mantém os estabelecimentos ativos.</Trans>
          </p>

          <div className="flex flex-col gap-1.5 pt-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              <Trans>Data de abertura</Trans>
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              <Input
                type="date"
                aria-label={t`Abertura a partir de`}
                value={filters.openedFrom}
                onChange={(event) =>
                  onChange({ openedFrom: event.target.value, newCompanyDays: null })
                }
                className="h-8 text-xs"
              />
              <Input
                type="date"
                aria-label={t`Abertura até`}
                value={filters.openedTo}
                onChange={(event) =>
                  onChange({ openedTo: event.target.value, newCompanyDays: null })
                }
                className="h-8 text-xs"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {([30, 60, 90, 365] as const).map((days) => (
                <Button
                  key={days}
                  type="button"
                  size="xs"
                  variant="outline"
                  className="h-6 rounded-full px-2 text-[11px]"
                  onClick={() =>
                    onChange({
                      openedFrom: isoDateDaysAgo(new Date(), days),
                      openedTo: "",
                      newCompanyDays: days === 365 ? null : days,
                    })
                  }
                >
                  {days === 365 ? t`Último ano` : t`${days}d`}
                </Button>
              ))}
            </div>
          </div>
        </FilterAccordionGroup>
      ) : null}

      {show("segmento") ? (
        <FilterAccordionGroup
          id="segmento"
          title={t`Segmento`}
          source={receitaSource}
          forceOpen={forceExpand}
          activeCount={filters.segments.length}
          onClear={() => onChange({ segments: [] })}
        >
          <ValueChips
            values={filters.segments}
            formatLabel={(id) => DISCOVERY_SEGMENTS.find((seg) => seg.id === id)?.pt ?? id}
            onRemove={(id) =>
              onChange({
                segments: filters.segments.filter((item) => item !== id),
              })
            }
          />
          <Input
            aria-label={t`Buscar segmento`}
            placeholder={t`Buscar segmento…`}
            value={segmentQuery}
            onChange={(event) => setSegmentQuery(event.target.value)}
            className="h-8 text-xs"
          />
          <ul className="rk-scroll max-h-40 overflow-y-auto rounded-lg border border-border/70 p-1">
            {matchingSegments.map((seg) => {
              const checked = filters.segments.includes(seg.id as DiscoverySegmentId);
              return (
                <li key={seg.id}>
                  <label
                    htmlFor={`descoberta-seg-${seg.id}`}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-xs hover:bg-muted"
                  >
                    <Checkbox
                      id={`descoberta-seg-${seg.id}`}
                      checked={checked}
                      onCheckedChange={(on) => {
                        const id = seg.id as DiscoverySegmentId;
                        onChange({
                          segments: on
                            ? [...filters.segments, id]
                            : filters.segments.filter((item) => item !== id),
                        });
                      }}
                    />
                    <span className="truncate">{seg.pt}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </FilterAccordionGroup>
      ) : null}

      {show("cnae-primario") ? (
        <FilterAccordionGroup
          id="cnae-primario"
          title={t`CNAE Primário`}
          source={receitaSource}
          forceOpen={forceExpand}
          activeCount={filters.primaryCnaes.length}
          onClear={() => onChange({ primaryCnaes: [] })}
        >
          <FiveLevelCnaePicker
            selected={filters.primaryCnaes}
            onChange={(primaryCnaes) => onChange({ primaryCnaes })}
            idPrefix="primario"
          />
        </FilterAccordionGroup>
      ) : null}

      {show("cnae-secundario") ? (
        <FilterAccordionGroup
          id="cnae-secundario"
          title={t`CNAE Secundário`}
          source={receitaSource}
          forceOpen={forceExpand}
          activeCount={filters.secondaryCnaes.length}
          onClear={() => onChange({ secondaryCnaes: [] })}
        >
          <FiveLevelCnaePicker
            selected={filters.secondaryCnaes}
            onChange={(secondaryCnaes) => onChange({ secondaryCnaes })}
            idPrefix="secundario"
          />
        </FilterAccordionGroup>
      ) : null}

      {show("faturamento") ? (
        <FilterAccordionGroup
          id="faturamento"
          title={t`Faixa de Faturamento Anual`}
          source={estimateSource}
          badge={t`estimado`}
          forceOpen={forceExpand}
          activeCount={
            (filters.revenueMinInput.trim() ? 1 : 0) + (filters.revenueMaxInput.trim() ? 1 : 0)
          }
          onClear={() => onChange({ revenueMinInput: "", revenueMaxInput: "" })}
        >
          <div className="grid grid-cols-2 gap-1.5">
            <Input
              aria-label={t`Faturamento mínimo (R$)`}
              placeholder={t`Mín (ex: 500K)`}
              value={filters.revenueMinInput}
              onChange={(event) => onChange({ revenueMinInput: event.target.value })}
              className="h-8 text-xs"
            />
            <Input
              aria-label={t`Faturamento máximo (R$)`}
              placeholder={t`Máx (ex: 3,5M)`}
              value={filters.revenueMaxInput}
              onChange={(event) => onChange({ revenueMaxInput: event.target.value })}
              className="h-8 text-xs"
            />
          </div>
          {parsedRevMin !== undefined || parsedRevMax !== undefined ? (
            <span className="text-[11px] text-muted-foreground tabular-nums">
              {parsedRevMin !== undefined && parsedRevMax !== undefined
                ? `${formatCompactBrl(parsedRevMin, locale)} – ${formatCompactBrl(parsedRevMax, locale)}`
                : parsedRevMin !== undefined
                  ? `>= ${formatCompactBrl(parsedRevMin, locale)}`
                  : parsedRevMax !== undefined
                    ? `<= ${formatCompactBrl(parsedRevMax, locale)}`
                    : null}
            </span>
          ) : null}
          <div className="flex flex-wrap gap-1">
            {[
              { label: t`MEI (<=81K)`, min: "", max: "81K" },
              { label: t`ME (81K–360K)`, min: "81K", max: "360K" },
              { label: t`EPP (360K–4,8M)`, min: "360K", max: "4,8M" },
              { label: t`> 4,8M`, min: "4,8M", max: "" },
            ].map((preset) => (
              <Button
                key={preset.label}
                type="button"
                size="xs"
                variant="outline"
                className="h-6 rounded-full px-2 text-[11px]"
                onClick={() =>
                  onChange({ revenueMinInput: preset.min, revenueMaxInput: preset.max })
                }
              >
                {preset.label}
              </Button>
            ))}
          </div>
        </FilterAccordionGroup>
      ) : null}

      {show("funcionarios") ? (
        <FilterAccordionGroup
          id="funcionarios"
          title={t`Faixa de Funcionários`}
          source={estimateSource}
          badge={t`estimado`}
          forceOpen={forceExpand}
          activeCount={
            (filters.employeesMinInput.trim() ? 1 : 0) + (filters.employeesMaxInput.trim() ? 1 : 0)
          }
          onClear={() => onChange({ employeesMinInput: "", employeesMaxInput: "" })}
        >
          <div className="grid grid-cols-2 gap-1.5">
            <Input
              aria-label={t`Funcionários mínimo`}
              placeholder={t`Mín`}
              inputMode="numeric"
              value={filters.employeesMinInput}
              onChange={(event) => onChange({ employeesMinInput: event.target.value })}
              className="h-8 text-xs"
            />
            <Input
              aria-label={t`Funcionários máximo`}
              placeholder={t`Máx`}
              inputMode="numeric"
              value={filters.employeesMaxInput}
              onChange={(event) => onChange({ employeesMaxInput: event.target.value })}
              className="h-8 text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {[
              { label: "1", min: "1", max: "1" },
              { label: "1–9", min: "1", max: "9" },
              { label: "10–49", min: "10", max: "49" },
              { label: "50–99", min: "50", max: "99" },
              { label: "100+", min: "100", max: "" },
            ].map((band) => (
              <Button
                key={band.label}
                type="button"
                size="xs"
                variant="outline"
                className="h-6 rounded-full px-2 text-[11px]"
                onClick={() =>
                  onChange({ employeesMinInput: band.min, employeesMaxInput: band.max })
                }
              >
                {band.label}
              </Button>
            ))}
          </div>
        </FilterAccordionGroup>
      ) : null}

      {show("porte") ? (
        <FilterAccordionGroup
          id="porte"
          title={t`Porte`}
          source={receitaSource}
          forceOpen={forceExpand}
          activeCount={
            filters.sizes.length +
            (filters.legalNatureKind ? 1 : 0) +
            (filters.branch ? 1 : 0) +
            (filters.simples ? 1 : 0) +
            (filters.mei ? 1 : 0) +
            (filters.branchCountMinInput.trim() || filters.branchCountMaxInput.trim() ? 1 : 0) +
            (filters.capitalMinInput.trim() || filters.capitalMaxInput.trim() ? 1 : 0)
          }
          onClear={() =>
            onChange({
              sizes: [],
              legalNatureKind: "",
              branch: "",
              simples: "",
              mei: "",
              branchCountMinInput: "",
              branchCountMaxInput: "",
              capitalMinInput: "",
              capitalMaxInput: "",
            })
          }
        >
          <div className="flex flex-col gap-1.5">
            {sizeOptions.map((opt) => (
              <label
                key={opt.id}
                htmlFor={`descoberta-size-${opt.id}`}
                className="flex cursor-pointer items-center gap-2 text-xs"
              >
                <Checkbox
                  id={`descoberta-size-${opt.id}`}
                  checked={filters.sizes.includes(opt.id)}
                  onCheckedChange={(on) =>
                    onChange({
                      sizes: on
                        ? [...filters.sizes, opt.id]
                        : filters.sizes.filter((item) => item !== opt.id),
                    })
                  }
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-1.5 pt-1">
            <NativeSelect
              aria-label={t`Tipo de estabelecimento`}
              value={filters.branch}
              onChange={(event) =>
                onChange({ branch: event.target.value as DescobertaUiFilters["branch"] })
              }
              className="w-full text-xs"
            >
              <NativeSelectOption value="">{t`Matriz ou Filial`}</NativeSelectOption>
              <NativeSelectOption value="matriz">{t`Matriz`}</NativeSelectOption>
              <NativeSelectOption value="filial">{t`Filial`}</NativeSelectOption>
            </NativeSelect>

            <NativeSelect
              aria-label={t`Natureza jurídica`}
              value={filters.legalNatureKind}
              onChange={(event) =>
                onChange({
                  legalNatureKind: event.target.value as DescobertaUiFilters["legalNatureKind"],
                })
              }
              className="w-full text-xs"
            >
              <NativeSelectOption value="">{t`Natureza: todas`}</NativeSelectOption>
              <NativeSelectOption value="privada">{t`Privada`}</NativeSelectOption>
              <NativeSelectOption value="publica">{t`Pública`}</NativeSelectOption>
              <NativeSelectOption value="sem_fins_lucrativos">
                {t`Sem fins lucrativos`}
              </NativeSelectOption>
            </NativeSelect>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <NativeSelect
              aria-label={t`Simples Nacional`}
              value={filters.simples}
              onChange={(event) => onChange({ simples: event.target.value as TriBool })}
              className="w-full text-xs"
            >
              <NativeSelectOption value="">{t`Simples: todos`}</NativeSelectOption>
              <NativeSelectOption value="yes">{t`Optante Simples`}</NativeSelectOption>
              <NativeSelectOption value="no">{t`Não optante`}</NativeSelectOption>
            </NativeSelect>

            <NativeSelect
              aria-label={t`Opção pelo MEI`}
              value={filters.mei}
              onChange={(event) => onChange({ mei: event.target.value as TriBool })}
              className="w-full text-xs"
            >
              <NativeSelectOption value="">{t`MEI: todos`}</NativeSelectOption>
              <NativeSelectOption value="yes">{t`Apenas MEI`}</NativeSelectOption>
              <NativeSelectOption value="no">{t`Excluir MEI`}</NativeSelectOption>
            </NativeSelect>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">
              <Trans>Quantidade de filiais</Trans>
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              <Input
                aria-label={t`Filiais mínimo`}
                placeholder={t`Mín`}
                inputMode="numeric"
                value={filters.branchCountMinInput}
                onChange={(event) => onChange({ branchCountMinInput: event.target.value })}
                className="h-8 text-xs"
              />
              <Input
                aria-label={t`Filiais máximo`}
                placeholder={t`Máx`}
                inputMode="numeric"
                value={filters.branchCountMaxInput}
                onChange={(event) => onChange({ branchCountMaxInput: event.target.value })}
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">
              <Trans>Capital social (R$)</Trans>
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              <Input
                aria-label={t`Capital social mínimo`}
                placeholder={t`Mín (ex: 50K)`}
                value={filters.capitalMinInput}
                onChange={(event) => onChange({ capitalMinInput: event.target.value })}
                className="h-8 text-xs"
              />
              <Input
                aria-label={t`Capital social máximo`}
                placeholder={t`Máx (ex: 2M)`}
                value={filters.capitalMaxInput}
                onChange={(event) => onChange({ capitalMaxInput: event.target.value })}
                className="h-8 text-xs"
              />
            </div>
          </div>
        </FilterAccordionGroup>
      ) : null}
    </>
  );
}
