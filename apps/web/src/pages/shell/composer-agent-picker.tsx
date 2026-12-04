// Seletor de agente no composer (W1a-8). OpenBot: packages/ui/src/features/agents/AgentPicker.tsx e
// AgentSearchSelect.tsx (gatilho com avatar + nome + seta; lista com busca "Buscar agentes"). Traduzido de SolidJS
// para React; aqui escolher um agente abre a conversa dele (navigate /app/<botId>), como clicar nele na barra lateral.
import type { Bot } from "@althius/contracts";
import {
  BotAvatar,
  Button,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Check, ChevronDown, Search } from "lucide-react";
import { useMemo, useState } from "react";

const chip =
  "h-8 max-w-44 shrink-0 gap-1.5 rounded-full border border-border bg-transparent px-2 text-[13px] font-normal text-muted-foreground hover:bg-accent hover:text-foreground";

export function ComposerAgentPicker({
  bots,
  activeBotId,
  disabled,
  onOpenBot,
}: {
  bots: Bot[];
  activeBotId: string;
  disabled?: boolean;
  onOpenBot: (botId: string) => void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const active = bots.find((bot) => bot.id === activeBotId);
  const needle = query.trim().toLowerCase();
  const matched = useMemo(
    () => (needle ? bots.filter((bot) => bot.name.toLowerCase().includes(needle)) : bots),
    [bots, needle],
  );
  if (!active) return null;
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={chip}
            disabled={disabled}
            aria-label={t`Agent: ${active.name}`}
            data-testid="composer-agent-picker"
          />
        }
      >
        <BotAvatar
          avatarSet={active.avatarSet}
          color={active.color}
          identity={active.id}
          size={18}
          status={active.status}
        />
        <span className="min-w-0 truncate text-foreground">{active.name}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </PopoverTrigger>
      {open ? (
        <PopoverContent
          side="top"
          align="start"
          sideOffset={6}
          className="w-[min(300px,calc(100vw-2rem))] gap-0 overflow-hidden p-0"
        >
          <Command shouldFilter={false} className="h-auto rounded-none border-0 bg-transparent p-0">
            <label className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
              <Search
                size={14}
                strokeWidth={1.7}
                className="shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t`Search agents`}
                aria-label={t`Search agents`}
                className="min-w-0 flex-1 bg-transparent text-[14px] text-foreground outline-none placeholder:text-muted-foreground"
              />
            </label>
            <CommandList className="max-h-64 overflow-y-auto p-1">
              <CommandEmpty>
                <Trans>No agents match</Trans>
              </CommandEmpty>
              <CommandGroup>
                {matched.map((bot) => (
                  <CommandItem
                    key={bot.id}
                    value={bot.id}
                    data-testid={`composer-agent-${bot.id}`}
                    onSelect={() => {
                      setOpen(false);
                      if (bot.id !== activeBotId) onOpenBot(bot.id);
                    }}
                    className="gap-2"
                  >
                    <BotAvatar
                      avatarSet={bot.avatarSet}
                      color={bot.color}
                      identity={bot.id}
                      size={22}
                      status={bot.status}
                    />
                    <span className="min-w-0 flex-1 truncate">{bot.name}</span>
                    {bot.id === activeBotId ? <Check size={14} aria-hidden="true" /> : null}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      ) : null}
    </Popover>
  );
}
