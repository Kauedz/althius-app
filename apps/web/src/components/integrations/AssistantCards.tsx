import { Button } from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { ASSISTANTS, type AssistantId, assistantOfClient } from "../../lib/assistant-guide";
import { useSpaceQueries } from "../../lib/query";
import { ConnectorMark } from "../scribble/connector-mark";

/** Claude, ChatGPT, Grok and Grok Bot, listed like the apps beside them. Nothing shows where the deployment keeps this off. */
export function AssistantCards({
  onPick,
  onImportMemory,
}: {
  onPick: (assistant: AssistantId) => void;
  /** Opens the memory/context import for assistants that export it (Grok Bot). */
  onImportMemory?: () => void;
}) {
  const queries = useSpaceQueries();
  const info = useQuery(queries.assistants.info.queryOptions());
  const list = useQuery(queries.assistants.list.queryOptions());
  if (!info.data?.enabled) return null;
  const connected = new Set((list.data ?? []).map((item) => assistantOfClient(item.name)));
  return (
    <section data-testid="assistant-cards" className="mb-6">
      <h3 className="label-brand mb-2.5 px-1">
        <Trans>Assistants</Trans>
      </h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {ASSISTANTS.map((assistant) => {
          const isConnected = connected.has(assistant.id);
          return (
            <div
              key={assistant.id}
              data-testid={`assistant-card-${assistant.id}`}
              className="flex min-w-0 items-center gap-3 rounded-xl border border-border/60 bg-card/70 px-3.5 py-3 transition-colors hover:border-border hover:bg-card"
            >
              <ConnectorMark name={assistant.name} slug={assistant.id} size={40} />
              <div className="min-w-0 flex-1 truncate text-[15px] font-medium text-foreground">
                {assistant.name}
              </div>
              {assistant.importsMemory && onImportMemory ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  data-testid={`assistant-import-${assistant.id}`}
                  className="h-8 shrink-0 rounded-full px-3 text-[13px] font-normal text-muted-foreground"
                  onClick={onImportMemory}
                >
                  <Trans>Import memory</Trans>
                </Button>
              ) : null}
              <Button
                type="button"
                variant={isConnected ? "ghost" : "outline"}
                size="sm"
                className={
                  isConnected
                    ? "h-7 shrink-0 rounded-full border border-success/30 bg-success/12 px-2.5 text-[12px] font-normal text-success hover:bg-success/20 hover:text-success"
                    : "h-8 shrink-0 rounded-full border-border/60 px-3.5 text-[13px] font-normal"
                }
                onClick={() => onPick(assistant.id)}
              >
                {isConnected ? <Trans>Connected</Trans> : <Trans>Connect</Trans>}
              </Button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
