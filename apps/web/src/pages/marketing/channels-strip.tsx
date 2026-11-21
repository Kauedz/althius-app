import type {
  MarketingChannel,
  MarketingConnectionState,
  MarketingPostPlatform,
  MarketingStatusOutput,
} from "@althius/contracts";
import { Badge, Button, cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Link2, Unplug } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ConnectorMark } from "../../components/scribble/connector-mark";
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
      className="flex flex-wrap items-center justify-between gap-2"
    >
      <div className="flex flex-wrap items-center gap-2">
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
              className="inline-flex h-7 items-center gap-2 rounded-full border border-border/60 bg-card ps-2.5 pe-1.5 text-[12px]"
            >
              <ConnectorMark name={name} slug={platform} size={14} />
              <span className="font-medium text-foreground">
                {channel
                  ? channelDisplayName(channel, (platformLabel) => t`${platformLabel} (no name)`)
                  : name}
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-1 text-[11px]",
                  meta.connected
                    ? "text-success"
                    : meta.warn
                      ? "text-warning"
                      : "text-muted-foreground",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-1.5 rounded-full",
                    meta.connected
                      ? "bg-success"
                      : meta.warn
                        ? "bg-warning"
                        : "bg-muted-foreground",
                  )}
                />
                <span>{meta.label}</span>
              </span>
              {meta.connected && channel ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="size-5 rounded-full text-muted-foreground hover:text-foreground"
                  onClick={() => void onDisconnect(channel.id)}
                  aria-label={t`Disconnect ${name}`}
                >
                  <Unplug aria-hidden="true" className="size-3" />
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={isBusy}
                  className="h-5 rounded-full px-2 text-[11px] font-normal text-muted-foreground hover:text-foreground"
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

      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        {status && !status.flags.marketingPostPublishingEnabled ? (
          <Badge
            variant="outline"
            className="h-[22px] rounded-full border-warning/30 bg-warning/12 px-2 text-[12px] font-normal text-warning"
          >
            {t`Auto-publishing disabled`}
          </Badge>
        ) : null}
        {status && !status.apiUrlPublic ? (
          <Badge
            variant="outline"
            className="h-[22px] rounded-full border-destructive/30 bg-destructive/12 px-2 text-[12px] font-normal text-destructive"
          >
            {t`Public HTTPS URL required for media`}
          </Badge>
        ) : null}
        {notice ? <span className="text-muted-foreground">{notice}</span> : null}
      </div>
    </section>
  );
}
