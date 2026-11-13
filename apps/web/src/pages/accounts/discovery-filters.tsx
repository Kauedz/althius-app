import { BRAZIL_STATES, discoveryCredits, segmentById } from "@althius/contracts";
import type { CnaeActivityItem } from "@althius/contracts/cnae-synonyms";
import { SIGNAL_NICHES, suggestedSignalsForSegment } from "@althius/core/signal-catalog";
import {
  BotAvatar,
  Button,
  Checkbox,
  cn,
  Input,
  NativeSelect,
  NativeSelectOption,
  Popover,
  PopoverContent,
  PopoverTrigger,
  RadioGroup,
  RadioGroupItem,
  Slider,
  Switch,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { MapPin, Play, X } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import {
  anyFilter,
  type Choice,
  criteriaOf,
  type DiscoveryFilters,
  describesSearch,
  NO_FILTERS,
} from "../../lib/discovery/filters";
import {
  datesOfYears,
  FIRST_OPENING_YEAR,
  fitRangeToSimples,
  moveRange,
  placeCeilings,
  type RevenueCeilings,
  rangeOfSizes,
  revenueCeilings,
  SIZE_ORDER,
  type SizeRange,
  simplesAllowed,
  sizesOfRange,
  yearsOf,
} from "../../lib/discovery/revenue-bands";
import { useCnaeSynonyms } from "../../lib/discovery/use-cnae-synonyms";
import type { RunnerBot } from "../../lib/discovery/use-discovery";
import { useCities } from "../../lib/places/use-cities";
import { recipeOf } from "../../lib/signals/signal-source";
import { useSizeLabel } from "./candidate-facts";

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

/** A multi-select with search and suggestions that also supports typing free names with Enter/submit. */
function MultiSelectInput({
  label,
  placeholder,
  values,
  onChange,
  suggestions = [],
  maxItems = MAX_PLACES,
}: {
  label: string;
  placeholder?: string;
  values: string[];
  onChange: (next: string[]) => void;
  suggestions?: string[];
  maxItems?: number;
}) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);

  function add(name: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (!values.some((value) => fold(value) === fold(trimmed))) {
      onChange([...values, trimmed].slice(0, maxItems));
    }
    setText("");
    setOpen(false);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    add(text);
  }

  const matchingSuggestions = suggestions
    .filter((item) => !values.some((v) => fold(v) === fold(item)))
    .filter((item) => !text || fold(item).includes(fold(text)))
    .slice(0, 8);

  return (
    <div className="flex flex-col gap-1.5">
      <Chips
        values={values}
        onRemove={(value) => onChange(values.filter((item) => item !== value))}
      />
      <form onSubmit={handleSubmit} className="relative">
        <Input
          aria-label={label}
          placeholder={placeholder ?? label}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            if (suggestions.length > 0) setOpen(true);
          }}
          onBlur={() => {
            setTimeout(() => setOpen(false), 200);
          }}
        />
        {open && matchingSuggestions.length > 0 ? (
          <ul
            className="absolute top-full z-20 mt-1 max-h-40 w-full overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-md"
            // Dragging the list's scrollbar would take the focus from the field and close the list.
            onMouseDown={(event) => event.preventDefault()}
          >
            {matchingSuggestions.map((item) => (
              <li key={item}>
                <button
                  type="button"
                  className="flex w-full cursor-pointer items-center rounded-md px-2.5 py-1.5 text-xs text-left hover:bg-muted focus:bg-muted outline-none"
                  onMouseDown={(event) => {
                    event.preventDefault();
                    add(item);
                  }}
                >
                  {item}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </form>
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
                  onCheckedChange={(next) => toggle(city, Boolean(next))}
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
 * Guided CNAE/Activity combobox with pt-BR synonyms index:
 * - Tolerant search (accents, case, partial words, synonyms).
 * - Shows popular suggestions grouped by sector before typing.
 * - Displays friendly activity names with the CNAE code small and formatted.
 */
export function CnaePicker({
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
  const { data: synonyms, loading, error } = useCnaeSynonyms();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);

  const toggle = (code: string, on: boolean) =>
    onChange(on ? [...chosen, code].slice(0, MAX_CNAES) : chosen.filter((item) => item !== code));

  const popularGroups = synonyms ? synonyms.getPopularCnaeActivities() : [];
  const searchResults: CnaeActivityItem[] =
    synonyms && text.trim() ? synonyms.searchCnaeActivities(text, VISIBLE_CNAES) : [];
  const searchGroups =
    synonyms && searchResults.length > 0 ? synonyms.groupActivitiesBySector(searchResults) : [];

  function renderActivityItem(item: CnaeActivityItem) {
    const on = chosen.includes(item.code);
    return (
      <li key={item.code}>
        <label
          htmlFor={`cnae-${item.code}`}
          className={cn(
            "flex cursor-pointer items-start gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] leading-snug hover:bg-muted transition-colors",
            on && "bg-muted/70",
          )}
        >
          <Checkbox
            id={`cnae-${item.code}`}
            className="mt-0.5 shrink-0"
            checked={on}
            disabled={!on && chosen.length >= MAX_CNAES}
            onCheckedChange={(next) => toggle(item.code, Boolean(next))}
          />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="font-medium text-foreground">{item.title}</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {item.formattedCode}
              {item.description && item.description !== item.title ? ` · ${item.description}` : ""}
            </span>
          </div>
        </label>
      </li>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {chosen.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {chosen.map((code) => {
            const item = synonyms?.activityByCode(code);
            return (
              <li
                key={code}
                className="flex items-center justify-between gap-2 rounded-lg bg-muted px-2.5 py-1.5 text-[13px] leading-snug"
              >
                <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
                  <span className="tabular-nums text-xs text-muted-foreground shrink-0">
                    {item?.formattedCode ?? code}
                  </span>{" "}
                  <span className="truncate font-medium">
                    {item?.title ?? item?.description ?? code}
                  </span>
                </div>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={t`Remove ${code}`}
                  onClick={() => toggle(code, false)}
                >
                  <X aria-hidden="true" className="size-3.5" />
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <Input
          aria-label={t`Search CNAE`}
          placeholder={t`Activity or CNAE code`}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
        />

        {loading ? (
          <p className="px-3 py-2 text-xs text-muted-foreground">
            <Trans>Loading activities…</Trans>
          </p>
        ) : error ? (
          <p className="px-3 py-2 text-xs text-destructive">
            <Trans>Couldn't load activities</Trans>
          </p>
        ) : text.trim() ? (
          searchGroups.length > 0 ? (
            <ul className="max-h-56 overflow-y-auto rounded-lg border border-border p-1">
              {searchGroups.map((group) => (
                <li key={group.sector} className="mb-2 last:mb-0">
                  <div className="px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">
                    {group.sector}
                  </div>
                  <ul className="flex flex-col gap-0.5">{group.items.map(renderActivityItem)}</ul>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3 py-2 text-xs text-muted-foreground">
              <Trans>No activity found</Trans>
            </p>
          )
        ) : open && popularGroups.length > 0 ? (
          <div className="max-h-56 overflow-y-auto rounded-lg border border-border p-1">
            <div className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <Trans>Suggested activities</Trans>
            </div>
            {popularGroups.map((group) => (
              <div key={group.sector} className="mb-2 last:mb-0">
                <div className="px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">
                  {group.sector}
                </div>
                <ul className="flex flex-col gap-0.5">{group.items.map(renderActivityItem)}</ul>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {chosen.length > 0 ? (
        <div className="flex items-center justify-between gap-2 pt-1 text-sm">
          <span className="text-xs text-muted-foreground" aria-hidden="true">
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
        onCheckedChange={(next) => onChange(Boolean(next))}
      />
      {children}
    </label>
  );
}

/** Yes, no or either, as a short list; an answer that cannot be true for what else was chosen cannot be picked. */
function ChoiceSelect({
  label,
  any,
  value,
  yes,
  no,
  yesDisabled = false,
  noDisabled = false,
  onChange,
}: {
  label: string;
  any: string;
  value: Choice;
  yes: string;
  no: string;
  yesDisabled?: boolean;
  noDisabled?: boolean;
  onChange: (next: Choice) => void;
}) {
  return (
    <NativeSelect
      aria-label={label}
      className="w-full"
      value={value}
      onChange={(event) => onChange(event.target.value as Choice)}
    >
      <NativeSelectOption value="">{any}</NativeSelectOption>
      <NativeSelectOption value="yes" disabled={yesDisabled}>
        {yes}
      </NativeSelectOption>
      <NativeSelectOption value="no" disabled={noDisabled}>
        {no}
      </NativeSelectOption>
    </NativeSelect>
  );
}

const toggled = <T,>(list: T[], item: T, on: boolean) =>
  on ? [...list, item] : list.filter((value) => value !== item);

/**
 * One group of the filters: a quiet title over its choices, and a thin line to the next group. Every group stays open,
 * so what a search is asking for can be read at a glance.
 */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-b border-border py-4 first:pt-0 last:border-b-0">
      <h3 className="text-[13px] font-medium">{title}</h3>
      {children}
    </section>
  );
}

/** A small heading inside a group. */
const Legend = ({ children }: { children: ReactNode }) => (
  <span className="text-xs text-muted-foreground">{children}</span>
);

/**
 * A choice with how many of the companies found it fits on the right. The choice also describes the next search, so
 * a count of none only says so: it never takes the choice away.
 */
function CountTick({
  id,
  checked,
  count,
  onChange,
  children,
}: {
  id: string;
  checked: boolean;
  count: number | undefined;
  onChange: (on: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center gap-2 text-sm">
      <Checkbox id={id} checked={checked} onCheckedChange={(next) => onChange(Boolean(next))} />
      <span className="min-w-0 flex-1">{children}</span>
      {count !== undefined ? (
        <span
          className={cn(
            "text-xs tabular-nums",
            count === 0 ? "text-muted-foreground/60" : "text-muted-foreground",
          )}
        >
          {count}
        </span>
      ) : null}
    </label>
  );
}

/** A choice that is on or off: its name on the left, the switch on the right. */
function SwitchRow({
  id,
  checked,
  onChange,
  children,
}: {
  id: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        {children}
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

/** What a range of revenue says in words, from its two ends. */
function useRevenueText() {
  const { t, i18n } = useLingui();
  const money = (value: number) =>
    new Intl.NumberFormat(i18n?.locale, {
      style: "currency",
      currency: "BRL",
      notation: "compact",
      maximumFractionDigits: 1,
    })
      .format(value)
      .replace(/\s+/g, " ");
  return (range: SizeRange, ceilings: RevenueCeilings): string => {
    const places = placeCeilings(ceilings);
    const [from, to] = range;
    const low = places[from];
    const high = places[to];
    if (from <= 0 && high === null) return t`Any revenue`;
    if (from <= 0 && high !== null && high !== undefined) return t`Up to ${money(high)}`;
    if (high === null && low !== null && low !== undefined) return t`Over ${money(low)}`;
    if (low !== null && low !== undefined && high !== null && high !== undefined) {
      return t`${money(low)} to ${money(high)}`;
    }
    return t`Any revenue`;
  };
}

/** A range on a line with its two ends to drag, and what it holds said above it. */
function RangeField({
  label,
  text,
  detail,
  min,
  max,
  value,
  onChange,
}: {
  label: string;
  text: string;
  detail?: string;
  min: number;
  max: number;
  value: readonly [number, number];
  onChange: (next: [number, number]) => void;
}) {
  const { t } = useLingui();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <span className="text-sm tabular-nums">{text}</span>
        {detail ? <Legend>{detail}</Legend> : null}
      </div>
      <Slider
        aria-label={label}
        thumbLabels={[t`From`, t`Until`]}
        min={min}
        max={max}
        step={1}
        minStepsBetweenValues={1}
        value={[...value]}
        onValueChange={(next) => {
          if (Array.isArray(next) && next.length === 2) onChange([next[0] ?? min, next[1] ?? max]);
        }}
      />
    </div>
  );
}

const EXACT_COUNTS = [5, 10, 20];

/**
 * The choices that describe a search and narrow the companies found, in groups with a line between them: the activity
 * (CNAE) or the signal, where the companies are and where they are not, their revenue (a range that stands for the
 * sizes the registry gives), their opening years, their registry (Simples, head office) and what their map listing
 * says.
 */
export function DiscoveryFiltersPanel({
  filters,
  onChange,
  exactCount = 10,
  onExactCountChange,
  onStartSearch,
  onSaveSearch,
  bots = [],
  branchCounts,
}: {
  filters: DiscoveryFilters;
  onChange: (next: DiscoveryFilters) => void;
  exactCount?: number;
  onExactCountChange?: (count: number) => void;
  onStartSearch?: (botId: string) => void;
  onSaveSearch?: () => void;
  bots?: RunnerBot[];
  /** How many of the companies found are head offices and how many are branches. */
  branchCounts?: { matriz: number; filial: number };
}) {
  const { t } = useLingui();
  const sizeLabel = useSizeLabel();
  const revenueText = useRevenueText();
  // The cities of the state chosen, or every city of Brazil with its state.
  const cities = useCities(filters.state);
  const set = (patch: Partial<DiscoveryFilters>) => onChange({ ...filters, ...patch });
  const segment = segmentById(filters.segment);
  const suggestedSignals = suggestedSignalsForSegment(filters.segment || undefined);
  const [botPickerOpen, setBotPickerOpen] = useState(false);
  const [selectedBotId, setSelectedBotId] = useState<string | null>(
    bots.length === 1 ? (bots[0]?.id ?? null) : null,
  );
  const canSearch = describesSearch(filters);
  const now = new Date().getFullYear();
  const ceilings = revenueCeilings(now);
  const revenue = rangeOfSizes(filters.sizes);
  const allowed = simplesAllowed(revenue);
  const years = yearsOf(filters.openedFrom, filters.openedTo, now);
  const yearsText =
    years[0] <= FIRST_OPENING_YEAR && years[1] >= now
      ? t`Any year`
      : years[0] <= FIRST_OPENING_YEAR
        ? t`Until ${years[1]}`
        : years[1] >= now
          ? t`From ${years[0]}`
          : t`${years[0]} to ${years[1]}`;

  function handleStart() {
    if (!canSearch || !onStartSearch) return;
    if (bots.length === 1 && bots[0]) {
      onStartSearch(bots[0].id);
    } else if (bots.length > 1) {
      setBotPickerOpen(true);
    }
  }

  return (
    <section aria-label={t`Filters`} className="flex w-full min-w-0 flex-col">
      <Section title={t`Activity`}>
        {segment ? <Chips values={[segment.pt]} onRemove={() => set({ segment: "" })} /> : null}
        <CnaePicker
          chosen={filters.cnaes}
          scope={filters.cnaeScope}
          onChange={(cnaes) => set({ cnaes })}
          onScope={(cnaeScope) => set({ cnaeScope })}
        />
        <NativeSelect
          aria-label={t`Signal`}
          className="w-full"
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
      </Section>

      <Section title={t`Where`}>
        <div className="relative">
          <MapPin
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <NativeSelect
            aria-label={t`State`}
            className="w-full [&_button]:pl-8"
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
        </div>
        <CityPicker
          cities={cities}
          chosen={filters.cities}
          onChange={(next) => set({ cities: next })}
        />
        <Legend>
          <Trans>Leave out</Trans>
        </Legend>
        <MultiSelectInput
          label={t`Cities to leave out`}
          values={filters.excludeCities}
          onChange={(excludeCities) => set({ excludeCities })}
          suggestions={cities}
        />
      </Section>

      <Section title={t`Estimated yearly revenue`}>
        <RangeField
          label={t`Estimated yearly revenue`}
          text={revenueText(revenue, ceilings)}
          detail={
            filters.sizes.length > 0
              ? filters.sizes.map((size) => sizeLabel(size)).join(" · ")
              : undefined
          }
          min={0}
          max={SIZE_ORDER.length}
          value={revenue}
          onChange={(next) => {
            const moved = moveRange(next, filters.simples);
            set({ sizes: sizesOfRange(moved.range), simples: moved.simples, mei: "" });
          }}
        />
        <ChoiceSelect
          label={t`Simples Nacional`}
          any={t`Simples Nacional: any`}
          value={filters.simples}
          yes={t`Opted for Simples`}
          no={t`Not in Simples`}
          noDisabled={!allowed.no}
          yesDisabled={!allowed.yes}
          onChange={(simples) => {
            const range = fitRangeToSimples(revenue, simples);
            set({ simples, sizes: sizesOfRange(range), mei: "" });
          }}
        />
      </Section>

      <Section title={t`Opened`}>
        <RangeField
          label={t`Opening years`}
          text={yearsText}
          min={FIRST_OPENING_YEAR}
          max={now}
          value={years}
          onChange={(next) => set(datesOfYears(next, now))}
        />
      </Section>

      <Section title={t`Registry`}>
        <div className="flex flex-col gap-2">
          <CountTick
            id="branch-matriz"
            checked={filters.branch === "matriz"}
            count={branchCounts?.matriz}
            onChange={(on) => set({ branch: on ? "matriz" : "" })}
          >
            <Trans>Head offices only</Trans>
          </CountTick>
          <CountTick
            id="branch-filial"
            checked={filters.branch === "filial"}
            count={branchCounts?.filial}
            onChange={(on) => set({ branch: on ? "filial" : "" })}
          >
            <Trans>Branches only</Trans>
          </CountTick>
        </div>
      </Section>

      <Section title={t`On the map`}>
        <NativeSelect
          aria-label={t`Least rating`}
          className="w-full"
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
        <SwitchRow
          id="has-website"
          checked={filters.hasWebsite}
          onChange={(on) => set({ hasWebsite: on })}
        >
          <Trans>Has a site</Trans>
        </SwitchRow>
        <SwitchRow
          id="has-phone"
          checked={filters.hasPhone}
          onChange={(on) => set({ hasPhone: on })}
        >
          <Trans>Has a phone</Trans>
        </SwitchRow>
      </Section>

      {/* How many, what it costs and the action stay in sight while the filters above scroll. */}
      <div
        data-slot="filters-footer"
        className="sticky bottom-0 z-10 mt-3 flex flex-col gap-2 border-t border-border bg-background pb-2 pt-3"
      >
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
        <span
          key={exactCount}
          className="text-xs text-muted-foreground tabular-nums animate-in fade-in-0 zoom-in-95 duration-200 motion-reduce:animate-none"
        >
          {t`Estimate: ${discoveryCredits({ requested: exactCount, criteria: criteriaOf(filters) }).estimate} credits, only for companies delivered.`}
        </span>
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
