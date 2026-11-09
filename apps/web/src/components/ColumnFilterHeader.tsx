import {
  Button,
  Checkbox,
  cn,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ListFilter } from "lucide-react";
import { useId, useState } from "react";
import { BLANK } from "../lib/column-filters";

/**
 * The title of a column with a filter, as a spreadsheet has it: a list of the values the column holds, each one
 * ticked or not, with a search over them. Nothing ticked off means no filter; the title marks a column that has one.
 */
export function ColumnFilterHeader({
  label,
  values,
  ticked,
  onChange,
}: {
  label: string;
  /** Every value the column holds, in the order they are listed. */
  values: readonly string[];
  /** The values kept; absent while the column is not filtered. */
  ticked: ReadonlySet<string> | undefined;
  /** The values to keep, or `null` to take the filter away. */
  onChange: (ticked: Set<string> | null) => void;
}) {
  const { t } = useLingui();
  const [search, setSearch] = useState("");
  const base = useId();
  const kept = ticked ?? new Set(values);
  const filtered = ticked !== undefined;
  const needle = search.trim().toLowerCase();
  const listed = values.filter(
    (value) => !needle || (value === BLANK ? t`(Blank)` : value).toLowerCase().includes(needle),
  );
  const allListed = listed.length > 0 && listed.every((value) => kept.has(value));

  function set(next: Set<string>) {
    // Everything ticked is the same as no filter.
    onChange(values.every((value) => next.has(value)) ? null : next);
  }
  function toggle(value: string, on: boolean) {
    const next = new Set(kept);
    if (on) next.add(value);
    else next.delete(value);
    set(next);
  }

  return (
    <Popover onOpenChange={(open) => (open ? undefined : setSearch(""))}>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={t`Filter ${label}`}
            data-filtered={filtered ? "true" : undefined}
            className="-mx-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-normal hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          />
        }
      >
        <span>{label}</span>
        <ListFilter
          size={13}
          strokeWidth={1.8}
          aria-hidden="true"
          className={cn(filtered ? "text-primary" : "opacity-60")}
        />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 gap-2 p-2">
        <Input
          aria-label={t`Search ${label}`}
          placeholder={t`Search`}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <div className="max-h-64 overflow-y-auto">
          {listed.length > 0 ? (
            <label
              htmlFor={`${base}-all`}
              className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-sm hover:bg-accent"
            >
              <Checkbox
                id={`${base}-all`}
                aria-label={t`Select all`}
                checked={allListed}
                onCheckedChange={(on) => {
                  const next = new Set(kept);
                  for (const value of listed) {
                    if (on) next.add(value);
                    else next.delete(value);
                  }
                  set(next);
                }}
              />
              <Trans>Select all</Trans>
            </label>
          ) : (
            <p className="px-1.5 py-2 text-sm text-muted-foreground">
              <Trans>No values</Trans>
            </p>
          )}
          {listed.map((value, index) => (
            <label
              key={value || "blank"}
              htmlFor={`${base}-${index}`}
              className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-sm hover:bg-accent"
            >
              <Checkbox
                id={`${base}-${index}`}
                aria-label={value === BLANK ? t`(Blank)` : value}
                checked={kept.has(value)}
                onCheckedChange={(on) => toggle(value, on)}
              />
              <span className="min-w-0 truncate">{value === BLANK ? t`(Blank)` : value}</span>
            </label>
          ))}
        </div>
        {filtered ? (
          <Button
            variant="ghost"
            size="sm"
            className="justify-start"
            onClick={() => onChange(null)}
          >
            <Trans>Clear filter</Trans>
          </Button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
