import {
  Badge,
  Button,
  cn,
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  Separator,
  Spinner,
  Switch,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import {
  Building2,
  Crosshair,
  Layers,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Minus,
  Pentagon,
  Plus,
  Radar,
  Route,
} from "lucide-react";
import { IconTooltip } from "../../../../components/IconTooltip";
import type { MapBaseStyle, MapLayerVisibility, MapToolMode } from "../types";

/**
 * Right-side vertical floating control rail (Driva layout in Althius's rounded `.menu-surface`
 * system): style toggle (simples/detalhado), zoom +/-, geolocation, fullscreen, draw area, radar,
 * route planner, and layer toggles popover.
 */
export function MapRightControls({
  baseStyle,
  onToggleBaseStyle,
  onZoomIn,
  onZoomOut,
  onLocateMe,
  locating,
  isFullscreen,
  onToggleFullscreen,
  toolMode,
  onSelectToolMode,
  routeStopsCount,
  layers,
  onChangeLayers,
  radarOpen,
  routeOpen,
  onToggleRadarPanel,
  onToggleRoutePanel,
}: {
  baseStyle: MapBaseStyle;
  onToggleBaseStyle: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onLocateMe: () => void;
  locating: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  toolMode: MapToolMode;
  onSelectToolMode: (mode: MapToolMode) => void;
  routeStopsCount: number;
  layers: MapLayerVisibility;
  onChangeLayers: (next: MapLayerVisibility) => void;
  radarOpen: boolean;
  routeOpen: boolean;
  onToggleRadarPanel: () => void;
  onToggleRoutePanel: () => void;
}) {
  const { t } = useLingui();

  const toggleLayer = (key: keyof MapLayerVisibility) => {
    onChangeLayers({ ...layers, [key]: !layers[key] });
  };

  const layerItems: Array<{ key: keyof MapLayerVisibility; label: string }> = [
    { key: "choropleth", label: t`Map by state` },
    { key: "clusters", label: t`Clusters` },
    { key: "points", label: t`Company points` },
    { key: "heatmap", label: t`Heat map` },
    { key: "radar", label: t`Radar radius` },
    { key: "route", label: t`Route path` },
    { key: "corridor", label: t`Companies along the route` },
    { key: "drawnArea", label: t`Drawn area` },
  ];

  const railBtn = (active = false) =>
    cn(
      "relative size-9 rounded-xl transition-colors",
      active && "bg-primary/15 text-primary hover:bg-primary/20",
    );

  return (
    <div
      role="toolbar"
      aria-label={t`Map controls`}
      data-testid="map-right-controls"
      className="pointer-events-auto flex flex-col items-center gap-2"
    >
      {/* Map style + zoom + geolocation + fullscreen */}
      <div className="menu-surface flex flex-col items-center gap-0.5 rounded-2xl border border-border/70 p-1">
        <IconTooltip label={baseStyle === "detailed" ? t`Simple map` : t`Detailed map`} side="left">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className={railBtn(baseStyle === "detailed")}
            aria-label={baseStyle === "detailed" ? t`Simple map` : t`Detailed map`}
            aria-pressed={baseStyle === "detailed"}
            onClick={onToggleBaseStyle}
          >
            {baseStyle === "detailed" ? (
              <MapIcon className="size-4" />
            ) : (
              <Building2 className="size-4" />
            )}
          </Button>
        </IconTooltip>

        <Separator className="my-0.5 w-6" />

        <IconTooltip label={t`Zoom in (+)`} side="left">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className={railBtn()}
            aria-label={t`Zoom in map`}
            onClick={onZoomIn}
          >
            <Plus className="size-4" />
          </Button>
        </IconTooltip>

        <IconTooltip label={t`Zoom out (−)`} side="left">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className={railBtn()}
            aria-label={t`Zoom out map`}
            onClick={onZoomOut}
          >
            <Minus className="size-4" />
          </Button>
        </IconTooltip>

        <Separator className="my-0.5 w-6" />

        <IconTooltip label={t`My location`} side="left">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            disabled={locating}
            className={railBtn(locating)}
            aria-label={t`My location`}
            onClick={onLocateMe}
          >
            {locating ? (
              <Spinner className="size-4" aria-hidden="true" />
            ) : (
              <Crosshair className="size-4" />
            )}
          </Button>
        </IconTooltip>

        <IconTooltip label={isFullscreen ? t`Exit full screen` : t`Full screen`} side="left">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className={railBtn(isFullscreen)}
            aria-label={isFullscreen ? t`Exit full screen` : t`Full screen`}
            aria-pressed={isFullscreen}
            onClick={onToggleFullscreen}
          >
            {isFullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
          </Button>
        </IconTooltip>
      </div>

      {/* Interactive prospecting tools: Draw area, Radar, Route, Layers */}
      <div className="menu-surface flex flex-col items-center gap-0.5 rounded-2xl border border-border/70 p-1">
        <IconTooltip label={t`Draw area`} side="left">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className={railBtn(toolMode === "draw")}
            aria-label={t`Draw area`}
            aria-pressed={toolMode === "draw"}
            onClick={() => onSelectToolMode(toolMode === "draw" ? "pan" : "draw")}
          >
            <Pentagon className="size-4" />
          </Button>
        </IconTooltip>

        <IconTooltip label={t`Radius radar`} side="left">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className={railBtn(toolMode === "radar" || radarOpen)}
            aria-label={t`Radar`}
            aria-pressed={toolMode === "radar" || radarOpen}
            onClick={onToggleRadarPanel}
          >
            <Radar className="size-4" />
          </Button>
        </IconTooltip>

        <IconTooltip label={t`Visit route`} side="left">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className={railBtn(toolMode === "route" || routeOpen)}
            aria-label={t`Route`}
            aria-pressed={toolMode === "route" || routeOpen}
            onClick={onToggleRoutePanel}
          >
            <Route className="size-4" />
            {routeStopsCount > 0 ? (
              <Badge
                variant="default"
                className="pointer-events-none absolute -top-1 -right-1 h-4 min-w-4 px-1 text-xs leading-none"
              >
                {routeStopsCount}
              </Badge>
            ) : null}
          </Button>
        </IconTooltip>

        <Separator className="my-0.5 w-6" />

        <Popover>
          <PopoverTrigger
            render={
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className={railBtn()}
                aria-label={t`Layers`}
                title={t`Layers`}
              />
            }
          >
            <Layers className="size-4" />
          </PopoverTrigger>
          <PopoverContent side="left" align="end" sideOffset={10} className="w-60 rounded-2xl p-3">
            <PopoverHeader className="mb-2">
              <PopoverTitle className="text-xs font-semibold">
                <Trans>Map layers</Trans>
              </PopoverTitle>
            </PopoverHeader>
            <div className="flex flex-col gap-2">
              {layerItems.map((item) => {
                const switchId = `map-layer-${item.key}`;
                return (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-2 text-xs text-foreground"
                  >
                    <label htmlFor={switchId} className="cursor-pointer">
                      {item.label}
                    </label>
                    <Switch
                      id={switchId}
                      size="sm"
                      checked={layers[item.key]}
                      onCheckedChange={() => toggleLayer(item.key)}
                    />
                  </div>
                );
              })}
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}
