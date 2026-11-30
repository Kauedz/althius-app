import type { SenderAccount, SequenceChannel } from "@althius/contracts";
import { SEQUENCE_CHANNELS } from "@althius/contracts";
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  RevealGroup,
  RevealItem,
  SpotlightCard,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import { ConnectorMark } from "../../components/scribble/connector-mark";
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
  const { i18n } = useLingui();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [bridging, setBridging] = useState(false);
  const [open, setOpen] = useState(false);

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
  const since = account?.connectedAt
    ? new Intl.DateTimeFormat(i18n.locale, { dateStyle: "medium" }).format(
        new Date(account.connectedAt),
      )
    : null;
  const connectLabel = status === "attention" ? <Trans>Reconnect</Trans> : <Trans>Connect</Trans>;
  return (
    <RevealItem className="min-w-0">
      <SpotlightCard spotlightSize={220} intensity={0.1} className="h-full rounded-2xl">
        <div className="flex h-full flex-col gap-4 p-4">
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted/60 ring-1 ring-border/60">
              <ChannelMark channel={channel} size={22} />
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[15px] font-medium text-foreground">
                {labels[channel]}
              </span>
              {status === "connected" && since ? (
                <span className="truncate text-[13px] text-muted-foreground tabular-nums">
                  {since}
                </span>
              ) : null}
            </div>
          </div>
          <div className="mt-auto flex min-h-9 items-center justify-between gap-2">
            {status === "connected" || status === "attention" ? (
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((current) => !current)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full py-1 pr-1.5 pl-2 text-sm transition-colors hover:bg-foreground/[0.05] focus-brand",
                  status === "connected" ? "text-success" : "text-warning",
                )}
              >
                {status === "connected" ? (
                  <>
                    <Check aria-hidden="true" className="size-4" />
                    <Trans>Connected</Trans>
                  </>
                ) : (
                  <>
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-warning" />
                    <Trans>Needs attention</Trans>
                  </>
                )}
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    "size-4 text-muted-foreground transition-transform motion-reduce:transition-none",
                    open && "rotate-180",
                  )}
                />
              </button>
            ) : status === "pending" ? (
              <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                <span
                  aria-hidden="true"
                  className="size-1.5 animate-pulse rounded-full bg-muted-foreground motion-reduce:animate-none"
                />
                <Trans>Connecting</Trans>
              </span>
            ) : (
              <span />
            )}
            {status === "connected" || status === "pending" ? null : channel === "email" ? (
              // E-mail goes out from the person's own mailbox: they pick which one.
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      className="h-9 rounded-full bg-muted px-4 text-foreground hover:bg-muted/70"
                      disabled={busy}
                    />
                  }
                >
                  {connectLabel}
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-auto min-w-36">
                  {(Object.keys(MAILBOXES) as MailboxProvider[]).map((provider) => (
                    <DropdownMenuItem
                      key={provider}
                      onClick={() => void run(() => onConnect(channel, provider))}
                    >
                      <ConnectorMark
                        name={MAILBOXES[provider].displayName}
                        slug={provider}
                        size={20}
                      />
                      {MAILBOXES[provider].displayName}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Button
                variant="ghost"
                className="h-9 rounded-full bg-muted px-4 text-foreground hover:bg-muted/70"
                disabled={busy || !canConnect}
                onClick={() => (bridge ? setBridging(true) : void run(() => onConnect(channel)))}
              >
                {connectLabel}
              </Button>
            )}
          </div>
          {(status === "connected" || status === "attention") && open ? (
            <div className="flex justify-end border-t border-border/50 pt-3">
              <Button
                variant="outline"
                className="h-9 rounded-full"
                disabled={busy}
                onClick={() => void run(() => onDisconnect(channel))}
              >
                <Trans>Disconnect</Trans>
              </Button>
            </div>
          ) : null}
          {failed ? (
            <span role="alert" className="text-[13px] text-destructive">
              <Trans>Couldn't do it. Try again.</Trans>
            </span>
          ) : null}
        </div>
      </SpotlightCard>
      {bridge ? (
        <BridgeConnectDialog
          channel={channel}
          open={bridging}
          onOpenChange={setBridging}
          api={bridge.api}
          onConnected={bridge.onConnected}
        />
      ) : null}
    </RevealItem>
  );
}

/**
 * Sender accounts as one card per channel, side by side: the channel, its state, and Connect or Disconnect where it
 * applies. E-mail connects via Gmail or Outlook; WhatsApp and LinkedIn through Matrix bridges.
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
    <section aria-label="Sender accounts" className="flex w-full flex-col gap-2">
      <h2 className="label-brand">
        <Trans>Sender accounts</Trans>
      </h2>
      <RevealGroup className="grid gap-3 sm:grid-cols-3">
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
      </RevealGroup>
    </section>
  );
}
