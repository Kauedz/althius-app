import type { MouseEvent } from "react";
import {
  BRAZIL_STATE_CENTERS,
  BRAZIL_STATE_PATHS,
  BRAZIL_VIEW_BOX,
  type BrazilStateCode,
  projectBrazil,
} from "../../lib/maps/brazil-states";

/** A company on the map: where it is, and a name for screen readers. */
export type MapPin = { id: string; latitude: number; longitude: number; label: string };

/** The pointer over a pin, relative to the map, so a card can follow it. */
export type PinHover = { id: string; x: number; y: number };

/** How many companies are in a state: a state with one is shaded, can be hovered and can be picked. */
export type MapMarker = {
  state: BrazilStateCode;
  count: number;
  label: string;
  /** Draw the count: not needed where every company has its own pin. */
  showCount?: boolean;
};

/** The pointer over a state, relative to the map, so a card can follow it. */
export type MapHover = { state: BrazilStateCode; x: number; y: number };

/** The two-letter code when it names a Brazilian state, whatever the case; otherwise undefined. */
export function stateCodeOf(value: string | undefined | null): BrazilStateCode | undefined {
  const code = (value ?? "").trim().toUpperCase();
  return code in BRAZIL_STATE_PATHS ? (code as BrazilStateCode) : undefined;
}

/** The fill of a state: the more companies, the deeper the ink. It reads the theme, so it follows light and dark. */
function fillOf(count: number, picked: boolean, hovered: boolean): string {
  if (picked) return "fill-primary";
  if (hovered) return "fill-primary/45";
  if (count >= 10) return "fill-primary/35";
  if (count >= 4) return "fill-primary/25";
  if (count >= 1) return "fill-primary/15";
  return "fill-muted";
}

/**
 * Brazil by state, drawn from the real outlines (IBGE). A state with companies is shaded by how many, shows its count,
 * reports the pointer over it and can be picked; the others stay quiet.
 */
export function BrazilMap({
  highlight,
  pins = [],
  markers = [],
  selected,
  hovered,
  onSelect,
  onHover,
  onPinHover,
  onPinClick,
  label,
  className,
}: {
  /** A state to fill in. */
  highlight?: BrazilStateCode | undefined;
  pins?: MapPin[];
  markers?: MapMarker[];
  /** The state picked, drawn in ink. */
  selected?: BrazilStateCode | undefined;
  /** The state under the pointer. */
  hovered?: BrazilStateCode | undefined;
  onSelect?: ((state: BrazilStateCode | undefined) => void) | undefined;
  /** Told where the pointer is while it is over a state with companies, and `undefined` when it leaves. */
  onHover?: ((hover: MapHover | undefined) => void) | undefined;
  /** Told where the pointer is while it is over a pin, and `undefined` when it leaves. */
  onPinHover?: ((hover: PinHover | undefined) => void) | undefined;
  onPinClick?: ((id: string) => void) | undefined;
  /** What the picture is for, for screen readers. */
  label: string;
  className?: string;
}) {
  const byState = new Map(markers.map((marker) => [marker.state, marker]));

  function report(state: BrazilStateCode, event: MouseEvent<SVGPathElement>) {
    const box = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
    if (!box) return;
    onHover?.({ state, x: event.clientX - box.left, y: event.clientY - box.top });
  }

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={BRAZIL_VIEW_BOX}
      className={className}
      preserveAspectRatio="xMidYMid meet"
    >
      <g transform="scale(1,-1)" className="drop-shadow-sm">
        {(Object.keys(BRAZIL_STATE_PATHS) as BrazilStateCode[]).map((code) => {
          const marker = byState.get(code);
          const picked = code === selected;
          const filled = code === highlight || picked;
          const strokeClass =
            picked || code === highlight ? "stroke-primary" : "stroke-foreground/25";
          const fillClass =
            code === highlight && !marker
              ? "fill-primary/20"
              : fillOf(marker?.count ?? 0, picked, code === hovered);
          const className = `${strokeClass} ${fillClass} ${
            marker ? "cursor-pointer outline-none transition-colors" : ""
          }`;
          const common = {
            d: BRAZIL_STATE_PATHS[code],
            className,
            strokeWidth: filled ? 1.5 : 1,
            strokeLinejoin: "round" as const,
            vectorEffect: "non-scaling-stroke" as const,
          };
          if (!marker) return <path key={code} {...common} />;
          const select = () => onSelect?.(picked ? undefined : code);
          return (
            // biome-ignore lint/a11y/useSemanticElements: an SVG path cannot be a <button>
            <path
              key={code}
              {...common}
              role="button"
              tabIndex={0}
              aria-label={marker.label}
              aria-pressed={picked}
              onClick={select}
              onMouseEnter={(event) => report(code, event)}
              onMouseMove={(event) => report(code, event)}
              onMouseLeave={() => onHover?.(undefined)}
              onFocus={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                const frame = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
                if (!frame) return;
                onHover?.({
                  state: code,
                  x: box.left + box.width / 2 - frame.left,
                  y: box.top + box.height / 2 - frame.top,
                });
              }}
              onBlur={() => onHover?.(undefined)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  select();
                }
              }}
            />
          );
        })}
      </g>
      {markers
        .filter((marker) => marker.showCount !== false)
        .map((marker) => {
          const { x, y } = BRAZIL_STATE_CENTERS[marker.state];
          return (
            <text
              key={marker.state}
              x={x}
              y={y}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={1500}
              fontWeight={600}
              className={`pointer-events-none select-none ${
                marker.state === selected ? "fill-primary-foreground" : "fill-primary"
              }`}
            >
              {marker.count}
            </text>
          );
        })}
      {pins.map((pin) => {
        const { x, y } = projectBrazil(pin.latitude, pin.longitude);
        const report = (event: MouseEvent<SVGGElement>) => {
          const box = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
          if (box)
            onPinHover?.({ id: pin.id, x: event.clientX - box.left, y: event.clientY - box.top });
        };
        const open = () => onPinClick?.(pin.id);
        return (
          // biome-ignore lint/a11y/useSemanticElements: an SVG group cannot be a <button>
          <g
            key={pin.id}
            transform={`translate(${x} ${y})`}
            role="button"
            tabIndex={0}
            aria-label={pin.label}
            className="cursor-pointer outline-none"
            onClick={open}
            onMouseEnter={report}
            onMouseMove={report}
            onMouseLeave={() => onPinHover?.(undefined)}
            onFocus={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              const frame = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
              if (frame) {
                onPinHover?.({
                  id: pin.id,
                  x: box.left + box.width / 2 - frame.left,
                  y: box.top + box.height / 2 - frame.top,
                });
              }
            }}
            onBlur={() => onPinHover?.(undefined)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                open();
              }
            }}
          >
            {/* A thin pin: a slender stem down to the place and a small head, so many can be seen at once. */}
            <circle cy="-1000" r="900" className="fill-transparent" />
            <line y2="-1900" className="stroke-primary" strokeWidth="130" strokeLinecap="round" />
            <circle
              cy="-2200"
              r="520"
              className="fill-background stroke-primary"
              strokeWidth="190"
            />
            <circle cy="-2200" r="170" className="fill-primary" />
          </g>
        );
      })}
    </svg>
  );
}
