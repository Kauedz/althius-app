import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowRight, Building2, Database, Filter, MapPin } from "lucide-react";
import { KpiTile } from "../../components/KpiTile";
import type { DescobertaCatalogData, DescobertaUfBucket } from "./api";
import { formatCompactCount } from "./format";
import { ScribbleUnderline } from "./scribbles";

export function DescobertaDashboard({
  total,
  activeFilterCount,
  catalog,
  ufBuckets,
  loadingUfs,
  onOpenList,
  onPickState,
}: {
  total: number | undefined;
  activeFilterCount: number;
  catalog: DescobertaCatalogData | undefined;
  ufBuckets: readonly DescobertaUfBucket[];
  loadingUfs: boolean;
  onOpenList: () => void;
  onPickState: (uf: string) => void;
}) {
  const { t, i18n } = useLingui();
  const locale = i18n.locale || "pt-BR";

  const receitaDataset = catalog?.datasets.find((ds) => ds.dataset === "receita-cnpj");
  const baseRows = receitaDataset?.rows;
  const shownTotal = total ?? baseRows ?? 0;

  const topUfs = [...ufBuckets]
    .filter((bucket) => Boolean(bucket.state) && bucket.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
  const maxUfCount = topUfs[0]?.count ?? 1;

  return (
    <section
      aria-label={t`Dashboard de Descoberta`}
      data-testid="descoberta-dashboard"
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto"
    >
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile
          label={<Trans>Empresas na consulta</Trans>}
          icon={<Building2 aria-hidden="true" />}
        >
          {formatCompactCount(shownTotal, locale)}
        </KpiTile>

        <KpiTile label={<Trans>Filtros aplicados</Trans>} icon={<Filter aria-hidden="true" />}>
          {activeFilterCount}
        </KpiTile>

        <KpiTile label={<Trans>Estados com empresas</Trans>} icon={<MapPin aria-hidden="true" />}>
          {topUfs.length > 0 ? ufBuckets.filter((b) => b.count > 0).length : "—"}
        </KpiTile>

        <KpiTile label={<Trans>Referência da base</Trans>} icon={<Database aria-hidden="true" />}>
          {receitaDataset?.period ?? "Receita"}
        </KpiTile>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <div className="ui-card flex flex-col gap-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex flex-col">
              <h2 className="text-sm font-medium text-foreground">
                <Trans>Concentração por UF</Trans>
              </h2>
              <ScribbleUnderline className="mt-0.5 w-full" />
            </div>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={onOpenList}
              className="gap-1 rounded-full"
            >
              <Trans>Ver lista de empresas</Trans>
              <ArrowRight aria-hidden="true" className="size-3" />
            </Button>
          </div>

          {loadingUfs && topUfs.length === 0 ? (
            <p className="py-6 text-xs text-muted-foreground">
              <Trans>Calculando distribuição geográfica…</Trans>
            </p>
          ) : topUfs.length === 0 ? (
            <p className="py-6 text-xs text-muted-foreground">
              <Trans>Ajuste os filtros para visualizar a distribuição por estado.</Trans>
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {topUfs.map((bucket) => {
                const uf = bucket.state ?? "";
                const pct = Math.max(4, Math.round((bucket.count / maxUfCount) * 100));
                return (
                  <li key={uf}>
                    <button
                      type="button"
                      onClick={() => onPickState(uf)}
                      className="group flex w-full items-center gap-2.5 rounded-lg px-2 py-1 text-left text-xs hover:bg-muted/70"
                    >
                      <span className="w-7 shrink-0 font-medium text-foreground">{uf}</span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                        <span
                          className="block h-full rounded-full bg-primary/80 transition-all duration-200 group-hover:bg-primary"
                          style={{ width: `${pct}%` }}
                        />
                      </span>
                      <span className="w-16 shrink-0 text-right text-muted-foreground tabular-nums">
                        {formatCompactCount(bucket.count, locale)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="ui-card flex flex-col gap-3 p-4">
          <div className="inline-flex flex-col self-start">
            <h2 className="text-sm font-medium text-foreground">
              <Trans>Fontes públicas carregadas</Trans>
            </h2>
            <ScribbleUnderline className="mt-0.5 w-full" />
          </div>

          {catalog && catalog.datasets.length > 0 ? (
            <ul className="flex flex-col gap-2 text-xs">
              {catalog.datasets.map((ds) => (
                <li
                  key={ds.dataset}
                  className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2"
                >
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate font-medium text-foreground">{ds.dataset}</span>
                    {ds.period ? (
                      <span className="text-[11px] text-muted-foreground">{ds.period}</span>
                    ) : null}
                  </div>
                  <span className="text-muted-foreground tabular-nums">
                    {formatCompactCount(ds.rows, locale)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-4 text-xs text-muted-foreground">
              <Trans>Catálogo conectado à Receita Federal, PGFN e enriquecimento web.</Trans>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
