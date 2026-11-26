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
    { key: "choropleth", label: t`Mapa por UF` },
    { key: "clusters", label: t`Clusters` },
    { key: "points", label: t`Pontos de empresas` },
    { key: "heatmap", label: t`Mapa de calor` },
    { key: "radar", label: t`Raio do Radar` },
    { key: "route", label: t`Trajeto da Rota` },
    { key: "corridor", label: t`Empresas no trajeto` },
    { key: "drawnArea", label: t`Área desenhada` },
  ];

  const railBtn = (active = false) =>
    cn(
      "relative size-9 rounded-xl transition-colors",
      active && "bg-primary/15 text-primary hover:bg-primary/20",
    );

  return (
    <div
      role="toolbar"
      aria-label={t`Controles do mapa`}
      data-testid="map-right-controls"
      className="pointer-events-auto flex flex-col items-center gap-2"
    >
      {/* Map style + zoom + geolocation + fullscreen */}
      <div className="menu-surface flex flex-col items-center gap-0.5 rounded-2xl border border-border/70 p-1">
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className={railBtn(baseStyle === "detailed")}
          aria-label={baseStyle === "detailed" ? t`Mapa simples` : t`Mapa detalhado`}
          aria-pressed={baseStyle === "detailed"}
          title={baseStyle === "detailed" ? t`Mapa simples` : t`Mapa detalhado`}
          onClick={onToggleBaseStyle}
        >
          {baseStyle === "detailed" ? (
            <MapIcon className="size-4" />
          ) : (
            <Building2 className="size-4" />
          )}
        </Button>

        <Separator className="my-0.5 w-6" />

        <Button
          type="button"
          size="icon"
          variant="ghost"
          className={railBtn()}
          aria-label={t`Aproximar mapa`}
          title={t`Aproximar (+)`}
          onClick={onZoomIn}
        >
          <Plus className="size-4" />
        </Button>

        <Button
          type="button"
          size="icon"
          variant="ghost"
          className={railBtn()}
          aria-label={t`Afastar mapa`}
          title={t`Afastar (−)`}
          onClick={onZoomOut}
        >
          <Minus className="size-4" />
        </Button>

        <Separator className="my-0.5 w-6" />

        <Button
          type="button"
          size="icon"
          variant="ghost"
          disabled={locating}
          className={railBtn(locating)}
          aria-label={t`Minha localização`}
          title={t`Minha localização`}
          onClick={onLocateMe}
        >
          <Crosshair className={cn("size-4", locating && "animate-spin")} />
        </Button>

        <Button
          type="button"
          size="icon"
          variant="ghost"
          className={railBtn(isFullscreen)}
          aria-label={isFullscreen ? t`Sair da tela cheia` : t`Tela cheia`}
          aria-pressed={isFullscreen}
          title={isFullscreen ? t`Sair da tela cheia` : t`Tela cheia`}
          onClick={onToggleFullscreen}
        >
          {isFullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
        </Button>
      </div>

      {/* Interactive prospecting tools: Draw area, Radar, Route, Layers */}
      <div className="menu-surface flex flex-col items-center gap-0.5 rounded-2xl border border-border/70 p-1">
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className={railBtn(toolMode === "draw")}
          aria-label={t`Desenhar área`}
          aria-pressed={toolMode === "draw"}
          title={t`Desenhar área`}
          onClick={() => onSelectToolMode(toolMode === "draw" ? "pan" : "draw")}
        >
          <Pentagon className="size-4" />
        </Button>

        <Button
          type="button"
          size="icon"
          variant="ghost"
          className={railBtn(toolMode === "radar" || radarOpen)}
          aria-label={t`Radar`}
          aria-pressed={toolMode === "radar" || radarOpen}
          title={t`Radar por raio`}
          onClick={onToggleRadarPanel}
        >
          <Radar className="size-4" />
        </Button>

        <Button
          type="button"
          size="icon"
          variant="ghost"
          className={railBtn(toolMode === "route" || routeOpen)}
          aria-label={t`Rota`}
          aria-pressed={toolMode === "route" || routeOpen}
          title={t`Rota de visitas`}
          onClick={onToggleRoutePanel}
        >
          <Route className="size-4" />
          {routeStopsCount > 0 ? (
            <Badge
              variant="default"
              className="pointer-events-none absolute -top-1 -right-1 h-4 min-w-4 px-1 text-[10px] leading-none"
            >
              {routeStopsCount}
            </Badge>
          ) : null}
        </Button>

        <Separator className="my-0.5 w-6" />

        <Popover>
          <PopoverTrigger
            render={
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className={railBtn()}
                aria-label={t`Camadas`}
                title={t`Camadas`}
              />
            }
          >
            <Layers className="size-4" />
          </PopoverTrigger>
          <PopoverContent side="left" align="end" sideOffset={10} className="w-60 rounded-2xl p-3">
            <PopoverHeader className="mb-2">
              <PopoverTitle className="text-xs font-semibold">
                <Trans>Camadas do mapa</Trans>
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
