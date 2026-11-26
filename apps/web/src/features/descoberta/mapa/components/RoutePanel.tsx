import { Badge, Button, cn, Spinner } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import {
  ArrowDown,
  ArrowUp,
  Car,
  Check,
  Copy,
  ExternalLink,
  GripVertical,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import { ScribbleUnderline } from "../../scribbles";
import { companyDisplayName, formatDistanceKm, formatDurationSeconds } from "../geo";
import { buildGoogleMapsDirectionsUrl, MAX_ROUTE_STOPS } from "../routing";
import { RouteScribbleIcon } from "../scribble-icons";
import type { ComputedRoute, CorridorCompany, DescobertaCompany, RouteStop } from "../types";

const CORRIDOR_OPTIONS_KM = [1, 1.5, 2] as const;

/**
 * Floating "Rota de visitas" planner panel:
 * - Up to 20 stops (added by click in Route mode or Shift+click anywhere on the map)
 * - Drag-and-drop & keyboard reordering
 * - Total distance & estimated driving time
 * - "Abrir no Google Maps" (URL with waypoints) + "Copiar link"
 * - Nearby companies along the driving corridor (1–2 km) for field sales prospecting by car
 */
export function RoutePanel({
  stops,
  route,
  routeLoading,
  corridorKm,
  onCorridorKmChange,
  corridorCompanies,
  corridorLoading,
  corridorTruncated = false,
  onReorder,
  onRemoveStop,
  onClearStops,
  onAddCorridorCompany,
  onOpenCompany,
  onFocusStop,
  onClose,
}: {
  stops: readonly RouteStop[];
  route: ComputedRoute | null;
  routeLoading: boolean;
  corridorKm: number;
  onCorridorKmChange: (km: number) => void;
  corridorCompanies: readonly CorridorCompany[];
  corridorLoading: boolean;
  /** More companies lie along the route than were listed. */
  corridorTruncated?: boolean;
  onReorder: (fromIndex: number, toIndex: number) => void;
  onRemoveStop: (id: string) => void;
  onClearStops: () => void;
  onAddCorridorCompany: (company: DescobertaCompany) => void;
  onOpenCompany?: (company: DescobertaCompany) => void;
  onFocusStop?: (stop: RouteStop) => void;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const mapsUrl = buildGoogleMapsDirectionsUrl(stops);
  const isFull = stops.length >= MAX_ROUTE_STOPS;

  const handleCopyLink = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(mapsUrl);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2_000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <aside
      aria-label={t`Rota de visitas`}
      data-testid="map-route-panel"
      className="menu-surface t-panel-reveal pointer-events-auto flex max-h-[calc(100%-2rem)] w-80 flex-col overflow-hidden rounded-2xl border border-border/70 text-popover-foreground sm:w-[23rem]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <RouteScribbleIcon size={18} className="text-primary" />
          <div className="flex min-w-0 items-center gap-1.5">
            <h3 className="truncate text-xs font-semibold text-foreground">
              <Trans>Rota de visitas</Trans>
            </h3>
            <ScribbleUnderline className="mt-0.5 w-full text-primary" />
            <Badge variant="neutral" className="tabular-nums">
              {stops.length}/{MAX_ROUTE_STOPS}
            </Badge>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {stops.length > 0 ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="h-6 rounded-full px-2 text-[11px] text-muted-foreground"
              onClick={onClearStops}
            >
              <Trans>Limpar</Trans>
            </Button>
          ) : null}
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className="rounded-full"
            aria-label={t`Fechar rota`}
            onClick={onClose}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* Distance & duration summary */}
      {stops.length >= 2 ? (
        <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/40 px-3.5 py-2 text-xs">
          {routeLoading ? (
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <Spinner className="size-3.5" aria-hidden="true" />
              <Trans>Calculando trajeto…</Trans>
            </span>
          ) : route ? (
            <div
              data-testid="route-metrics"
              className="flex flex-wrap items-center gap-2 font-medium text-foreground tabular-nums"
            >
              <span>{formatDistanceKm(route.distanceMeters / 1000)}</span>
              <span className="text-muted-foreground">·</span>
              <span>{formatDurationSeconds(route.durationSeconds)}</span>
              {route.source === "straight-line" ? (
                <Badge variant="outline" className="text-[10px]">
                  <Trans>estimado</Trans>
                </Badge>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col gap-3 overflow-y-auto px-3.5 py-3">
        {stops.length === 0 ? (
          <p className="rounded-xl bg-muted/40 px-3 py-3 text-xs leading-relaxed text-muted-foreground">
            <Trans>
              Clique em empresas no mapa ou use Shift+clique para montar uma rota com até 20
              paradas.
            </Trans>
          </p>
        ) : (
          <ol className="flex flex-col gap-1.5">
            {stops.map((stop, index) => (
              <li
                key={stop.id}
                draggable
                onDragStart={() => setDragIndex(index)}
                onDragOver={(event) => {
                  event.preventDefault();
                  setDropIndex(index);
                }}
                onDragLeave={() => {
                  if (dropIndex === index) setDropIndex(null);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (dragIndex !== null && dragIndex !== index) {
                    onReorder(dragIndex, index);
                  }
                  setDragIndex(null);
                  setDropIndex(null);
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDropIndex(null);
                }}
                className={cn(
                  "flex items-center gap-1.5 rounded-xl border border-border/60 bg-background/60 px-2 py-1.5 transition-colors",
                  dropIndex === index && dragIndex !== index && "border-primary bg-primary/5",
                )}
              >
                <span
                  aria-hidden="true"
                  className="cursor-grab text-muted-foreground active:cursor-grabbing"
                >
                  <GripVertical className="size-3.5" />
                </span>
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground tabular-nums">
                  {index + 1}
                </span>
                <button
                  type="button"
                  onClick={() => onFocusStop?.(stop)}
                  className="flex min-w-0 flex-1 flex-col text-left outline-none hover:underline"
                >
                  <span className="truncate text-xs font-medium text-foreground">{stop.name}</span>
                  {stop.address || stop.city ? (
                    <span className="truncate text-[10px] text-muted-foreground">
                      {stop.address ?? `${stop.city}${stop.state ? ` - ${stop.state}` : ""}`}
                    </span>
                  ) : null}
                </button>
                <div className="flex shrink-0 items-center gap-0.5">
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    disabled={index === 0}
                    className="size-6 rounded-full"
                    aria-label={t`Subir parada ${stop.name}`}
                    onClick={() => onReorder(index, index - 1)}
                  >
                    <ArrowUp className="size-3" />
                  </Button>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    disabled={index === stops.length - 1}
                    className="size-6 rounded-full"
                    aria-label={t`Descer parada ${stop.name}`}
                    onClick={() => onReorder(index, index + 1)}
                  >
                    <ArrowDown className="size-3" />
                  </Button>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    className="size-6 rounded-full text-muted-foreground hover:text-destructive"
                    aria-label={t`Remover parada ${stop.name}`}
                    onClick={() => onRemoveStop(stop.id)}
                  >
                    <Trash2 className="size-3" />
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        )}

        {/* Corridor companies along the driving route (1–2 km) */}
        {stops.length >= 2 ? (
          <div className="flex flex-col gap-2 border-t border-border/60 pt-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-foreground">
                <Car className="size-3.5 text-primary" />
                <Trans>No caminho</Trans>
              </span>
              <div className="flex items-center gap-1">
                {CORRIDOR_OPTIONS_KM.map((km) => (
                  <button
                    key={km}
                    type="button"
                    aria-pressed={corridorKm === km}
                    onClick={() => onCorridorKmChange(km)}
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors tabular-nums",
                      corridorKm === km
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border/70 text-muted-foreground hover:bg-accent",
                    )}
                  >
                    {`${km.toLocaleString("pt-BR")} km`}
                  </button>
                ))}
              </div>
            </div>

            {corridorTruncated && !corridorLoading ? (
              <p
                role="status"
                data-testid="route-corridor-truncated"
                className="text-[11px] text-warning"
              >
                <Trans>
                  Há mais empresas no trajeto do que as listadas. Estreite o corredor ou os filtros.
                </Trans>
              </p>
            ) : null}
            {corridorLoading ? (
              <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                <Spinner className="size-3" aria-hidden="true" />
                <Trans>Buscando empresas próximas ao trajeto…</Trans>
              </div>
            ) : corridorCompanies.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">
                <Trans>Nenhuma outra empresa encontrada neste corredor.</Trans>
              </p>
            ) : (
              <ul
                data-testid="route-corridor-list"
                className="flex max-h-44 flex-col divide-y divide-border/50 overflow-y-auto rounded-xl border border-border/60"
              >
                {corridorCompanies.slice(0, 15).map((company) => (
                  <li
                    key={company.cnpj}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenCompany?.(company)}
                      className="flex min-w-0 flex-1 flex-col text-left outline-none hover:underline"
                    >
                      <span className="truncate text-xs font-medium text-foreground">
                        {companyDisplayName(company)}
                      </span>
                      <span className="text-[10px] text-muted-foreground tabular-nums">
                        {t`a ${formatDistanceKm(company.distanceToRouteKm)} do trajeto`}
                      </span>
                    </button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={isFull}
                      className="h-6 shrink-0 rounded-full px-2 text-[10px]"
                      onClick={() => onAddCorridorCompany(company)}
                    >
                      <Plus className="size-3" />
                      <Trans>Parada</Trans>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </div>

      {/* Google Maps & Copy link actions */}
      {stops.length > 0 ? (
        <div className="flex items-center gap-2 border-t border-border/60 bg-muted/30 px-3.5 py-2.5">
          <Button
            type="button"
            size="sm"
            className="flex-1 rounded-full"
            data-testid="route-open-google-maps"
            onClick={() => {
              window.open(mapsUrl, "_blank", "noopener,noreferrer");
            }}
          >
            <ExternalLink className="size-3.5" />
            <Trans>Abrir no Google Maps</Trans>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded-full"
            data-testid="route-copy-link"
            onClick={() => void handleCopyLink()}
          >
            {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
            {copied ? <Trans>Copiado</Trans> : <Trans>Copiar link</Trans>}
          </Button>
        </div>
      ) : null}
    </aside>
  );
}
