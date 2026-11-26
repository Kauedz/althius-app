import {
  Badge,
  Button,
  Checkbox,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  cn,
  Input,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ChevronDown, ChevronRight, Database, X } from "lucide-react";
import type { FormEvent, ReactNode } from "react";
import { useEffect, useState } from "react";
import { IconTooltip } from "../../components/IconTooltip";
import type { CnaeNode } from "./cnae-hierarchy";
import { getCnaeHierarchy } from "./cnae-hierarchy";

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function FilterAccordionGroup({
  id,
  title,
  source,
  badge,
  activeCount = 0,
  unavailable = false,
  unavailableReason,
  defaultOpen = false,
  forceOpen = false,
  onClear,
  children,
}: {
  id: string;
  title: string;
  source: string;
  badge?: string;
  activeCount?: number;
  unavailable?: boolean;
  unavailableReason?: string;
  defaultOpen?: boolean;
  forceOpen?: boolean;
  onClear?: () => void;
  children: ReactNode;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      data-filter-group={id}
      className="flex min-w-0 flex-col border-b border-border/60 last:border-b-0"
    >
      <div className="flex min-h-10 items-center gap-1.5 px-3 py-1.5">
        <CollapsibleTrigger className="group/trigger flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-md py-0.5 text-start text-[13px] leading-5 font-medium text-foreground outline-none focus-brand">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate">{title}</span>
            {activeCount > 0 ? (
              <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-primary/15 px-1.5 text-[11px] font-medium text-primary tabular-nums">
                {activeCount}
              </span>
            ) : null}
            {badge ? (
              <Badge variant="neutral" className="h-4 px-1.5 text-[10px] font-normal">
                {badge}
              </Badge>
            ) : null}
            {unavailable ? (
              <Badge variant="warning" className="h-4 px-1.5 text-[10px] font-normal">
                <Trans>indisponível</Trans>
              </Badge>
            ) : null}
          </span>
          <ChevronDown
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-panel-open/trigger:rotate-180 motion-reduce:transition-none"
          />
        </CollapsibleTrigger>

        <IconTooltip label={t`Fonte: ${source}`}>
          <button
            type="button"
            aria-label={t`Fonte: ${source}`}
            className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground/70 hover:text-foreground focus-brand"
          >
            <Database aria-hidden="true" className="size-3" />
          </button>
        </IconTooltip>

        {activeCount > 0 && onClear ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-6 shrink-0 px-1.5 text-[11px]"
            onClick={onClear}
          >
            <Trans>Limpar</Trans>
          </Button>
        ) : null}
      </div>

      <CollapsibleContent>
        <div className="flex flex-col gap-2.5 px-3 pt-0.5 pb-3 text-[13px]">
          {unavailableReason ? (
            <p className="rounded-lg bg-muted/60 px-2.5 py-2 text-xs leading-relaxed text-muted-foreground">
              {unavailableReason}
            </p>
          ) : null}
          {children}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function ValueChips({
  values,
  onRemove,
  formatLabel,
}: {
  values: readonly string[];
  onRemove: (value: string) => void;
  formatLabel?: (value: string) => string;
}) {
  const { t } = useLingui();
  if (values.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1">
      {values.map((value) => {
        const label = formatLabel ? formatLabel(value) : value;
        return (
          <li key={value} className="max-w-full">
            <Button
              type="button"
              size="xs"
              variant="secondary"
              aria-label={t`Remover ${label}`}
              onClick={() => onRemove(value)}
              className="h-6 max-w-full gap-1 rounded-full px-2 text-xs font-normal"
            >
              <span className="truncate">{label}</span>
              <X aria-hidden="true" className="size-3 shrink-0" />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

export function TagMultiInput({
  label,
  placeholder,
  values,
  onChange,
  suggestions = [],
  maxItems = 30,
  normalizeItem,
}: {
  label: string;
  placeholder?: string;
  values: readonly string[];
  onChange: (next: string[]) => void;
  suggestions?: ReadonlyArray<{ value: string; label: string }>;
  maxItems?: number;
  normalizeItem?: (raw: string) => string | undefined;
}) {
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(false);

  function addItem(raw: string) {
    const normalized = normalizeItem ? normalizeItem(raw) : raw.trim();
    if (!normalized) return;
    if (!values.some((existing) => fold(existing) === fold(normalized))) {
      onChange([...values, normalized].slice(0, maxItems));
    }
    setDraft("");
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    for (const part of draft.split(/[,;\n]+/)) {
      addItem(part);
    }
  }

  const filteredSuggestions = suggestions
    .filter((item) => !values.some((existing) => fold(existing) === fold(item.value)))
    .filter((item) => !draft.trim() || fold(item.label).includes(fold(draft)))
    .slice(0, 12);

  return (
    <div className="flex flex-col gap-1.5">
      <ValueChips
        values={values}
        onRemove={(val) => onChange(values.filter((item) => item !== val))}
      />
      <form onSubmit={handleSubmit} className="relative">
        <Input
          aria-label={label}
          placeholder={placeholder ?? label}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 160)}
          className="h-8 text-xs"
        />
        {focused && filteredSuggestions.length > 0 ? (
          <ul
            onMouseDown={(event) => event.preventDefault()}
            className="menu-surface absolute top-full z-20 mt-1 max-h-44 w-full overflow-y-auto p-1"
          >
            {filteredSuggestions.map((item) => (
              <li key={item.value}>
                <button
                  type="button"
                  onClick={() => addItem(item.value)}
                  className="flex w-full items-center rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted"
                >
                  <span className="truncate">{item.label}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </form>
    </div>
  );
}

/**
 * Interactive 5-level CNAE browser (Seção -> Divisão -> Grupo -> Classe -> Subclasse)
 * with instant search across all levels.
 */
export function FiveLevelCnaePicker({
  selected,
  onChange,
  idPrefix,
}: {
  selected: readonly string[];
  onChange: (next: string[]) => void;
  idPrefix: string;
}) {
  const { t } = useLingui();
  const hierarchy = getCnaeHierarchy();
  const [query, setQuery] = useState("");
  const [trail, setTrail] = useState<CnaeNode[]>([]);

  const levelLabels: Record<1 | 2 | 3 | 4 | 5, string> = {
    1: t`Seção`,
    2: t`Divisão`,
    3: t`Grupo`,
    4: t`Classe`,
    5: t`Subclasse`,
  };

  const currentParent = trail.at(-1) ?? null;
  const currentNodes: readonly CnaeNode[] = query.trim()
    ? hierarchy.search(query, 40)
    : currentParent
      ? hierarchy.childrenOf(currentParent.id)
      : hierarchy.sections;

  function toggleNode(nodeId: string, on: boolean) {
    if (on) {
      if (!selected.includes(nodeId)) onChange([...selected, nodeId].slice(0, 20));
    } else {
      onChange(selected.filter((id) => id !== nodeId));
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <ValueChips
        values={selected}
        onRemove={(id) => toggleNode(id, false)}
        formatLabel={(id) => {
          const node = hierarchy.nodeById(id);
          return node ? `${node.codeDisplay} · ${node.label}` : id;
        }}
      />

      <Input
        aria-label={t`Buscar CNAE (${idPrefix})`}
        placeholder={t`Código ou atividade (5 níveis)…`}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className="h-8 text-xs"
      />

      {!query.trim() ? (
        <div className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
          <button
            type="button"
            onClick={() => setTrail([])}
            className={cn(
              "rounded px-1.5 py-0.5 hover:bg-muted hover:text-foreground",
              trail.length === 0 && "bg-muted font-medium text-foreground",
            )}
          >
            <Trans>1. Seções</Trans>
          </button>
          {trail.map((crumb, idx) => (
            <span key={crumb.id} className="inline-flex items-center gap-1">
              <ChevronRight aria-hidden="true" className="size-3" />
              <button
                type="button"
                onClick={() => setTrail(trail.slice(0, idx + 1))}
                className={cn(
                  "max-w-28 truncate rounded px-1.5 py-0.5 hover:bg-muted hover:text-foreground",
                  idx === trail.length - 1 && "bg-muted font-medium text-foreground",
                )}
              >
                {crumb.codeDisplay}
              </button>
            </span>
          ))}
        </div>
      ) : null}

      <ul className="rk-scroll max-h-48 overflow-y-auto rounded-lg border border-border/70 bg-background/60 p-1">
        {currentNodes.length === 0 ? (
          <li className="px-2.5 py-2 text-xs text-muted-foreground">
            <Trans>Nenhuma atividade encontrada.</Trans>
          </li>
        ) : (
          currentNodes.map((node) => {
            const checked = selected.includes(node.id);
            const hasChildren = node.level < 5 && hierarchy.childrenOf(node.id).length > 0;
            return (
              <li
                key={node.id}
                className="flex items-start gap-1.5 rounded-md px-2 py-1.5 hover:bg-muted/70"
              >
                <Checkbox
                  id={`${idPrefix}-cnae-${node.id}`}
                  checked={checked}
                  onCheckedChange={(next) => toggleNode(node.id, Boolean(next))}
                  aria-label={`${node.codeDisplay} ${node.label}`}
                  className="mt-0.5 shrink-0"
                />
                <label
                  htmlFor={`${idPrefix}-cnae-${node.id}`}
                  className="flex min-w-0 flex-1 cursor-pointer flex-col text-xs leading-snug"
                >
                  <span className="flex items-center gap-1.5">
                    <span className="font-medium text-foreground tabular-nums">
                      {node.codeDisplay}
                    </span>
                    <span className="rounded bg-muted px-1 py-px text-[10px] text-muted-foreground">
                      {levelLabels[node.level]}
                    </span>
                  </span>
                  <span className="line-clamp-2 text-muted-foreground">{node.label}</span>
                </label>
                {hasChildren && !query.trim() ? (
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={t`Abrir nível de ${node.codeDisplay}`}
                    onClick={() => setTrail([...trail, node])}
                    className="mt-0.5 shrink-0"
                  >
                    <ChevronRight aria-hidden="true" className="size-3.5" />
                  </Button>
                ) : null}
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}
