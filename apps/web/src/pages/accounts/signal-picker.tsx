import {
  Checkbox,
  cn,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ToggleGroup,
  ToggleGroupItem,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ChevronsUpDown } from "lucide-react";
import { useMemo, useState } from "react";

export type SignalChoice = { id: string; name: string; soon?: boolean };

const MAX_SIGNALS = 6;

/**
 * A searchable picker of discovery signals: labels wrap in full, several can be ticked, and
 * Any/All says whether every chosen signal must be confirmed.
 */
export function SignalPicker({
  signals,
  value,
  allRequired,
  onChange,
}: {
  signals: readonly SignalChoice[];
  value: readonly string[];
  allRequired: boolean;
  onChange: (next: { signals: string[]; allRequired: boolean }) => void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLocaleLowerCase("pt-BR");
  const matched = useMemo(() => {
    if (!needle) return signals;
    return signals.filter((item) => item.name.toLocaleLowerCase("pt-BR").includes(needle));
  }, [signals, needle]);
  const selected = signals.filter((item) => value.includes(item.id));
  const triggerLabel =
    selected.length === 0
      ? t`Any signal`
      : selected.length === 1
        ? selected[0]!.name
        : t`${selected.length} signals`;

  function toggle(id: string, on: boolean) {
    if (on && value.length >= MAX_SIGNALS && !value.includes(id)) return;
    const next = on
      ? [...value.filter((item) => item !== id), id]
      : value.filter((item) => item !== id);
    onChange({ signals: next, allRequired: next.length > 1 ? allRequired : false });
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-2">
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery("");
        }}
      >
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-label={t`Signal`}
              aria-expanded={open}
              data-value={value[0] ?? ""}
              className="inline-flex h-auto min-h-9 w-full items-center justify-between gap-2 rounded-lg border border-input bg-background px-3 py-1.5 text-left text-sm font-normal hover:bg-accent focus-brand"
            />
          }
        >
          <span className="min-w-0 flex-1 whitespace-normal leading-5">{triggerLabel}</span>
          <ChevronsUpDown aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80 max-w-[min(22rem,calc(100vw-2rem))] p-2">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label={t`Search signals`}
            placeholder={t`Search signals`}
            className="mb-2 h-8"
          />
          <div role="listbox" aria-label={t`Signal`} className="max-h-72 overflow-y-auto">
            <label
              // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: each option is a label so a click anywhere on it toggles its checkbox.
              role="option"
              tabIndex={-1}
              data-value=""
              aria-selected={value.length === 0}
              className="flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted"
            >
              <Checkbox
                checked={value.length === 0}
                onCheckedChange={() => onChange({ signals: [], allRequired: false })}
                aria-label={t`Any signal`}
              />
              <span className="min-w-0 flex-1 whitespace-normal leading-5">{t`Any signal`}</span>
            </label>
            {matched.map((item) => (
              <label
                key={item.id}
                // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: each option is a label so a click anywhere on it toggles its checkbox.
                role="option"
                tabIndex={-1}
                data-value={item.id}
                aria-selected={value.includes(item.id)}
                data-disabled={item.soon ? "true" : undefined}
                className={cn(
                  "flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted",
                  item.soon && "pointer-events-none text-muted-foreground",
                )}
              >
                <Checkbox
                  checked={value.includes(item.id)}
                  disabled={item.soon}
                  onCheckedChange={(on) => toggle(item.id, on === true)}
                  aria-label={item.name}
                />
                <span className="min-w-0 flex-1 whitespace-normal leading-5">{item.name}</span>
              </label>
            ))}
            {matched.length === 0 ? (
              <p className="px-2 py-1.5 text-sm text-muted-foreground">
                <Trans>No signals match this search.</Trans>
              </p>
            ) : null}
          </div>
        </PopoverContent>
      </Popover>
      {value.length > 1 ? (
        <ToggleGroup
          aria-label={t`When several signals are chosen`}
          className="flex w-full rounded-lg bg-muted p-1"
          value={[allRequired ? "all" : "any"]}
          onValueChange={([next]) => onChange({ signals: [...value], allRequired: next === "all" })}
          spacing={1}
        >
          <ToggleGroupItem
            value="any"
            className="flex-1 text-xs whitespace-normal aria-pressed:bg-background aria-pressed:shadow-sm"
          >
            <Trans>Any of these</Trans>
          </ToggleGroupItem>
          <ToggleGroupItem
            value="all"
            className="flex-1 text-xs whitespace-normal aria-pressed:bg-background aria-pressed:shadow-sm"
          >
            <Trans>All of these</Trans>
          </ToggleGroupItem>
        </ToggleGroup>
      ) : null}
    </div>
  );
}
