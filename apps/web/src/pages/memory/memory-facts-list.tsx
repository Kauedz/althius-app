import { Badge, Button, Skeleton, toast } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useSpaceQueries } from "../../lib/query";
import { useSpaceRpc } from "../../lib/space-rpc";

const CATEGORY_LABELS: Record<string, () => string> = {};

/**
 * Lists workspace-isolated structured facts saved by agents (`agent_memory_facts`)
 * inside the Shared Notes sheet on the Memory page.
 */
export function MemoryFactsList() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const rpc = useSpaceRpc();
  const queryClient = useQueryClient();

  const factsOptions = queries.memory.listFacts.queryOptions({ input: { limit: 100 } });
  const factsQuery = useQuery({ ...factsOptions, refetchOnMount: "always" });
  const facts = factsQuery.data ?? [];

  const deleteMutation = useMutation({
    mutationFn: (id: string) => rpc.memory.deleteFact({ id }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: factsOptions.queryKey });
    },
    onError: () => {
      toast.error(t`Could not delete fact`);
    },
  });

  function categoryLabel(category: string): string {
    switch (category) {
      case "preference":
        return t`Preference`;
      case "decision":
        return t`Decision`;
      case "objection":
        return t`Objection`;
      case "tech_stack":
        return t`Tech stack`;
      case "contact_note":
        return t`Contact`;
      case "rule":
        return t`Rule`;
      default:
        return CATEGORY_LABELS[category]?.() ?? t`Fact`;
    }
  }

  function scopeLabel(scope: string): string {
    switch (scope) {
      case "account":
        return t`Account`;
      case "user":
        return t`User`;
      case "bot":
        return t`Agent`;
      default:
        return t`Workspace`;
    }
  }

  if (factsQuery.isPending) {
    return (
      <div className="space-y-2 pb-4" data-testid="memory-facts-loading">
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-14 w-full rounded-xl" />
      </div>
    );
  }

  if (facts.length === 0) return null;

  return (
    <section
      className="mb-5 space-y-2.5 border-b border-border/60 pb-5"
      data-testid="memory-facts-list"
    >
      <h3 className="text-[12px] font-medium uppercase tracking-wide text-muted-foreground">
        <Trans>Learned facts</Trans>
      </h3>
      <ul className="space-y-2">
        {facts.map((fact) => (
          <li
            key={fact.id}
            className="flex items-start justify-between gap-3 rounded-xl border border-border/70 bg-card px-3.5 py-3"
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate text-[13px] font-medium text-foreground">
                  {fact.key.replace(/_/g, " ")}
                </span>
                <Badge variant="secondary" className="text-[11px] font-normal">
                  {categoryLabel(fact.category)}
                </Badge>
                {fact.scope !== "workspace" ? (
                  <Badge variant="outline" className="text-[11px] font-normal">
                    {scopeLabel(fact.scope)}
                  </Badge>
                ) : null}
              </div>
              <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-muted-foreground">
                {fact.content}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t`Remove fact`}
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate(fact.id)}
              className="shrink-0 text-muted-foreground hover:text-destructive"
            >
              <Trash2 aria-hidden="true" className="size-3.5" />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
