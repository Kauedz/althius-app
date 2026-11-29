import type { Account, Bot, Contact, SearchHit } from "@althius/contracts";
import { searchHitListKey } from "@althius/core";
import {
  Badge,
  BotAvatar,
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
  Kbd,
} from "@althius/ui-web";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { Check } from "lucide-react";
import type { ComponentType } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { searchMyAccounts } from "../../lib/accounts/my-accounts-search";

export type CommandPaletteAction = {
  id: string;
  label: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number; "aria-hidden"?: boolean }>;
  checked?: boolean;
  onSelect: () => void;
};

function isApplePlatform() {
  if (typeof navigator === "undefined") return false;
  // platform is deprecated but still the most reliable Apple check in browsers.
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

function botSearchText(bot: Bot) {
  return `${bot.name} ${bot.description} ${bot.preview}`.toLowerCase();
}

function botSubtitle(bot: Bot) {
  return bot.description.trim() || bot.preview.trim();
}

export function CommandPalette({
  open,
  onOpenChange,
  bots,
  onSelectBot,
  actions,
  searchSpace,
  onSelectHit,
  myAccounts,
  onSelectAccount,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bots: Bot[];
  onSelectBot: (botId: string) => void;
  actions: CommandPaletteAction[];
  /** Searches chats, runs and routines in the space (the same search the old nav panel had). */
  searchSpace?: (query: string) => Promise<SearchHit[]>;
  onSelectHit?: (hit: SearchHit) => void;
  /** The person's own accounts and the contacts of those accounts; found by name, never anyone else's. */
  myAccounts?: { accounts: Account[]; contacts: Contact[] };
  onSelectAccount?: (accountId: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [hitsLoading, setHitsLoading] = useState(false);
  const spaceQuery = search.trim();
  // The caller passes a fresh function each render; keep the latest without re-running the search.
  const searchSpaceRef = useRef(searchSpace);
  searchSpaceRef.current = searchSpace;
  const canSearchSpace = Boolean(searchSpace);

  useEffect(() => {
    if (!open || !canSearchSpace || spaceQuery.length < 2) {
      setHits([]);
      setHitsLoading(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setHitsLoading(true);
      const run = searchSpaceRef.current;
      if (!run) return;
      run(spaceQuery)
        .then((result) => {
          if (!cancelled) setHits(result.slice(0, 12));
        })
        .catch(() => {
          if (!cancelled) setHits([]);
        })
        .finally(() => {
          if (!cancelled) setHitsLoading(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, canSearchSpace, spaceQuery]);
  const [modKey, setModKey] = useState("⌘");

  useEffect(() => {
    setModKey(isApplePlatform() ? "⌘" : "Ctrl");
  }, []);

  useEffect(() => {
    if (!open) setSearch("");
  }, [open]);

  const filteredBots = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return bots;
    return bots.filter((bot) => botSearchText(bot).includes(needle));
  }, [bots, search]);

  const accountMatches = useMemo(
    () =>
      myAccounts && search.trim().length >= 2
        ? searchMyAccounts(myAccounts, search)
        : { accounts: [], contacts: [] },
    [myAccounts, search],
  );

  const filteredActions = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return actions;
    return actions.filter((action) => action.label.toLowerCase().includes(needle));
  }, [actions, search]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.repeat) {
        return;
      }
      if (!/^[1-9]$/.test(event.key)) return;
      const bot = filteredBots[Number(event.key) - 1];
      if (!bot) return;
      event.preventDefault();
      onSelectBot(bot.id);
      onOpenChange(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [filteredBots, onOpenChange, onSelectBot, open]);

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t`Command menu`}
      description={t`Search chats, runs, bots, modules and settings`}
      className="sm:max-w-xl"
    >
      <Command
        shouldFilter={false}
        className="rounded-xl! bg-popover"
        data-testid="command-palette"
      >
        <CommandInput
          value={search}
          onValueChange={setSearch}
          placeholder={t`Search`}
          data-testid="command-palette-search"
        />
        <CommandList className="max-h-80" data-testid="command-palette-list">
          {hitsLoading ? null : (
            <CommandEmpty>
              <Trans>No results</Trans>
            </CommandEmpty>
          )}
          <CommandGroup>
            {filteredBots.map((bot, index) => {
              const subtitle = botSubtitle(bot);
              const shortcut = index < 9 ? `${modKey}${index + 1}` : null;
              return (
                <CommandItem
                  key={bot.id}
                  value={bot.id}
                  data-testid={`command-palette-bot-${bot.id}`}
                  onSelect={() => {
                    onSelectBot(bot.id);
                    onOpenChange(false);
                  }}
                  className="items-center gap-3 rounded-xl! px-2.5 py-2.5"
                >
                  <BotAvatar
                    avatarSet={bot.avatarSet}
                    color={bot.color}
                    identity={bot.id}
                    size={32}
                    status={bot.status}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-foreground" dir="auto">
                      {bot.name}
                    </div>
                    {subtitle ? (
                      <div className="mt-0.5 truncate text-[13px] text-muted-foreground" dir="auto">
                        {subtitle}
                      </div>
                    ) : null}
                  </div>
                  {shortcut ? (
                    <CommandShortcut className="tracking-normal">
                      <Kbd>{shortcut}</Kbd>
                    </CommandShortcut>
                  ) : null}
                </CommandItem>
              );
            })}
          </CommandGroup>
          {accountMatches.accounts.length > 0 ? (
            <CommandGroup heading={t`Accounts`} data-testid="command-palette-accounts">
              {accountMatches.accounts.map((account) => (
                <CommandItem
                  key={account.id}
                  value={`account-${account.id}`}
                  onSelect={() => {
                    onOpenChange(false);
                    onSelectAccount?.(account.id);
                  }}
                  className="flex-col items-start gap-0.5 rounded-xl! px-2.5 py-2"
                >
                  <span className="w-full truncate font-medium text-foreground" dir="auto">
                    {account.name}
                  </span>
                  {account.domain ? (
                    <span className="w-full truncate text-[12.5px] text-muted-foreground">
                      {account.domain}
                    </span>
                  ) : null}
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {accountMatches.contacts.length > 0 ? (
            <CommandGroup heading={t`Contacts`} data-testid="command-palette-contacts">
              {accountMatches.contacts.map((contact) => (
                <CommandItem
                  key={contact.id}
                  value={`contact-${contact.id}`}
                  onSelect={() => {
                    onOpenChange(false);
                    onSelectAccount?.(contact.accountId);
                  }}
                  className="flex-col items-start gap-0.5 rounded-xl! px-2.5 py-2"
                >
                  <span className="w-full truncate font-medium text-foreground" dir="auto">
                    {contact.name}
                  </span>
                  <span className="w-full truncate text-[12.5px] text-muted-foreground">
                    {[contact.role, contact.accountName].filter(Boolean).join(" · ")}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {hits.length > 0 || hitsLoading ? (
            <CommandGroup heading={t`Chats and runs`} data-testid="command-palette-hits">
              {hitsLoading && hits.length === 0 ? (
                <div className="px-2.5 py-2 text-[13px] text-muted-foreground">
                  <Trans>Searching…</Trans>
                </div>
              ) : null}
              {hits.map((hit) => (
                <CommandItem
                  key={searchHitListKey(hit)}
                  value={`hit-${searchHitListKey(hit)}`}
                  onSelect={() => {
                    onOpenChange(false);
                    onSelectHit?.(hit);
                  }}
                  className="flex-col items-start gap-0.5 rounded-xl! px-2.5 py-2"
                >
                  <span className="w-full truncate font-medium text-foreground" dir="auto">
                    {hit.title}
                  </span>
                  <span className="flex w-full min-w-0 gap-2 text-[12.5px] text-muted-foreground">
                    <span className="max-w-[40%] shrink-0 truncate text-foreground/75" dir="auto">
                      {hit.groupName ?? hit.botName}
                    </span>
                    <span className="truncate" dir="auto">
                      {hit.snippet}
                    </span>
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {filteredActions.length > 0 ? (
            <CommandGroup>
              {filteredActions.map((action) => (
                <CommandItem
                  key={action.id}
                  value={action.id}
                  aria-checked={action.checked}
                  data-testid={`command-palette-action-${action.id}`}
                  onSelect={() => {
                    onOpenChange(false);
                    action.onSelect();
                  }}
                  className="items-center gap-3 rounded-xl! px-2.5 py-2.5"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                    <action.icon size={16} strokeWidth={1.8} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                    {action.label}
                  </span>
                  {action.checked ? (
                    <Check
                      size={16}
                      strokeWidth={1.8}
                      className="text-muted-foreground"
                      aria-hidden
                    />
                  ) : null}
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}

export { isCommandPaletteHotkey } from "./command-palette-hotkey";
