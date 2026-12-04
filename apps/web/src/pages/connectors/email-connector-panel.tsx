// W3a: painel de e-mail na loja de conectores.
// Copiado do OpenBot: packages/ui/src/features/email/EmailConnect.tsx (ConnectAccount, ServerFields, SecuritySelect,
// serverDraft, serverOf) e email-model.ts (EMAIL_PROVIDER_NAMES) -> apps/web/src/pages/connectors/email-connector-panel.tsx
// (Solid -> React; detecção e conexão pelas rotas connectorStore.emailDetect/emailConnect; a senha vai direto ao
// cofre do servidor e não fica na tela).
import type {
  ConnectorEmailPreset,
  ConnectorEmailServer,
  ConnectorLink,
  ConnectorProviderState,
} from "@althius/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Disclosure,
  Input,
  Label,
  NativeSelect,
  NativeSelectOption,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import type { FormEvent } from "react";
import { useId, useState } from "react";
import { SettingsGroup } from "../../components/SettingsRows";
import { useSpaceRpc } from "../../lib/space-rpc";
import { errorText } from "../../lib/user-error";
import { DisconnectDialog, useConnectorAction } from "./connector-parts";
import { ProviderMark } from "./connector-store-panel";

interface ServerDraft {
  host: string;
  port: string;
  security: ConnectorEmailServer["security"];
}

const DEFAULT_IMAP: ServerDraft = { host: "", port: "993", security: "tls" };
const DEFAULT_SMTP: ServerDraft = { host: "", port: "465", security: "tls" };

/** Copiado do OpenBot: EMAIL_PROVIDER_NAMES. */
const PROVIDER_NAMES: Record<string, string> = {
  gmail: "Gmail",
  icloud: "iCloud",
  yahoo: "Yahoo",
  aol: "AOL",
  fastmail: "Fastmail",
  zoho: "Zoho",
  gmx: "GMX",
  outlook: "Outlook",
  proton: "Proton",
  privateemail: "Private Email",
};

const EMAIL_ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Copiado do OpenBot: serverDraft. */
function serverDraft(server: ConnectorEmailServer): ServerDraft {
  return { host: server.host, port: String(server.port), security: server.security };
}

/** Copiado do OpenBot: serverOf. */
export function serverOf(draft: ServerDraft): ConnectorEmailServer | null {
  const host = draft.host.trim();
  const port = Number(draft.port.trim());
  if (host === "" || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host, port, security: draft.security };
}

function mailboxName(link: ConnectorLink): string {
  return link.address || link.displayName || "E-mail";
}

