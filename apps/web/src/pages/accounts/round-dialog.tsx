import type { CreateRoundInput, RoundFrequency } from "@althius/contracts";
import {
  PLATFORM_ACTION_CREDITS,
  ROUND_DEFAULT_RESULTS,
  ROUND_MAX_RESULTS,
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

const CREDITS_PER_RUN = PLATFORM_ACTION_CREDITS["discovery.search"];

/** A new search: what the companies do, where, how often to look and how many to keep each time. */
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
  const [query, setQuery] = useState("");
  const [state, setState] = useState("");
  const [city, setCity] = useState("");
  const [frequency, setFrequency] = useState<RoundFrequency>("manual");
  const [maxResults, setMaxResults] = useState(String(ROUND_DEFAULT_RESULTS));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const count = Math.trunc(Number(maxResults));
  const valid =
    name.trim() !== "" &&
    query.trim() !== "" &&
    (state === "" || state.length === 2) &&
    count >= 1 &&
    count <= ROUND_MAX_RESULTS;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await onCreate({
        name: name.trim(),
        criteria: {
          query: query.trim(),
          ...(state ? { state } : {}),
          ...(city.trim() ? { city: city.trim() } : {}),
          country: "BR",
        },
        frequency,
        maxResults: count,
        // A search the person creates here starts on: they asked for it.
        enabled: true,
      });
      setName("");
      setQuery("");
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
            placeholder={t`Name`}
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoFocus
          />
          <Input
            aria-label={t`What the companies do`}
            placeholder={t`What the companies do`}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <div className="grid gap-2 sm:grid-cols-[6rem_1fr]">
            <Input
              aria-label={t`State`}
              placeholder={t`State`}
              maxLength={2}
              value={state}
              onChange={(event) => setState(event.target.value.toUpperCase())}
            />
            <Input
              aria-label={t`City`}
              placeholder={t`City`}
              value={city}
              onChange={(event) => setCity(event.target.value)}
            />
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
            <Input
              aria-label={t`Companies per run`}
              type="number"
              min={1}
              max={ROUND_MAX_RESULTS}
              value={maxResults}
              onChange={(event) => setMaxResults(event.target.value)}
              className="w-24"
            />
            <span>
              <Trans>companies per run</Trans>
            </span>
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
