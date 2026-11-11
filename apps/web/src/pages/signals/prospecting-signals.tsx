import type { DiscoveryChoice, SignalType } from "@althius/core/signal-catalog";
import {
  discoveryChoices,
  SIGNAL_FAMILIES,
  signalTypesToDiscover,
} from "@althius/core/signal-catalog";
import {
  buttonVariants,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useLocalizedSignals } from "../../lib/signals/localized-signals";
import { recipeOf, useSignalSourceLabel } from "../../lib/signals/signal-source";
import { SignalCard } from "./signal-card";
import { SignalShelf } from "./signal-shelf";
import { WhenNear } from "./when-near";

/** The kinds of a signal a search can look for, each with where it looks and the way into Discovery. */
function ProspectingDialog({ type, onClose }: { type: SignalType | null; onClose: () => void }) {
  const sourceLabel = useSignalSourceLabel();
  const { localizeType, localizeKind } = useLocalizedSignals();
  const localized = type ? localizeType(type) : null;
  const choices: DiscoveryChoice[] = type
    ? discoveryChoices().filter((choice) => choice.signal.id === type.id)
    : [];
  return (
    <Dialog
      open={type !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {type ? (
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{localized?.name ?? type.name}</DialogTitle>
            <DialogDescription>{localized?.description ?? type.description}</DialogDescription>
          </DialogHeader>
          <ul className="flex flex-col gap-3">
            {choices.map((choice) => {
              const recipe = recipeOf(choice.id);
              return (
                <li key={choice.id} className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-sm">
                      {choice.kind
                        ? localizeKind(choice.kind).name
                        : (localized?.name ?? type.name)}
                    </span>
                    {recipe ? (
                      <span className="text-xs text-muted-foreground">
                        {sourceLabel(recipe.source)}
                      </span>
                    ) : null}
                  </span>
                  <Link
                    to={`/app/contas?tab=discovery&signal=${choice.id}`}
                    onClick={onClose}
                    className={cn(buttonVariants({ size: "sm", variant: "outline" }), "shrink-0")}
                  >
                    <Trans>Find companies</Trans>
                  </Link>
                </li>
              );
            })}
          </ul>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

/**
 * The signals of the catalog that find companies the workspace does not have yet, on the same shelves as the ones
 * that monitor accounts. A card opens the kinds of that signal a search can look for, and each opens Discovery.
 */
export function ProspectingSignals() {
  const [opened, setOpened] = useState<SignalType | null>(null);
  const { localizeFamily } = useLocalizedSignals();
  const signals = signalTypesToDiscover();
  return (
    <>
      {SIGNAL_FAMILIES.map((family) => {
        const inFamily = signals.filter((type) => type.familyId === family.id);
        return inFamily.length > 0 ? (
          <WhenNear key={family.id}>
            <SignalShelf id={`prospecting-${family.id}`} title={localizeFamily(family).name}>
              {inFamily.map((type) => (
                <SignalCard
                  key={type.id}
                  type={type}
                  onOpen={setOpened}
                  className="w-60 shrink-0 sm:w-64"
                />
              ))}
            </SignalShelf>
          </WhenNear>
        ) : null;
      })}
      <ProspectingDialog type={opened} onClose={() => setOpened(null)} />
    </>
  );
}
