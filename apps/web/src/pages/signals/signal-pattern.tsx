import type { ShapeGridProps } from "@althius/ui-web";
import { cn, ShapeGrid, useTokenColor } from "@althius/ui-web";

/** Each family draws its own shape, so a card tells its family at a glance. */
const FAMILY_SHAPES: Record<string, NonNullable<ShapeGridProps["shape"]>> = {
  "pessoas-e-equipes": "hexagon",
  "noticias-e-presenca": "square",
  "reputacao-e-mercado": "diamond",
  "registros-e-contratos": "tile",
  "relacionamento-e-testes": "circle",
};

/**
 * The top of a signal card: a grid of its family's shape drifting slowly, lit in the accent colour under the pointer.
 * Decorative; the card's name says what it is.
 */
export function SignalPattern({
  familyId,
  className,
  children,
}: {
  familyId: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const line = useTokenColor("border", "#353535");
  const accent = useTokenColor("primary", "#f7054f");
  return (
    <div className={cn("signal-cover relative overflow-hidden bg-muted/40", className)}>
      <div className="absolute inset-0">
        <ShapeGrid
          shape={FAMILY_SHAPES[familyId] ?? "dot"}
          cellSize={26}
          lineWidth={1}
          direction="diagonal"
          speed={0.18}
          lineColor={line}
          hoverColor={accent}
          radius={2.2}
          trail={0.6}
          className="size-full"
        />
      </div>
      <div className="pointer-events-none relative z-10 flex h-full w-full items-start p-3">
        {children}
      </div>
    </div>
  );
}
