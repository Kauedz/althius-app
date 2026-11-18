import type {
  MarketingChannel,
  MarketingConnectionState,
  MarketingPostPlatform,
  MarketingStatusOutput,
} from "@althius/contracts";
import { Badge, Button, cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { AlertCircle, CheckCircle2, Link2, Unplug } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { channelDisplayName } from "./channel-label";

const PLATFORMS: readonly MarketingPostPlatform[] = ["instagram", "linkedin"];

function stateMeta(
  state: MarketingConnectionState | undefined,
  channel: MarketingChannel | undefined,
  t: ReturnType<typeof useLingui>["t"],
): { label: string; connected: boolean; warn: boolean } {
  if (channel?.status === "needs_reconnect" || state === "needs_reconnect") {
    return { label: t`Reconnect`, connected: false, warn: true };
  }
  if (channel?.status === "connected" || state === "ok") {
    return { label: t`Connected`, connected: true, warn: false };
  }
  if (
    state === "composio_off" ||
    state === "needs_platform_app" ||
    state === "api_url_not_public"
  ) {
    return { label: t`Setup pending`, connected: false, warn: true };
  }
  if (state === "feature_off") {
    return { label: t`Disabled`, connected: false, warn: false };
  }
  return { label: t`Disconnected`, connected: false, warn: false };
}

export function ChannelsStrip({
  channels,
  status,
  onConnect,
  onDisconnect,
}: {
  channels: readonly MarketingChannel[];
  status: MarketingStatusOutput | undefined;
  onConnect(input: {
    platform: MarketingPostPlatform;
    accountLabel: string;
    signal: AbortSignal;
  }): Promise<"connected" | "pending" | "aborted">;
  onDisconnect(id: string): Promise<unknown>;
}) {
  const { t } = useLingui();
  const [busyPlatform, setBusyPlatform] = useState<MarketingPostPlatform | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function handleConnect(platform: MarketingPostPlatform) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusyPlatform(platform);
    setNotice(null);
    const label = platform === "instagram" ? "Instagram" : "LinkedIn";
    try {
      const outcome = await onConnect({
        platform,
        accountLabel: label,
        signal: controller.signal,
      });
      if (outcome === "pending") {
        setNotice(t`Authorization window opened; finish sign-in and reload.`);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : t`Could not connect ${label}.`);
    } finally {
      setBusyPlatform(null);
    }
  }

  return (
    <section
      aria-label={t`Publishing channels`}
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        {PLATFORMS.map((platform) => {
          const channel = channels.find((item) => item.platform === platform);
          const connState =
            platform === "instagram" ? status?.connections.instagram : status?.connections.linkedin;
          const meta = stateMeta(connState, channel, t);
          const name = platform === "instagram" ? "Instagram" : "LinkedIn";
          const isBusy = busyPlatform === platform;

          return (
            <div
              key={platform}
              className="flex items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5"
            >
              <span className="text-xs font-medium text-foreground">
                {channel
                  ? channelDisplayName(channel, (platformLabel) => t`${platformLabel} (no name)`)
                  : name}
              </span>
              <Badge
                variant="outline"
                className={cn(
                  "gap-1 text-[11px] font-normal",
                  meta.connected
                    ? "border-success/40 bg-success/10 text-success"
                    : meta.warn
                      ? "border-warning/40 bg-warning/10 text-warning"
                      : "border-border bg-muted text-muted-foreground",
                )}
              >
                {meta.connected ? (
                  <CheckCircle2 aria-hidden="true" className="size-3" />
                ) : meta.warn ? (
                  <AlertCircle aria-hidden="true" className="size-3" />
                ) : null}
                <span>{meta.label}</span>
              </Badge>
              {meta.connected && channel ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 px-1.5 text-xs text-muted-foreground"
                  onClick={() => void onDisconnect(channel.id)}
                  aria-label={t`Disconnect ${name}`}
                >
                  <Unplug aria-hidden="true" className="size-3" />
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  className="h-6 px-2 text-xs"
                  onClick={() => void handleConnect(platform)}
                >
                  <Link2 aria-hidden="true" className="size-3" />
                  <span>{meta.warn ? t`Reconnect` : t`Connect`}</span>
                </Button>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {status && !status.flags.marketingPostPublishingEnabled ? (
          <Badge variant="outline" className="border-warning/40 bg-warning/10 text-warning">
            {t`Auto-publishing disabled`}
          </Badge>
        ) : null}
        {status && !status.apiUrlPublic ? (
          <Badge
            variant="outline"
            className="border-destructive/40 bg-destructive/10 text-destructive"
          >
            {t`Public HTTPS URL required for media`}
          </Badge>
        ) : null}
        {notice ? <span className="text-muted-foreground">{notice}</span> : null}
      </div>
    </section>
  );
}
