import type {
  SenderAccount,
  SequenceChannel,
  UnipileCredentialsInput,
  UnipileSetupState,
} from "@althius/contracts";
import { SEQUENCE_CHANNELS } from "@althius/contracts";
import { Button, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { type FormEvent, useState } from "react";
import type { BridgeApi } from "./bridge-connect-dialog";
import { BridgeConnectDialog } from "./bridge-connect-dialog";
import { ChannelMark } from "./channel-mark";
import { useChannelLabels } from "./sequence-labels";

function Credentials({
  webhookUrl,
  onSave,
}: {
  webhookUrl: string | null;
  onSave: (input: UnipileCredentialsInput) => Promise<void>;
}) {
  const { t } = useLingui();
  const [apiKey, setApiKey] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !apiKey.trim() || !webhookSecret.trim()) return;
    setBusy(true);
    setFailed(false);
    try {
      await onSave({ apiKey: apiKey.trim(), webhookSecret: webhookSecret.trim() });
      setApiKey("");
      setWebhookSecret("");
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-2 rounded-lg border border-border p-3">
      {webhookUrl ? (
        <p className="text-xs text-muted-foreground">
          <Trans>Unipile calls this address: {webhookUrl}</Trans>
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={t`API key`}
          placeholder={t`API key`}
          type="password"
          autoComplete="off"
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
          className="max-w-64"
        />
        <Input
          aria-label={t`Webhook secret`}
          placeholder={t`Webhook secret`}
          type="password"
          autoComplete="off"
          value={webhookSecret}
          onChange={(event) => setWebhookSecret(event.target.value)}
          className="max-w-64"
        />
        <Button type="submit" size="sm" disabled={busy || !apiKey.trim() || !webhookSecret.trim()}>
          <Trans>Save</Trans>
        </Button>
      </div>
      {failed ? (
        <p role="alert" className="text-[13px] text-destructive">
          <Trans>Couldn't do it. Try again.</Trans>
        </p>
      ) : null}
    </form>
  );
}

function ChannelRow({
  channel,
  account,
  ready,
  bridge,
  onConnect,
  onDisconnect,
}: {
  channel: SequenceChannel;
  account: SenderAccount | undefined;
  ready: boolean;
  /** Set when the channel connects through a bridge instead of Unipile. */
  bridge: { api: BridgeApi; onConnected: () => void } | undefined;
  onConnect: (channel: SequenceChannel, reconnect: boolean) => Promise<void>;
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
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="flex w-28 shrink-0 items-center gap-2">
        <ChannelMark channel={channel} />
        {labels[channel]}
      </span>
      <span className="text-xs text-muted-foreground">
        {status === "connected" ? <Trans>Connected</Trans> : null}
        {status === "attention" ? <Trans>Needs attention</Trans> : null}
        {status === "pending" ? <Trans>Waiting for Unipile</Trans> : null}
      </span>
      <span className="flex gap-2">
        {status === "connected" ? null : (
          <Button
            variant="outline"
            size="sm"
            disabled={busy || (!ready && !bridge)}
            onClick={() =>
              bridge
                ? setBridging(true)
                : void run(() => onConnect(channel, status === "attention"))
            }
          >
            {status === "attention" ? <Trans>Reconnect</Trans> : <Trans>Connect</Trans>}
          </Button>
        )}
        {status === "connected" || status === "attention" ? (
          <Button
            variant="ghost"
            size="sm"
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
 * The person's own e-mail, WhatsApp and LinkedIn accounts, which their sequences send from. Until Unipile has its
 * credentials an admin gets the form for them, and everyone else is told to ask.
 */
export function SenderAccounts({
  accounts,
  setup,
  onConnect,
  onDisconnect,
  onSaveCredentials,
  bridged = [],
  bridge,
  onBridgeConnected,
}: {
  accounts: SenderAccount[];
  /** The channels that connect through a bridge. */
  bridged?: SequenceChannel[];
  bridge?: BridgeApi;
  onBridgeConnected?: () => void;
  setup: UnipileSetupState;
  onConnect: (channel: SequenceChannel, reconnect: boolean) => Promise<void>;
  onDisconnect: (channel: SequenceChannel) => Promise<void>;
  onSaveCredentials: (input: UnipileCredentialsInput) => Promise<void>;
}) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border p-4">
      <h2 className="text-base font-medium">
        <Trans>Sender accounts</Trans>
      </h2>
      {setup.configured ? null : setup.canConfigure ? (
        <Credentials webhookUrl={setup.webhookUrl} onSave={onSaveCredentials} />
      ) : (
        <p className="text-sm text-muted-foreground">
          <Trans>An admin needs to set up Unipile first</Trans>
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {SEQUENCE_CHANNELS.map((channel) => (
          <ChannelRow
            key={channel}
            channel={channel}
            account={accounts.find((item) => item.channel === channel)}
            ready={channel === "email" || setup.configured}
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
