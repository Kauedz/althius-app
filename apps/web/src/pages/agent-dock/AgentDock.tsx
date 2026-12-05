// Copiado do OpenBot: packages/ui/src/features/agent-dock/AgentDock.tsx -> apps/web/src/pages/agent-dock/AgentDock.tsx
import type { Bot } from "@althius/contracts";
import { BotAvatar, Button } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, XIcon } from "lucide-react";
import { useRef, useState } from "react";
import { desktopBridge } from "../../lib/desktop";
import {
  OVERLAY_REFRESH_MS,
  usePresentedSize,
  useTransparentOverlayPage,
} from "../../lib/desktop-overlay";
import { useSpaceQueries } from "../../lib/query";
import { createSpaceRpc, selectedSpaceId } from "../../lib/rpc";
import { CompactThread } from "../shell/compact-thread";

/** The dock stays a short column; the rest of the bots are one click away in the app. */
const DOCK_BOT_LIMIT = 6;
/** Pinned bots first, then the order the server gives; archived bots never show. */
export function dockBots(bots: readonly Bot[]): Bot[] {
  const live = bots.filter((bot) => bot.archivedAt === null);
  return [...live.filter((bot) => bot.pinned), ...live.filter((bot) => !bot.pinned)].slice(
    0,
    DOCK_BOT_LIMIT,
  );
}

export function AgentDockPage({ signedIn }: { signedIn: boolean }) {
  useTransparentOverlayPage();
  return signedIn ? <SignedInDock /> : <HiddenDock />;
}

function HiddenDock() {
  const ref = useRef<HTMLDivElement>(null);
  usePresentedSize(desktopBridge()?.agentDock, ref, false);
  return null;
}

function SignedInDock() {
  const { t } = useLingui();
  const rootRef = useRef<HTMLDivElement>(null);
  const queries = useSpaceQueries();
  const [rpc] = useState(() => createSpaceRpc(selectedSpaceId()));
  const botsQuery = useQuery({
    ...queries.bots.list.queryOptions(),
    refetchInterval: OVERLAY_REFRESH_MS,
  });
  const bots = dockBots(botsQuery.data ?? []);
  const [openBotId, setOpenBotId] = useState<string | null>(null);
  const openBot = bots.find((bot) => bot.id === openBotId);
  const dock = desktopBridge()?.agentDock;
  usePresentedSize(dock, rootRef, bots.length > 0);

  return (
    <div
      ref={rootRef}
      data-testid="agent-dock"
      className="fixed right-0 bottom-0 flex w-max items-end gap-2 p-1"
    >
      {openBot ? (
        <section
          aria-label={openBot.name}
          className="flex h-[520px] w-[380px] flex-col overflow-hidden rounded-xl border border-border bg-background text-foreground shadow-xl"
        >
          <header className="flex h-10 shrink-0 items-center gap-2 border-b border-edge pr-1 pl-3">
            <BotAvatar
              avatarSet={openBot.avatarSet}
              color={openBot.color}
              identity={openBot.id}
              size={22}
              status={openBot.status}
            />
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{openBot.name}</span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t`Open in app`}
              onClick={() => void dock?.openInApp(`/app/${openBot.id}`)}
            >
              <ExternalLink />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t`Close chat`}
              onClick={() => setOpenBotId(null)}
            >
              <XIcon />
            </Button>
          </header>
          <CompactThread rpc={rpc} bot={openBot} open draftKey={`dock:${openBot.id}`} />
        </section>
      ) : null}
      <nav
        aria-label={t`Agent dock`}
        className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-background p-2 shadow-lg"
      >
        {bots.map((bot) => (
          <button
            key={bot.id}
            type="button"
            title={bot.name}
            aria-label={bot.name}
            aria-pressed={bot.id === openBotId}
            data-testid="agent-dock-bot"
            className="relative rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-primary"
            onClick={() => setOpenBotId((current) => (current === bot.id ? null : bot.id))}
          >
            <BotAvatar
              avatarSet={bot.avatarSet}
              color={bot.color}
              identity={bot.id}
              size={40}
              status={bot.status}
            />
            {bot.unread && bot.id !== openBotId ? (
              <span className="absolute top-0 right-0 size-2.5 rounded-full border-2 border-background bg-primary" />
            ) : null}
          </button>
        ))}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t`Hide dock`}
          onClick={() => void dock?.setOpen(false)}
        >
          <XIcon />
        </Button>
      </nav>
    </div>
  );
}
