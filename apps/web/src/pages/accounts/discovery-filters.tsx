import type { CompanySize, DiscoverySegmentId, TaxRegime } from "@althius/contracts";
import { BRAZIL_STATES, COMPANY_SIZES, DISCOVERY_SEGMENTS, TAX_REGIMES } from "@althius/contracts";
import { findSignalType, SIGNAL_NICHES, signalTypesToDiscover } from "@althius/core/signal-catalog";
import {
  Button,
  Checkbox,
  Disclosure,
  Input,
  NativeSelect,
  NativeSelectOption,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { X } from "lucide-react";
import { type ReactNode, useState } from "react";
import {
  anyFilter,
  type DiscoveryFilters,
  describesSearch,
  NO_FILTERS,
} from "../../lib/discovery/filters";
import { useTaxRegimeLabel } from "../../lib/discovery/tax-regime";
import { useCities } from "../../lib/places/use-cities";
import { useSizeLabel } from "./candidate-facts";

/** The most roles one search looks for. */
const MAX_ROLES = 6;
/** The most cities of a state one search takes. */
const MAX_CITIES = 30;
const VISIBLE_CITIES = 1000;
const MAX_CNAES = 10;
const RATINGS = [3, 4, 4.5];

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const toCount = (value: string) => {
  const digits = value.replace(/\D/g, "");
  return digits ? Number(digits) : undefined;
};

/** Several cities of one state: type to narrow the list, tick the ones wanted; each stays above as a chip. */
function CityPicker({
  cities,
  chosen,
  onChange,
}: {
  cities: string[];
  chosen: string[];
  onChange: (next: string[]) => void;
}) {
  const { t } = useLingui();
  const [filter, setFilter] = useState("");
  const shown = cities
    .filter((city) => !filter || fold(city).includes(fold(filter)))
    .slice(0, VISIBLE_CITIES);
  const toggle = (city: string, on: boolean) =>
    onChange(on ? [...chosen, city].slice(0, MAX_CITIES) : chosen.filter((item) => item !== city));
  return (
    <div className="flex flex-col gap-2">
      {chosen.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {chosen.map((city) => (
            <li key={city}>
              <Button
                type="button"
                size="xs"
                variant="secondary"
                aria-label={t`Remove ${city}`}
                onClick={() => toggle(city, false)}
              >
                {city}
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <Input
        aria-label={t`Search cities`}
        placeholder={t`Search cities`}
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      <ul className="max-h-40 overflow-auto rounded-lg border border-border">
        {shown.map((city) => {
          const on = chosen.includes(city);
          return (
            <li key={city}>
              <label
                htmlFor={`city-${city}`}
                className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-muted"
              >
                <Checkbox
                  id={`city-${city}`}
                  checked={on}
                  disabled={!on && chosen.length >= MAX_CITIES}
                  onCheckedChange={(next) => toggle(city, next)}
                />
                {city}
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A tick box with its label, for a choice among several. */
function Tick({
  id,
  checked,
  disabled,
  onChange,
  children,
}: {
  id: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center gap-2 text-sm">
      <Checkbox id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
      {children}
    </label>
  );
}

const toggled = <T,>(list: T[], item: T, on: boolean) =>
  on ? [...list, item] : list.filter((value) => value !== item);

/** One group of choices that folds away, with how many are picked in it beside its name. */
function Group({
  title,
  picked,
  defaultOpen,
  children,
}: {
  title: string;
  picked: number;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <Disclosure
      defaultOpen={defaultOpen}
      className="border-b border-border py-2.5 last:border-b-0"
      summaryClassName="w-full justify-between text-sm font-medium"
      summary={
        <span className="flex items-center gap-2">
          {title}
          {picked > 0 ? (
            <span className="rounded-full bg-muted px-1.5 text-xs text-muted-foreground tabular-nums">
              {picked}
            </span>
          ) : null}
        </span>
      }
      contentClassName="flex flex-col gap-2.5 pt-2.5"
    >
      {children}
    </Disclosure>
  );
}

/**
 * The choices that describe a search and narrow the companies found, in groups that fold away: what the companies do
 * or the signal they show, where they are, their size and registry, and what their map listing says. A search is
 * saved from here once the choices describe the companies.
 */
export function DiscoveryFiltersPanel({
  filters,
  onChange,
  onSave,
}: {
  filters: DiscoveryFilters;
  onChange: (next: DiscoveryFilters) => void;
  /** Saves the choices as a search. */
  onSave: () => void;
}) {
  const { t } = useLingui();
  const regimeLabel = useTaxRegimeLabel();
  const sizeLabel = useSizeLabel();
  const cities = useCities(filters.state);
  const [cnae, setCnae] = useState("");
  const set = (patch: Partial<DiscoveryFilters>) => onChange({ ...filters, ...patch });
  const signalType = findSignalType(filters.signal);

  function addCnae() {
    const codes = cnae.match(/\d{2,7}/g) ?? [];
    const next = [...new Set([...filters.cnaes, ...codes])].slice(0, MAX_CNAES);
    set({ cnaes: next });
    setCnae("");
  }

  return (
    <section aria-label={t`Filters`} className="flex flex-col">
      <Group
        title={t`What they do`}
        picked={[filters.segment, filters.signal].filter(Boolean).length}
        defaultOpen
      >
        <NativeSelect
          aria-label={t`What the companies do`}
          value={filters.segment}
          onChange={(event) => set({ segment: event.target.value as DiscoverySegmentId | "" })}
        >
          <NativeSelectOption value="">{t`What the companies do`}</NativeSelectOption>
          {DISCOVERY_SEGMENTS.map((item) => (
            <NativeSelectOption key={item.id} value={item.id}>
              {item.pt}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label={t`Signal`}
          value={filters.signal}
          onChange={(event) => set({ signal: event.target.value, roles: [] })}
        >
          <NativeSelectOption value="">{t`Any signal`}</NativeSelectOption>
          {signalTypesToDiscover().map((item) => (
            <NativeSelectOption key={item.id} value={item.id}>
              {item.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {signalType ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-xs text-muted-foreground">{t`Roles to look for`}</legend>
            {SIGNAL_NICHES.map((niche) => (
              <div key={niche.id} className="flex flex-col gap-1">
                <span className="text-xs font-medium">{niche.name}</span>
                {niche.suggestedRoles.map((role) => (
                  <Tick
                    key={role}
                    id={`role-${role}`}
                    checked={filters.roles.includes(role)}
                    disabled={!filters.roles.includes(role) && filters.roles.length >= MAX_ROLES}
                    onChange={(on) => set({ roles: toggled(filters.roles, role, on) })}
                  >
                    {role}
                  </Tick>
                ))}
              </div>
            ))}
          </fieldset>
        ) : null}
      </Group>
      <Group title={t`Where`} picked={(filters.state ? 1 : 0) + filters.cities.length} defaultOpen>
        <NativeSelect
          aria-label={t`State`}
          value={filters.state}
          onChange={(event) => set({ state: event.target.value, cities: [] })}
        >
          <NativeSelectOption value="">{t`All of Brazil`}</NativeSelectOption>
          {BRAZIL_STATES.map((item) => (
            <NativeSelectOption key={item.code} value={item.code}>
              {item.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {filters.state ? (
          <CityPicker
            cities={cities}
            chosen={filters.cities}
            onChange={(next) => set({ cities: next })}
          />
        ) : null}
      </Group>
      <Group
        title={t`Size and registry`}
        picked={
          filters.sizes.length +
          filters.regimes.length +
          filters.cnaes.length +
          (filters.employeesMin !== undefined ? 1 : 0) +
          (filters.employeesMax !== undefined ? 1 : 0)
        }
      >
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1 text-xs text-muted-foreground">{t`Size`}</legend>
          {COMPANY_SIZES.map((size: CompanySize) => (
            <Tick
              key={size}
              id={`size-${size}`}
              checked={filters.sizes.includes(size)}
              onChange={(on) => set({ sizes: toggled(filters.sizes, size, on) })}
            >
              {sizeLabel(size)}
            </Tick>
          ))}
        </fieldset>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1 text-xs text-muted-foreground">{t`Tax regime`}</legend>
          {TAX_REGIMES.map((regime: TaxRegime) => (
            <Tick
              key={regime}
              id={`regime-${regime}`}
              checked={filters.regimes.includes(regime)}
              onChange={(on) => set({ regimes: toggled(filters.regimes, regime, on) })}
            >
              {regimeLabel(regime)}
            </Tick>
          ))}
        </fieldset>
        <div className="flex flex-col gap-1.5">
          <form
            className="flex gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              addCnae();
            }}
          >
            <Input
              aria-label={t`CNAE`}
              placeholder={t`CNAE, such as 4120`}
              inputMode="numeric"
              value={cnae}
              onChange={(event) => setCnae(event.target.value)}
            />
            <Button type="submit" size="sm" variant="outline" disabled={!/\d{2}/.test(cnae)}>
              <Trans>Add</Trans>
            </Button>
          </form>
          {filters.cnaes.length > 0 ? (
            <ul className="flex flex-wrap gap-1.5">
              {filters.cnaes.map((code) => (
                <li key={code}>
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    aria-label={t`Remove ${code}`}
                    onClick={() => set({ cnaes: filters.cnaes.filter((item) => item !== code) })}
                  >
                    {code}
                    <X aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <Input
            aria-label={t`Employees from`}
            placeholder={t`Employees from`}
            inputMode="numeric"
            value={filters.employeesMin?.toString() ?? ""}
            onChange={(event) => set({ employeesMin: toCount(event.target.value) })}
          />
          <Input
            aria-label={t`Employees up to`}
            placeholder={t`Employees up to`}
            inputMode="numeric"
            value={filters.employeesMax?.toString() ?? ""}
            onChange={(event) => set({ employeesMax: toCount(event.target.value) })}
          />
        </div>
      </Group>
      <Group
        title={t`On the map`}
        picked={
          (filters.minRating !== undefined ? 1 : 0) +
          (filters.hasWebsite ? 1 : 0) +
          (filters.hasPhone ? 1 : 0)
        }
      >
        <NativeSelect
          aria-label={t`Least rating`}
          value={filters.minRating?.toString() ?? ""}
          onChange={(event) =>
            set({ minRating: event.target.value ? Number(event.target.value) : undefined })
          }
        >
          <NativeSelectOption value="">{t`Any rating`}</NativeSelectOption>
          {RATINGS.map((rating) => (
            <NativeSelectOption key={rating} value={String(rating)}>
              {t`${rating} stars or more`}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <Tick
          id="has-website"
          checked={filters.hasWebsite}
          onChange={(on) => set({ hasWebsite: on })}
        >
          <Trans>Has a site</Trans>
        </Tick>
        <Tick id="has-phone" checked={filters.hasPhone} onChange={(on) => set({ hasPhone: on })}>
          <Trans>Has a phone</Trans>
        </Tick>
      </Group>
      <div className="flex items-center gap-2 pt-3">
        <Button size="sm" disabled={!describesSearch(filters)} onClick={onSave}>
          <Trans>Save search</Trans>
        </Button>
        {anyFilter(filters) ? (
          <Button size="sm" variant="ghost" onClick={() => onChange(NO_FILTERS)}>
            <Trans>Clear</Trans>
          </Button>
        ) : null}
      </div>
    </section>
  );
}
