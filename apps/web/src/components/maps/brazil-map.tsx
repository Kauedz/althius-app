import { useId } from "react";
import {
  BRAZIL_STATE_CENTERS,
  BRAZIL_STATE_PATHS,
  BRAZIL_VIEW_BOX,
  type BrazilStateCode,
  projectBrazil,
} from "../../lib/maps/brazil-states";

export type MapPin = { latitude: number; longitude: number; label?: string };

/** A count placed at the middle of a state: how many companies are there. */
export type MapMarker = { state: BrazilStateCode; count: number; label: string };

/** The two-letter code when it names a Brazilian state, whatever the case; otherwise undefined. */
export function stateCodeOf(value: string | undefined | null): BrazilStateCode | undefined {
  const code = (value ?? "").trim().toUpperCase();
  return code in BRAZIL_STATE_PATHS ? (code as BrazilStateCode) : undefined;
}

/**
 * Brazil by state, drawn like a pencil sketch: the outlines are the real ones (IBGE) and a small wobble in the line
 * makes them look hand drawn. It reads its colors from the theme, so it follows light and dark.
 */
export function BrazilMap({
  highlight,
  pins = [],
  markers = [],
  selected,
  onSelect,
  label,
  className,
}: {
  /** A state to fill in. */
  highlight?: BrazilStateCode | undefined;
  pins?: MapPin[];
  /** Counts per state; a state with one can be picked. */
  markers?: MapMarker[];
  /** The state picked, drawn in ink. */
  selected?: BrazilStateCode | undefined;
  onSelect?: ((state: BrazilStateCode | undefined) => void) | undefined;
  /** What the picture is for, for screen readers. */
  label: string;
  className?: string;
}) {
  const filterId = useId();
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={BRAZIL_VIEW_BOX}
      className={className}
      preserveAspectRatio="xMidYMid meet"
    >
      <defs>
        <filter id={filterId} x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="2" seed="7" />
          <feDisplacementMap in="SourceGraphic" scale="420" />
        </filter>
      </defs>
      <g transform="scale(1,-1)" filter={`url(#${filterId})`}>
        {(Object.keys(BRAZIL_STATE_PATHS) as BrazilStateCode[]).map((code) => (
          <path
            key={code}
            d={BRAZIL_STATE_PATHS[code]}
            className={code === highlight ? "fill-primary/20" : "fill-muted"}
            stroke="currentColor"
            strokeOpacity={code === highlight ? 0.9 : 0.35}
            strokeWidth={code === highlight ? 260 : 180}
            strokeLinejoin="round"
          />
        ))}
      </g>
      {pins.map((pin) => {
        const { x, y } = projectBrazil(pin.latitude, pin.longitude);
        return (
          <g key={`${pin.latitude},${pin.longitude}`} transform={`translate(${x} ${y})`}>
            {pin.label ? <title>{pin.label}</title> : null}
            <circle r="900" className="fill-background" stroke="currentColor" strokeWidth="260" />
            <circle r="380" fill="currentColor" />
          </g>
        );
      })}
      {markers.map((marker) => {
        const { x, y } = BRAZIL_STATE_CENTERS[marker.state];
        const picked = marker.state === selected;
        const radius = 1100 + Math.sqrt(marker.count) * 420;
        const select = () => onSelect?.(picked ? undefined : marker.state);
        return (
          // biome-ignore lint/a11y/useSemanticElements: an SVG group cannot be a <button>
          <g
            key={marker.state}
            transform={`translate(${x} ${y})`}
            role="button"
            tabIndex={0}
            aria-label={marker.label}
            aria-pressed={picked}
            className="cursor-pointer outline-none"
            onClick={select}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                select();
              }
            }}
          >
            <circle
              r={radius}
              className={picked ? "fill-foreground" : "fill-background"}
              stroke="currentColor"
              strokeWidth="260"
            />
            <text
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={radius * 1.1}
              className={picked ? "fill-background" : "fill-foreground"}
            >
              {marker.count}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
