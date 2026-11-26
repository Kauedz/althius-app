import { DESCOBERTA_MONTHLY_LIST_QUOTA } from "@althius/contracts";
import { Badge, Button, cn, Slider, Spinner } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { AlertTriangle, ArrowUpRight, Crosshair, Plus, Route, X } from "lucide-react";
import { ScribbleUnderline } from "../../scribbles";
import { companyDisplayName, formatCnpj, formatCompactCount, formatDistanceKm } from "../geo";
import { RadarScribbleIcon } from "../scribble-icons";
import type {
  DescobertaCompany,
  DescobertaRadarOutput,
  MapCreditSummary,
  RadarAnchor,
} from "../types";

export const RADAR_RADIUS_PRESETS_KM = [0.5, 1, 2, 5, 10, 25] as const;

/**
 * Floating "Ponto no mapa" Radar panel:
 * - Total matching companies within radius
 * - Slider (0.5–25 km) + quick shortcuts (500 m / 1 / 2 / 5 / 10 / 25 km)
 * - Nearest companies with distance
 * - Credit-capped "Adicionar N à lista" with "Você tem X créditos este mês" and upgrade CTA
 */
export function RadarPanel({
  anchor,
  radiusKm,
  onRadiusChange,
  data,
  loading,
  error,
  credits,
  adding,
  routeCnpjs,
  routeFull,
  onUseMyLocation,
  locating,
  onAddToList,
  onUpgrade,
  onOpenCompany,
  onAddToRoute,
  onClose,
}: {
  anchor: RadarAnchor | null;
  radiusKm: number;
  onRadiusChange: (km: number) => void;
  data: DescobertaRadarOutput | null | undefined;
  loading: boolean;
  error: boolean;
  credits: MapCreditSummary;
  adding: boolean;
  routeCnpjs: ReadonlySet<string>;
  routeFull: boolean;
  onUseMyLocation: () => void;
  locating: boolean;
  onAddToList: (count: number) => void;
  onUpgrade: () => void;
  onOpenCompany?: (company: DescobertaCompany) => void;
  onAddToRoute: (company: DescobertaCompany) => void;
  onClose: () => void;
}) {
  const { t } = useLingui();

  const totalInRadius = data?.count ?? 0;
  const availableCredits = Math.max(0, Math.floor(credits.available));
  const quotaLoading = credits.loading === true;
  const exceedsCredits = !quotaLoading && totalInRadius > availableCredits;
  const addableCount = quotaLoading
    ? 0
    : Math.min(totalInRadius, availableCredits, DESCOBERTA_MONTHLY_LIST_QUOTA);
  const formattedCredits = availableCredits.toLocaleString("pt-BR");

  const presetLabel = (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km} km`);

  return (
    <aside
      aria-label={t`Ponto no mapa`}
      data-testid="map-radar-panel"
      className="menu-surface t-panel-reveal pointer-events-auto flex max-h-[calc(100%-2rem)] w-80 flex-col overflow-hidden rounded-2xl border border-border/70 text-popover-foreground sm:w-[22rem]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <RadarScribbleIcon size={18} className="text-primary" />
          <div className="flex min-w-0 flex-col">
            <h3 className="truncate text-xs font-semibold text-foreground">
              <Trans>Ponto no mapa</Trans>
            </h3>
            <ScribbleUnderline className="mt-0.5 w-full text-primary" />
            {anchor ? (
              <span className="truncate text-[11px] text-muted-foreground tabular-nums">
                {anchor.label ?? `${anchor.latitude.toFixed(4)}, ${anchor.longitude.toFixed(4)}`}
              </span>
            ) : (
              <span className="text-[11px] text-muted-foreground">
                <Trans>Clique no mapa para definir o centro</Trans>
              </span>
            )}
          </div>
        </div>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          className="rounded-full"
          aria-label={t`Fechar radar`}
          onClick={onClose}
        >
          <X className="size-3.5" />
        </Button>
      </div>

      <div className="flex flex-col gap-3 overflow-y-auto px-3.5 py-3">
        {/* Location shortcut + radius controls */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-foreground tabular-nums">
            {t`Raio: ${formatDistanceKm(radiusKm)}`}
          </span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={locating}
            className="h-7 rounded-full text-[11px]"
            onClick={onUseMyLocation}
          >
            <Crosshair className={cn("size-3", locating && "animate-spin")} />
            <Trans>Usar minha localização</Trans>
          </Button>
        </div>

        <Slider
          min={0.5}
          max={25}
          step={0.5}
          value={[radiusKm]}
          thumbLabels={[t`Raio do radar em quilômetros`]}
          onValueChange={(next) => {
            const val = Array.isArray(next) ? next[0] : next;
            if (typeof val === "number" && Number.isFinite(val)) {
              onRadiusChange(val);
            }
          }}
        />

        <div className="flex flex-wrap gap-1">
          {RADAR_RADIUS_PRESETS_KM.map((preset) => {
            const active = Math.abs(radiusKm - preset) < 0.01;
            return (
              <button
                key={preset}
                type="button"
                aria-pressed={active}
                onClick={() => onRadiusChange(preset)}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors tabular-nums",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border/70 bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {presetLabel(preset)}
              </button>
            );
          })}
        </div>

        {/* Total companies in radius */}
        {anchor ? (
          <div className="flex items-center justify-between rounded-xl border border-border/60 bg-muted/50 px-3 py-2">
            <span className="text-xs text-muted-foreground">
              <Trans>Empresas no raio</Trans>
            </span>
            {loading ? (
              <Spinner className="size-3.5" aria-hidden="true" />
            ) : (
              <span
                data-testid="radar-total-count"
                className="text-sm font-semibold text-foreground tabular-nums"
              >
                {formatCompactCount(totalInRadius)}
                {data && !data.countIsExact ? "+" : ""}
              </span>
            )}
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-xs text-destructive">
            <Trans>Não foi possível consultar o radar agora. Tente novamente.</Trans>
          </p>
        ) : null}

        {/* Nearest companies list */}
        {anchor && data ? (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-muted-foreground">
                <Trans>Mais próximas</Trans>
              </span>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {data.nearest.length}
              </span>
            </div>
            {data.nearest.length === 0 ? (
              <p className="rounded-xl bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
                <Trans>Nenhuma empresa neste raio com os filtros ativos.</Trans>
              </p>
            ) : (
              <ul className="flex max-h-56 flex-col divide-y divide-border/50 overflow-y-auto rounded-xl border border-border/60">
                {data.nearest.map((company) => {
                  const inRoute = routeCnpjs.has(company.cnpj);
                  return (
                    <li
                      key={company.cnpj}
                      className="flex items-center justify-between gap-2 px-2.5 py-2"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenCompany?.(company)}
                        className="flex min-w-0 flex-1 flex-col text-left outline-none hover:underline"
                      >
                        <span className="truncate text-xs font-medium text-foreground">
                          {companyDisplayName(company)}
                        </span>
                        <span className="truncate text-[11px] text-muted-foreground tabular-nums">
                          {formatCnpj(company.cnpj)}
                        </span>
                      </button>
                      <Badge variant="neutral" className="shrink-0 tabular-nums">
                        {formatDistanceKm(company.distanceKm)}
                      </Badge>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant={inRoute ? "secondary" : "ghost"}
                        disabled={inRoute || routeFull}
                        className="shrink-0 rounded-full"
                        aria-label={t`Adicionar à rota`}
                        title={inRoute ? t`Na rota` : t`Adicionar à rota`}
                        onClick={() => onAddToRoute(company)}
                      >
                        <Route className="size-3" />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : null}
      </div>

      {/* Credit balance + capped "Adicionar N à lista" footer */}
      <div className="flex flex-col gap-2 border-t border-border/60 bg-muted/30 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span data-testid="radar-credit-balance" className="text-muted-foreground tabular-nums">
            {quotaLoading
              ? t`Carregando sua cota do mês…`
              : t`Você pode adicionar mais ${formattedCredits} empresas este mês`}
          </span>
          {exceedsCredits ? (
            <button
              type="button"
              onClick={onUpgrade}
              className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline"
            >
              <Trans>Fazer upgrade</Trans>
              <ArrowUpRight className="size-3" />
            </button>
          ) : null}
        </div>

        {anchor && exceedsCredits ? (
          <div
            role="status"
            data-testid="radar-credit-warning"
            className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 px-2.5 py-2 text-[11px] text-warning"
          >
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <div className="flex flex-col gap-1">
              <span>
                {availableCredits > 0
                  ? t`Sua cota do mês permite adicionar apenas ${formattedCredits} das ${formatCompactCount(totalInRadius)} empresas encontradas.`
                  : t`Sua cota deste mês acabou. Faça upgrade para adicionar estas empresas.`}
              </span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-6 w-fit rounded-full border-warning/40 px-2.5 text-[11px] text-foreground"
                onClick={onUpgrade}
              >
                <Trans>Aumentar limite do plano</Trans>
              </Button>
            </div>
          </div>
        ) : null}

        <Button
          type="button"
          size="sm"
          className="w-full rounded-full"
          disabled={!anchor || loading || adding || addableCount <= 0}
          data-testid="radar-add-to-list"
          onClick={() => onAddToList(addableCount)}
        >
          {adding ? (
            <Spinner className="size-3.5" aria-hidden="true" />
          ) : (
            <Plus className="size-3.5" />
          )}
          {addableCount > 0 ? (
            t`Adicionar ${addableCount.toLocaleString("pt-BR")} à lista`
          ) : (
            <Trans>Adicionar à lista</Trans>
          )}
        </Button>
      </div>
    </aside>
  );
}
