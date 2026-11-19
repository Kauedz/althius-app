import type { Bot, ComputerStatus } from "@althius/contracts";
import { Button } from "@althius/ui-web";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { Maximize2, Monitor } from "lucide-react";
import type { ReactNode } from "react";
import { ComputersUnavailableHint } from "../../components/ComputersUnavailableHint";
import { screenIframeSandbox } from "../../lib/computer-screen";
import { computerLabel, computerPlaceholder, DesktopKindEmptyState } from "./computer-view";

type ComputerPanelProps = {
  bot: Bot;
  computer: ComputerStatus | null;
  computerOpen: boolean;
  embeddedScreenUrl: string | null;
  /** Changes to load the screen again in a new frame. */
  screenFrameKey?: number;
  screenFrameRef: (frame: HTMLIFrameElement | null) => void;
  computerScreenError: ReactNode;
  computerBooting: ReactNode;
  booting: boolean;
  showingRecoveryHint: boolean;
  showComputerRecoveryHint: boolean;
  sandboxProvider?: string | null;
  onRecovered: (sandboxProvider: string) => void;
  onRecoveryDismissed: () => void;
  onOpenComputerSettings?: () => void;
  onOpen: () => void;
};

export function ComputerPanel({
  bot,
  computer,
  computerOpen,
  embeddedScreenUrl,
  screenFrameKey,
  screenFrameRef,
  computerScreenError,
  computerBooting,
  booting,
  showingRecoveryHint,
  showComputerRecoveryHint,
  sandboxProvider,
  onRecovered,
  onRecoveryDismissed,
  onOpenComputerSettings,
  onOpen,
}: ComputerPanelProps) {
  const canOpen = !computerScreenError && !showingRecoveryHint;
  const screenLabel = computerLabel(computer?.mode, bot.name);
  return (
    <div
      data-testid="computer-preview"
      className="overflow-hidden rounded-2xl border border-border/60 bg-card"
    >
      <div className="flex h-11 items-center justify-between gap-2 border-b border-border/60 px-3">
        <div className="flex min-w-0 items-center gap-2">
          <Monitor
            size={15}
            strokeWidth={1.7}
            className="shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <span className="inline-flex h-7 max-w-full items-center rounded-full border border-border/60 bg-background/60 px-2.5 text-[12px] text-muted-foreground">
            <span className="truncate">{screenLabel}</span>
          </span>
        </div>
        {canOpen ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            data-testid="computer-preview-open"
            aria-label={t`Open`}
            onClick={onOpen}
            className="size-8 shrink-0 rounded-full text-muted-foreground hover:text-foreground"
          >
            <Maximize2 size={15} strokeWidth={1.7} aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      <div
        className={`relative bg-background/40 ${
          showingRecoveryHint ? "p-4" : "aspect-[16/10] overflow-hidden"
        }`}
      >
        {computerOpen ? (
          <div className="grid h-full place-items-center px-6 text-center text-[13px] text-muted-foreground">
            <Trans>Open in full window</Trans>
          </div>
        ) : computer?.kind === "desktop" ? (
          <DesktopKindEmptyState className="grid h-full place-items-center px-6 text-center text-[13px] text-muted-foreground" />
        ) : computer?.state === "running" && embeddedScreenUrl && !computerScreenError ? (
          <iframe
            key={screenFrameKey}
            title={t`Bot screen preview`}
            ref={screenFrameRef}
            src={embeddedScreenUrl}
            sandbox={screenIframeSandbox(embeddedScreenUrl)}
            className="h-full w-full border-0 bg-black"
            allow="clipboard-read; clipboard-write"
            style={{ pointerEvents: "none" }}
          />
        ) : (
          <div className="grid h-full place-items-center px-6 text-center text-[13px] text-muted-foreground">
            {computerScreenError ??
              (showComputerRecoveryHint ? (
                <ComputersUnavailableHint
                  sandboxProvider={sandboxProvider}
                  onRecovered={onRecovered}
                  onRecoveryDismissed={onRecoveryDismissed}
                  onOpenComputerSettings={onOpenComputerSettings}
                />
              ) : (
                (computerBooting ?? computerPlaceholder(computer?.state, booting, screenLabel))
              ))}
          </div>
        )}
      </div>
    </div>
  );
}
