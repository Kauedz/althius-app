import type { CreateRoundInput, Round, RoundFrequency } from "@althius/contracts";
import { PLATFORM_ACTION_CREDITS, segmentById } from "@althius/contracts";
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
import { useSignalConnections } from "../../lib/signals/use-signal-setup";

type Via = "registry" | "data_service" | "apify";

const CREDITS_PER_RUN = PLATFORM_ACTION_CREDITS["discovery.search"];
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
  mode = "save",
  filters,
  onOpenChange,
  onCreate,
  onRun,
}: {
  open: boolean;
  /** "run" saves the search and runs it at once, after the person confirmed what it costs. */
  mode?: "save" | "run";
  filters: DiscoveryFilters;
  onOpenChange: (open: boolean) => void;
  onCreate: (input: CreateRoundInput) => Promise<Round>;
  onRun?: (round: Round) => Promise<void>;
}) {
  const running = mode === "run";
  const { t } = useLingui();
  const signals = useSignalConnections();
  const apify = signals.connected.has("apify");
  const [name, setName] = useState("");
  const queries = useSpaceQueries();
  const base = useQuery(queries.discovery.registryBase.queryOptions());
  const states = base.data?.states ?? [];
  // The Federal Revenue's own data answers a search by CNAE in a state it holds, with every company of the activity.
  const holdsState =
    states.includes("*") || (filters.state !== "" && states.includes(filters.state));
  const covered = filters.cnaes.length > 0 && !filters.signal && holdsState;
  // A signal is looked for where its recipe says; one of the registry needs that data imported for its state.
  const recipe = recipeOf(filters.signal);
  const sourceLabel = useSignalSourceLabel();
  const signalReady = recipe?.source !== "registry" || holdsState;
  const [chosen, setVia] = useState<Via | null>(null);
  const via: Via =
    chosen && (chosen !== "registry" || covered) ? chosen : covered ? "registry" : "data_service";
  // The map is written down only when the person picked it: one it fell back to because the data was not imported
  // yet leaves the search free to use that data once it is.
  const written = via === chosen || via === "registry" ? via : undefined;
  const [frequency, setFrequency] = useState<RoundFrequency>("manual");
  const [maxResults, setMaxResults] = useState(10);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const catalog = useCnaeCatalog();
  const suggestion = suggestedName(filters, catalog);
  const valid = recipe ? signalReady : via !== "apify" || apify;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || !valid) return;
    setSaving(true);
    setFailed(false);
    try {
      const round = await onCreate({
        name: name.trim() || suggestion,
        criteria: criteriaOf(filters, recipe ? undefined : written),
        frequency: running ? "manual" : frequency,
        maxResults,
        // A search the person saves here starts on: they asked for it.
        enabled: true,
      });
      if (running) await onRun?.(round);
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
            {running ? <Trans>Search for companies</Trans> : <Trans>Save search</Trans>}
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
          {recipe ? (
            <p className="text-sm text-muted-foreground">
              {signalReady
                ? sourceLabel(recipe.source)
                : t`The Federal Revenue data is not imported for this state yet.`}
            </p>
          ) : (
            <NativeSelect
              aria-label={t`Where to look`}
              value={via}
              onChange={(event) => setVia(event.target.value as Via)}
            >
              {covered ? (
                <NativeSelectOption value="registry">
                  {t`Federal Revenue data (every company)`}
                </NativeSelectOption>
              ) : null}
              <NativeSelectOption value="data_service">{t`Google Maps`}</NativeSelectOption>
              <NativeSelectOption value="apify" disabled={!apify}>
                {apify ? t`Data source` : t`Data source (not connected)`}
              </NativeSelectOption>
            </NativeSelect>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            {running ? null : (
              <NativeSelect
                aria-label={t`How often`}
                value={frequency}
                onChange={(event) => setFrequency(event.target.value as RoundFrequency)}
              >
                <NativeSelectOption value="manual">{t`Only when I ask`}</NativeSelectOption>
                <NativeSelectOption value="daily">{t`Once a day`}</NativeSelectOption>
                <NativeSelectOption value="twice_daily">{t`Twice a day`}</NativeSelectOption>
              </NativeSelect>
            )}
            <NativeSelect
              aria-label={t`Companies per run`}
              value={String(maxResults)}
              onChange={(event) => setMaxResults(Number(event.target.value))}
            >
              {AMOUNTS.map((amount) => (
                <NativeSelectOption key={amount} value={String(amount)}>
                  {t`${amount} companies per run`}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          {via === "data_service" ? (
            <p className="text-xs text-muted-foreground">
              {t`Each run costs ${CREDITS_PER_RUN} credits, and is given back when nothing is found.`}
            </p>
          ) : null}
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
              {running ? t`Search · ${CREDITS_PER_RUN} credits` : t`Save`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
