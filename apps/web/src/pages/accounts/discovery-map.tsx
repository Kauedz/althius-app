import type { Candidate } from "@althius/contracts";
import { Button, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { MapPinOff } from "lucide-react";
import { type FormEvent, useState } from "react";
import {
  BrazilMap,
  type MapMarker,
  type MapPin,
  stateCodeOf,
} from "../../components/maps/brazil-map";
import type { BrazilStateCode } from "../../lib/maps/brazil-states";

const hasPoint = (candidate: Candidate) =>
  candidate.location?.latitude !== undefined && candidate.location?.longitude !== undefined;

/** The state a candidate is in, when its address says one. */
export const stateOfCandidate = (candidate: Candidate) => stateCodeOf(candidate.location?.state);

/** A company with neither a point nor a state cannot be placed on the map: it waits in its own box. */
const isUnplaced = (candidate: Candidate) => !hasPoint(candidate) && !stateOfCandidate(candidate);

function UnplacedRow({
  candidate,
  onLocate,
}: {
  candidate: Candidate;
  onLocate: (id: string, postalCode: string) => Promise<void>;
}) {
  const { t } = useLingui();
  const [cep, setCep] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !cep.trim()) return;
    setBusy(true);
    setFailed(false);
    try {
      await onLocate(candidate.id, cep.trim());
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col gap-1 py-2">
      <span className="truncate text-sm font-medium">{candidate.name}</span>
      <form onSubmit={(event) => void submit(event)} className="flex items-center gap-2">
        <Input
          aria-label={t`CEP of ${candidate.name}`}
          placeholder={t`CEP`}
          inputMode="numeric"
          value={cep}
          onChange={(event) => {
            setCep(event.target.value);
            setFailed(false);
          }}
          className="max-w-32"
        />
        <Button type="submit" size="sm" variant="outline" disabled={busy || !cep.trim()}>
          <Trans>Add CEP</Trans>
        </Button>
      </form>
      {failed ? (
        <span role="alert" className="text-[13px] text-destructive">
          <Trans>No address found for this CEP.</Trans>
        </span>
      ) : null}
    </li>
  );
}

/**
 * The companies on a sketch of Brazil: a count at the middle of each state, and a pin where an address gave a
 * point. A company with no place is never left out: it waits in its own box, where a CEP puts it on the map.
 */
export function DiscoveryMap({
  candidates,
  selected,
  onSelect,
  onLocate,
}: {
  candidates: Candidate[];
  selected: BrazilStateCode | undefined;
  onSelect: (state: BrazilStateCode | undefined) => void;
  onLocate: (id: string, postalCode: string) => Promise<void>;
}) {
  const { t } = useLingui();
  const pins: MapPin[] = candidates.filter(hasPoint).map((candidate) => ({
    latitude: candidate.location?.latitude as number,
    longitude: candidate.location?.longitude as number,
    label: candidate.name,
  }));
  const counts = new Map<BrazilStateCode, number>();
  for (const candidate of candidates) {
    const state = stateOfCandidate(candidate);
    if (state && !hasPoint(candidate)) counts.set(state, (counts.get(state) ?? 0) + 1);
  }
  const markers: MapMarker[] = [...counts].map(([state, count]) => ({
    state,
    count,
    label: count === 1 ? t`${state}: ${count} company` : t`${state}: ${count} companies`,
  }));
  const unplaced = candidates.filter(isUnplaced);

  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-start">
      <BrazilMap
        label={t`Map of the companies found`}
        pins={pins}
        markers={markers}
        selected={selected}
        onSelect={onSelect}
        highlight={selected}
        className="h-[26rem] w-full max-w-md shrink-0 text-foreground"
      />
      {unplaced.length > 0 ? (
        <section className="flex min-w-0 flex-1 flex-col gap-1 rounded-xl border border-dashed border-border px-4 py-3">
          <h3 className="flex items-center gap-2 text-sm font-medium">
            <MapPinOff aria-hidden="true" className="size-4 text-muted-foreground" />
            {t`No location · ${unplaced.length}`}
          </h3>
          <ul className="divide-y divide-border">
            {unplaced.map((candidate) => (
              <UnplacedRow key={candidate.id} candidate={candidate} onLocate={onLocate} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
