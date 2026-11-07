import type { Candidate } from "@althius/contracts";
import { BRAZIL_STATES } from "@althius/contracts";
import { Button, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { MapPinOff } from "lucide-react";
import { type FormEvent, useState } from "react";
import {
  BrazilMap,
  type MapHover,
  type MapMarker,
  type MapPin,
  stateCodeOf,
} from "../../components/maps/brazil-map";
import type { BrazilStateCode } from "../../lib/maps/brazil-states";
import { CompanyMark } from "./account-parts";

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

const TOOLTIP_ROWS = 6;

/** What is under the pointer: the state and the companies in it, each with its city. */
function StateCard({ hover, companies }: { hover: MapHover; companies: Candidate[] }) {
  const { t } = useLingui();
  const name = BRAZIL_STATES.find((state) => state.code === hover.state)?.name ?? hover.state;
  const rest = companies.length - TOOLTIP_ROWS;
  return (
    <div
      role="tooltip"
      style={{ left: hover.x + 14, top: hover.y + 14 }}
      className="pointer-events-none absolute z-10 w-64 rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-lg"
    >
      <p className="mb-2 flex items-baseline justify-between text-sm font-medium">
        {name}
        <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-semibold text-primary">
          {companies.length}
        </span>
      </p>
      <ul className="flex flex-col gap-1.5">
        {companies.slice(0, TOOLTIP_ROWS).map((company) => (
          <li key={company.id} className="flex items-center gap-2 text-[13px]">
            <CompanyMark
              name={company.name}
              domain={company.domain}
              className="size-5 text-[10px]"
            />
            <span className="min-w-0 flex-1 truncate">{company.name}</span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {company.location?.city ?? company.location?.state}
            </span>
          </li>
        ))}
      </ul>
      {rest > 0 ? <p className="mt-1.5 text-xs text-muted-foreground">{t`+${rest} more`}</p> : null}
    </div>
  );
}

/**
 * The companies on the map of Brazil: each state is shaded by how many are in it, and the pointer over one shows who
 * they are and where. A company with no place is never left out: it waits in its own box, where a CEP puts it on the map.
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
  const [hover, setHover] = useState<MapHover | undefined>(undefined);
  const pins: MapPin[] = candidates.filter(hasPoint).map((candidate) => ({
    latitude: candidate.location?.latitude as number,
    longitude: candidate.location?.longitude as number,
    label: candidate.name,
  }));
  const inState = new Map<BrazilStateCode, Candidate[]>();
  for (const candidate of candidates) {
    const state = stateOfCandidate(candidate);
    if (state) inState.set(state, [...(inState.get(state) ?? []), candidate]);
  }
  const markers: MapMarker[] = [...inState].map(([state, companies]) => {
    const count = companies.length;
    return {
      state,
      count,
      label: count === 1 ? t`${state}: ${count} company` : t`${state}: ${count} companies`,
    };
  });
  const unplaced = candidates.filter(isUnplaced);

  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-start">
      <div className="relative w-full max-w-2xl shrink-0">
        <BrazilMap
          label={t`Map of the companies found`}
          pins={pins}
          markers={markers}
          selected={selected}
          hovered={hover?.state}
          onSelect={onSelect}
          onHover={setHover}
          className="h-[28rem] sm:h-[32rem] w-full text-primary"
        />
        {hover ? <StateCard hover={hover} companies={inState.get(hover.state) ?? []} /> : null}
      </div>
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
