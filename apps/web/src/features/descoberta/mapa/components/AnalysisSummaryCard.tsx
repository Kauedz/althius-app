import { Badge, Button, CountUp, cn } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useMemo, useState } from "react";
import { useCnaeCatalog } from "../../../../lib/discovery/use-cnae-catalog";
import { ScribbleUnderline } from "../../scribbles";
import { formatCompactCount, stateNameOf } from "../geo";
import { AnalysisScribbleIcon } from "../scribble-icons";
import type {
  CompanyBaseFilter,
  DescobertaCompany,
  DescobertaGeoCoverageOutput,
  DescobertaMapBucket,
} from "../types";

/**
 * Top-left floating "Resumos das Análises" card showing UF and segment counts for the active
 * discovery search. Clicking a UF bar flies the map straight to that state.
 */
export function AnalysisSummaryCard({
  ufBuckets,
  filters,
  visibleCompanies,
  drawnAreaCount,
  drawnAreaTruncated = false,
  geoCoverage,
  loading,
  onSelectState,
  onClearDrawnArea,
}: {
  ufBuckets: readonly DescobertaMapBucket[];
  filters: CompanyBaseFilter;
  visibleCompanies: readonly DescobertaCompany[];
  drawnAreaCount: number | null;
  /** The area holds more companies than one map request returns. */
  drawnAreaTruncated?: boolean;
  geoCoverage?: DescobertaGeoCoverageOutput | null;
  loading?: boolean;
  onSelectState?: (uf: string) => void;
  onClearDrawnArea?: () => void;
}) {
  const { t } = useLingui();
  const cnaeCatalog = useCnaeCatalog();
  const [expanded, setExpanded] = useState(true);

  const totalCompanies = useMemo(
    () => ufBuckets.reduce((sum, bucket) => sum + bucket.count, 0),
    [ufBuckets],
  );

  const topStates = useMemo(
    () =>
      [...ufBuckets]
        .filter((bucket): bucket is DescobertaMapBucket & { state: string } =>
          Boolean(bucket.state),
        )
        .sort((a, b) => b.count - a.count)
        .slice(0, 6),
    [ufBuckets],
  );

  const maxStateCount = topStates[0]?.count ?? 1;

  // Derive top segment divisions either from active CNAE filters or from loaded visible points.
  const segments = useMemo(() => {
    const divisionNames = cnaeCatalog?.CNAE_DIVISION_NAMES;
    const byDivision = new Map<string, { code: string; label: string; count: number }>();
    for (const company of visibleCompanies) {
      const div = company.cnae.slice(0, 2);
      if (!div) continue;
      const existing = byDivision.get(div);
      if (existing) {
        existing.count += 1;
      } else {
        byDivision.set(div, {
          code: div,
          label: divisionNames?.[div] ?? company.cnaeText ?? `CNAE ${div}`,
          count: 1,
        });
      }
    }
    if (byDivision.size > 0) {
      return [...byDivision.values()].sort((a, b) => b.count - a.count).slice(0, 4);
    }
    return (filters.cnaes ?? []).slice(0, 4).map((raw) => {
      const div = raw.replace(/\D/g, "").slice(0, 2);
      return {
        code: raw,
        label: divisionNames?.[div] ?? `CNAE ${raw}`,
        count: 0,
      };
    });
  }, [cnaeCatalog, filters.cnaes, visibleCompanies]);

  return (
    <section
      aria-label={t`Resumos das Análises`}
      data-testid="map-analysis-summary"
      className={cn(
        "menu-surface t-panel-reveal pointer-events-auto flex flex-col rounded-2xl border border-border/70 text-popover-foreground transition-all",
        expanded ? "w-72 sm:w-80" : "w-auto",
      )}
    >
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2 text-left outline-none"
        >
          <AnalysisScribbleIcon size={18} className="text-primary" />
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-xs font-semibold tracking-tight text-foreground">
              <Trans>Resumos das Análises</Trans>
            </span>
            <ScribbleUnderline className="mt-0.5 w-full text-primary" />
            <span className="text-[11px] text-muted-foreground tabular-nums">
              {loading ? (
                <Trans>Calculando…</Trans>
              ) : (
                <>
                  <CountUp to={totalCompanies} duration={0.4} separator="." />{" "}
                  <Trans>empresas na busca</Trans>
                </>
              )}
            </span>
          </div>
        </button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          className="rounded-full"
          aria-label={expanded ? t`Recolher resumo` : t`Expandir resumo`}
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        </Button>
      </div>

      {expanded ? (
        <div className="flex flex-col gap-3 border-t border-border/60 px-3.5 pt-2.5 pb-3">
          {drawnAreaCount !== null ? (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-primary/10 px-2.5 py-1.5 text-xs">
              <span className="flex flex-col font-medium text-primary tabular-nums">
                {drawnAreaTruncated
                  ? t`${formatCompactCount(drawnAreaCount)}+ na área desenhada`
                  : t`${formatCompactCount(drawnAreaCount)} na área desenhada`}
                {drawnAreaTruncated ? (
                  <span className="font-normal text-[11px] text-muted-foreground">
                    <Trans>
                      Mostrando só parte da área. Desenhe uma área menor para ver todas.
                    </Trans>
                  </span>
                ) : null}
              </span>
              {onClearDrawnArea ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="h-6 rounded-full px-2 text-[11px]"
                  onClick={onClearDrawnArea}
                >
                  <Trans>Limpar</Trans>
                </Button>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-muted-foreground">
                <Trans>Por UF</Trans>
              </span>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {t`${ufBuckets.length} UFs`}
              </span>
            </div>
            {topStates.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                <Trans>Nenhuma empresa encontrada com estes filtros.</Trans>
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {topStates.map((row) => {
                  const pct = Math.max(6, Math.round((row.count / maxStateCount) * 100));
                  return (
                    <li key={row.state}>
                      <button
                        type="button"
                        onClick={() => onSelectState?.(row.state)}
                        title={stateNameOf(row.state)}
                        className="group flex w-full flex-col gap-0.5 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-accent"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-medium text-foreground">
                            {row.state}{" "}
                            <span className="font-normal text-muted-foreground">
                              {stateNameOf(row.state)}
                            </span>
                          </span>
                          <span className="shrink-0 font-medium text-foreground tabular-nums">
                            {formatCompactCount(row.count)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary transition-all duration-200 group-hover:opacity-90"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {segments.length > 0 ? (
            <div className="flex flex-col gap-1.5 border-t border-border/60 pt-2">
              <span className="text-[11px] font-medium text-muted-foreground">
                <Trans>Segmentos (CNAE)</Trans>
              </span>
              <div className="flex flex-wrap gap-1">
                {segments.map((segment) => (
                  <Badge
                    key={segment.code}
                    variant="neutral"
                    className="max-w-full gap-1 truncate rounded-full text-[11px]"
                    title={`${segment.code} — ${segment.label}`}
                  >
                    <span className="truncate">{segment.label}</span>
                    {segment.count > 0 ? (
                      <span className="shrink-0 font-medium text-foreground tabular-nums">
                        {formatCompactCount(segment.count)}
                      </span>
                    ) : null}
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}

          {geoCoverage && geoCoverage.currentPrecision === "none" ? (
            <p className="rounded-lg bg-warning/10 px-2.5 py-1.5 text-[11px] text-warning">
              <Trans>Base geográfica ainda carregando; contagens por UF disponíveis.</Trans>
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
