import { cn } from "@althius/ui-web";
import type { Point } from "../../components/scribble/primitives";
import { curve, Ink, ring, seeded, tierForSize } from "../../components/scribble/primitives";

export type SocialLinkKind = "website" | "linkedin" | "instagram" | "facebook" | "x";

const UNDERLINE_POINTS: readonly Point[] = (() => {
  const rand = seeded(47);
  return [
    [2, 7 + rand() * 1.4],
    [26, 4.8 + rand() * 1.6],
    [54, 6.2 + rand() * 1.6],
    [79, 4.6 + rand() * 1.5],
    [98, 6.8 + rand() * 1.4],
  ];
})();

const UNDERLINE_WASH_POINTS: readonly Point[] = (() => {
  const rand = seeded(83);
  return [
    [6, 9.2 + rand() * 1.2],
    [35, 7.6 + rand() * 1.2],
    [68, 8.8 + rand() * 1.2],
    [95, 7.9 + rand() * 1.2],
  ];
})();

/** Hand-drawn brand underline ("grifo") beneath titles in Althius style. */
export function ScribbleUnderline({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 12"
      preserveAspectRatio="none"
      className={cn("pointer-events-none block h-2 w-full overflow-visible select-none", className)}
    >
      <path
        d={curve(UNDERLINE_POINTS, false)}
        fill="none"
        stroke="var(--primary)"
        strokeWidth={2.4}
        strokeLinecap="round"
      />
      <path
        d={curve(UNDERLINE_WASH_POINTS, false)}
        fill="none"
        stroke="var(--brand-warm)"
        strokeWidth={1.5}
        strokeLinecap="round"
        opacity={0.55}
      />
    </svg>
  );
}

/** Hand-drawn scribble filter funnel icon for the Descoberta filter rail. */
export function FilterScribbleIcon({
  size = 16,
  className,
}: {
  size?: number;
  className?: string;
}) {
  const tier = tierForSize(size);
  const pen = tier === "sm" ? 6.5 : 5;
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden="true"
      className={cn("shrink-0 overflow-visible select-none", className)}
      style={{ width: size, height: size }}
    >
      <Ink
        points={[
          [14, 22],
          [86, 22],
          [58, 54],
          [58, 82],
          [42, 74],
          [42, 54],
          [14, 22],
        ]}
        tier={tier}
        width={pen}
        seed={104}
        color="currentColor"
      />
    </svg>
  );
}

/** Hand-drawn scribble list/tag icon for Lista and Etiquetas actions. */
export function ListScribbleIcon({ size = 15, className }: { size?: number; className?: string }) {
  const tier = tierForSize(size);
  const pen = tier === "sm" ? 6.5 : 5;
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden="true"
      className={cn("shrink-0 overflow-visible select-none", className)}
      style={{ width: size, height: size }}
    >
      <Ink
        points={[
          [16, 28],
          [84, 28],
        ]}
        tier={tier}
        width={pen}
        seed={201}
        color="currentColor"
      />
      <Ink
        points={[
          [16, 52],
          [78, 52],
        ]}
        tier={tier}
        width={pen}
        seed={202}
        color="currentColor"
      />
      <Ink
        points={[
          [16, 76],
          [62, 76],
        ]}
        tier={tier}
        width={pen}
        seed={203}
        color="currentColor"
      />
    </svg>
  );
}

/**
 * Hand-drawn scribble icon for company web and social links (Site, LinkedIn, Instagram, Facebook, X).
 * Lit (`active = true`) when the company has that link; dimmed (`active = false`) otherwise.
 */
export function SocialScribbleIcon({
  kind,
  active = true,
  size = 16,
  className,
}: {
  kind: SocialLinkKind;
  active?: boolean;
  size?: number;
  className?: string;
}) {
  const tier = tierForSize(size);
  const pen = tier === "sm" ? 6.5 : 5;

  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden="true"
      data-social={kind}
      data-active={active ? "true" : "false"}
      className={cn(
        "shrink-0 overflow-visible transition-opacity duration-150 select-none",
        active ? "text-foreground opacity-100" : "text-muted-foreground opacity-25",
        className,
      )}
      style={{ width: size, height: size }}
    >
      {kind === "website" ? (
        <>
          <Ink points={ring(50, 50, 36)} tier={tier} width={pen} seed={301} color="currentColor" />
          <Ink
            points={[
              [15, 50],
              [85, 50],
            ]}
            tier={tier}
            width={pen * 0.85}
            seed={302}
            color="currentColor"
          />
          <Ink
            points={[
              [50, 14],
              [36, 50],
              [50, 86],
            ]}
            tier={tier}
            width={pen * 0.85}
            seed={303}
            color="currentColor"
          />
          <Ink
            points={[
              [50, 14],
              [64, 50],
              [50, 86],
            ]}
            tier={tier}
            width={pen * 0.85}
            seed={304}
            color="currentColor"
          />
        </>
      ) : null}

      {kind === "linkedin" ? (
        <>
          <Ink
            points={[
              [18, 16],
              [82, 16],
              [86, 22],
              [86, 80],
              [80, 86],
              [20, 86],
              [14, 80],
              [14, 22],
              [18, 16],
            ]}
            tier={tier}
            width={pen * 0.9}
            seed={311}
            color="currentColor"
          />
          <Ink
            points={[
              [33, 33],
              [33.5, 33.5],
            ]}
            tier={tier}
            width={pen * 1.3}
            seed={312}
            color="currentColor"
          />
          <Ink
            points={[
              [33, 46],
              [33, 72],
            ]}
            tier={tier}
            width={pen}
            seed={313}
            color="currentColor"
          />
          <Ink
            points={[
              [49, 72],
              [49, 47],
              [57, 45],
              [67, 49],
              [69, 58],
              [69, 72],
            ]}
            tier={tier}
            width={pen}
            seed={314}
            color="currentColor"
          />
        </>
      ) : null}

      {kind === "instagram" ? (
        <>
          <Ink
            points={[
              [26, 14],
              [74, 14],
              [86, 26],
              [86, 74],
              [74, 86],
              [26, 86],
              [14, 74],
              [14, 26],
              [26, 14],
            ]}
            tier={tier}
            width={pen}
            seed={321}
            color="currentColor"
          />
          <Ink points={ring(50, 52, 18)} tier={tier} width={pen} seed={322} color="currentColor" />
          <Ink
            points={[
              [72, 28],
              [73, 28.5],
            ]}
            tier={tier}
            width={pen * 1.25}
            seed={323}
            color="currentColor"
          />
        </>
      ) : null}

      {kind === "facebook" ? (
        <>
          <Ink points={ring(50, 50, 37)} tier={tier} width={pen} seed={331} color="currentColor" />
          <Ink
            points={[
              [60, 30],
              [51, 30],
              [46, 36],
              [46, 82],
            ]}
            tier={tier}
            width={pen * 1.05}
            seed={332}
            color="currentColor"
          />
          <Ink
            points={[
              [36, 52],
              [60, 52],
            ]}
            tier={tier}
            width={pen}
            seed={333}
            color="currentColor"
          />
        </>
      ) : null}

      {kind === "x" ? (
        <>
          <Ink
            points={[
              [20, 20],
              [80, 80],
            ]}
            tier={tier}
            width={pen * 1.05}
            seed={341}
            color="currentColor"
          />
          <Ink
            points={[
              [80, 20],
              [20, 80],
            ]}
            tier={tier}
            width={pen * 1.05}
            seed={342}
            color="currentColor"
          />
        </>
      ) : null}
    </svg>
  );
}
