// Copiado do OpenBot: packages/ui/src/features/dynamic-island/OpenBotDynamicIsland.tsx
// -> apps/web/src/pages/agent-island/AgentIsland.tsx
import type { Bot } from "@althius/contracts";
import { BotAvatar } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { XIcon } from "lucide-react";
import { useRef, useState } from "react";
import { desktopBridge } from "../../lib/desktop";
import {
  OVERLAY_REFRESH_MS,
  usePresentedSize,
  useTransparentOverlayPage,
} from "../../lib/desktop-overlay";
import { useSpaceQueries } from "../../lib/query";
import type { IslandPresentation } from "./island-presentation";
import { islandPresentation } from "./island-presentation";

export function AgentIslandPage({ signedIn }: { signedIn: boolean }) {
  useTransparentOverlayPage();
  return signedIn ? <SignedInIsland /> : <HiddenIsland />;
}

function HiddenIsland() {
  const ref = useRef<HTMLDivElement>(null);
  usePresentedSize(desktopBridge()?.agentIsland, ref, false);
  return null;
}

function SignedInIsland() {
  const rootRef = useRef<HTMLDivElement>(null);
  const queries = useSpaceQueries();
  const botsQuery = useQuery({
    ...queries.bots.list.queryOptions(),
    refetchInterval: OVERLAY_REFRESH_MS,
  });
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const presentation = islandPresentation(botsQuery.data ?? [], dismissed);
  const island = desktopBridge()?.agentIsland;
  usePresentedSize(island, rootRef, presentation.mode !== "idle");
  if (presentation.mode === "idle") return null;
  return (
    <div ref={rootRef} className="fixed top-0 left-0 w-max p-1">
      <IslandPill
        presentation={presentation}
        onOpen={(bot) => void island?.openInApp(`/app/${bot.id}`)}
        onDismiss={(key) => setDismissed((current) => new Set(current).add(key))}
      />
    </div>
  );
}

export function IslandPill({
  presentation,
  onOpen,
  onDismiss,
}: {
  presentation: Exclude<IslandPresentation, { mode: "idle" }>;
  onOpen: (bot: Bot) => void;
  onDismiss: (key: string) => void;
}) {
  const { t } = useLingui();
  const bots = presentation.mode === "working" ? presentation.bots : [presentation.bot];
  const lead = bots[0] as Bot;
  const name = lead.name;
  const count = bots.length;
  const label =
    presentation.mode === "needsYou"
      ? presentation.more > 0
        ? t`${name} needs you (+${presentation.more})`
        : t`${name} needs you`
      : presentation.mode === "failed"
        ? t`${name}'s task failed`
        : presentation.mode === "working"
          ? count > 1
            ? t`${count} bots are working`
            : t`${name} is working`
          : presentation.bot.preview.trim();
  return (
    <div
      data-testid="agent-island"
      data-mode={presentation.mode}
      className="flex max-w-[540px] items-center gap-1 rounded-full bg-foreground p-1 pr-2 text-background shadow-lg"
    >
      <button
        type="button"
        className="flex min-w-0 items-center gap-2 rounded-full py-0.5 pr-1 pl-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => onOpen(lead)}
      >
        <span className="flex shrink-0 -space-x-2">
          {bots.map((bot) => (
            <BotAvatar
              key={bot.id}
              avatarSet={bot.avatarSet}
              color={bot.color}
              identity={bot.id}
              size={28}
              status={bot.status}
            />
          ))}
        </span>
        {presentation.mode === "message" ? (
          <span className="min-w-0 truncate text-[13px]">
            <span className="font-medium">{name}</span>
            <span className="opacity-70"> · {label}</span>
          </span>
        ) : (
          <span
            className={
              presentation.mode === "failed"
                ? "truncate text-[13px] font-medium text-destructive"
                : "truncate text-[13px] font-medium"
            }
          >
            {label}
          </span>
        )}
      </button>
      {presentation.mode === "message" ? (
        <button
          type="button"
          aria-label={t`Dismiss`}
          className="flex size-6 shrink-0 items-center justify-center rounded-full opacity-70 outline-none hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => onDismiss(presentation.key)}
        >
          <XIcon className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}
