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
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-card px-3 py-2.5 text-sm">
      <span className="grid size-9 shrink-0 place-items-center rounded-md bg-muted">
        <ChannelMark channel={channel} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate font-medium">{labels[channel]}</span>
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
        ) : null}
      </span>
      <span className="flex shrink-0 gap-2">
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
            className="text-muted-foreground"
            disabled={busy}
            onClick={() => void run(() => onDisconnect(channel))}
          >
            <Trans>Disconnect</Trans>
          </Button>
        ) : null}
      </span>
      {failed ? (
        <span role="alert" className="text-[13px] text-destructive">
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
 * The person's own e-mail, WhatsApp and LinkedIn accounts, which their sequences send from. E-mail connects through
 * Gmail; WhatsApp and LinkedIn through the Matrix bridges.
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
    <section className="flex flex-col gap-3 rounded-xl border border-border p-4">
      <h2 className="text-base font-medium">
        <Trans>Sender accounts</Trans>
      </h2>
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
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
