import { cn } from "@althius/ui-web";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import cover1 from "../../assets/signals/cover-1.webp";
import { cachedScribbleCover, SCRIBBLE_COVERS, scribbleCover } from "./scribble-cover";

const POSITIONS = [
  "center",
  "left top",
  "right center",
  "center bottom",
  "left center",
  "right top",
];

function seed(text: string): number {
  let value = 0;
  for (const letter of text) value = (value * 31 + letter.charCodeAt(0)) >>> 0;
  return value;
}

/**
 * The cover of a signal, the same every time: the brand's drawing, or one of the scribbles drawn in code
 * (`scribble` is which, null for the drawing), and where it is framed.
 */
export function coverOf(id: string): { scribble: number | null; image: string; position: string } {
  const value = seed(id);
  const choice = value % (SCRIBBLE_COVERS + 1);
  return {
    scribble: choice === 0 ? null : choice - 1,
    image: cover1,
    position: POSITIONS[Math.floor(value / (SCRIBBLE_COVERS + 1)) % POSITIONS.length] ?? "center",
  };
}

/** The picture of a scribble cover: empty until it has been drawn, which happens once, in the background. */
function useScribble(variant: number | null): string {
  const [drawn, setDrawn] = useState("");
  useEffect(() => {
    if (variant === null) return;
    let live = true;
    void scribbleCover(variant).then((url) => {
      if (live) setDrawn(url);
    });
    return () => {
      live = false;
    };
  }, [variant]);
  if (variant === null) return "";
  return cachedScribbleCover(variant) ?? drawn;
}

/** A brand image with a dark veil. It is dark in both themes, so it carries the dark tokens for what it holds. */
export function SignalCover({
  id,
  className,
  children,
}: {
  id: string;
  className?: string;
  children?: ReactNode;
}) {
  const cover = coverOf(id);
  const scribble = useScribble(cover.scribble);
  const image = cover.scribble === null ? cover.image : scribble;
  return (
    <div
      data-theme="dark"
      className={cn("signal-cover bg-background text-foreground", className)}
      style={{
        backgroundImage: image ? `url(${image})` : undefined,
        backgroundPosition: cover.position,
      }}
    >
      {children}
    </div>
  );
}
