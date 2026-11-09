import { discoveryChoices, signalTypesToDiscover } from "@althius/core/signal-catalog";
import { buttonVariants, cn } from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import { Link } from "react-router-dom";
import { recipeOf, useSignalSourceLabel } from "../../lib/signals/signal-source";

/**
 * The signals of the catalog that find companies the workspace does not have yet. Each says where it looks, lists the
 * kinds a search can look for, and opens Discovery on one. Signals that only mean something for a known account stay
 * under monitoring.
 */
export function ProspectingSignals() {
  const sourceLabel = useSignalSourceLabel();
  const choices = discoveryChoices();
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {signalTypesToDiscover().map((type) => (
        <li
          key={type.id}
          className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4"
        >
          <span className="text-sm font-medium">{type.name}</span>
          <p className="line-clamp-3 text-[13px] text-muted-foreground">{type.description}</p>
          <ul className="mt-auto flex flex-col gap-2">
            {choices
              .filter((choice) => choice.signal.id === type.id)
              .map((choice) => {
                const recipe = recipeOf(choice.id);
                return (
                  <li key={choice.id} className="flex items-center justify-between gap-3">
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-sm">{choice.kind?.name ?? type.name}</span>
                      {recipe ? (
                        <span className="text-xs text-muted-foreground">
                          {sourceLabel(recipe.source)}
                        </span>
                      ) : null}
                    </span>
                    <Link
                      to={`/app/contas?tab=discovery&signal=${choice.id}`}
                      className={cn(buttonVariants({ size: "sm", variant: "outline" }), "shrink-0")}
                    >
                      <Trans>Find companies</Trans>
                    </Link>
                  </li>
                );
              })}
          </ul>
        </li>
      ))}
    </ul>
  );
}
