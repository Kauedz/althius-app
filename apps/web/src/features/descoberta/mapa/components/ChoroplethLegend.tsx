import { Trans, useLingui } from "@lingui/react/macro";
import type { ChoroplethBand } from "../geo";
import type { AlthiusMapPalette } from "../map-styles";

/**
 * Bottom-left choropleth range legend shown at Brazil UF zoom level, synced with the WebGL fill
 * ramp so every color band has an exact pt-BR range label.
 */
export function ChoroplethLegend({
  bands,
  palette,
}: {
  bands: readonly ChoroplethBand[];
  palette: AlthiusMapPalette;
}) {
  const { t } = useLingui();
  if (bands.length === 0) return null;

  return (
    <aside
      aria-label={t`Legend of companies by state`}
      data-testid="map-choropleth-legend"
      className="menu-surface t-panel-reveal pointer-events-auto flex flex-col gap-1.5 rounded-2xl border border-border/70 px-3 py-2.5 text-xs text-popover-foreground"
    >
      <span className="text-[11px] font-medium tracking-tight text-muted-foreground">
        <Trans>Companies by state</Trans>
      </span>
      <ul className="flex flex-col gap-1">
        {bands.map((band) => (
          <li key={band.level} className="flex items-center gap-2 tabular-nums">
            <span
              aria-hidden="true"
              className="size-3 shrink-0 rounded-[4px] border border-border/50"
              style={{ backgroundColor: palette.choroplethRamp[band.level] }}
            />
            <span className="text-[11px] text-foreground">{band.label}</span>
          </li>
        ))}
      </ul>
    </aside>
  );
}
