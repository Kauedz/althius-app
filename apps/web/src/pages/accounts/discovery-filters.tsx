import {
  BRAZIL_STATES,
  POSTED_WITHIN_VALUES,
  type PostedWithin,
  segmentById,
} from "@althius/contracts";
import type { CnaeActivityItem } from "@althius/contracts/cnae-synonyms";
import { discoverableSignalsForSegment, nichesForDiscovery } from "@althius/core/signal-catalog";
import {
  Button,
  Checkbox,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  cn,
  Input,
  NativeSelect,
  NativeSelectOption,
  Slider,
  Switch,
  ToggleGroup,
  ToggleGroupItem,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ChevronDown, MapPin, X } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import {
  anyFilter,
  type Choice,
  DEFAULT_OPENED_PERIOD_DAYS,
  type DiscoveryFilters,
  datesOfOpenedPeriod,
  NO_FILTERS,
  OPENED_PERIOD_DAYS,
  openedPeriodOf,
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
import { useCities } from "../../lib/places/use-cities";
import { recipeOf } from "../../lib/signals/signal-source";
import { useSizeLabel } from "./candidate-facts";
import { SignalPicker } from "./signal-picker";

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
  idPrefix = "",
}: {
  cities: string[];
  chosen: string[];
  onChange: (next: string[]) => void;
  idPrefix?: string;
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
                htmlFor={`${idPrefix}city-${city}`}
                className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-muted"
              >
                <Checkbox
                  id={`${idPrefix}city-${city}`}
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
  idPrefix = "",
}: {
  chosen: string[];
  scope: DiscoveryFilters["cnaeScope"];
  onChange: (next: string[]) => void;
  onScope: (next: DiscoveryFilters["cnaeScope"]) => void;
  /** Keeps the ids apart when the same picker shows twice on the page. */
  idPrefix?: string;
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
          htmlFor={`${idPrefix}cnae-${item.code}`}
          className={cn(
            "flex cursor-pointer items-start gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] leading-snug hover:bg-muted transition-colors",
            on && "bg-muted/70",
          )}
        >
          <Checkbox
            id={`${idPrefix}cnae-${item.code}`}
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
                  <div className="px-2.5 py-1 text-xs font-medium text-muted-foreground">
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
            <div className="label-brand px-2.5 py-1">
              <Trans>Suggested activities</Trans>
            </div>
            {popularGroups.map((group) => (
              <div key={group.sector} className="mb-2 last:mb-0">
                <div className="px-2.5 py-1 text-xs font-medium text-muted-foreground">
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

/** How the filters are laid out: folded rows in the narrow column, or every row open side by side in the dialog. */
type FiltersLayout = "rail" | "dialog";

/** A chosen value shown on a folded row, and the way to take it off. */
type RowChip = { label: string; onRemove: () => void };

const Chevron = ({ className }: { className?: string }) => (
  <ChevronDown
    aria-hidden="true"
    className={cn(
      "size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
      className,
    )}
  />
);

/** A group of rows under a title that folds them away; in the dialog it stays open, its rows side by side. */
function FilterGroup({
  title,
  badge,
  layout,
  defaultOpen = true,
  children,
}: {
  title: string;
  /** A small tag beside the title, e.g. "estimado" for figures that are inferred, not official. */
  badge?: string;
  layout: FiltersLayout;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const tag = badge ? (
    <span
      data-testid="filter-group-badge"
      className="ms-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-px text-xs font-normal text-amber-700 dark:text-amber-300"
    >
      {badge}
    </span>
  ) : null;
  if (layout === "dialog") {
    return (
      <section aria-label={title} className="flex flex-col gap-2">
        <h2 className="text-[13px] font-medium">
          {title}
          {tag}
        </h2>
        {/* Equal-height cards in a two-column grid; an odd last card spans the row instead of floating alone. */}
        <div className="grid items-stretch gap-3 md:grid-cols-2 md:[&>*:last-child:nth-child(odd)]:col-span-2">
          {children}
        </div>
      </section>
    );
  }
  return (
    <Collapsible defaultOpen={defaultOpen} className="flex flex-col">
      <CollapsibleTrigger className="group/group flex h-[30px] w-full cursor-pointer items-center gap-1.5 rounded-[6px] px-1 text-start text-[13px] leading-[18px] font-medium text-muted-foreground outline-none transition-colors duration-[120ms] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
        <Chevron className="-rotate-90 transition-transform duration-200 group-data-panel-open/group:rotate-0 motion-reduce:transition-none" />
        {title}
        {tag}
      </CollapsibleTrigger>
      <CollapsibleContent hiddenUntilFound>
        {/* One card per group with hairline rows (OpenMausBot SettingsPrimitives SIMPLE_CARD + Row). */}
        <div className="ui-card ui-card-rows mb-3 flex flex-col">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * One filter as a compact row: its name, what was chosen as chips while it is folded, and Clear. Open, it shows its
 * choices. In the dialog it is always open.
 */
function FilterRow({
  title,
  layout,
  chips,
  onClear,
  defaultOpen = false,
  children,
}: {
  title: string;
  layout: FiltersLayout;
  chips: RowChip[];
  onClear: () => void;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const clear =
    chips.length > 0 ? (
      <Button type="button" size="xs" variant="ghost" className="-my-1 shrink-0" onClick={onClear}>
        <Trans>Clear</Trans>
      </Button>
    ) : null;
  if (layout === "dialog") {
    return (
      <section aria-label={title} className="ui-card flex h-full min-w-0 flex-col gap-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-sans text-sm">{title}</h3>
          {clear}
        </div>
        {children}
      </section>
    );
  }
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="flex min-w-0 flex-col">
      <div className="flex min-h-10 items-center gap-1 px-3">
        <CollapsibleTrigger className="group/row flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-md py-1 text-start text-[13px] leading-5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <span className="truncate">{title}</span>
          <Chevron className="text-muted-foreground transition-transform duration-200 group-data-panel-open/row:rotate-180 motion-reduce:transition-none" />
        </CollapsibleTrigger>
        {clear}
      </div>
      {!open && chips.length > 0 ? (
        <ul className="flex flex-wrap gap-1 px-3 pb-2.5">
          {chips.map((chip) => (
            <li key={chip.label} className="min-w-0 max-w-full">
              <Chip chip={chip} />
            </li>
          ))}
        </ul>
      ) : null}
      <CollapsibleContent hiddenUntilFound>
        <div className="flex flex-col gap-3 px-3 pt-0.5 pb-3">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function Chip({ chip }: { chip: RowChip }) {
  const { t } = useLingui();
  return (
    <Button
      type="button"
      size="xs"
      variant="secondary"
      className="max-w-full"
      aria-label={t`Remove ${chip.label}`}
      onClick={chip.onRemove}
    >
      <span className="truncate">{chip.label}</span>
      <X aria-hidden="true" />
    </Button>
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

const CAPITAL_OPTIONS = [
  { value: 50_000, label: "R$ 50 mil+" },
  { value: 200_000, label: "R$ 200 mil+" },
  { value: 500_000, label: "R$ 500 mil+" },
  { value: 1_000_000, label: "R$ 1 mi+" },
  { value: 5_000_000, label: "R$ 5 mi+" },
] as const;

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

/**
 * The choices that describe a search and narrow the companies found, as rows in groups: the company (activity, signal,
 * revenue, opening years, head office or branch), where it is, and what its map listing says. In the narrow column each
 * row folds and shows what was chosen as chips; in the dialog every row is open, side by side, and the signals are a
 * list to pick from.
 */
export function DiscoveryFiltersPanel({
  filters,
  onChange,
  branchCounts,
  layout = "rail",
  children,
}: {
  filters: DiscoveryFilters;
  onChange: (next: DiscoveryFilters) => void;
  /** How many of the companies found are head offices and how many are branches. */
  branchCounts?: { matriz: number; filial: number };
  layout?: FiltersLayout;
  /** What the narrow column shows between its title and the rows. */
  children?: ReactNode;
}) {
  const { t } = useLingui();
  const sizeLabel = useSizeLabel();
  const revenueText = useRevenueText();
  const { data: synonyms } = useCnaeSynonyms();
  // The cities of the state chosen, or every city of Brazil with its state.
  const cities = useCities(filters.state);
  const set = (patch: Partial<DiscoveryFilters>) => onChange({ ...filters, ...patch });
  const [showOtherNiches, setShowOtherNiches] = useState(false);
  const segment = segmentById(filters.segment);
  const suggestedSignals = discoverableSignalsForSegment(
    filters.segment || undefined,
    filters.cnaes,
  );
  const nicheGroup = nichesForDiscovery(filters.segment || undefined, filters.cnaes);
  const setActivity = (patch: { cnaes?: string[]; segment?: DiscoveryFilters["segment"] }) => {
    const nextSegment = patch.segment !== undefined ? patch.segment : filters.segment;
    const nextCnaes = patch.cnaes ?? filters.cnaes;
    const nextGroup = nichesForDiscovery(nextSegment || undefined, nextCnaes);
    const allowed = new Set(nextGroup.recommended.flatMap((niche) => niche.suggestedRoles));
    const nextRoles =
      filters.roles.length > 0 && nextGroup.other.length > 0
        ? filters.roles.filter((role) => allowed.has(role))
        : filters.roles;
    set({ ...patch, roles: nextRoles });
  };
  const selectedSignals = filters.signals.length
    ? filters.signals
    : filters.signal
      ? [filters.signal]
      : [];
  const jobsSelected = selectedSignals.some((id) => recipeOf(id)?.source === "jobs");
  const setSignals = (signals: string[], allRequired: boolean) =>
    set({
      signals,
      signal: signals[0] ?? "",
      allSignalsRequired: allRequired,
      roles: signals.some((id) => recipeOf(id)?.source === "jobs") ? filters.roles : [],
      postedWithin: signals.some((id) => recipeOf(id)?.source === "jobs")
        ? filters.postedWithin
        : "",
      ...(signals.includes("nova-empresa-aberta") && !filters.openedFrom && !filters.openedTo
        ? datesOfOpenedPeriod(DEFAULT_OPENED_PERIOD_DAYS)
        : {}),
    });
  const postedWithinLabels: Record<PostedWithin, string> = {
    "24h": t`24h`,
    "48h": t`48h`,
    "3d": t`3 days`,
    "7d": t`7 days`,
    "30d": t`30 days`,
  };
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
  const openedPeriod =
    openedPeriodOf(filters.openedFrom, filters.openedTo) ??
    (selectedSignals.includes("nova-empresa-aberta") && !filters.openedFrom && !filters.openedTo
      ? DEFAULT_OPENED_PERIOD_DAYS
      : undefined);
  const openedPeriodLabels: Record<(typeof OPENED_PERIOD_DAYS)[number], string> = {
    30: t`Last 30 days`,
    60: t`Last 60 days`,
    90: t`Last 90 days`,
  };
  const openedText = openedPeriod ? openedPeriodLabels[openedPeriod] : yearsText;
  // The dialog shows the same choices over the column, so its ids must not repeat the column's.
  const idOf = (id: string) => (layout === "dialog" ? `dialog-${id}` : id);
  const stateName = BRAZIL_STATES.find((item) => item.code === filters.state)?.name;
  const simplesText =
    filters.simples === "yes"
      ? t`Opted for Simples`
      : filters.simples === "no"
        ? t`Not in Simples`
        : "";

  const activityChips: RowChip[] = [
    ...(segment
      ? [{ label: segment.pt, onRemove: () => setActivity({ segment: "" as const }) }]
      : []),
    ...filters.cnaes.map((code) => ({
      label: synonyms?.activityByCode(code)?.title ?? code,
      onRemove: () => setActivity({ cnaes: filters.cnaes.filter((item) => item !== code) }),
    })),
  ];
  const signalChips: RowChip[] = [
    ...selectedSignals.map((id) => ({
      label: suggestedSignals.find((item) => item.id === id)?.name ?? id,
      onRemove: () =>
        setSignals(
          selectedSignals.filter((item) => item !== id),
          selectedSignals.filter((item) => item !== id).length > 1 && filters.allSignalsRequired,
        ),
    })),
    ...(filters.postedWithin && jobsSelected
      ? [
          {
            label: `${t`Posted within`} ${postedWithinLabels[filters.postedWithin]}`,
            onRemove: () => set({ postedWithin: "" }),
          },
        ]
      : []),
  ];
  const capitalOption = CAPITAL_OPTIONS.find((item) => item.value === filters.capitalMin);
  const revenueRangeChips: RowChip[] = [
    ...(filters.sizes.length > 0
      ? [
          {
            label: revenueText(revenue, ceilings),
            onRemove: () => set({ sizes: [], mei: "" }),
          },
        ]
      : []),
  ];
  const capitalChips: RowChip[] = [
    ...(filters.capitalMin !== undefined
      ? [
          {
            label: capitalOption
              ? t`Capital ${capitalOption.label}`
              : t`Capital >= ${filters.capitalMin}`,
            onRemove: () => set({ capitalMin: undefined, capitalMax: undefined }),
          },
        ]
      : []),
    ...(simplesText ? [{ label: simplesText, onRemove: () => set({ simples: "", mei: "" }) }] : []),
  ];
  const revenueChips: RowChip[] = [...revenueRangeChips, ...capitalChips];
  const yearChips: RowChip[] =
    filters.openedFrom || filters.openedTo
      ? [{ label: openedText, onRemove: () => set({ openedFrom: "", openedTo: "" }) }]
      : [];
  const branchChips: RowChip[] = filters.branch
    ? [
        {
          label: filters.branch === "matriz" ? t`Head offices only` : t`Branches only`,
          onRemove: () => set({ branch: "" }),
        },
      ]
    : [];
  const placeChips: RowChip[] = [
    ...(stateName ? [{ label: stateName, onRemove: () => set({ state: "", cities: [] }) }] : []),
    ...filters.cities.map((city) => ({
      label: city,
      onRemove: () => set({ cities: filters.cities.filter((item) => item !== city) }),
    })),
  ];
  const leftOutChips: RowChip[] = filters.excludeCities.map((city) => ({
    label: city,
    onRemove: () => set({ excludeCities: filters.excludeCities.filter((item) => item !== city) }),
  }));
  const rating = filters.minRating;
  const ratingChips: RowChip[] =
    rating !== undefined
      ? [
          {
            label: t`${rating} stars or more`,
            onRemove: () => set({ minRating: undefined }),
          },
        ]
      : [];
  const contactChips: RowChip[] = [
    ...(filters.hasWebsite
      ? [{ label: t`Has a site`, onRemove: () => set({ hasWebsite: false }) }]
      : []),
    ...(filters.hasPhone
      ? [{ label: t`Has a phone`, onRemove: () => set({ hasPhone: false }) }]
      : []),
  ];
  const natureChips: RowChip[] = filters.legalNatureKind
    ? [
        {
          label:
            filters.legalNatureKind === "privada"
              ? t`Private companies`
              : filters.legalNatureKind === "publica"
                ? t`Public administration`
                : t`Non-profits`,
          onRemove: () => set({ legalNatureKind: "" }),
        },
      ]
    : [];
  const identifierChips: RowChip[] = filters.identifiers.trim()
    ? [{ label: t`Named companies or CNPJs`, onRemove: () => set({ identifiers: "" }) }]
    : [];
  const partnerChips: RowChip[] = [
    ...(filters.partnerName.trim()
      ? [{ label: filters.partnerName.trim(), onRemove: () => set({ partnerName: "" }) }]
      : []),
    ...(filters.foreignPartner === "yes"
      ? [{ label: t`Has a foreign partner`, onRemove: () => set({ foreignPartner: "" }) }]
      : []),
    ...(filters.foreignPartner === "no"
      ? [{ label: t`No foreign partner`, onRemove: () => set({ foreignPartner: "" }) }]
      : []),
  ];
  const branchCountChips: RowChip[] =
    filters.branchCountMin !== undefined || filters.branchCountMax !== undefined
      ? [
          {
            label: t`Branch count`,
            onRemove: () => set({ branchCountMin: undefined, branchCountMax: undefined }),
          },
        ]
      : [];
  const radiusChips: RowChip[] =
    filters.radiusFromCnpj && filters.radiusKm
      ? [
          {
            label: t`${filters.radiusKm} km from a CNPJ`,
            onRemove: () => set({ radiusFromCnpj: "", radiusKm: undefined }),
          },
        ]
      : [];
  const employeeChips: RowChip[] =
    filters.employeesMin !== undefined || filters.employeesMax !== undefined
      ? [
          {
            label: t`Estimated staff`,
            onRemove: () => set({ employeesMin: undefined, employeesMax: undefined }),
          },
        ]
      : [];
  const annexChips: RowChip[] = filters.simplesAnnex.map((annex) => ({
    label: t`Annex ${annex}`,
    onRemove: () => set({ simplesAnnex: filters.simplesAnnex.filter((item) => item !== annex) }),
  }));
  const debtChips: RowChip[] = [
    ...(filters.hasDebt === "yes"
      ? [{ label: t`Has active debt`, onRemove: () => set({ hasDebt: "", debtKind: "" }) }]
      : []),
    ...(filters.hasDebt === "no"
      ? [{ label: t`No active debt`, onRemove: () => set({ hasDebt: "", debtKind: "" }) }]
      : []),
  ];
  const tradeChips: RowChip[] = [
    ...(filters.importer
      ? [{ label: t`Importers`, onRemove: () => set({ importer: false }) }]
      : []),
    ...(filters.exporter
      ? [{ label: t`Exporters`, onRemove: () => set({ exporter: false }) }]
      : []),
  ];
  const chosen = [
    activityChips,
    signalChips,
    revenueChips,
    yearChips,
    branchChips,
    placeChips,
    leftOutChips,
    ratingChips,
    contactChips,
    natureChips,
    identifierChips,
    partnerChips,
    branchCountChips,
    radiusChips,
    employeeChips,
    annexChips,
    debtChips,
    tradeChips,
  ].filter((chips) => chips.length > 0).length;

  return (
    <section aria-label={t`Filters`} className="flex w-full min-w-0 flex-col gap-1">
      {layout === "rail" ? (
        <div className="flex items-center gap-1 pb-1">
          <span className="flex items-baseline gap-1.5 text-sm font-medium">
            {t`Filters`}
            {chosen > 0 ? (
              <span className="text-xs text-muted-foreground tabular-nums">{chosen}</span>
            ) : null}
          </span>
          {anyFilter(filters) ? (
            <Button size="xs" variant="ghost" onClick={() => onChange(NO_FILTERS)}>
              <Trans>Clear</Trans>
            </Button>
          ) : null}
        </div>
      ) : null}
      {layout === "rail" ? children : null}
      <div className={cn("flex flex-col", layout === "dialog" ? "gap-6" : "gap-1")}>
        <FilterGroup title={t`Cadastrais`} layout={layout}>
          <FilterRow
            title={t`Activity`}
            layout={layout}
            chips={activityChips}
            onClear={() => setActivity({ cnaes: [], segment: "" })}
            defaultOpen={activityChips.length === 0}
          >
            {segment ? (
              <Chips values={[segment.pt]} onRemove={() => setActivity({ segment: "" })} />
            ) : null}
            <CnaePicker
              chosen={filters.cnaes}
              scope={filters.cnaeScope}
              onChange={(cnaes) => setActivity({ cnaes })}
              onScope={(cnaeScope) => set({ cnaeScope })}
              idPrefix={idOf("")}
            />
          </FilterRow>
          <FilterRow
            title={t`Location`}
            layout={layout}
            chips={placeChips}
            onClear={() => set({ state: "", cities: [] })}
          >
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
              idPrefix={idOf("")}
            />
          </FilterRow>
          <FilterRow
            title={t`Leave out`}
            layout={layout}
            chips={leftOutChips}
            onClear={() => set({ excludeCities: [] })}
          >
            <MultiSelectInput
              label={t`Cities to leave out`}
              values={filters.excludeCities}
              onChange={(excludeCities) => set({ excludeCities })}
              suggestions={cities}
            />
          </FilterRow>
          <FilterRow
            title={t`Opened`}
            layout={layout}
            chips={yearChips}
            onClear={() => set({ openedFrom: "", openedTo: "" })}
          >
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-xs text-muted-foreground">{t`Opened in the last`}</legend>
              <ToggleGroup
                aria-label={t`Opened in the last`}
                className="flex w-full flex-wrap rounded-lg bg-muted p-1"
                value={openedPeriod ? [String(openedPeriod)] : []}
                onValueChange={([next]) => {
                  const days = Number(next) as (typeof OPENED_PERIOD_DAYS)[number];
                  if (OPENED_PERIOD_DAYS.includes(days)) set(datesOfOpenedPeriod(days));
                }}
                spacing={1}
              >
                {OPENED_PERIOD_DAYS.map((days) => (
                  <ToggleGroupItem
                    key={days}
                    value={String(days)}
                    className="flex-1 text-xs aria-pressed:bg-background aria-pressed:shadow-sm"
                  >
                    {openedPeriodLabels[days]}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </fieldset>
            <RangeField
              label={t`Opening years`}
              text={openedText}
              min={FIRST_OPENING_YEAR}
              max={now}
              value={years}
              onChange={(next) => set(datesOfYears(next, now))}
            />
          </FilterRow>
          <FilterRow
            title={t`Head office or branch`}
            layout={layout}
            chips={branchChips}
            onClear={() => set({ branch: "" })}
          >
            <div className="flex flex-col gap-2">
              <CountTick
                id={idOf("branch-matriz")}
                checked={filters.branch === "matriz"}
                count={branchCounts?.matriz}
                onChange={(on) => set({ branch: on ? "matriz" : "" })}
              >
                <Trans>Head offices only</Trans>
              </CountTick>
              <CountTick
                id={idOf("branch-filial")}
                checked={filters.branch === "filial"}
                count={branchCounts?.filial}
                onChange={(on) => set({ branch: on ? "filial" : "" })}
              >
                <Trans>Branches only</Trans>
              </CountTick>
            </div>
          </FilterRow>
          <FilterRow
            title={t`Capital social e Simples`}
            layout={layout}
            chips={capitalChips}
            onClear={() =>
              set({ capitalMin: undefined, capitalMax: undefined, simples: "", mei: "" })
            }
          >
            <NativeSelect
              aria-label={t`Minimum share capital`}
              className="w-full"
              value={filters.capitalMin?.toString() ?? ""}
              onChange={(event) =>
                set({
                  capitalMin: event.target.value ? Number(event.target.value) : undefined,
                  capitalMax: undefined,
                })
              }
            >
              <NativeSelectOption value="">{t`Share capital: any`}</NativeSelectOption>
              {CAPITAL_OPTIONS.map((item) => (
                <NativeSelectOption key={item.value} value={String(item.value)}>
                  {t`Capital ${item.label}`}
                </NativeSelectOption>
              ))}
            </NativeSelect>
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
          </FilterRow>
          <FilterRow
            title={t`Legal nature`}
            layout={layout}
            chips={natureChips}
            onClear={() => set({ legalNatureKind: "" })}
          >
            <Legend>
              <Trans>Federal Revenue</Trans>
            </Legend>
            <NativeSelect
              aria-label={t`Legal nature`}
              className="w-full"
              value={filters.legalNatureKind}
              onChange={(event) =>
                set({
                  legalNatureKind: event.target.value as DiscoveryFilters["legalNatureKind"],
                })
              }
            >
              <NativeSelectOption value="">{t`Any legal nature`}</NativeSelectOption>
              <NativeSelectOption value="privada">{t`Private companies`}</NativeSelectOption>
              <NativeSelectOption value="publica">{t`Public administration`}</NativeSelectOption>
              <NativeSelectOption value="sem_fins_lucrativos">{t`Non-profits`}</NativeSelectOption>
            </NativeSelect>
          </FilterRow>
          <FilterRow
            title={t`Companies or CNPJs`}
            layout={layout}
            chips={identifierChips}
            onClear={() => set({ identifiers: "" })}
          >
            <Legend>
              <Trans>Federal Revenue — paste CNPJs or names, one per line</Trans>
            </Legend>
            <textarea
              aria-label={t`Companies or CNPJs`}
              className="min-h-24 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              value={filters.identifiers}
              onChange={(event) => set({ identifiers: event.target.value })}
            />
          </FilterRow>
          <FilterRow
            title={t`Partners`}
            layout={layout}
            chips={partnerChips}
            onClear={() =>
              set({
                partnerName: "",
                partnerCountMin: undefined,
                partnerCountMax: undefined,
                foreignPartner: "",
              })
            }
          >
            <Legend>
              <Trans>Federal Revenue</Trans>
            </Legend>
            <Input
              aria-label={t`Partner name`}
              placeholder={t`Partner name`}
              value={filters.partnerName}
              onChange={(event) => set({ partnerName: event.target.value })}
            />
            <ChoiceSelect
              label={t`Foreign partner`}
              any={t`Foreign partner: any`}
              value={filters.foreignPartner}
              yes={t`Has a foreign partner`}
              no={t`No foreign partner`}
              onChange={(foreignPartner) => set({ foreignPartner })}
            />
          </FilterRow>
          <FilterRow
            title={t`Number of branches`}
            layout={layout}
            chips={branchCountChips}
            onClear={() => set({ branchCountMin: undefined, branchCountMax: undefined })}
          >
            <Legend>
              <Trans>Federal Revenue — count of branches of the same company</Trans>
            </Legend>
            <div className="grid grid-cols-2 gap-2">
              <Input
                aria-label={t`Minimum branches`}
                type="number"
                min={0}
                placeholder={t`From`}
                value={filters.branchCountMin ?? ""}
                onChange={(event) =>
                  set({
                    branchCountMin: event.target.value ? Number(event.target.value) : undefined,
                  })
                }
              />
              <Input
                aria-label={t`Maximum branches`}
                type="number"
                min={0}
                placeholder={t`To`}
                value={filters.branchCountMax ?? ""}
                onChange={(event) =>
                  set({
                    branchCountMax: event.target.value ? Number(event.target.value) : undefined,
                  })
                }
              />
            </div>
          </FilterRow>
          <FilterRow
            title={t`Radius`}
            layout={layout}
            chips={radiusChips}
            onClear={() => set({ radiusFromCnpj: "", radiusKm: undefined })}
          >
            <Legend>
              <Trans>Distance in km from a CNPJ, by municipality (IBGE)</Trans>
            </Legend>
            <Input
              aria-label={t`Reference CNPJ`}
              placeholder={t`Reference CNPJ`}
              value={filters.radiusFromCnpj}
              onChange={(event) => set({ radiusFromCnpj: event.target.value })}
            />
            <Input
              aria-label={t`Radius in km`}
              type="number"
              min={1}
              placeholder={t`km`}
              value={filters.radiusKm ?? ""}
              onChange={(event) =>
                set({ radiusKm: event.target.value ? Number(event.target.value) : undefined })
              }
            />
          </FilterRow>
        </FilterGroup>

        <FilterGroup title={t`Estimates`} badge={t`estimated`} layout={layout} defaultOpen={false}>
          <FilterRow
            title={t`Estimated staff`}
            layout={layout}
            chips={employeeChips}
            onClear={() => set({ employeesMin: undefined, employeesMax: undefined })}
          >
            <Legend>
              <Trans>Estimated from the company size in the Federal Revenue</Trans>
            </Legend>
            <div className="grid grid-cols-2 gap-2">
              <Input
                aria-label={t`Minimum staff`}
                type="number"
                min={0}
                placeholder={t`From`}
                value={filters.employeesMin ?? ""}
                onChange={(event) =>
                  set({
                    employeesMin: event.target.value ? Number(event.target.value) : undefined,
                  })
                }
              />
              <Input
                aria-label={t`Maximum staff`}
                type="number"
                min={0}
                placeholder={t`To`}
                value={filters.employeesMax ?? ""}
                onChange={(event) =>
                  set({
                    employeesMax: event.target.value ? Number(event.target.value) : undefined,
                  })
                }
              />
            </div>
          </FilterRow>
          <FilterRow
            title={t`Simples annex`}
            layout={layout}
            chips={annexChips}
            onClear={() => set({ simplesAnnex: [] })}
          >
            <Legend>
              <Trans>Estimated from the CNAE. Annex III or V can change with fator R.</Trans>
            </Legend>
            <div className="flex flex-col gap-2">
              {([1, 2, 3, 4, 5] as const).map((annex) => (
                <Tick
                  key={annex}
                  id={idOf(`annex-${annex}`)}
                  checked={filters.simplesAnnex.includes(annex)}
                  onChange={(on) =>
                    set({
                      simplesAnnex: on
                        ? [...filters.simplesAnnex, annex]
                        : filters.simplesAnnex.filter((item) => item !== annex),
                    })
                  }
                >
                  {t`Annex ${annex}`}
                </Tick>
              ))}
            </div>
          </FilterRow>
        </FilterGroup>

        <FilterGroup title={t`Active debt`} badge="PGFN" layout={layout} defaultOpen={false}>
          <FilterRow
            title={t`Federal debts`}
            layout={layout}
            chips={debtChips}
            onClear={() => set({ hasDebt: "", debtKind: "" })}
          >
            <Legend>
              <Trans>PGFN open data — FGTS, social-security and other union debts</Trans>
            </Legend>
            <ChoiceSelect
              label={t`Active debt`}
              any={t`Active debt: any`}
              value={filters.hasDebt}
              yes={t`Has active debt`}
              no={t`No active debt`}
              onChange={(hasDebt) => set({ hasDebt })}
            />
            <NativeSelect
              aria-label={t`Kind of debt`}
              className="w-full"
              value={filters.debtKind}
              onChange={(event) =>
                set({ debtKind: event.target.value as DiscoveryFilters["debtKind"] })
              }
            >
              <NativeSelectOption value="">{t`Any kind of debt`}</NativeSelectOption>
              <NativeSelectOption value="fgts">{t`FGTS`}</NativeSelectOption>
              <NativeSelectOption value="previdenciaria">{t`Social security`}</NativeSelectOption>
              <NativeSelectOption value="naoPrevidenciaria">{t`Other union debts`}</NativeSelectOption>
            </NativeSelect>
          </FilterRow>
        </FilterGroup>

        <FilterGroup title={t`Foreign trade`} layout={layout} defaultOpen={false}>
          <FilterRow
            title={t`Importers and exporters`}
            layout={layout}
            chips={tradeChips}
            onClear={() => set({ importer: false, exporter: false })}
          >
            <Legend>
              <Trans>
                The official MDIC list of importers and exporters was discontinued in 2023 (tax
                secrecy). This filter stays empty until a lawful source is published.
              </Trans>
            </Legend>
          </FilterRow>
        </FilterGroup>

        <FilterGroup title={t`Sinais`} layout={layout}>
          <FilterRow
            title={t`Signal`}
            layout={layout}
            chips={signalChips}
            onClear={() =>
              set({
                signal: "",
                signals: [],
                allSignalsRequired: false,
                roles: [],
                postedWithin: "",
              })
            }
          >
            <SignalPicker
              signals={suggestedSignals}
              value={selectedSignals}
              allRequired={filters.allSignalsRequired}
              onChange={({ signals, allRequired }) => setSignals(signals, allRequired)}
            />
            {jobsSelected ? (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-xs text-muted-foreground">{t`Roles to look for`}</legend>
                {nicheGroup.recommended.map((niche) => (
                  <div key={niche.id} className="flex flex-col gap-1">
                    <span className="text-xs font-medium">{niche.name}</span>
                    {niche.suggestedRoles.map((role) => (
                      <Tick
                        key={role}
                        id={idOf(`role-${role}`)}
                        checked={filters.roles.includes(role)}
                        disabled={
                          !filters.roles.includes(role) && filters.roles.length >= MAX_ROLES
                        }
                        onChange={(on) => set({ roles: toggled(filters.roles, role, on) })}
                      >
                        {role}
                      </Tick>
                    ))}
                  </div>
                ))}
                {nicheGroup.other.length > 0 ? (
                  <div className="flex flex-col gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowOtherNiches((open) => !open)}
                      className="self-start text-xs text-muted-foreground underline hover:text-foreground"
                    >
                      {showOtherNiches ? t`Hide other areas` : t`More areas`}
                    </button>
                    {showOtherNiches
                      ? nicheGroup.other.map((niche) => (
                          <div key={niche.id} className="flex flex-col gap-1">
                            <span className="text-xs font-medium text-muted-foreground">
                              {niche.name}
                            </span>
                            {niche.suggestedRoles.map((role) => (
                              <Tick
                                key={role}
                                id={idOf(`role-${role}`)}
                                checked={filters.roles.includes(role)}
                                disabled={
                                  !filters.roles.includes(role) && filters.roles.length >= MAX_ROLES
                                }
                                onChange={(on) => set({ roles: toggled(filters.roles, role, on) })}
                              >
                                {role}
                              </Tick>
                            ))}
                          </div>
                        ))
                      : null}
                  </div>
                ) : null}
              </fieldset>
            ) : null}
            {jobsSelected ? (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-xs text-muted-foreground">{t`Posted within`}</legend>
                <ToggleGroup
                  aria-label={t`Posted within`}
                  className="flex w-full flex-wrap rounded-lg bg-muted p-1"
                  value={[filters.postedWithin || "30d"]}
                  onValueChange={([next]) =>
                    set({ postedWithin: !next || next === "30d" ? "" : (next as PostedWithin) })
                  }
                  spacing={1}
                >
                  {POSTED_WITHIN_VALUES.map((value) => (
                    <ToggleGroupItem
                      key={value}
                      value={value}
                      className="flex-1 text-xs aria-pressed:bg-background aria-pressed:shadow-sm"
                    >
                      {postedWithinLabels[value]}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </fieldset>
            ) : null}
          </FilterRow>
        </FilterGroup>

        <FilterGroup title={t`Digital presence`} layout={layout} defaultOpen={false}>
          <FilterRow
            title={t`Contact`}
            layout={layout}
            chips={contactChips}
            onClear={() => set({ hasWebsite: false, hasPhone: false })}
          >
            <SwitchRow
              id={idOf("has-website")}
              checked={filters.hasWebsite}
              onChange={(on) => set({ hasWebsite: on })}
            >
              <Trans>Has a site</Trans>
            </SwitchRow>
            <SwitchRow
              id={idOf("has-phone")}
              checked={filters.hasPhone}
              onChange={(on) => set({ hasPhone: on })}
            >
              <Trans>Has a phone</Trans>
            </SwitchRow>
          </FilterRow>
        </FilterGroup>

        <FilterGroup title={t`Reputation`} layout={layout} defaultOpen={false}>
          <FilterRow
            title={t`Least rating`}
            layout={layout}
            chips={ratingChips}
            onClear={() => set({ minRating: undefined })}
          >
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
          </FilterRow>
        </FilterGroup>

        <FilterGroup title={t`Eventos oficiais`} layout={layout} defaultOpen={false}>
          <p className="px-3 py-2.5 text-[12.5px] text-muted-foreground">
            <Trans>
              Signed public contracts and BNDES or FINEP financing appear here once the official
              source is connected. A tender alone doesn't qualify.
            </Trans>
          </p>
        </FilterGroup>

        <FilterGroup
          title={t`Faturamento estimado`}
          badge={t`estimado`}
          layout={layout}
          defaultOpen={false}
        >
          <FilterRow
            title={t`Estimated yearly revenue`}
            layout={layout}
            chips={revenueRangeChips}
            onClear={() => set({ sizes: [], mei: "" })}
          >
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
          </FilterRow>
        </FilterGroup>
      </div>
    </section>
  );
}
