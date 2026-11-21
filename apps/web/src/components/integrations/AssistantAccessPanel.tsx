import { BrandPulse, Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { ASSISTANTS, type AssistantId, isPublicAddress } from "../../lib/assistant-guide";
import { useSpaceQueries } from "../../lib/query";
import { rpc } from "../../lib/rpc";
import { errorText } from "../../lib/user-error";

/** How often the guide looks for the assistant it is waiting for. */
const WATCH_MS = 3_000;

function CopyField({ value, label }: { value: string; label: ReactNode }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-xl bg-muted py-1.5 ps-3 pe-1.5">
      <code className="min-w-0 flex-1 truncate text-[13px] text-foreground">{value}</code>
      <Button
        type="button"
        size="sm"
        onClick={() => {
          void navigator.clipboard
            ?.writeText(value)
            .then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            })
            .catch(() => undefined);
        }}
      >
        {copied ? <Check /> : <Copy />}
        {copied ? <Trans>Copied</Trans> : label}
      </Button>
    </div>
  );
}

/** One assistant, step by step: copy the address, open its page, paste it, sign in, and see it connect. */
export function AssistantAccessPanel({
  assistant,
  onImportMemory,
}: {
  assistant: AssistantId;
  /** Opens the memory/context import (Grok Bot or another bot's export). */
  onImportMemory?: () => void;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const info = useQuery(queries.assistants.info.queryOptions());
  const [connected, setConnected] = useState(false);
  const list = useQuery({
    ...queries.assistants.list.queryOptions(),
    refetchInterval: connected ? false : WATCH_MS,
  });
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const known = useRef<Set<string> | null>(null);
  const serverUrl = info.data?.serverUrl ?? "";
  const target = ASSISTANTS.find((item) => item.id === assistant) ?? ASSISTANTS[0];

  // What was already allowed when the guide opened is not the connection it is waiting for.
  useEffect(() => {
    if (!list.data) return;
    if (known.current === null) {
      known.current = new Set(list.data.map((item) => item.clientId));
      return;
    }
    if (list.data.some((item) => !known.current?.has(item.clientId))) setConnected(true);
  }, [list.data]);

  async function revoke(clientId: string) {
    setRevoking(clientId);
    setError(null);
    try {
      await rpc.assistants.revoke({ clientId });
      await queryClient.invalidateQueries({ queryKey: queries.assistants.list.key() });
    } catch (failure) {
      setError(errorText(failure, t`Could not revoke access`));
    } finally {
      setRevoking(null);
    }
  }

  return (
    <div data-testid="assistant-access" className="max-w-xl space-y-6">
      <p className="text-[14px] text-muted-foreground">
        <Trans>Reads your accounts, notes, searches and credits. Changes nothing.</Trans>
      </p>
      {serverUrl && !isPublicAddress(serverUrl) ? (
        <p role="alert" className="rounded-xl bg-warning/15 px-3 py-2 text-[13px] text-warning">
          <Trans>This address only works on this computer. Assistants need a public address.</Trans>
        </p>
      ) : null}
      <ol className="list-decimal space-y-5 ps-5 text-[15px] text-foreground marker:text-muted-foreground">
        <li className="space-y-2 ps-1">
          <Trans>Copy the address.</Trans>
          <CopyField value={serverUrl} label={<Trans>Copy address</Trans>} />
        </li>
        {target?.connectorsUrl ? (
          <li className="space-y-2 ps-1">
            <Trans>Open the page where {target?.name} adds connectors.</Trans>
            <div>
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  window.open(target?.connectorsUrl ?? undefined, "_blank", "noopener,noreferrer")
                }
              >
                <ExternalLink />
                <Trans>Open {target?.name}</Trans>
              </Button>
            </div>
          </li>
        ) : null}
        <li className="ps-1">
          {assistant === "grokbot" ? (
            <Trans>
              In a chat with Grok Bot, ask it to add a custom MCP connector and paste the address.
            </Trans>
          ) : assistant === "claude" ? (
            <Trans>Choose Add custom connector, paste the address and continue.</Trans>
          ) : assistant === "chatgpt" ? (
            <Trans>Choose Add custom MCP server, paste the address and continue.</Trans>
          ) : (
            <Trans>Choose New Connector, then Custom, paste the address and continue.</Trans>
          )}
        </li>
        <li className="ps-1">
          <Trans>Sign in with your Althius account and choose the space.</Trans>
        </li>
      </ol>
      <div
        data-testid="assistant-access-status"
        aria-live="polite"
        className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-[14px] ${
          connected ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"
        }`}
      >
        {connected ? (
          <>
            <Check size={16} aria-hidden />
            <Trans>Connected</Trans>
          </>
        ) : (
          <>
            <BrandPulse size="sm" label={t`Waiting for you to connect…`} />
            <Trans>Waiting for you to connect…</Trans>
          </>
        )}
      </div>
      {list.data && list.data.length > 0 ? (
        <ul className="space-y-1" data-testid="assistant-access-list">
          {list.data.map((item) => (
            <li
              key={item.clientId}
              className="flex items-center justify-between gap-3 px-2.5 py-1.5"
            >
              <span className="truncate text-[15px] text-foreground">{item.name}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={revoking === item.clientId}
                aria-label={t`Revoke ${item.name}`}
                onClick={() => void revoke(item.clientId)}
              >
                <Trans>Revoke</Trans>
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {info.error || list.error ? (
        <p role="alert" className="text-sm text-destructive">
          {errorText(info.error ?? list.error, t`Could not load assistant access`)}
        </p>
      ) : null}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {target?.importsMemory && onImportMemory ? (
        <section className="ui-card space-y-2 p-4" data-testid="assistant-import-memory">
          <h3 className="text-[15px] font-medium">
            <Trans>Import memory and context</Trans>
          </h3>
          <p className="text-[13.5px] text-muted-foreground">
            <Trans>
              Bring what {target.name} (or another bot) already knows about you and your business
              into Althius memory: copy the export prompt, run it there, then paste or upload the
              result.
            </Trans>
          </p>
          <Button type="button" variant="outline" className="rounded-full" onClick={onImportMemory}>
            <Trans>Import memory</Trans>
          </Button>
        </section>
      ) : null}
      {assistant === "claude" ? (
        <details className="text-[14px]">
          <summary className="cursor-pointer text-muted-foreground">
            <Trans>Advanced</Trans>
          </summary>
          <div className="mt-2 space-y-2">
            <p className="text-muted-foreground">
              <Trans>Claude Code</Trans>
            </p>
            <CopyField
              value={`claude mcp add --transport http althius ${serverUrl}`}
              label={<Trans>Copy command</Trans>}
            />
          </div>
        </details>
      ) : null}
    </div>
  );
}
