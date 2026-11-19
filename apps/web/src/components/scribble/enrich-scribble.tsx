import { Ink, ring, tierForSize } from "./primitives";

export function EnrichScribble({ size = 16 }: { size?: number }) {
  const tier = tierForSize(size);
  const pen = tier === "sm" ? 6 : 5;
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden="true"
      data-mark="enrich"
      className="shrink-0 overflow-visible text-foreground select-none"
      style={{ width: size, height: size }}
    >
      <Ink points={ring(38, 38, 25)} tier={tier} width={pen} seed={91} color="currentColor" />
      <Ink
        points={[
          [57, 57],
          [84, 84],
        ]}
        tier={tier}
        width={pen * 1.3}
        seed={92}
        color="currentColor"
      />
      <Ink
        points={[
          [38, 29],
          [38, 47],
        ]}
        tier={tier}
        width={pen * 0.8}
        seed={93}
        color="currentColor"
      />
      <Ink
        points={[
          [29, 38],
          [47, 38],
        ]}
        tier={tier}
        width={pen * 0.8}
        seed={94}
        color="currentColor"
      />
    </svg>
  );
}
