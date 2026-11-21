import type { ScreenComputerStatus } from "@althius/contracts";
import { Badge, BotAvatar, BrandPulse, Button, Card } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowLeft, Monitor, Pause, Play } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { LiveScreenState } from "../../lib/use-live-screens";
import { useLiveScreens } from "../../lib/use-live-screens";
import { FALLBACK_BOT_COLOR } from "../shell/chat-shared";

function statusDotClass(status: ScreenComputerStatus, held: boolean): string {
  if (held) return "bg-primary";
  switch (status) {
    case "working":
    case "starting":
      return "bg-primary animate-pulse motion-reduce:animate-none";
    case "problem":
      return "bg-destructive";
    default:
      return "bg-muted-foreground/40";
  }
}

export function ScreenThumbnail({ item }: { item: LiveScreenState }) {
  const { t } = useLingui();

  const statusText = item.heldForTakeover
    ? t`In control`
    : item.computerStatus === "working"
      ? t`Working`
      : item.computerStatus === "starting"
        ? t`Starting`
        : item.computerStatus === "asleep" || item.computerStatus === "off"
          ? t`Stopped`
          : item.computerStatus === "problem"
            ? t`Unavailable`
            : t`Idle`;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span
          className={`inline-block size-2 rounded-full ${statusDotClass(item.computerStatus, item.heldForTakeover)}`}
          aria-hidden="true"
        />
        <span>{statusText}</span>
        {item.stale ? <span>· {t`Stale`}</span> : null}
      </div>
      <div className="flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg border border-border bg-muted/40">
        {item.heldForTakeover ? (
          <span className="text-xs text-muted-foreground">{t`Hidden during control`}</span>
        ) : item.resolvedFrameUrl ? (
          <img
            src={item.resolvedFrameUrl}
            alt={t`${item.botName} screen`}
            className="h-full w-full object-cover object-top"
          />
        ) : item.computerStatus === "asleep" || item.computerStatus === "off" ? (
          <span className="text-xs text-muted-foreground">{t`Stopped`}</span>
        ) : (
          <Monitor size={18} className="text-muted-foreground/60" aria-hidden="true" />
        )}
      </div>
    </div>
  );
}

export function ScreensPage() {
  const { t } = useLingui();
  const navigate = useNavigate();
  const [live, setLive] = useState(true);
  const { frames, loading, error } = useLiveScreens(live);

  return (
    <div className="flex h-full flex-col bg-background text-foreground">
      <header className="flex flex-wrap items-center justify-between gap-3 px-6 pt-6 pb-4 md:pt-8">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t`Back`}
            onClick={() => navigate("/app")}
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </Button>
          <Monitor
            size={22}
            strokeWidth={1.5}
            className="shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <h1 className="text-heading2 font-light tracking-wide uppercase text-brand-gradient">
            <Trans>Screens</Trans>
          </h1>
          <Badge variant="secondary" className="rounded-full tabular-nums">
            {frames.length}
          </Badge>
        </div>
        <Button
          variant="outline"
          size="sm"
          data-testid="screens-toggle-live"
          aria-pressed={live}
          onClick={() => setLive((v) => !v)}
        >
          {live ? (
            <>
              <Pause size={14} className="mr-1.5" aria-hidden="true" />
              <Trans>Pause</Trans>
            </>
          ) : (
            <>
              <Play size={14} className="mr-1.5" aria-hidden="true" />
              <Trans>Resume</Trans>
            </>
          )}
        </Button>
      </header>

      <main className="flex-1 overflow-auto px-6 pt-2 pb-8">
        {loading && frames.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <BrandPulse size="md" />
          </div>
        ) : error ? (
          <div role="alert" className="mx-auto max-w-md ui-card p-4 text-sm text-destructive">
            {error}
          </div>
        ) : frames.length === 0 ? (
          <div className="flex h-full items-center justify-center font-hand text-lg text-muted-foreground">
            <Trans>No computers in this workspace yet.</Trans>
          </div>
        ) : (
          <div className="t-stagger mx-auto grid max-w-6xl grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {frames.map((item) => (
              <Card key={item.botId} className="ui-card gap-0 border-0 p-0 shadow-none ring-0">
                <button
                  type="button"
                  onClick={() => navigate(`/app/${item.botId}`)}
                  aria-label={item.botName}
                  className="flex w-full flex-col gap-2.5 rounded-xl p-3 text-left transition-colors hover:bg-muted/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none"
                >
                  <div className="flex items-center gap-2.5">
                    <BotAvatar
                      avatarSet={item.avatarSet ?? undefined}
                      color={item.botColor || FALLBACK_BOT_COLOR}
                      identity={item.botId}
                      size={28}
                    />
                    <span className="truncate text-sm font-medium">{item.botName}</span>
                  </div>
                  <ScreenThumbnail item={item} />
                </button>
              </Card>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
