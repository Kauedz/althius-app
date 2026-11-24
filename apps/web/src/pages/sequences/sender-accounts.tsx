import type { SenderAccount, SequenceChannel } from "@althius/contracts";
import { SEQUENCE_CHANNELS } from "@althius/contracts";
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import { useState } from "react";
import type { MailboxProvider } from "../../lib/sequences/mailbox";
import { MAILBOXES } from "../../lib/sequences/mailbox";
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
  onConnect: (channel: SequenceChannel, provider?: MailboxProvider) => Promise<void>;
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
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm transition-colors duration-150 hover:bg-foreground/[0.03] motion-reduce:transition-none">
      <div className="flex min-w-0 items-center gap-3">
        <ChannelMark channel={channel} size={18} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-sm text-foreground">{labels[channel]}</span>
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
        {status === "connected" ? null : channel === "email" ? (
          // E-mail goes out from the person's own mailbox: they pick which one.
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="sm" className="rounded-full" disabled={busy} />}
            >
              {status === "attention" ? <Trans>Reconnect</Trans> : <Trans>Connect</Trans>}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-36">
              {(Object.keys(MAILBOXES) as MailboxProvider[]).map((provider) => (
                <DropdownMenuItem
                  key={provider}
                  onClick={() => void run(() => onConnect(channel, provider))}
                >
                  {MAILBOXES[provider].displayName}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            className="rounded-full"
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
 * Sender accounts as one segmented strip (square-ui segmented summary pattern). E-mail connects via Gmail or Outlook;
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
  onConnect: (channel: SequenceChannel, provider?: MailboxProvider) => Promise<void>;
  onDisconnect: (channel: SequenceChannel) => Promise<void>;
}) {
  return (
    <section aria-label="Sender accounts" className="flex flex-col gap-2">
      <h2 className="label-brand">
        <Trans>Sender accounts</Trans>
      </h2>
      {/* One segmented strip instead of three cards: hairline dividers, no card-in-card. */}
      <ul className="grid grid-cols-1 divide-y divide-border/50 overflow-hidden rounded-xl border border-border/60 md:grid-cols-3 md:divide-x md:divide-y-0 rtl:md:divide-x-reverse">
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
