import type { SenderAccount, SequenceChannel } from "@althius/contracts";
import { SEQUENCE_CHANNELS } from "@althius/contracts";
import { Button, cn } from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import { useState } from "react";
import type { BridgeApi } from "./bridge-connect-dialog";
import { BridgeConnectDialog } from "./bridge-connect-dialog";
import { ChannelMark } from "./channel-mark";
import { useChannelLabels } from "./sequence-labels";

function ChannelRow({
  channel,
  account,
  bridge,
  onConnect,
  onDisconnect,
}: {
  channel: SequenceChannel;
  account: SenderAccount | undefined;
  /** Set when the channel connects through a bridge (WhatsApp / LinkedIn). */
  bridge: { api: BridgeApi; onConnected: () => void } | undefined;
  onConnect: (channel: SequenceChannel) => Promise<void>;
  onDisconnect: (channel: SequenceChannel) => Promise<void>;
}) {
  const labels = useChannelLabels();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [bridging, setBridging] = useState(false);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await action();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const status = account?.status;
  const canConnect = channel === "email" || Boolean(bridge);
  return (
    <li className="flex items-center justify-between gap-3 px-4 py-3 text-sm transition-colors hover:bg-muted/30">
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-background">
          <ChannelMark channel={channel} size={16} />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate font-medium text-foreground">{labels[channel]}</span>
          {status ? (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 rounded-full",
                  status === "connected" && "bg-success",
                  status === "attention" && "bg-warning",
                  status === "pending" && "bg-muted-foreground",
                )}
              />
              {status === "connected" ? <Trans>Connected</Trans> : null}
              {status === "attention" ? <Trans>Needs attention</Trans> : null}
              {status === "pending" ? <Trans>Connecting</Trans> : null}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">—</span>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {status === "connected" ? null : (
          <Button
            variant="outline"
            size="sm"
            disabled={busy || !canConnect}
            onClick={() => (bridge ? setBridging(true) : void run(() => onConnect(channel)))}
          >
            {status === "attention" ? <Trans>Reconnect</Trans> : <Trans>Connect</Trans>}
          </Button>
        )}
        {status === "connected" || status === "attention" ? (
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-foreground"
            disabled={busy}
            onClick={() => void run(() => onDisconnect(channel))}
          >
            <Trans>Disconnect</Trans>
          </Button>
        ) : null}
      </div>
      {failed ? (
        <span role="alert" className="w-full text-[13px] text-destructive">
          <Trans>Couldn't do it. Try again.</Trans>
        </span>
      ) : null}
      {bridge ? (
        <BridgeConnectDialog
          channel={channel}
          open={bridging}
          onOpenChange={setBridging}
          api={bridge.api}
          onConnected={bridge.onConnected}
        />
      ) : null}
    </li>
  );
}

/**
 * Unified sender accounts strip (Square UI segmented summary card pattern). E-mail connects via Gmail;
 * WhatsApp and LinkedIn through Matrix bridges.
 */
export function SenderAccounts({
  accounts,
  onConnect,
  onDisconnect,
  bridged = [],
  bridge,
  onBridgeConnected,
}: {
  accounts: SenderAccount[];
  /** The channels that connect through a bridge. */
  bridged?: SequenceChannel[];
  bridge?: BridgeApi;
  onBridgeConnected?: () => void;
  onConnect: (channel: SequenceChannel) => Promise<void>;
  onDisconnect: (channel: SequenceChannel) => Promise<void>;
}) {
  return (
    <section
      aria-label="Sender accounts"
      className="overflow-hidden rounded-xl border border-border bg-card"
    >
      <div className="flex items-center justify-between border-b border-border px-4 py-2">
        <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          <Trans>Sender accounts</Trans>
        </h2>
      </div>
      <ul className="grid grid-cols-1 divide-y divide-border md:grid-cols-3 md:divide-x md:divide-y-0">
        {SEQUENCE_CHANNELS.map((channel) => (
          <ChannelRow
            key={channel}
            channel={channel}
            account={accounts.find((item) => item.channel === channel)}
            bridge={
              bridge && bridged.includes(channel)
                ? { api: bridge, onConnected: onBridgeConnected ?? (() => undefined) }
                : undefined
            }
            onConnect={onConnect}
            onDisconnect={onDisconnect}
          />
        ))}
      </ul>
    </section>
  );
}
