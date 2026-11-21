import type { Account, Fit } from "@althius/contracts";
import { Button, Checkbox, Popover, PopoverContent, PopoverTrigger } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ListFilter, X } from "lucide-react";
import { useId } from "react";
import { type AccountFilters, NO_FILTERS, segmentsOf } from "../../lib/accounts/filters";

function activeCount(filters: AccountFilters): number {
  return (
    filters.fit.length +
    filters.segments.length +
    (filters.signal ? 1 : 0) +
    (filters.contacts ? 1 : 0)
  );
}

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function Option({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: () => void;
}) {
  const id = useId();
  return (
    <div className="flex min-h-7 items-center gap-2 text-sm">
      <Checkbox id={id} aria-label={label} checked={checked} onCheckedChange={onChange} />
      <label htmlFor={id} className="cursor-pointer">
        {label}
      </label>
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="min-w-0 border-0 p-0">
      <legend className="mb-1.5 text-xs font-medium text-muted-foreground">{title}</legend>
      {children}
    </fieldset>
  );
}

/** The Filters button and the menu it opens. The list behind it changes at once, so it stays open. */
export function FiltersMenu({
  accounts,
  filters,
  onChange,
  onClear,
}: {
  accounts: Account[];
  filters: AccountFilters;
  onChange: (next: AccountFilters) => void;
  onClear: () => void;
}) {
  const { t } = useLingui();
  const count = activeCount(filters);
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" className="rounded-full" />}>
        <ListFilter size={16} strokeWidth={1.8} aria-hidden="true" />
        <Trans>Filters</Trans>
        {count > 0 ? (
          <span className="grid h-4.5 min-w-4.5 place-items-center rounded-full bg-primary px-1 text-[11px] font-medium text-primary-foreground">
            {count}
          </span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 gap-4 p-4">
        <Group title={t`Fit`}>
          {(["fit", "not_fit"] as Fit[]).map((fit) => (
            <Option
              key={fit}
              label={fit === "fit" ? t`Fit` : t`Not a fit`}
              checked={filters.fit.includes(fit)}
              onChange={() => onChange({ ...filters, fit: toggle(filters.fit, fit) })}
            />
          ))}
        </Group>
        <Group title={t`Segment`}>
          {segmentsOf(accounts).map((segment) => (
            <Option
              key={segment}
              label={segment}
              checked={filters.segments.includes(segment)}
              onChange={() => onChange({ ...filters, segments: toggle(filters.segments, segment) })}
            />
          ))}
        </Group>
        <Group title={t`Signals`}>
          {(["with", "without"] as const).map((value) => (
            <Option
              key={value}
              label={value === "with" ? t`With signals` : t`Without signals`}
              checked={filters.signal === value}
              onChange={() => {
                const { signal: _signal, ...rest } = filters;
                onChange(filters.signal === value ? rest : { ...rest, signal: value });
              }}
            />
          ))}
        </Group>
        <Group title={t`Contacts`}>
          {(["with", "without"] as const).map((value) => (
            <Option
              key={value}
              label={value === "with" ? t`With contacts` : t`Without contacts`}
              checked={filters.contacts === value}
              onChange={() => {
                const { contacts: _contacts, ...rest } = filters;
                onChange(filters.contacts === value ? rest : { ...rest, contacts: value });
              }}
            />
          ))}
        </Group>
        {count > 0 ? (
          <Button variant="ghost" size="sm" onClick={onClear} className="self-start">
            <Trans>Clear all</Trans>
          </Button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

/** The active filters as removable chips, under the toolbar. */
export function FilterChips({
  filters,
  onChange,
  onClear,
}: {
  filters: AccountFilters;
  onChange: (next: AccountFilters) => void;
  onClear: () => void;
}) {
  const { t } = useLingui();
  const chips: Array<{ label: string; remove: () => void }> = [
    ...filters.fit.map((fit) => ({
      label: fit === "fit" ? t`Fit` : t`Not a fit`,
      remove: () => onChange({ ...filters, fit: filters.fit.filter((item) => item !== fit) }),
    })),
    ...filters.segments.map((segment) => ({
      label: segment,
      remove: () =>
        onChange({ ...filters, segments: filters.segments.filter((item) => item !== segment) }),
    })),
    ...(filters.signal
      ? [
          {
            label: filters.signal === "with" ? t`With signals` : t`Without signals`,
            remove: () => {
              const { signal: _signal, ...rest } = filters;
              onChange(rest);
            },
          },
        ]
      : []),
    ...(filters.contacts
      ? [
          {
            label: filters.contacts === "with" ? t`With contacts` : t`Without contacts`,
            remove: () => {
              const { contacts: _contacts, ...rest } = filters;
              onChange(rest);
            },
          },
        ]
      : []),
  ];
  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {chips.map(({ label, remove }) => (
        <span
          key={label}
          className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border/60 bg-card px-2.5 text-xs"
        >
          {label}
          <button
            type="button"
            aria-label={t`Remove filter ${label}`}
            onClick={remove}
            className="text-muted-foreground hover:text-foreground"
          >
            <X size={12} aria-hidden="true" />
          </button>
        </span>
      ))}
      <Button variant="ghost" size="sm" className="rounded-full" onClick={onClear}>
        <Trans>Clear filters</Trans>
      </Button>
    </div>
  );
}

export { NO_FILTERS };
