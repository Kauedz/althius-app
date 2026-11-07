import type { CreateRoundInput, RoundFrequency, TaxRegime } from "@althius/contracts";
import {
  BRAZIL_STATES,
  criteriaForSegment,
  DISCOVERY_SEGMENTS,
  type DiscoverySegmentId,
  PLATFORM_ACTION_CREDITS,
  segmentById,
  TAX_REGIMES,
} from "@althius/contracts";
import { findSignalType, SIGNAL_NICHES, signalTypesToDiscover } from "@althius/core/signal-catalog";
import {
  Button,
  Checkbox,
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
import { X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useTaxRegimeLabel } from "../../lib/discovery/tax-regime";
import { useCities } from "../../lib/places/use-cities";
import { useSignalConnections } from "../../lib/signals/use-signal-setup";

/** The most roles one search looks for. */
const MAX_ROLES = 6;

const CREDITS_PER_RUN = PLATFORM_ACTION_CREDITS["discovery.search"];
const AMOUNTS = [5, 10, 15, 25];
/** The most cities of a state one search takes. */
const MAX_CITIES = 30;
const VISIBLE_CITIES = 1000;

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const toCount = (value: string) => {
  const digits = value.replace(/\D/g, "");
  return digits ? Number(digits) : undefined;
};

/** Several cities of one state: type to narrow the list, tick the ones wanted; each stays above as a chip. */
function CityPicker({
  cities,
  chosen,
  onChange,
}: {
  cities: string[];
  chosen: string[];
  onChange: (next: string[]) => void;
}) {
  const { t } = useLingui();
  const [filter, setFilter] = useState("");
  const shown = cities
    .filter((city) => !filter || fold(city).includes(fold(filter)))
    .slice(0, VISIBLE_CITIES);
  const toggle = (city: string, on: boolean) =>
    onChange(on ? [...chosen, city].slice(0, MAX_CITIES) : chosen.filter((item) => item !== city));
  return (
    <div className="flex flex-col gap-2">
      {chosen.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {chosen.map((city) => (
            <li key={city}>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                aria-label={t`Remove ${city}`}
                onClick={() => toggle(city, false)}
              >
                {city}
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <Input
        aria-label={t`Search cities`}
        placeholder={t`Search cities`}
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      <ul className="max-h-40 overflow-auto rounded-lg border border-border">
        {shown.map((city) => {
          const on = chosen.includes(city);
          return (
            <li key={city}>
              <label
                htmlFor={`city-${city}`}
                className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-muted"
              >
                <Checkbox
                  id={`city-${city}`}
                  checked={on}
                  disabled={!on && chosen.length >= MAX_CITIES}
                  onCheckedChange={(next) => toggle(city, next)}
                />
                {city}
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * A new search, picked from lists: what the companies do, the state and its cities (as many as wanted), their size
 * and tax regime, where to look, how often and how many to keep. Only the name is typed, and it fills itself in
 * from the choices when left empty.
 */
export function RoundDialog({
  open,
  onOpenChange,
  onCreate,
  initialSignal,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (input: CreateRoundInput) => Promise<void>;
  /** A signal to start from, when the search is opened from the Signals screen. */
  initialSignal?: string | undefined;
}) {
  const { t } = useLingui();
  const regimeLabel = useTaxRegimeLabel();
  const signals = useSignalConnections();
  const apify = signals.connected.has("apify");
  const [name, setName] = useState("");
  const [segment, setSegment] = useState<DiscoverySegmentId | "">("");
  const [signal, setSignal] = useState(initialSignal ?? "");
  const [roles, setRoles] = useState<string[]>([]);
  const [state, setState] = useState("");
  const [chosenCities, setChosenCities] = useState<string[]>([]);
  const [employeesMin, setEmployeesMin] = useState("");
  const [employeesMax, setEmployeesMax] = useState("");
  const [regimes, setRegimes] = useState<TaxRegime[]>([]);
  const [via, setVia] = useState<"data_service" | "apify">("data_service");
  const [frequency, setFrequency] = useState<RoundFrequency>("manual");
  const [maxResults, setMaxResults] = useState(10);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const cities = useCities(state);

  const chosen = segmentById(segment);
  const signalType = findSignalType(signal);
  const place = chosenCities.length > 0 ? chosenCities.join(", ") : state;
  const subject = chosen?.pt ?? signalType?.name;
  const suggestion = subject ? [subject, place].filter(Boolean).join(" · ") : "";
  // A search is about a segment, or about a signal and the roles it looks for; either is enough to start.
  const describes = chosen !== undefined || (signalType !== undefined && roles.length > 0);
  const min = toCount(employeesMin);
  const max = toCount(employeesMax);
  const valid =
    describes &&
    (min === undefined || max === undefined || min <= max) &&
    (via !== "apify" || apify);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!describes || saving || !valid) return;
    setSaving(true);
    setFailed(false);
    try {
      await onCreate({
        name: name.trim() || suggestion,
        criteria: {
          ...(chosen ? criteriaForSegment(chosen.id) : {}),
          ...(signalType ? { signal: signalType.id, jobRoles: roles } : {}),
          ...(state ? { state } : {}),
          ...(chosenCities.length > 0 ? { cities: chosenCities } : {}),
          ...(min !== undefined ? { employeesMin: min } : {}),
          ...(max !== undefined ? { employeesMax: max } : {}),
          ...(regimes.length > 0 ? { taxRegimes: regimes } : {}),
          ...(via === "apify" ? { via } : {}),
          country: "BR",
        },
        frequency,
        maxResults,
        // A search the person creates here starts on: they asked for it.
        enabled: true,
      });
      setName("");
      setSegment("");
      setSignal("");
      setRoles([]);
      setState("");
      setChosenCities([]);
      setEmployeesMin("");
      setEmployeesMax("");
      setRegimes([]);
      onOpenChange(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-auto">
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
          <NativeSelect
            aria-label={t`Signal`}
            value={signal}
            onChange={(event) => {
              setSignal(event.target.value);
              setRoles([]);
            }}
          >
            <NativeSelectOption value="">{t`Any signal`}</NativeSelectOption>
            {signalTypesToDiscover().map((item) => (
              <NativeSelectOption key={item.id} value={item.id}>
                {item.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {signalType ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm text-muted-foreground">{t`Roles to look for`}</legend>
              {SIGNAL_NICHES.map((niche) => (
                <div key={niche.id} className="flex flex-col gap-1">
                  <span className="text-xs font-medium">{niche.name}</span>
                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                    {niche.suggestedRoles.map((role) => (
                      <label
                        key={role}
                        htmlFor={`role-${role}`}
                        className="flex cursor-pointer items-center gap-2 text-sm"
                      >
                        <Checkbox
                          id={`role-${role}`}
                          checked={roles.includes(role)}
                          disabled={!roles.includes(role) && roles.length >= MAX_ROLES}
                          onCheckedChange={(on) =>
                            setRoles((current) =>
                              on ? [...current, role] : current.filter((item) => item !== role),
                            )
                          }
                        />
                        {role}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </fieldset>
          ) : null}
          <NativeSelect
            aria-label={t`State`}
            value={state}
            onChange={(event) => {
              setState(event.target.value);
              setChosenCities([]);
            }}
          >
            <NativeSelectOption value="">{t`All of Brazil`}</NativeSelectOption>
            {BRAZIL_STATES.map((item) => (
              <NativeSelectOption key={item.code} value={item.code}>
                {item.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {state ? (
            <CityPicker cities={cities} chosen={chosenCities} onChange={setChosenCities} />
          ) : null}
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              aria-label={t`Employees from`}
              placeholder={t`Employees from`}
              inputMode="numeric"
              value={employeesMin}
              onChange={(event) => setEmployeesMin(event.target.value)}
            />
            <Input
              aria-label={t`Employees up to`}
              placeholder={t`Employees up to`}
              inputMode="numeric"
              value={employeesMax}
              onChange={(event) => setEmployeesMax(event.target.value)}
            />
          </div>
          <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <legend className="sr-only">{t`Tax regime`}</legend>
            {TAX_REGIMES.map((regime) => (
              <label
                key={regime}
                htmlFor={`regime-${regime}`}
                className="flex cursor-pointer items-center gap-2 text-sm"
              >
                <Checkbox
                  id={`regime-${regime}`}
                  checked={regimes.includes(regime)}
                  onCheckedChange={(on) =>
                    setRegimes((current) =>
                      on ? [...current, regime] : current.filter((item) => item !== regime),
                    )
                  }
                />
                {regimeLabel(regime)}
              </label>
            ))}
          </fieldset>
          <NativeSelect
            aria-label={t`Where to look`}
            value={via}
            onChange={(event) => setVia(event.target.value as "data_service" | "apify")}
          >
            <NativeSelectOption value="data_service">{t`Data service`}</NativeSelectOption>
            <NativeSelectOption value="apify" disabled={!apify}>
              {apify ? t`Apify` : t`Apify (not connected)`}
            </NativeSelectOption>
          </NativeSelect>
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
              <Trans>Create</Trans>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
