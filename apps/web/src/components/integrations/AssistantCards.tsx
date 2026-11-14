import { Button } from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { ASSISTANTS, type AssistantId, assistantOfClient } from "../../lib/assistant-guide";
import { useSpaceQueries } from "../../lib/query";
import { ConnectorMark } from "../scribble/connector-mark";

/** Claude, ChatGPT and Grok, listed like the apps beside them. Nothing shows where the deployment keeps this off. */
export function AssistantCards({ onPick }: { onPick: (assistant: AssistantId) => void }) {
  const queries = useSpaceQueries();
  const info = useQuery(queries.assistants.info.queryOptions());
  const list = useQuery(queries.assistants.list.queryOptions());
  if (!info.data?.enabled) return null;
  const connected = new Set((list.data ?? []).map((item) => assistantOfClient(item.name)));
  return (
    <section data-testid="assistant-cards" className="mb-6">
      <h3 className="mb-2 px-2.5 text-[14px] font-medium text-muted-foreground">
        <Trans>Assistants</Trans>
      </h3>
      <div className="grid grid-cols-2 gap-2">
        {ASSISTANTS.map((assistant) => (
          <div
            key={assistant.id}
            data-testid={`assistant-card-${assistant.id}`}
            className="flex min-w-0 items-center gap-3 rounded-xl px-2.5 py-2"
          >
            <ConnectorMark name={assistant.name} slug={assistant.id} size={36} />
            <div className="min-w-0 flex-1 truncate text-[15px] font-medium text-foreground">
              {assistant.name}
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onPick(assistant.id)}
            >
              {connected.has(assistant.id) ? <Trans>Connected</Trans> : <Trans>Connect</Trans>}
            </Button>
          </div>
        ))}
      </div>
    </section>
  );
}
