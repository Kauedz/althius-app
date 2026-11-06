import { useId } from "react";
import {
  BRAZIL_STATE_PATHS,
  BRAZIL_VIEW_BOX,
  type BrazilStateCode,
  projectBrazil,
} from "../../lib/maps/brazil-states";

export type MapPin = { latitude: number; longitude: number; label?: string };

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
  label,
  className,
}: {
  /** A state to fill in. */
  highlight?: BrazilStateCode | undefined;
  pins?: MapPin[];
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
    </svg>
  );
}
