import type { CreateRoundInput, RoundFrequency } from "@althius/contracts";
import {
  BRAZIL_STATES,
  criteriaForSegment,
  DISCOVERY_SEGMENTS,
  type DiscoverySegmentId,
  PLATFORM_ACTION_CREDITS,
  segmentById,
} from "@althius/contracts";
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
import { type FormEvent, useState } from "react";
import { useCities } from "../../lib/places/use-cities";

const CREDITS_PER_RUN = PLATFORM_ACTION_CREDITS["discovery.search"];
const AMOUNTS = [5, 10, 15, 25];

/**
 * A new search, picked from lists: what the companies do, the state and the city, how often to look and how many to
 * keep each time. Only the name is typed, and it fills itself in from the choices when left empty.
 */
export function RoundDialog({
  open,
  onOpenChange,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (input: CreateRoundInput) => Promise<void>;
}) {
  const { t } = useLingui();
  const [name, setName] = useState("");
  const [segment, setSegment] = useState<DiscoverySegmentId | "">("");
  const [state, setState] = useState("");
  const [city, setCity] = useState("");
  const [frequency, setFrequency] = useState<RoundFrequency>("manual");
  const [maxResults, setMaxResults] = useState(10);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const cities = useCities(state);

  const chosen = segmentById(segment);
  const suggestion = chosen ? [chosen.pt, city || state].filter(Boolean).join(" · ") : "";
  const valid = chosen !== undefined;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!chosen || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await onCreate({
        name: name.trim() || suggestion,
        criteria: {
          ...criteriaForSegment(chosen.id),
          ...(state ? { state } : {}),
          ...(city ? { city } : {}),
          country: "BR",
        },
        frequency,
        maxResults,
        // A search the person creates here starts on: they asked for it.
        enabled: true,
      });
      setName("");
      setSegment("");
      setState("");
      setCity("");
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
            <Trans>New search</Trans>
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
            aria-label={t`What the companies do`}
            value={segment}
            onChange={(event) => setSegment(event.target.value as DiscoverySegmentId | "")}
          >
            <NativeSelectOption value="">{t`What the companies do`}</NativeSelectOption>
            {DISCOVERY_SEGMENTS.map((item) => (
              <NativeSelectOption key={item.id} value={item.id}>
                {item.pt}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <div className="grid gap-2 sm:grid-cols-2">
            <NativeSelect
              aria-label={t`State`}
              value={state}
              onChange={(event) => {
                setState(event.target.value);
                setCity("");
              }}
            >
              <NativeSelectOption value="">{t`All of Brazil`}</NativeSelectOption>
              {BRAZIL_STATES.map((item) => (
                <NativeSelectOption key={item.code} value={item.code}>
                  {item.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <NativeSelect
              aria-label={t`City`}
              value={city}
              disabled={state === ""}
              onChange={(event) => setCity(event.target.value)}
            >
              <NativeSelectOption value="">{t`All cities`}</NativeSelectOption>
              {cities.map((item) => (
                <NativeSelectOption key={item} value={item}>
                  {item}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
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
          <p className="text-xs text-muted-foreground">
            {t`Each run costs ${CREDITS_PER_RUN} credits, and is given back when nothing is found.`}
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
              <Trans>Create</Trans>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
