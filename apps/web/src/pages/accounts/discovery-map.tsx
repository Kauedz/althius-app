import type { Candidate } from "@althius/contracts";
import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useMemo, useRef, useState } from "react";
import { StreetMap, type StreetPin, type StreetPinHover } from "../../components/maps/street-map";
import { useCityPoints } from "../../lib/places/use-city-points";
import { CompanyMark } from "./account-parts";
import { CandidateWhy } from "./candidate-evidence";
import { addressOf, Rating } from "./candidate-facts";
import { type CandidateActions, DecisionButtons } from "./company-panel";

/** How long the card stays once the pointer leaves the pin, so it can be reached. */
const LINGER_MS = 250;

/**
 * Where each company sits: its exact point when its address gave one, otherwise the middle of its city. Companies of
 * one city with no exact point would sit on top of each other, so they are spread a little apart.
 */
export function usePins(candidates: Candidate[]): {
  pins: StreetPin[];
  pinned: ReadonlySet<string>;
} {
  const cityPoint = useCityPoints();
  return useMemo(() => {
    const seen = new Map<string, number>();
    const pins = candidates.flatMap((candidate): StreetPin[] => {
      const { latitude, longitude, city, state } = candidate.location ?? {};
      if (latitude !== undefined && longitude !== undefined) {
        return [{ id: candidate.id, latitude, longitude, label: candidate.name }];
      }
      const point = cityPoint(city, state);
      if (!point) return [];
      const key = `${point.latitude},${point.longitude}`;
      const index = seen.get(key) ?? 0;
      seen.set(key, index + 1);
      const angle = index * 2.4;
      const spread = index === 0 ? 0 : 0.004 * Math.sqrt(index);
      return [
        {
          id: candidate.id,
          latitude: point.latitude + Math.sin(angle) * spread,
          longitude: point.longitude + Math.cos(angle) * spread,
          label: candidate.name,
        },
      ];
    });
    return { pins, pinned: new Set(pins.map((pin) => pin.id)) };
  }, [candidates, cityPoint]);
}

/** The company under the pointer: logo, name, rating, address and why, with what to do with it. */
function PinCard({
  hover,
  company,
  actions,
  onOpen,
  onEnter,
  onLeave,
}: {
  hover: StreetPinHover;
  company: Candidate;
  actions: CandidateActions;
  onOpen: () => void;
  onEnter: () => void;
  onLeave: () => void;
}) {
  const address = addressOf(company);
  // Near the top edge the card opens below the pin, elsewhere above it.
  const below = hover.y < 260;
  return (
    <div
      role="dialog"
      aria-label={company.name}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      style={{
        left: `clamp(8px, ${hover.x}px - 9rem, calc(100% - 18rem - 8px))`,
        top: hover.y,
        transform: below ? "translateY(12px)" : "translateY(calc(-100% - 26px))",
      }}
      className="absolute z-20 flex w-72 flex-col gap-2.5 rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-lg"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <CompanyMark name={company.name} domain={company.domain} className="size-9" />
        <div className="flex min-w-0 flex-col">
          <button
            type="button"
            onClick={onOpen}
            className="truncate text-left text-sm font-medium hover:underline"
          >
            {company.name}
          </button>
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <Rating candidate={company} />
            <span className="truncate">{company.profile?.category ?? company.segment}</span>
          </span>
        </div>
      </div>
      {address ? <p className="text-xs text-muted-foreground">{address}</p> : null}
      {company.evidence ? (
        <p className="text-xs">
          <CandidateWhy candidate={company} />
        </p>
      ) : null}
      <DecisionButtons {...actions} />
      <Button size="xs" variant="link" className="self-start px-0" onClick={onOpen}>
        <Trans>See details</Trans>
      </Button>
    </div>
  );
}

/**
 * The street map of the companies found, a thin pin on each. The pointer over a pin shows the company and what to do
 * with it; a click opens it in the panel.
 */
export function DiscoveryMap({
  candidates,
  pins,
  active,
  focus,
  inset,
  actionsOf,
  onOpen,
  onHover,
}: {
  candidates: Candidate[];
  pins: StreetPin[];
  active: string | undefined;
  /** The company opened, which the map flies to. */
  focus: string | undefined;
  /** Room kept free on the left for the panel over the map. */
  inset: number;
  actionsOf: (candidate: Candidate) => CandidateActions;
  onOpen: (id: string) => void;
  onHover: (id: string | undefined) => void;
}) {
  const { t } = useLingui();
  const [hover, setHover] = useState<StreetPinHover | undefined>(undefined);
  const leaving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stay = () => clearTimeout(leaving.current);
  const leave = () => {
    stay();
    leaving.current = setTimeout(() => {
      setHover(undefined);
      onHover(undefined);
    }, LINGER_MS);
  };
  useEffect(() => stay, []);
  const company = candidates.find((candidate) => candidate.id === hover?.id);

  return (
    <div className="relative size-full">
      <StreetMap
        pins={pins}
        active={active}
        focus={focus}
        inset={inset}
        label={t`Map of the companies found`}
        onPinHover={(next) => {
          if (!next) return leave();
          stay();
          setHover(next);
          onHover(next.id);
        }}
        onPinClick={onOpen}
        fallback={t`This browser can't show the map. The companies are all in the list.`}
      />
      {hover && company ? (
        <PinCard
          hover={hover}
          company={company}
          actions={actionsOf(company)}
          onOpen={() => {
            setHover(undefined);
            onOpen(company.id);
          }}
          onEnter={stay}
          onLeave={leave}
        />
      ) : null}
    </div>
  );
}