export function EmailConnectorPanel({
  state,
  onChanged,
}: {
  state: ConnectorProviderState;
  onChanged: () => Promise<void>;
}) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const { busy, run } = useConnectorAction(onChanged);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState<ConnectorLink | null>(null);
  const links = state.links.filter((link) => link.status !== "pending");

  return (
    <div className="flex flex-col gap-6">
      <SettingsGroup
        data-testid="email-mailboxes"
        title={
          <span className="flex items-center justify-between gap-3">
            <Trans>Mailboxes</Trans>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => setConnecting(true)}
              data-testid="email-connect"
            >
              <Trans>Connect a mailbox</Trans>
            </Button>
          </span>
        }
      >
        {links.map((link) => (
          <div key={link.id} className="flex items-center gap-3 px-4 py-3">
            <ProviderMark provider="email" size={32} />
            <p className="min-w-0 flex-1 truncate text-[14px] font-medium leading-5">
              {mailboxName(link)}
            </p>
            {link.transport === "composio" ? null : (
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                disabled={busy}
                aria-label={t`Disconnect ${mailboxName(link)}`}
                onClick={() => setDisconnecting(link)}
              >
                <Trans>Disconnect</Trans>
              </Button>
            )}
          </div>
        ))}
        {links.length === 0 ? (
          <p className="px-4 py-3 text-[13px] text-muted-foreground">
            <Trans>No mailbox yet.</Trans>
          </p>
        ) : null}
      </SettingsGroup>

      <Dialog open={connecting} onOpenChange={setConnecting}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              <Trans>Connect a mailbox</Trans>
            </DialogTitle>
            <DialogDescription>
              <Trans>Your agents read and send from this address.</Trans>
            </DialogDescription>
          </DialogHeader>
          {connecting ? (
            <ConnectMailbox
              onDone={() => {
                setConnecting(false);
                void onChanged();
              }}
              onCancel={() => setConnecting(false)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
      <DisconnectDialog
        name={disconnecting ? mailboxName(disconnecting) : null}
        effect={t`Your agents stop reading and sending from this address. The saved password is deleted.`}
        onConfirm={() => {
          const link = disconnecting;
          setDisconnecting(null);
          if (link) void run(() => rpc.connectorStore.disconnect({ linkId: link.id }));
        }}
        onClose={() => setDisconnecting(null)}
      />
    </div>
  );
}

/** Copiado do OpenBot: ConnectAccount. The address first; then the password, with the servers already filled in. */
function ConnectMailbox({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { t } = useLingui();
  const fieldId = useId();
  const rpc = useSpaceRpc();
  const [address, setAddress] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [imap, setImap] = useState<ServerDraft>(DEFAULT_IMAP);
  const [smtp, setSmtp] = useState<ServerDraft>(DEFAULT_SMTP);
  const [preset, setPreset] = useState<ConnectorEmailPreset | null>(null);
  const [detectedFor, setDetectedFor] = useState("");
  const [detecting, setDetecting] = useState(false);
  const [serversOpen, setServersOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");

  const typed = address.trim();
  const ready = detectedFor !== "" && detectedFor === typed && !detecting;
  const oauthOnly = ready && preset?.auth === "oauth-only";
  const appPassword = ready && preset?.auth === "app-password";
  const imapServer = serverOf(imap);
  const smtpServer = serverOf(smtp);
  const canConnect =
    ready &&
    !oauthOnly &&
    password !== "" &&
    imapServer !== null &&
    smtpServer !== null &&
    !checking;
  const providerName = preset ? PROVIDER_NAMES[preset.providerId] : undefined;

  async function detect() {
    if (!EMAIL_ADDRESS.test(typed) || typed === detectedFor) return;
    setDetectedFor(typed);
    setDetecting(true);
    setError("");
    const result = await rpc.connectorStore
      .emailDetect({ address: typed })
      .then((value) => value.preset)
      .catch(() => null);
    setDetecting(false);
    setPreset(result);
    setImap(result ? serverDraft(result.imap) : DEFAULT_IMAP);
    setSmtp(result ? serverDraft(result.smtp) : DEFAULT_SMTP);
    if (!result) setServersOpen(true);
  }

  async function connect() {
    if (!canConnect || !imapServer || !smtpServer) return;
    setChecking(true);
    setError("");
    try {
      await rpc.connectorStore.emailConnect({
        address: typed,
        password,
        username: username.trim() || undefined,
        imap: imapServer,
        smtp: smtpServer,
      });
      setPassword("");
      onDone();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setChecking(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (ready) void connect();
    else void detect();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" data-testid="email-connect-form">
      <div className="flex flex-col gap-1.5 text-[13px]">
        <Label htmlFor={`${fieldId}-1`} className="text-[13px] text-foreground">
          <Trans>E-mail address</Trans>
        </Label>
        <Input
          id={`${fieldId}-1`}
          type="email"
          required
          autoComplete="off"
          spellCheck={false}
          maxLength={320}
          placeholder={t`you@company.com`}
          value={address}
          readOnly={checking}
          aria-invalid={error ? true : undefined}
          onChange={(event) => {
            setAddress(event.target.value);
            setError("");
          }}
          onBlur={() => void detect()}
        />
      </div>
      {ready && !oauthOnly ? (
        <p className="text-[13px] text-muted-foreground">
          {providerName
            ? t`Found the ${providerName} settings.`
            : preset
              ? t`Found the server settings.`
              : t`We couldn't find this provider. Fill in the servers below.`}
        </p>
      ) : null}
      {oauthOnly ? (
        <p role="alert" className="text-[13px] text-destructive">
          {t`${providerName ?? ""} only lets apps in through its own sign-in page, so a password won't work here.`}
        </p>
      ) : null}
      {ready && !oauthOnly ? (
        <>
          <div className="flex flex-col gap-1.5 text-[13px]">
            <Label htmlFor={`${fieldId}-2`} className="text-[13px] text-foreground">
              {appPassword ? t`App password` : t`Password`}
            </Label>
            <Input
              id={`${fieldId}-2`}
              type="password"
              autoComplete="off"
              maxLength={500}
              value={password}
              readOnly={checking}
              onChange={(event) => {
                setPassword(event.target.value);
                setError("");
              }}
            />
            {appPassword ? (
              <span className="text-muted-foreground">
                <Trans>This provider asks for an app password, not your usual one.</Trans>{" "}
                {preset?.helpUrl ? (
                  <a
                    href={preset.helpUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="underline underline-offset-2"
                  >
                    <Trans>Create one</Trans>
                  </a>
                ) : null}
              </span>
            ) : null}
          </div>
          <Disclosure
            open={serversOpen}
            onOpenChange={setServersOpen}
            summary={
              <span className="text-[13px] text-muted-foreground">
                <Trans>Server settings</Trans>
              </span>
            }
            contentClassName="pt-3"
          >
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5 text-[13px]">
                <Label htmlFor={`${fieldId}-3`} className="text-[13px] text-foreground">
                  <Trans>Username</Trans>
                </Label>
                <Input
                  id={`${fieldId}-3`}
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={320}
                  placeholder={typed}
                  value={username}
                  readOnly={checking}
                  onChange={(event) => setUsername(event.target.value)}
                />
              </div>
              <ServerFields
                label={t`Incoming server (IMAP)`}
                value={imap}
                disabled={checking}
                onChange={(change) => setImap((current) => ({ ...current, ...change }))}
              />
              <ServerFields
                label={t`Outgoing server (SMTP)`}
                value={smtp}
                disabled={checking}
                onChange={(change) => setSmtp((current) => ({ ...current, ...change }))}
              />
            </div>
          </Disclosure>
        </>
      ) : null}
      {error ? (
        <p role="alert" className="text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={checking} onClick={onCancel}>
          <Trans>Cancel</Trans>
        </Button>
        {ready ? (
          <Button type="submit" disabled={!canConnect}>
            {checking ? t`Checking…` : t`Connect`}
          </Button>
        ) : (
          <Button type="submit" disabled={!EMAIL_ADDRESS.test(typed) || detecting}>
            <Trans>Continue</Trans>
          </Button>
        )}
      </div>
    </form>
  );
}

/** Copiado do OpenBot: ServerFields + SecuritySelect. */
function ServerFields({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: ServerDraft;
  disabled: boolean;
  onChange: (change: Partial<ServerDraft>) => void;
}) {
  const { t } = useLingui();
  const fieldId = useId();
  return (
    <div className="grid grid-cols-[1fr_5rem_7rem] items-end gap-2 text-[13px]">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${fieldId}-4`} className="text-[13px] text-foreground">
          {label}
        </Label>
        <Input
          id={`${fieldId}-4`}
          autoComplete="off"
          spellCheck={false}
          maxLength={253}
          value={value.host}
          readOnly={disabled}
          onChange={(event) => onChange({ host: event.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${fieldId}-5`} className="text-[13px] text-foreground">
          <Trans>Port</Trans>
        </Label>
        <Input
          id={`${fieldId}-5`}
          inputMode="numeric"
          autoComplete="off"
          maxLength={5}
          value={value.port}
          readOnly={disabled}
          onChange={(event) => onChange({ port: event.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${fieldId}-6`} className="text-[13px] text-foreground">
          <Trans>Security</Trans>
        </Label>
        <NativeSelect
          id={`${fieldId}-6`}
          value={value.security}
          disabled={disabled}
          onChange={(event) =>
            onChange({ security: event.target.value === "starttls" ? "starttls" : "tls" })
          }
        >
          <NativeSelectOption value="tls">{t`SSL/TLS`}</NativeSelectOption>
          <NativeSelectOption value="starttls">{t`STARTTLS`}</NativeSelectOption>
        </NativeSelect>
      </div>
    </div>
  );
}
