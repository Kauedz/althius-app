import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowRight, Building2, Database, Filter, MapPin } from "lucide-react";
import { KpiTile } from "../../components/KpiTile";
import type { DescobertaCatalogData, DescobertaUfBucket } from "./api";
import { formatCompactCount } from "./format";
import { ScribbleUnderline } from "./scribbles";

type RegionId = "norte" | "nordeste" | "centro-oeste" | "sudeste" | "sul";

const REGION_OF_STATE: Record<string, RegionId> = {
  AC: "norte",
  AP: "norte",
  AM: "norte",
  PA: "norte",
  RO: "norte",
  RR: "norte",
  TO: "norte",
  AL: "nordeste",
  BA: "nordeste",
  CE: "nordeste",
  MA: "nordeste",
  PB: "nordeste",
  PE: "nordeste",
  PI: "nordeste",
  RN: "nordeste",
  SE: "nordeste",
  DF: "centro-oeste",
  GO: "centro-oeste",
  MT: "centro-oeste",
  MS: "centro-oeste",
  ES: "sudeste",
  MG: "sudeste",
  RJ: "sudeste",
  SP: "sudeste",
  PR: "sul",
  RS: "sul",
  SC: "sul",
};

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

  // Regions from the state totals already loaded: no extra query.
  const regionCounts = new Map<RegionId, number>();
  for (const bucket of ufBuckets) {
    const region = bucket.state ? REGION_OF_STATE[bucket.state.toUpperCase()] : undefined;
    if (region && bucket.count > 0) {
      regionCounts.set(region, (regionCounts.get(region) ?? 0) + bucket.count);
    }
  }
  const regions = [...regionCounts.entries()]
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => b.count - a.count);
  const regionTotal = regions.reduce((sum, region) => sum + region.count, 0);
  const regionLabel = (id: RegionId) =>
    ({
      sudeste: t`Southeast`,
      sul: t`South`,
      nordeste: t`Northeast`,
      norte: t`North`,
      "centro-oeste": t`Center-West`,
    })[id];

  return (
    <section
      aria-label={t`Descoberta dashboard`}
      data-testid="descoberta-dashboard"
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto"
    >
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile
          label={<Trans>Companies in the query</Trans>}
          icon={<Building2 aria-hidden="true" />}
        >
          {formatCompactCount(shownTotal, locale)}
        </KpiTile>

        <KpiTile label={<Trans>Applied filters</Trans>} icon={<Filter aria-hidden="true" />}>
          {activeFilterCount}
        </KpiTile>

        <KpiTile label={<Trans>States with companies</Trans>} icon={<MapPin aria-hidden="true" />}>
          {topUfs.length > 0 ? ufBuckets.filter((b) => b.count > 0).length : "—"}
        </KpiTile>

        <KpiTile label={<Trans>Base reference</Trans>} icon={<Database aria-hidden="true" />}>
          {receitaDataset?.period ?? "Receita"}
        </KpiTile>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <div className="ui-card flex flex-col gap-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex flex-col">
              <h2 className="text-sm font-medium text-foreground">
                <Trans>Concentration by state</Trans>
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
              <Trans>View company list</Trans>
              <ArrowRight aria-hidden="true" className="size-3" />
            </Button>
          </div>

          {loadingUfs && topUfs.length === 0 ? (
            <p className="py-6 text-xs text-muted-foreground">
              <Trans>Calculating geographic distribution…</Trans>
            </p>
          ) : topUfs.length === 0 ? (
            <p className="py-6 text-xs text-muted-foreground">
              <Trans>Adjust the filters to see the distribution by state.</Trans>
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

        <div className="ui-card flex flex-col gap-3 p-4" data-testid="descoberta-regions">
          <div className="inline-flex flex-col self-start">
            <h2 className="text-sm font-medium text-foreground">
              <Trans>Distribution by region</Trans>
            </h2>
            <ScribbleUnderline className="mt-0.5 w-full" />
          </div>

          {regions.length === 0 ? (
            <p className="py-4 text-xs text-muted-foreground">
              {loadingUfs ? (
                <Trans>Calculating geographic distribution…</Trans>
              ) : (
                <Trans>Adjust the filters to see the distribution by state.</Trans>
              )}
            </p>
          ) : (
            <ul className="flex flex-col gap-2.5 text-xs">
              {regions.map((region) => {
                const pct = regionTotal > 0 ? (region.count / regionTotal) * 100 : 0;
                return (
                  <li key={region.id} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-foreground">{regionLabel(region.id)}</span>
                      <span className="text-muted-foreground tabular-nums">
                        {formatCompactCount(region.count, locale)} · {pct.toFixed(pct < 10 ? 1 : 0)}
                        %
                      </span>
                    </div>
                    <span className="h-2 overflow-hidden rounded-full bg-muted">
                      <span
                        className="block h-full rounded-full bg-primary/80"
                        style={{ width: `${Math.max(2, Math.round(pct))}%` }}
                      />
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
