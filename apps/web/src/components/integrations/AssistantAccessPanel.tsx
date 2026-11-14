import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { useSpaceQueries } from "../../lib/query";
import { rpc } from "../../lib/rpc";
import { errorText } from "../../lib/user-error";

type Assistant = "claude" | "chatgpt" | "grok";
const ASSISTANTS: Array<{ id: Assistant; label: string }> = [
  { id: "claude", label: "Claude" },
  { id: "chatgpt", label: "ChatGPT" },
  { id: "grok", label: "Grok" },
];

function CopyRow({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-xl bg-muted px-3 py-2">
      <code className="min-w-0 flex-1 truncate text-[13px] text-foreground">{value}</code>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        onClick={() => {
          void navigator.clipboard
            ?.writeText(value)
            .then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            })
            .catch(() => undefined);
        }}
      >
        {copied ? <Check /> : <Copy />}
      </Button>
    </div>
  );
}

/** The address another assistant connects to, how to enter it, and the assistants this space already allowed. */
export function AssistantAccessPanel() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const info = useQuery(queries.assistants.info.queryOptions());
  const list = useQuery(queries.assistants.list.queryOptions());
  const [assistant, setAssistant] = useState<Assistant>("claude");
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const serverUrl = info.data?.serverUrl ?? "";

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
      <CopyRow value={serverUrl} label={t`Copy address`} />
      <div className="space-y-3">
        <div className="flex gap-2">
          {ASSISTANTS.map((item) => (
            <Button
              key={item.id}
              type="button"
              size="sm"
              variant={assistant === item.id ? "default" : "secondary"}
              aria-pressed={assistant === item.id}
              className="h-8 rounded-full px-3.5 text-[13px]"
              onClick={() => setAssistant(item.id)}
            >
              {item.label}
            </Button>
          ))}
        </div>
        <ol className="list-decimal space-y-1 ps-5 text-[14px] text-foreground">
          {assistant === "claude" ? (
            <>
              <li>
                <Trans>Open Settings, then Connectors.</Trans>
              </li>
              <li>
                <Trans>Add a custom connector.</Trans>
              </li>
              <li>
                <Trans>Paste the address and sign in.</Trans>
              </li>
            </>
          ) : assistant === "chatgpt" ? (
            <>
              <li>
                <Trans>Open Plugins and choose Add custom MCP server.</Trans>
              </li>
              <li>
                <Trans>Paste the address.</Trans>
              </li>
              <li>
                <Trans>Sign in when asked.</Trans>
              </li>
            </>
          ) : (
            <>
              <li>
                <Trans>Open grok.com/connectors.</Trans>
              </li>
              <li>
                <Trans>Choose New Connector, then Custom.</Trans>
              </li>
              <li>
                <Trans>Paste the address and sign in.</Trans>
              </li>
            </>
          )}
        </ol>
        {assistant === "claude" ? (
          <CopyRow
            value={`claude mcp add --transport http althius ${serverUrl}`}
            label={t`Copy command`}
          />
        ) : null}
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
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
