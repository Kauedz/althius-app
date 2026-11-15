import { CURATED_MCP_SERVERS } from "@althius/core";
import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { connectRemoteMcpServer } from "../../lib/mcp-connect";
import { useSpaceQueries } from "../../lib/query";
import { errorText } from "../../lib/user-error";
import { ConnectorMark } from "../scribble/connector-mark";
import { mcpServerReady } from "./plugin-marketplace";

/** Remote MCP servers connected straight from their official address, listed beside the apps. */
export function CuratedMcpCards({ botId }: { botId?: string }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const servers = useQuery(queries.mcp.servers.list.queryOptions());
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function connect(entry: (typeof CURATED_MCP_SERVERS)[number]) {
    setPending(entry.slug);
    setError(null);
    try {
      await connectRemoteMcpServer({ name: entry.name, url: entry.endpoint, botId });
      await queryClient.invalidateQueries({ queryKey: queries.mcp.servers.key() });
      await queryClient.invalidateQueries({ queryKey: queries.mcp.assignments.key() });
    } catch (err) {
      setError(errorText(err, t`Could not connect`));
    } finally {
      setPending(null);
    }
  }

  return (
    <section data-testid="curated-mcp-cards" className="mb-6">
      <div className="grid grid-cols-2 gap-2">
        {CURATED_MCP_SERVERS.map((entry) => {
          const added = (servers.data ?? []).some(
            (server) => server.endpoint === entry.endpoint && mcpServerReady(server),
          );
          return (
            <div
              key={entry.slug}
              data-testid={`mcp-card-${entry.slug}`}
              className="flex min-w-0 items-center gap-3 rounded-xl px-2.5 py-2"
            >
              <ConnectorMark name={entry.name} slug={entry.slug} size={36} />
              <div className="min-w-0 flex-1 truncate text-[15px] font-medium text-foreground">
                {entry.name}
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={added || pending === entry.slug}
                onClick={() => void connect(entry)}
              >
                {added ? <Trans>Connected</Trans> : <Trans>Connect</Trans>}
              </Button>
            </div>
          );
        })}
      </div>
      {error ? (
        <p role="alert" className="mt-2 px-2.5 text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
