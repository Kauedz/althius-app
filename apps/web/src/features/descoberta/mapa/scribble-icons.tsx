import type { ReactNode } from "react";
import { useId } from "react";
import type { Point } from "../../../components/scribble/primitives";
import { Colored, Ink, ring, tierForSize } from "../../../components/scribble/primitives";

function ScribbleBox({
  name,
  size,
  className,
  children,
}: {
  name: string;
  size: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden="true"
      data-scribble={name}
      className={className ?? "shrink-0 overflow-visible select-none"}
      style={{ width: size, height: size }}
    >
      {children}
    </svg>
  );
}

const uid = (prefix: string, raw: string) => `${prefix}-${raw.replace(/[^a-zA-Z0-9_-]/g, "")}`;

const PIN_DROP: Point[] = [
  [50, 10],
  [66, 14],
  [77, 26],
  [80, 41],
  [74, 58],
  [61, 76],
  [50, 91],
  [39, 76],
  [26, 58],
  [20, 41],
  [23, 26],
  [34, 14],
];

const RADAR_RING: Point[] = ring(50, 50, 38, 0, 360, 18);

const RADAR_SWEEP: Point[] = [
  [50, 50],
  [74, 28],
];

const ROUTE_PATH: Point[] = [
  [20, 78],
  [24, 58],
  [42, 54],
  [58, 46],
  [72, 34],
  [80, 22],
];

const ROUTE_DOT_A: Point[] = [
  [14, 78],
  [20, 72],
  [26, 78],
  [20, 84],
];

const ROUTE_DOT_B: Point[] = [
  [74, 22],
  [80, 16],
  [86, 22],
  [80, 28],
];

const BAR_1: Point[] = [
  [14, 62],
  [30, 62],
  [30, 86],
  [14, 86],
];
const BAR_2: Point[] = [
  [42, 38],
  [58, 38],
  [58, 86],
  [42, 86],
];
const BAR_3: Point[] = [
  [70, 18],
  [86, 18],
  [86, 86],
  [70, 86],
];

/** Hand-drawn pin icon in Althius scribble style. */
export function PinScribbleIcon({ size = 18, className }: { size?: number; className?: string }) {
  const id = uid("map-pin", useId());
  return (
    <ScribbleBox name="map-pin" size={size} className={className}>
      <Colored
        id={id}
        shape={PIN_DROP}
        color="currentColor"
        tier={tierForSize(size)}
        seed={101}
        angle={-42}
      />
      <circle cx="50" cy="40" r="10" fill="var(--panel)" />
    </ScribbleBox>
  );
}

/** Hand-drawn radar icon in Althius scribble style. */
export function RadarScribbleIcon({ size = 18, className }: { size?: number; className?: string }) {
  const tier = tierForSize(size);
  const strokeWidth = tier === "sm" ? 8 : 5;
  return (
    <ScribbleBox name="map-radar" size={size} className={className}>
      <Ink points={RADAR_RING} color="currentColor" tier={tier} width={strokeWidth} seed={203} />
      <Ink points={RADAR_SWEEP} color="currentColor" tier={tier} width={strokeWidth} seed={211} />
      <circle cx="50" cy="50" r="7" fill="currentColor" />
    </ScribbleBox>
  );
}

/** Hand-drawn route icon in Althius scribble style. */
export function RouteScribbleIcon({ size = 18, className }: { size?: number; className?: string }) {
  const idA = uid("route-a", useId());
  const idB = uid("route-b", useId());
  const tier = tierForSize(size);
  const strokeWidth = tier === "sm" ? 8 : 5;
  return (
    <ScribbleBox name="map-route" size={size} className={className}>
      <Ink points={ROUTE_PATH} color="currentColor" tier={tier} width={strokeWidth} seed={307} />
      <Colored
        id={idA}
        shape={ROUTE_DOT_A}
        color="currentColor"
        tier={tier}
        seed={311}
        angle={35}
      />
      <Colored
        id={idB}
        shape={ROUTE_DOT_B}
        color="currentColor"
        tier={tier}
        seed={313}
        angle={35}
      />
    </ScribbleBox>
  );
}

/** Hand-drawn analysis bars icon for "Resumos das Análises". */
export function AnalysisScribbleIcon({
  size = 18,
  className,
}: {
  size?: number;
  className?: string;
}) {
  const id1 = uid("bar1", useId());
  const id2 = uid("bar2", useId());
  const id3 = uid("bar3", useId());
  const tier = tierForSize(size);
  return (
    <ScribbleBox name="map-analysis" size={size} className={className}>
      <Colored id={id1} shape={BAR_1} color="currentColor" tier={tier} seed={401} angle={-35} />
      <Colored id={id2} shape={BAR_2} color="currentColor" tier={tier} seed={409} angle={-35} />
      <Colored id={id3} shape={BAR_3} color="currentColor" tier={tier} seed={419} angle={-35} />
    </ScribbleBox>
  );
}
