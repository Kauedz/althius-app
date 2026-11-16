import { cn } from "@althius/ui-web";
import type { ReactNode } from "react";
import cover from "../../assets/signals/cover-1.webp";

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

/** The cover of a signal: the brand's drawing and where it is framed, the same every time. */
export function coverOf(id: string): { image: string; position: string } {
  return { image: cover, position: POSITIONS[seed(id) % POSITIONS.length] ?? "center" };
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
  const { image, position } = coverOf(id);
  return (
    <div
      data-theme="dark"
      className={cn("signal-cover bg-background text-foreground", className)}
      style={{ backgroundImage: `url(${image})`, backgroundPosition: position }}
    >
      {children}
    </div>
  );
}
