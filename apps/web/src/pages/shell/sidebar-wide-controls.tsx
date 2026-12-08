// OpenBot: packages/ui/src/features/sidebar/SidebarSearch.tsx (campo de busca + filtro + botão "novo") e
// SidebarTabs.tsx (abas "Todos" / "Não lidas" + pastas). Traduzido de SolidJS para React linha a linha; o menu
// de filtro e a edição de abas do OpenBot ficam para a próxima fatia.
import {
  Button,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Plus, Search, SlidersHorizontal } from "lucide-react";

export type SidebarWideTab = "all" | "unread";

/** OpenBot SidebarSearch: a search field that filters the list in place, a filter button and the "+" new menu. */
export function SidebarWideSearch({
  query,
  onQuery,
  filterActive,
  onToggleFilter,
  createMenu,
  createOpen,
  onCreateOpenChange,
}: {
  query: string;
  onQuery: (query: string) => void;
  filterActive: boolean;
  onToggleFilter: () => void;
  createMenu: React.ReactNode;
  createOpen: boolean;
  onCreateOpenChange: (open: boolean) => void;
}) {
  const { t } = useLingui();
  return (
    <div className="flex shrink-0 items-center gap-1.5 px-3 pb-2" data-testid="sidebar-wide-search">
      <InputGroup className="min-w-0 flex-1 rounded-lg border border-border/60 bg-background text-muted-foreground focus-within:border-ring">
        <InputGroupAddon>
          <Search size={15} strokeWidth={1.7} aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupInput
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
            onQuery("");
          }}
          placeholder={t`Search`}
          aria-label={t`Search`}
          autoComplete="off"
          name="sidebar-wide-search"
        />
      </InputGroup>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t`Filters`}
        aria-pressed={filterActive}
        data-testid="sidebar-wide-filter"
        onClick={onToggleFilter}
        className={`app-no-drag relative size-8 shrink-0 rounded-lg ${
          filterActive
            ? "bg-foreground/[0.08] text-foreground"
            : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"
        }`}
      >
        <SlidersHorizontal size={15} strokeWidth={1.7} aria-hidden="true" />
        {filterActive ? (
          <span
            aria-hidden="true"
            className="absolute end-1 top-1 size-1.5 rounded-full bg-primary"
          />
        ) : null}
      </Button>
      <Popover open={createOpen} onOpenChange={onCreateOpenChange}>
        <PopoverTrigger
          aria-label={t`Create`}
          data-testid="sidebar-wide-new"
          className="app-no-drag flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
        >
          <Plus size={16} strokeWidth={1.7} aria-hidden="true" />
        </PopoverTrigger>
        {createOpen ? (
          <PopoverContent
            side="bottom"
            align="end"
            sideOffset={6}
            className="app-no-drag w-auto gap-0 overflow-hidden p-0 data-closed:animate-none"
          >
            {createMenu}
          </PopoverContent>
        ) : null}
      </Popover>
    </div>
  );
}

/** OpenBot SidebarTabStrip: "Todos" and "Não lidas" (with its count). */
export function SidebarWideTabs({
  tab,
  onTab,
  unreadCount,
}: {
  tab: SidebarWideTab;
  onTab: (tab: SidebarWideTab) => void;
  unreadCount: number;
}) {
  const { t } = useLingui();
  const tabs: { id: SidebarWideTab; label: string; count?: number }[] = [
    { id: "all", label: t`All` },
    { id: "unread", label: t`Unread`, count: unreadCount },
  ];
  return (
    <div
      role="tablist"
      aria-label={t`Sidebar lists`}
      className="flex shrink-0 items-center gap-1 px-3 pb-2"
      data-testid="sidebar-wide-tabs"
    >
      {tabs.map((item) => {
        const selected = item.id === tab;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={selected}
            data-testid={`sidebar-wide-tab-${item.id}`}
            onClick={() => onTab(item.id)}
            className={`flex h-7 items-center gap-1.5 rounded-none px-3 font-heading text-[13px] uppercase tracking-[0.18em] transition-colors ${
              selected
                ? "bg-foreground/[0.09] font-medium text-foreground"
                : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground"
            }`}
          >
            <span>{item.label}</span>
            {item.count ? (
              <span className="rounded-full bg-foreground/[0.08] px-1.5 text-[11px] tabular-nums">
                {item.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
