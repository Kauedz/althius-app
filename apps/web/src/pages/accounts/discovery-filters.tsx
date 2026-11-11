import type { CompanySize } from "@althius/contracts";
import { BRAZIL_STATES, COMPANY_SIZES, segmentById } from "@althius/contracts";
import type { CnaeSubclass } from "@althius/contracts/cnae-catalog";
import { SIGNAL_NICHES, suggestedSignalsForSegment } from "@althius/core/signal-catalog";
import {
  BotAvatar,
  Button,
  Checkbox,
  cn,
  Disclosure,
  Input,
  NativeSelect,
  NativeSelectOption,
  Popover,
  PopoverContent,
  PopoverTrigger,
  RadioGroup,
  RadioGroupItem,
  Switch,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Play, X } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import {
  anyFilter,
  type Choice,
  type DiscoveryFilters,
  describesSearch,
  NO_FILTERS,
} from "../../lib/discovery/filters";
import { useCnaeCatalog } from "../../lib/discovery/use-cnae-catalog";
import type { RunnerBot } from "../../lib/discovery/use-discovery";
import { useCities } from "../../lib/places/use-cities";
import { recipeOf } from "../../lib/signals/signal-source";
import { useRevenueBand, useSizeLabel } from "./candidate-facts";

/** The most roles one search looks for. */
const MAX_ROLES = 6;
/** The most cities of a state one search takes. */
const MAX_CITIES = 30;
const VISIBLE_CITIES = 1000;
/** The most CNAEs one search takes, and the most shown for what was typed. */
const MAX_CNAES = 10;
const VISIBLE_CNAES = 40;
const MAX_PLACES = 20;
const RATINGS = [3, 4, 4.5];

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** A chosen value as a chip that removes itself. */
function Chips({ values, onRemove }: { values: string[]; onRemove: (value: string) => void }) {
  const { t } = useLingui();
  if (values.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {values.map((value) => (
        <li key={value}>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            aria-label={t`Remove ${value}`}
            onClick={() => onRemove(value)}
          >
            {value}
            <X aria-hidden="true" />
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** A list of names typed one at a time, each kept as a chip. */
function NameList({
  label,
  values,
  onChange,
}: {
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
}) {
  const [text, setText] = useState("");
  function add(event: FormEvent) {
    event.preventDefault();
    const name = text.trim();
    if (!name) return;
    if (!values.some((value) => fold(value) === fold(name))) {
      onChange([...values, name].slice(0, MAX_PLACES));
    }
    setText("");
  }
  return (
    <div className="flex flex-col gap-1.5">
      <form onSubmit={add}>
        <Input
          aria-label={label}
          placeholder={label}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </form>
      <Chips
        values={values}
        onRemove={(value) => onChange(values.filter((item) => item !== value))}
      />
    </div>
  );
}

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
      <Chips values={chosen} onRemove={(city) => toggle(city, false)} />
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

/**
 * The CNAEs of the Federal Revenue: type words or a code to find them, tick the ones wanted. Each chosen one stays
 * above with its code; a switch says whether a secondary activity counts too.
 */
function CnaePicker({
  chosen,
  scope,
  onChange,
  onScope,
}: {
  chosen: string[];
  scope: DiscoveryFilters["cnaeScope"];
  onChange: (next: string[]) => void;
  onScope: (next: DiscoveryFilters["cnaeScope"]) => void;
}) {
  const { t } = useLingui();
  const catalog = useCnaeCatalog();
  const [text, setText] = useState("");
  const found: CnaeSubclass[] =
    catalog && text.trim() ? catalog.searchCnaes(text, VISIBLE_CNAES) : [];
  const label = (code: string) => {
    const item = catalog?.cnaeByCode(code);
    return catalog ? `${catalog.formatCnae(code)} ${item?.description ?? ""}`.trim() : code;
  };
  const toggle = (code: string, on: boolean) =>
    onChange(on ? [...chosen, code].slice(0, MAX_CNAES) : chosen.filter((item) => item !== code));
  return (
    <div className="flex flex-col gap-2">
      {chosen.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {chosen.map((code) => (
            <li
              key={code}
              className="flex items-start gap-2 rounded-lg bg-muted px-2 py-1.5 text-[13px] leading-snug"
            >
              <span className="min-w-0 flex-1">{label(code)}</span>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={t`Remove ${code}`}
                onClick={() => toggle(code, false)}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <Input
        aria-label={t`Search CNAE`}
        placeholder={t`Activity or CNAE code`}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {found.length > 0 ? (
        <ul className="max-h-56 overflow-auto rounded-lg border border-border">
          {found.map((item) => {
            const on = chosen.includes(item.code);
            return (
              <li key={item.code}>
                <label
                  htmlFor={`cnae-${item.code}`}
                  className="flex cursor-pointer items-start gap-2 px-3 py-1.5 text-[13px] leading-snug hover:bg-muted"
                >
                  <Checkbox
                    id={`cnae-${item.code}`}
                    className="mt-0.5"
                    checked={on}
                    disabled={!on && chosen.length >= MAX_CNAES}
                    onCheckedChange={(next) => toggle(item.code, next)}
                  />
                  <span>
                    <span className="tabular-nums text-muted-foreground">
                      {catalog?.formatCnae(item.code)}
                    </span>{" "}
                    {item.description}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      ) : text.trim() && catalog ? (
        <p className="text-xs text-muted-foreground">
          <Trans>No CNAE found</Trans>
        </p>
      ) : null}
      {chosen.length > 0 ? (
        <div className="flex items-center justify-between gap-2 text-sm">
          <span aria-hidden="true">
            <Trans>Count secondary activities too</Trans>
          </span>
          <Switch
            aria-label={t`Count secondary activities too`}
            checked={scope === "any"}
            onCheckedChange={(on) => onScope(on ? "any" : "primary")}
          />
        </div>
      ) : null}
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
    <label htmlFor={id} className="flex cursor-pointer items-start gap-2 text-sm">
      <Checkbox
        id={id}
        className="mt-0.5"
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
      {children}
    </label>
  );
}

/** Yes, no or either, as a short list. */
function ChoiceSelect({
  label,
  any,
  value,
  yes,
  no,
  onChange,
}: {
  label: string;
  any: string;
  value: Choice;
  yes: string;
  no: string;
  onChange: (next: Choice) => void;
}) {
  return (
    <NativeSelect
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value as Choice)}
    >
      <NativeSelectOption value="">{any}</NativeSelectOption>
      <NativeSelectOption value="yes">{yes}</NativeSelectOption>
      <NativeSelectOption value="no">{no}</NativeSelectOption>
    </NativeSelect>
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

/** A small heading inside a group. */
const Legend = ({ children }: { children: ReactNode }) => (
  <span className="text-xs text-muted-foreground">{children}</span>
);

const EXACT_COUNTS = [5, 10, 20];

/**
 * The choices that describe a search and narrow the companies found, in groups that fold away: the activity (CNAE) or
 * the signal, where the companies are and where they are not, their registry (size and revenue band, head office,
 * opening date, Simples, MEI), and what their map listing says.
 */
export function DiscoveryFiltersPanel({
  filters,
  onChange,
  exactCount = 10,
  onExactCountChange,
  onStartSearch,
  onSaveSearch,
  bots = [],
}: {
  filters: DiscoveryFilters;
  onChange: (next: DiscoveryFilters) => void;
  exactCount?: number;
  onExactCountChange?: (count: number) => void;
  onStartSearch?: (botId: string) => void;
  onSaveSearch?: () => void;
  bots?: RunnerBot[];
}) {
  const { t } = useLingui();
  const sizeLabel = useSizeLabel();
  const revenueBand = useRevenueBand();
  const cities = useCities(filters.state);
  const set = (patch: Partial<DiscoveryFilters>) => onChange({ ...filters, ...patch });
  const segment = segmentById(filters.segment);
  const suggestedSignals = suggestedSignalsForSegment(filters.segment || undefined);
  const [botPickerOpen, setBotPickerOpen] = useState(false);
  const [selectedBotId, setSelectedBotId] = useState<string | null>(
    bots.length === 1 ? (bots[0]?.id ?? null) : null,
  );
  const canSearch = describesSearch(filters);

  function handleStart() {
    if (!canSearch || !onStartSearch) return;
    if (bots.length === 1 && bots[0]) {
      onStartSearch(bots[0].id);
    } else if (bots.length > 1) {
      setBotPickerOpen(true);
    }
  }

  return (
    <section aria-label={t`Filters`} className="flex flex-col">
      <Group
        title={t`Activity`}
        picked={filters.cnaes.length + (filters.signal ? 1 : 0) + (segment ? 1 : 0)}
        defaultOpen
      >
        {segment ? <Chips values={[segment.pt]} onRemove={() => set({ segment: "" })} /> : null}
        <CnaePicker
          chosen={filters.cnaes}
          scope={filters.cnaeScope}
          onChange={(cnaes) => set({ cnaes })}
          onScope={(cnaeScope) => set({ cnaeScope })}
        />
        <NativeSelect
          aria-label={t`Signal`}
          value={filters.signal}
          onChange={(event) => set({ signal: event.target.value, roles: [] })}
        >
          <NativeSelectOption value="">{t`Any signal`}</NativeSelectOption>
          {suggestedSignals.map((item) => (
            <NativeSelectOption key={item.id} value={item.id} disabled={item.soon}>
              {item.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {recipeOf(filters.signal)?.source === "jobs" ? (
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
      <Group
        title={t`Where`}
        picked={
          (filters.state ? 1 : 0) +
          filters.cities.length +
          filters.districts.length +
          filters.excludeCities.length +
          filters.excludeDistricts.length
        }
        defaultOpen
      >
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
        <NameList
          label={t`Neighborhoods`}
          values={filters.districts}
          onChange={(districts) => set({ districts })}
        />
        <Legend>
          <Trans>Leave out</Trans>
        </Legend>
        <NameList
          label={t`Cities to leave out`}
          values={filters.excludeCities}
          onChange={(excludeCities) => set({ excludeCities })}
        />
        <NameList
          label={t`Neighborhoods to leave out`}
          values={filters.excludeDistricts}
          onChange={(excludeDistricts) => set({ excludeDistricts })}
        />
      </Group>
      <Group
        title={t`Registry`}
        picked={
          filters.sizes.length +
          [
            filters.branch,
            filters.openedFrom,
            filters.openedTo,
            filters.simples,
            filters.mei,
          ].filter(Boolean).length
        }
      >
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1 text-xs text-muted-foreground">{t`Size and revenue band`}</legend>
          {COMPANY_SIZES.map((size: CompanySize) => (
            <Tick
              key={size}
              id={`size-${size}`}
              checked={filters.sizes.includes(size)}
              onChange={(on) => set({ sizes: toggled(filters.sizes, size, on) })}
            >
              <span className="flex flex-col">
                {sizeLabel(size)}
                <span className="text-xs text-muted-foreground">{revenueBand(size)}</span>
              </span>
            </Tick>
          ))}
        </fieldset>
        <NativeSelect
          aria-label={t`Head office or branch`}
          value={filters.branch}
          onChange={(event) => set({ branch: event.target.value as DiscoveryFilters["branch"] })}
        >
          <NativeSelectOption value="">{t`Head office or branch`}</NativeSelectOption>
          <NativeSelectOption value="matriz">{t`Head offices only`}</NativeSelectOption>
          <NativeSelectOption value="filial">{t`Branches only`}</NativeSelectOption>
        </NativeSelect>
        <div className="flex flex-col gap-1">
          <Legend>
            <Trans>Opened</Trans>
          </Legend>
          <div className="grid grid-cols-2 gap-1.5">
            <Input
              type="date"
              aria-label={t`Opened from`}
              value={filters.openedFrom}
              onChange={(event) => set({ openedFrom: event.target.value })}
            />
            <Input
              type="date"
              aria-label={t`Opened until`}
              value={filters.openedTo}
              onChange={(event) => set({ openedTo: event.target.value })}
            />
          </div>
        </div>
        <ChoiceSelect
          label={t`Simples Nacional`}
          any={t`Simples Nacional: any`}
          value={filters.simples}
          yes={t`Opted for Simples`}
          no={t`Not in Simples`}
          onChange={(simples) => set({ simples })}
        />
        <ChoiceSelect
          label={t`MEI`}
          any={t`MEI: any`}
          value={filters.mei}
          yes={t`MEI only`}
          no={t`No MEI`}
          onChange={(mei) => set({ mei })}
        />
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

      <div className="flex flex-col gap-2 pt-3 border-t border-border mt-3">
        <span className="text-xs font-medium text-muted-foreground">{t`Exact company count`}</span>
        <div className="flex gap-1.5">
          {EXACT_COUNTS.map((count) => (
            <Button
              key={count}
              type="button"
              size="xs"
              variant={exactCount === count ? "default" : "outline"}
              onClick={() => onExactCountChange?.(count)}
            >
              {t`${count} companies`}
            </Button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2 pt-3">
        {bots.length > 1 ? (
          <Popover open={botPickerOpen} onOpenChange={setBotPickerOpen}>
            <PopoverTrigger disabled={!canSearch} render={<Button size="sm" className="w-full" />}>
              <Play aria-hidden="true" className="size-3.5" />
              <Trans>Start search</Trans>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-72 gap-3 p-3">
              <p className="text-sm font-medium">{t`Which bot runs the search?`}</p>
              <RadioGroup
                aria-label={t`Bot`}
                value={selectedBotId ?? ""}
                onValueChange={(value) => setSelectedBotId(String(value))}
                className="gap-1"
              >
                {bots.map((bot) => (
                  // biome-ignore lint/a11y/noLabelWithoutControl: the wrapped RadioGroupItem is the control.
                  <label
                    key={bot.id}
                    className={cn(
                      "flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-muted",
                      selectedBotId === bot.id && "bg-muted",
                    )}
                  >
                    <RadioGroupItem value={bot.id} aria-label={bot.name} />
                    <BotAvatar
                      color={bot.color}
                      avatarSet={bot.avatarSet}
                      identity={bot.id}
                      size={22}
                    />
                    <span className="truncate text-sm">{bot.name}</span>
                  </label>
                ))}
              </RadioGroup>
              <Button
                size="sm"
                disabled={!selectedBotId}
                onClick={() => {
                  if (selectedBotId && onStartSearch) {
                    onStartSearch(selectedBotId);
                    setBotPickerOpen(false);
                  }
                }}
              >
                <Trans>Start</Trans>
              </Button>
            </PopoverContent>
          </Popover>
        ) : (
          <Button
            size="sm"
            className="w-full"
            disabled={!canSearch || bots.length === 0}
            onClick={handleStart}
          >
            <Play aria-hidden="true" className="size-3.5" />
            <Trans>Start search</Trans>
          </Button>
        )}

        <div className="flex items-center justify-between gap-2">
          {onSaveSearch && canSearch ? (
            <Button size="xs" variant="outline" onClick={onSaveSearch}>
              <Trans>Save search</Trans>
            </Button>
          ) : null}
          {anyFilter(filters) ? (
            <Button size="xs" variant="ghost" onClick={() => onChange(NO_FILTERS)}>
              <Trans>Clear</Trans>
            </Button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
