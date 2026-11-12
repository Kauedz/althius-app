import type { CreateRoundInput, Round } from "@althius/contracts";
import { discoveryCredits, segmentById } from "@althius/contracts";
import { discoveryChoices } from "@althius/core/signal-catalog";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  NativeSelect,
  NativeSelectOption,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { criteriaOf, type DiscoveryFilters } from "../../lib/discovery/filters";
import { type CnaeCatalog, useCnaeCatalog } from "../../lib/discovery/use-cnae-catalog";
import { useSpaceQueries } from "../../lib/query";
import { recipeOf, useSignalSourceLabel } from "../../lib/signals/signal-source";

const AMOUNTS = [5, 10, 15, 25];

/** A name made of what the search looks for (its first CNAE, segment or signal) and where. */
export function suggestedName(filters: DiscoveryFilters, catalog: CnaeCatalog | null): string {
  const firstCnae = filters.cnaes[0];
  const subject =
    (firstCnae ? catalog?.cnaeByCode(firstCnae)?.description : undefined) ??
    segmentById(filters.segment)?.pt ??
    discoveryChoices().find((choice) => choice.id === filters.signal)?.name;
  const place = filters.cities.length > 0 ? filters.cities.join(", ") : filters.state;
  return subject ? [subject, place].filter(Boolean).join(" · ") : "";
}

/**
 * Saves the choices on the left as a search: only its name, where to look, how often and how many companies a run
 * keeps are asked here. The name fills itself in from the choices when left empty.
 */
export function SaveSearchDialog({
  open,
  filters,
  onOpenChange,
  onCreate,
}: {
  open: boolean;
  filters: DiscoveryFilters;
  onOpenChange: (open: boolean) => void;
  onCreate: (input: CreateRoundInput) => Promise<Round>;
}) {
  const { t } = useLingui();
  const [name, setName] = useState("");
  const queries = useSpaceQueries();
  const base = useQuery(queries.discovery.registryBase.queryOptions());
  const states = base.data?.states ?? [];
  const holdsState =
    states.includes("*") || (filters.state !== "" && states.includes(filters.state));
  // A signal is looked for where its recipe says; one of the registry needs that data imported for its state.
  const recipe = recipeOf(filters.signal);
  const sourceLabel = useSignalSourceLabel();
  const signalReady = recipe?.source !== "registry" || holdsState;
  const [maxResults, setMaxResults] = useState(10);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const catalog = useCnaeCatalog();
  const suggestion = suggestedName(filters, catalog);
  const valid = !recipe || signalReady;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || !valid) return;
    setSaving(true);
    setFailed(false);
    try {
      await onCreate({
        name: name.trim() || suggestion,
        // Where to look is decided per search: the registry, the map and a signal's own source, as the filters need.
        criteria: criteriaOf(filters),
        frequency: "manual",
        maxResults,
        enabled: true,
      });
      setName("");
      onOpenChange(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans>Save search</Trans>
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <Input
            aria-label={t`Name`}
            placeholder={suggestion || t`Name`}
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoFocus
          />
          {recipe && !signalReady ? (
            <p className="text-sm text-muted-foreground">
              {t`The Federal Revenue data is not imported for this state yet.`}
            </p>
          ) : recipe ? (
            <p className="text-sm text-muted-foreground">{sourceLabel(recipe.source)}</p>
          ) : null}
          <NativeSelect
            aria-label={t`Companies`}
            value={String(maxResults)}
            onChange={(event) => setMaxResults(Number(event.target.value))}
          >
            {AMOUNTS.map((amount) => (
              <NativeSelectOption key={amount} value={String(amount)}>
                {t`${amount} companies`}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <p className="text-xs text-muted-foreground">
            {t`Estimate: ${discoveryCredits({ requested: maxResults, criteria: criteriaOf(filters) }).estimate} credits, only for companies delivered.`}
          </p>
          {failed ? (
            <p role="alert" className="text-[13px] text-destructive">
              <Trans>Couldn't do that. Try again.</Trans>
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              <Trans>Cancel</Trans>
            </Button>
            <Button type="submit" disabled={saving || !valid}>
              <Trans>Save</Trans>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
