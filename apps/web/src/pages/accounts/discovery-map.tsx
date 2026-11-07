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
  type PinHover,
  stateCodeOf,
} from "../../components/maps/brazil-map";
import type { BrazilStateCode } from "../../lib/maps/brazil-states";
import { useCityPoints } from "../../lib/places/use-city-points";
import { CompanyMark } from "./account-parts";
import { CandidateWhy } from "./candidate-evidence";

const hasPoint = (candidate: Candidate) =>
  candidate.location?.latitude !== undefined && candidate.location?.longitude !== undefined;

/** The state a candidate is in, when its address says one. */
export const stateOfCandidate = (candidate: Candidate) => stateCodeOf(candidate.location?.state);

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

/** What is under the pointer on a pin: the company itself, its place, what it does and the signal that brought it. */
function PinCard({ hover, company }: { hover: PinHover; company: Candidate }) {
  const place = [company.location?.city, company.location?.state].filter(Boolean).join(" - ");
  return (
    <div
      role="tooltip"
      style={{ left: hover.x + 14, top: hover.y + 14 }}
      className="pointer-events-none absolute z-10 w-64 rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-lg"
    >
      <div className="flex items-center gap-2.5">
        <CompanyMark name={company.name} domain={company.domain} className="size-8 text-xs" />
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium">{company.name}</span>
          {company.domain ? (
            <span className="truncate text-xs text-muted-foreground">{company.domain}</span>
          ) : null}
        </div>
      </div>
      <dl className="mt-2 flex flex-col gap-0.5 text-[13px] text-muted-foreground">
        {place ? <dd>{place}</dd> : null}
        {company.segment ? <dd>{company.segment}</dd> : null}
        {company.evidence ? (
          <dd className="text-foreground">
            <CandidateWhy candidate={company} />
          </dd>
        ) : null}
      </dl>
    </div>
  );
}

/**
 * The companies on the map of Brazil: a pin on each one's city (or exact point) that shows the company when the pointer
 * is over it and opens it on a click, and each state shaded by how many are in it. A company with no place is never
 * left out: it is listed under the map, where a CEP puts it on it.
 */
export function DiscoveryMap({
  candidates,
  selected,
  onSelect,
  onOpen,
  onLocate,
}: {
  candidates: Candidate[];
  selected: BrazilStateCode | undefined;
  onSelect: (state: BrazilStateCode | undefined) => void;
  /** Opens a company, from its pin. */
  onOpen: (id: string) => void;
  onLocate: (id: string, postalCode: string) => Promise<void>;
}) {
  const { t } = useLingui();
  const cityPoint = useCityPoints();
  const [hover, setHover] = useState<MapHover | undefined>(undefined);
  const [pinHover, setPinHover] = useState<PinHover | undefined>(undefined);

  // Where each company sits: its exact point when an address gave one, otherwise the middle of its city.
  const placed = candidates.flatMap((candidate) => {
    const point = hasPoint(candidate)
      ? {
          latitude: candidate.location?.latitude as number,
          longitude: candidate.location?.longitude as number,
        }
      : cityPoint(candidate.location?.city, candidate.location?.state);
    return point ? [{ candidate, ...point }] : [];
  });
  // Companies in one city would sit on top of each other: they are spread a pin's width apart.
  const seen = new Map<string, number>();
  const pins: MapPin[] = placed.map(({ candidate, latitude, longitude }) => {
    const key = `${latitude},${longitude}`;
    const index = seen.get(key) ?? 0;
    seen.set(key, index + 1);
    const angle = index * 2.4;
    const spread = index === 0 ? 0 : 0.9 * Math.sqrt(index);
    return {
      id: candidate.id,
      latitude: latitude + Math.sin(angle) * spread * 0.25,
      longitude: longitude + Math.cos(angle) * spread * 0.25,
      label: candidate.name,
    };
  });
  const pinned = new Set(placed.map(({ candidate }) => candidate.id));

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
      // The count is shown only for companies the pins do not already show.
      showCount: companies.some((company) => !pinned.has(company.id)),
    };
  });
  const unplaced = candidates.filter(
    (candidate) => !pinned.has(candidate.id) && !stateOfCandidate(candidate),
  );
  const hovered = candidates.find((candidate) => candidate.id === pinHover?.id);

  const onMap = candidates.length - unplaced.length;

  return (
    <section className="mx-auto flex w-full max-w-3xl flex-col items-center gap-3 rounded-2xl border border-border bg-card/40 p-4 sm:p-6">
      <p className="text-sm text-muted-foreground">
        {onMap === 1 ? t`${onMap} company on the map` : t`${onMap} companies on the map`}
      </p>
      <div className="relative w-full max-w-xl">
        <BrazilMap
          label={t`Map of the companies found`}
          pins={pins}
          markers={markers}
          selected={selected}
          hovered={hover?.state}
          onSelect={onSelect}
          onHover={setHover}
          onPinHover={setPinHover}
          onPinClick={onOpen}
          className="mx-auto h-[28rem] w-full text-primary sm:h-[34rem]"
        />
        {pinHover && hovered ? (
          <PinCard hover={pinHover} company={hovered} />
        ) : hover ? (
          <StateCard hover={hover} companies={inState.get(hover.state) ?? []} />
        ) : null}
      </div>
      {unplaced.length > 0 ? (
        <details className="w-full rounded-xl border border-dashed border-border px-4 py-2">
          <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium">
            <MapPinOff aria-hidden="true" className="size-4 text-muted-foreground" />
            {t`No location · ${unplaced.length}`}
          </summary>
          <ul className="divide-y divide-border">
            {unplaced.map((candidate) => (
              <UnplacedRow key={candidate.id} candidate={candidate} onLocate={onLocate} />
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
