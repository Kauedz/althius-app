import {
  DATA_ARTIFACT_MIME_TYPE,
  type DataArtifactPayload,
  DataArtifactPayloadSchema,
  type DataChartSpec,
} from "@althius/contracts";
import { Badge, BrandPulse, Button, Card } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { BarChart3, ExternalLink, Table } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { ArtifactTarget } from "../lib/artifact-open";
import { fetchArtifactBytes } from "../lib/artifact-open";

export function isDataResultArtifact(name: string, mimeType?: string): boolean {
  return mimeType === DATA_ARTIFACT_MIME_TYPE || name.endsWith(".althius-data.json");
}

function numericSeriesPoints(
  rows: ReadonlyArray<Record<string, string | number | boolean | null>>,
  chart: DataChartSpec,
) {
  const limit = Math.min(chart.limit ?? 20, 40);
  const sliced = rows.slice(0, limit);
  return sliced.map((row, idx) => {
    const label = String(row[chart.x] ?? idx + 1);
    const rawY = chart.y ? row[chart.y] : 1;
    const value = typeof rawY === "number" && Number.isFinite(rawY) ? rawY : Number(rawY ?? 0) || 0;
    return { label, value: Math.max(0, value) };
  });
}

function DataSvgChart({ payload }: { payload: DataArtifactPayload }) {
  const { t } = useLingui();
  const chart = payload.chart;
  const points = useMemo(
    () => (chart ? numericSeriesPoints(payload.rows, chart) : []),
    [chart, payload.rows],
  );
  if (!chart || points.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        <Trans>No chart points available.</Trans>
      </p>
    );
  }

  const maxVal = Math.max(1, ...points.map((p) => p.value));
  const width = 360;
  const height = 160;
  const pad = 24;

  if (chart.type === "pie") {
    const total = points.reduce((acc, p) => acc + p.value, 0) || 1;
    let startAngle = 0;
    const cx = 80;
    const cy = 80;
    const r = 64;
    const opacities = [0.95, 0.72, 0.52, 0.36, 0.24, 0.16];
    return (
      <div className="flex flex-wrap items-center gap-4">
        <svg
          viewBox="0 0 160 160"
          width={160}
          height={160}
          role="img"
          aria-label={t`${payload.title} chart`}
          className="shrink-0"
        >
          {points.map((point, idx) => {
            const slice = (point.value / total) * Math.PI * 2;
            const endAngle = startAngle + slice;
            const x1 = cx + r * Math.cos(startAngle);
            const y1 = cy + r * Math.sin(startAngle);
            const x2 = cx + r * Math.cos(endAngle);
            const y2 = cy + r * Math.sin(endAngle);
            const largeArc = slice > Math.PI ? 1 : 0;
            const d = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
            startAngle = endAngle;
            return (
              <path
                key={`${point.label}-${idx}`}
                d={d}
                className="fill-primary stroke-background"
                fillOpacity={opacities[idx % opacities.length]}
                strokeWidth={1.5}
              >
                <title>{`${point.label}: ${point.value}`}</title>
              </path>
            );
          })}
        </svg>
        <ul className="space-y-1 text-xs">
          {points.slice(0, 6).map((p, idx) => (
            <li key={`${p.label}-${idx}`} className="flex items-center justify-between gap-3">
              <span className="truncate max-w-[140px]">{p.label}</span>
              <span className="font-mono text-muted-foreground">{p.value}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (chart.type === "line") {
    const plotW = width - pad * 2;
    const plotH = height - pad * 2;
    const coords = points.map((p, idx) => {
      const x = pad + (points.length === 1 ? plotW / 2 : (idx / (points.length - 1)) * plotW);
      const y = pad + plotH - (p.value / maxVal) * plotH;
      return { ...p, x, y };
    });
    const pathD = coords.map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.x} ${pt.y}`).join(" ");
    return (
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-40 w-full"
        role="img"
        aria-label={t`${payload.title} chart`}
      >
        <line
          x1={pad}
          y1={pad + plotH}
          x2={pad + plotW}
          y2={pad + plotH}
          className="stroke-border"
          strokeWidth={1}
        />
        <path d={pathD} fill="none" className="stroke-primary" strokeWidth={2} />
        {coords.map((pt, idx) => (
          <circle key={`${pt.label}-${idx}`} cx={pt.x} cy={pt.y} r={3} className="fill-primary">
            <title>{`${pt.label}: ${pt.value}`}</title>
          </circle>
        ))}
      </svg>
    );
  }

  // Bar chart
  const plotW = width - pad * 2;
  const plotH = height - pad * 2;
  const barStep = plotW / points.length;
  const barW = Math.max(4, barStep * 0.65);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-40 w-full"
      role="img"
      aria-label={t`${payload.title} chart`}
    >
      <line
        x1={pad}
        y1={pad + plotH}
        x2={pad + plotW}
        y2={pad + plotH}
        className="stroke-border"
        strokeWidth={1}
      />
      {points.map((pt, idx) => {
        const barH = (pt.value / maxVal) * plotH;
        const x = pad + idx * barStep + (barStep - barW) / 2;
        const y = pad + plotH - barH;
        return (
          <g key={`${pt.label}-${idx}`}>
            <rect
              x={x}
              y={y}
              width={barW}
              height={Math.max(1, barH)}
              rx={2}
              className="fill-primary"
            >
              <title>{`${pt.label}: ${pt.value}`}</title>
            </rect>
            <text
              x={x + barW / 2}
              y={height - 6}
              textAnchor="middle"
              className="fill-muted-foreground text-[9px]"
            >
              {pt.label.slice(0, 8)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function DataResultPreview({
  payload,
  maxPreviewRows = 50,
}: {
  payload: DataArtifactPayload;
  maxPreviewRows?: number;
}) {
  const columns = payload.columns.map((c) => c.name);
  const rows = payload.rows.slice(0, maxPreviewRows);

  return (
    <div className="space-y-3" data-testid="data-result-preview">
      {payload.kind === "chart" && payload.chart ? (
        <DataSvgChart payload={payload} />
      ) : (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/40">
                {columns.map((col) => (
                  <th key={col} className="px-2.5 py-1.5 text-left font-medium text-foreground">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => (
                <tr key={idx} className="border-b border-border/60 last:border-b-0">
                  {columns.map((col) => (
                    <td key={col} className="px-2.5 py-1 text-muted-foreground">
                      {row[col] === null || row[col] === undefined ? "—" : String(row[col])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function DataResultBytesPreview({ bytes }: { bytes: Uint8Array }) {
  const payload = useMemo(() => {
    try {
      const parsed = JSON.parse(new TextDecoder("utf-8").decode(bytes));
      const valid = DataArtifactPayloadSchema.safeParse(parsed);
      return valid.success ? valid.data : null;
    } catch {
      return null;
    }
  }, [bytes]);

  if (!payload) {
    return (
      <p className="p-6 text-sm text-muted-foreground">
        <Trans>Could not decode data result.</Trans>
      </p>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-5xl space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-medium">{payload.title}</h2>
          <Badge variant="secondary">
            {payload.rows.length} / {payload.totalRows}
          </Badge>
        </div>
        <DataResultPreview payload={payload} maxPreviewRows={200} />
      </div>
    </div>
  );
}

export function DataResultCard({
  target,
  artifactId,
  name,
}: {
  target: ArtifactTarget;
  artifactId: string;
  name: string;
}) {
  const [payload, setPayload] = useState<DataArtifactPayload | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchArtifactBytes(target, artifactId)
      .then((bytes) => {
        if (!active) return;
        const parsed = JSON.parse(new TextDecoder("utf-8").decode(bytes));
        const valid = DataArtifactPayloadSchema.safeParse(parsed);
        if (valid.success) setPayload(valid.data);
        else setFailed(true);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [artifactId, target]);

  if (failed) {
    return (
      <Card className="w-full max-w-md p-3 text-xs text-muted-foreground">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate">{name}</span>
          <Link to={`/app/artifacts/${artifactId}`} className="underline">
            <Trans>Open</Trans>
          </Link>
        </div>
      </Card>
    );
  }

  if (!payload) {
    return (
      <Card className="flex w-full max-w-md items-center gap-2 p-3 text-xs text-muted-foreground">
        <BrandPulse size="sm" />
        <span className="truncate">{name}</span>
      </Card>
    );
  }

  return (
    <Card className="w-full max-w-lg space-y-2.5 p-3.5" data-testid="data-result-card">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {payload.kind === "chart" ? (
            <BarChart3 size={14} className="shrink-0 text-muted-foreground" aria-hidden="true" />
          ) : (
            <Table size={14} className="shrink-0 text-muted-foreground" aria-hidden="true" />
          )}
          <span className="truncate text-sm font-medium">{payload.title}</span>
          {payload.truncated ? (
            <Badge variant="outline">
              <Trans>Truncated</Trans>
            </Badge>
          ) : null}
        </div>
        <Button
          size="sm"
          variant="ghost"
          nativeButton={false}
          render={<Link to={`/app/artifacts/${artifactId}`} />}
        >
          <ExternalLink size={13} className="mr-1" aria-hidden="true" />
          <Trans>Open</Trans>
        </Button>
      </div>
      <DataResultPreview payload={payload} maxPreviewRows={8} />
    </Card>
  );
}
