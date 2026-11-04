import { cn } from "@althius/ui-web";
import type { ReactNode } from "react";
import cover1 from "../../assets/signals/cover-1.webp";
import cover2 from "../../assets/signals/cover-2.webp";
import cover3 from "../../assets/signals/cover-3.webp";
import cover4 from "../../assets/signals/cover-4.webp";

const COVERS = [cover1, cover2, cover3, cover4];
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

/** The cover of a signal: one of the brand's four images and where it is framed, the same every time. */
export function coverOf(id: string): { image: string; position: string } {
  const value = seed(id);
  return {
    image: COVERS[value % COVERS.length] ?? cover1,
    position: POSITIONS[Math.floor(value / COVERS.length) % POSITIONS.length] ?? "center",
  };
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
  return (
    <div
      data-theme="dark"
      className={cn("signal-cover bg-background text-foreground", className)}
      style={{ backgroundImage: `url(${cover.image})`, backgroundPosition: cover.position }}
    >
      {children}
    </div>
  );
}
