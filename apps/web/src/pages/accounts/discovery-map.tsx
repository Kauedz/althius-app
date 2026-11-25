import type { Candidate } from "@althius/contracts";
import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { BrazilMap } from "../../components/maps/brazil-map";
import type { StreetPin, StreetPinHover } from "../../components/maps/street-map";
import { StreetMap } from "../../components/maps/street-map";
import { CompanyMark } from "./account-parts";
import { CandidateWhy } from "./candidate-evidence";
import { addressOf, Rating } from "./candidate-facts";
import type { CandidateActions } from "./company-panel";
import { DecisionButtons } from "./company-panel";

/** How long the card stays once the pointer leaves the pin, so it can be reached. */
const LINGER_MS = 250;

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
  const outerRef = useRef<HTMLDivElement>(null);
  const fallbackWrapRef = useRef<HTMLDivElement>(null);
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

  const handlePinHover = (next: StreetPinHover | undefined) => {
    if (!next) return leave();
    stay();
    setHover(next);
    onHover(next.id);
  };

  const handleFallbackPinHover = (next: StreetPinHover | undefined) => {
    if (!next) return leave();
    const outer = outerRef.current?.getBoundingClientRect();
    const svg = fallbackWrapRef.current?.querySelector("svg")?.getBoundingClientRect();
    if (outer && svg) {
      handlePinHover({
        id: next.id,
        x: next.x + (svg.left - outer.left),
        y: next.y + (svg.top - outer.top),
      });
      return;
    }
    handlePinHover(next);
  };

  return (
    <div ref={outerRef} className="relative size-full bg-muted/30">
      <StreetMap
        pins={pins}
        active={active}
        focus={focus}
        inset={inset}
        label={t`Map of the companies found`}
        onPinHover={handlePinHover}
        onPinClick={onOpen}
        fallback={
          <div
            ref={fallbackWrapRef}
            style={inset > 0 ? { paddingLeft: inset + 24 } : undefined}
            className="flex size-full items-center justify-center bg-muted/20 p-6"
          >
            <BrazilMap
              pins={pins}
              onPinHover={handleFallbackPinHover}
              onPinClick={onOpen}
              label={t`Map of the companies found`}
              className="max-h-full w-full max-w-2xl"
            />
          </div>
        }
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
