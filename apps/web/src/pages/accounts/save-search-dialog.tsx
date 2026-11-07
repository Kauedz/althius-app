import type { CreateRoundInput, RoundFrequency } from "@althius/contracts";
import { PLATFORM_ACTION_CREDITS, segmentById } from "@althius/contracts";
import { findSignalType } from "@althius/core/signal-catalog";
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
    findSignalType(filters.signal)?.name;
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
  onCreate: (input: CreateRoundInput) => Promise<void>;
}) {
  const { t } = useLingui();
  const signals = useSignalConnections();
  const apify = signals.connected.has("apify");
  const [name, setName] = useState("");
  const queries = useSpaceQueries();
  const base = useQuery(queries.discovery.registryBase.queryOptions());
  const states = base.data?.states ?? [];
  // The Federal Revenue's own data answers a search by CNAE in a state it holds, with every company of the activity.
  const covered =
    filters.cnaes.length > 0 &&
    !filters.signal &&
    (states.includes("*") || (filters.state !== "" && states.includes(filters.state)));
  const [chosen, setVia] = useState<Via | null>(null);
  const via: Via =
    chosen && (chosen !== "registry" || covered) ? chosen : covered ? "registry" : "data_service";
  const [frequency, setFrequency] = useState<RoundFrequency>("manual");
  const [maxResults, setMaxResults] = useState(10);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const catalog = useCnaeCatalog();
  const suggestion = suggestedName(filters, catalog);
  const valid = via !== "apify" || apify;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || !valid) return;
    setSaving(true);
    setFailed(false);
    try {
      await onCreate({
        name: name.trim() || suggestion,
        criteria: criteriaOf(filters, via),
        frequency,
        maxResults,
        // A search the person saves here starts on: they asked for it.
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
            <NativeSelectOption value="data_service">
              {filters.signal ? t`Job postings` : t`Google Maps`}
            </NativeSelectOption>
            <NativeSelectOption value="apify" disabled={!apify}>
              {apify ? t`Apify` : t`Apify (not connected)`}
            </NativeSelectOption>
          </NativeSelect>
          <div className="grid gap-2 sm:grid-cols-2">
            <NativeSelect
              aria-label={t`How often`}
              value={frequency}
              onChange={(event) => setFrequency(event.target.value as RoundFrequency)}
            >
              <NativeSelectOption value="manual">{t`Only when I ask`}</NativeSelectOption>
              <NativeSelectOption value="daily">{t`Once a day`}</NativeSelectOption>
              <NativeSelectOption value="twice_daily">{t`Twice a day`}</NativeSelectOption>
            </NativeSelect>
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
              <Trans>Save</Trans>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
