import { signalTypesToDiscover } from "@althius/core/signal-catalog";
import { buttonVariants, cn } from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import { Link } from "react-router-dom";
import { recipeOf, useSignalSourceLabel } from "../../lib/signals/signal-source";

/**
 * The signals that find companies the workspace does not have yet: each says where it looks, and opens Discovery on
 * it. Signals that only mean something for a known account stay under monitoring.
 */
export function ProspectingSignals() {
  const sourceLabel = useSignalSourceLabel();
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {signalTypesToDiscover().map((type) => {
        const recipe = recipeOf(type.id);
        return (
          <li
            key={type.id}
            className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4"
          >
            <span className="text-sm font-medium">{type.name}</span>
            <p className="line-clamp-3 text-[13px] text-muted-foreground">{type.description}</p>
            {recipe ? (
              <span className="text-xs text-muted-foreground">{sourceLabel(recipe.source)}</span>
            ) : null}
            <Link
              to={`/app/contas?tab=discovery&signal=${type.id}`}
              className={cn(
                buttonVariants({ size: "sm", variant: "outline" }),
                "mt-auto self-start",
              )}
            >
              <Trans>Find companies</Trans>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
