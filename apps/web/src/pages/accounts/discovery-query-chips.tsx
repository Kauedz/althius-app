import { Button, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { X } from "lucide-react";
import { forwardRef, useImperativeHandle, useState } from "react";

export type DiscoveryQueryChipsHandle = {
  /** Commits the typed draft (Enter/comma/Buscar). Does not create a chip per keystroke. */
  commitDraft: () => string;
};

/** Turns a free-text query into editable chips (comma or Enter), and back into the query string. */
export const DiscoveryQueryChips = forwardRef<
  DiscoveryQueryChipsHandle,
  {
    query: string;
    onChange: (query: string) => void;
    /** Lets the search button see a term that has been typed but not yet committed as a chip. */
    onDraftChange?: (draft: string) => void;
  }
>(function DiscoveryQueryChips({ query, onChange, onDraftChange }, ref) {
  const { t } = useLingui();
  const chips = query
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const [draft, setDraft] = useState("");

  function queryOf(nextChips: string[], nextDraft: string) {
    return [...nextChips, nextDraft.trim()].filter(Boolean).join(", ");
  }

  function commit(value: string): string {
    const next = value.trim();
    if (!next) {
      const committed = chips.join(", ");
      setDraftValue("");
      return committed;
    }
    const unique = [...chips];
    if (!unique.some((item) => item.toLocaleLowerCase("pt-BR") === next.toLocaleLowerCase("pt-BR"))) {
      unique.push(next);
    }
    const committed = queryOf(unique, "");
    onChange(committed);
    setDraft("");
    onDraftChange?.("");
    return committed;
  }

  function setDraftValue(value: string) {
    setDraft(value);
    onDraftChange?.(value);
  }

  useImperativeHandle(ref, () => ({ commitDraft: () => commit(draft) }), [draft, chips, onChange]);

  function remove(index: number) {
    onChange(chips.filter((_, i) => i !== index).join(", "));
  }

  function rename(index: number, value: string) {
    const next = [...chips];
    next[index] = value;
    onChange(
      next
        .map((item) => item.trim())
        .filter(Boolean)
        .join(", "),
    );
  }

  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1">
      {chips.map((chip, index) => (
        <span
          key={`${chip}-${index}`}
          className="inline-flex max-w-full items-center gap-0.5 rounded-full bg-muted px-1.5 py-0.5 text-xs"
        >
          <input
            value={chip}
            aria-label={t`Filter term`}
            onChange={(event) => rename(index, event.target.value)}
            className="max-w-36 min-w-12 bg-transparent outline-none"
          />
          <button type="button" aria-label={t`Remove term`} onClick={() => remove(index)}>
            <X aria-hidden="true" className="size-3" />
          </button>
        </span>
      ))}
      <Input
        value={draft}
        onChange={(event) => {
          const value = event.target.value;
          if (value.includes(",")) {
            commit(value.replace(/,/g, " "));
            return;
          }
          setDraftValue(value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit(draft);
          } else if (event.key === "Backspace" && !draft && chips.length > 0) {
            remove(chips.length - 1);
          }
        }}
        aria-label={t`Search niche or activity`}
        placeholder={
          chips.length === 0
            ? t`Niche or activity (e.g. importers, dental clinics)`
            : t`Add a term`
        }
        className="h-7 min-w-[8rem] flex-1 border-0 bg-transparent px-1 shadow-none focus-visible:ring-0"
      />
      {chips.length > 0 ? (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="rounded-full"
          onClick={() => {
            setDraftValue("");
            onChange("");
          }}
        >
          <Trans>Clear</Trans>
        </Button>
      ) : null}
    </div>
  );
});
