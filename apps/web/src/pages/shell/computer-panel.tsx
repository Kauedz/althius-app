import type { Bot, ComputerStatus } from "@althius/contracts";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@althius/ui-web";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import {
  AppWindow,
  ArrowLeft,
  ArrowRight,
  EllipsisVertical,
  Globe,
  Hand,
  Maximize,
  RotateCw,
  UserRound,
} from "lucide-react";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import { ComputersUnavailableHint } from "../../components/ComputersUnavailableHint";
import { screenIframeSandbox } from "../../lib/computer-screen";
import { computerTakeoverBlocked } from "../../lib/thread-events";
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
  /** Opens the computer and asks for control: the same handler as the overlay's Take control. */
  onTakeControl?: () => void;
  /** The active run's status: a live bot run blocks Take control, as in the overlay. */
  runStatus?: string | null;
};

/** One quiet icon button of the browser card chrome (OpenMausBot BrowserPanel `button`). */
const chromeButton =
  "size-8 shrink-0 rounded-full text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground disabled:opacity-40";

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
  onTakeControl,
  runStatus,
}: ComputerPanelProps) {
  const canOpen = !computerScreenError && !showingRecoveryHint;
  // Same gate as the overlay's Take control: a running computer no bot run is holding.
  const canTakeControl =
    canOpen && computer?.state === "running" && !computerTakeoverBlocked(computer, runStatus);
  const screenLabel = computerLabel(computer?.mode, bot.name);
  const running = computer?.state === "running" && Boolean(embeddedScreenUrl);
  const screenRef = useRef<HTMLDivElement>(null);
  // A local reload bumps the frame key on top of the caller's own key.
  const [reloads, setReloads] = useState(0);
  return (
    <div
      data-testid="computer-preview"
      className="overflow-hidden rounded-[18px] border border-border/70 bg-card"
    >
      {/* Ported from OpenMausBot BrowserPanel: tab strip + take-control pill + window buttons. */}
      <div className="flex h-12 items-center gap-2 px-2.5">
        <span
          data-testid="computer-preview-tab"
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground/[0.06] text-muted-foreground"
        >
          <Globe size={15} aria-hidden="true" />
        </span>
        <div className="flex min-w-0 flex-1 justify-center">
          {canTakeControl && onTakeControl ? (
            <button
              type="button"
              data-testid="computer-preview-take-control"
              onClick={onTakeControl}
              className="ui-pill inline-flex h-8 min-w-0 max-w-full items-center gap-1.5 rounded-full border border-border/70 px-3 text-[13px] text-muted-foreground transition-colors duration-[120ms] hover:bg-foreground/[0.06] hover:text-foreground"
            >
              <Hand size={14} aria-hidden="true" className="shrink-0" />
              <span className="truncate">
                <Trans>Following</Trans>
                <span aria-hidden="true"> · </span>
                <span className="text-foreground">
                  <Trans>Take control</Trans>
                </span>
              </span>
            </button>
          ) : (
            <span className="inline-flex h-8 min-w-0 items-center rounded-full border border-border/70 px-3 text-[12px] text-muted-foreground">
              <span className="truncate">{screenLabel}</span>
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center">
          {canOpen ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="computer-preview-open"
              onClick={onOpen}
              className="h-8 gap-1.5 rounded-full px-2.5 text-[13px] font-normal text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"
            >
              <AppWindow size={15} aria-hidden="true" />
              <span>
                <Trans>Open</Trans>
              </span>
            </Button>
          ) : null}
          {running ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              data-testid="computer-preview-fullscreen"
              aria-label={t`Full screen`}
              onClick={() => void screenRef.current?.requestFullscreen?.().catch(() => undefined)}
              className={chromeButton}
            >
              <Maximize size={15} aria-hidden="true" />
            </Button>
          ) : null}
          {onOpenComputerSettings ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              data-testid="computer-preview-profile"
              aria-label={t`Computer settings`}
              onClick={onOpenComputerSettings}
              className={chromeButton}
            >
              <UserRound size={15} aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      </div>
      <div className="flex h-10 items-center gap-0.5 px-2.5 pb-1">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t`Back`}
          disabled
          className={chromeButton}
        >
          <ArrowLeft size={15} aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t`Forward`}
          disabled
          className={chromeButton}
        >
          <ArrowRight size={15} aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          data-testid="computer-preview-reload"
          aria-label={t`Reload`}
          disabled={!running}
          onClick={() => setReloads((count) => count + 1)}
          className={chromeButton}
        >
          <RotateCw size={15} aria-hidden="true" />
        </Button>
        <span
          data-testid="computer-preview-address"
          className="min-w-0 flex-1 truncate px-2 text-center text-[13px] text-muted-foreground"
        >
          {screenLabel}
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                data-testid="computer-preview-more"
                aria-label={t`More`}
                className={chromeButton}
              />
            }
          >
            <EllipsisVertical size={15} aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44">
            {canOpen ? (
              <DropdownMenuItem onClick={onOpen}>
                <Trans>Open in full window</Trans>
              </DropdownMenuItem>
            ) : null}
            {running ? (
              <DropdownMenuItem onClick={() => setReloads((count) => count + 1)}>
                <Trans>Reload</Trans>
              </DropdownMenuItem>
            ) : null}
            {onOpenComputerSettings ? (
              <DropdownMenuItem onClick={onOpenComputerSettings}>
                <Trans>Computer settings</Trans>
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div
        ref={screenRef}
        className={`relative mx-1.5 mb-1.5 overflow-hidden rounded-[12px] bg-background/40 ${
          showingRecoveryHint ? "p-4" : "aspect-[16/10]"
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
            key={`${screenFrameKey ?? 0}:${reloads}`}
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
