import { Badge, Card } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import {
  getComputerCostMeteringEnabled,
  subscribeComputerCostMeteringEnabled,
} from "../lib/bootstrap";
import { rpc } from "../lib/rpc";

function formatUsd(amount: number | null): string {
  if (amount === null) return "—";
  return `US$ ${amount.toFixed(2)}`;
}

/** Estimated monthly computer runtime & cost card rendered in Admin settings when enabled. */
export function AdminComputerCostCard() {
  const { t } = useLingui();
  const enabled = useSyncExternalStore(
    subscribeComputerCostMeteringEnabled,
    getComputerCostMeteringEnabled,
    () => false,
  );

  const summary = useQuery({
    queryKey: ["usage", "computerSummary"],
    queryFn: () => rpc.usage.computerSummary(),
    enabled,
  });

  if (!enabled) return null;

  const data = summary.data;
  if (summary.isLoading && !data) {
    return (
      <Card className="p-4 text-sm text-muted-foreground" data-testid="computer-cost-card">
        <Trans>Loading computer usage…</Trans>
      </Card>
    );
  }
  if (!data) return null;

  const spentPct = data.creditBudget
    ? Math.min(
        100,
        Math.round((data.creditBudget.estimatedSpentUsd / data.creditBudget.budgetUsd) * 100),
      )
    : 0;

  return (
    <Card className="space-y-4 p-4" data-testid="computer-cost-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium text-foreground">
            <Trans>Computer usage (estimate)</Trans>
          </h3>
          <p className="text-xs text-muted-foreground">
            <Trans>
              Estimate based on configured rates ({data.monthKey} UTC). Actual invoices come from
              your provider.
            </Trans>
          </p>
        </div>
        <div className="flex items-center gap-2 text-sm font-medium">
          <span>{data.totalHours} h</span>
          {data.totalCostUsd !== null ? (
            <Badge variant="secondary">{formatUsd(data.totalCostUsd)}</Badge>
          ) : null}
        </div>
      </div>

      {data.creditBudget ? (
        <div className="space-y-1.5" data-testid="computer-credit-budget">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">
              <Trans>
                Estimated {formatUsd(data.creditBudget.estimatedSpentUsd)} of{" "}
                {formatUsd(data.creditBudget.budgetUsd)} credit budget
              </Trans>
            </span>
            {data.creditBudget.lowCredit ? (
              <Badge variant="destructive">{t`Low estimated credit`}</Badge>
            ) : null}
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={`h-full transition-colors ${data.creditBudget.lowCredit ? "bg-destructive" : "bg-primary"}`}
              style={{ width: `${spentPct}%` }}
            />
          </div>
        </div>
      ) : null}

      {data.openRunsOver6h.length > 0 ? (
        <div
          role="alert"
          data-testid="computer-open-over-6h"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <Trans>{data.openRunsOver6h.length} computer session(s) open over 6 hours.</Trans>
        </div>
      ) : null}

      {data.byProvider.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">
            <Trans>By provider</Trans>
          </p>
          <div className="divide-y divide-border rounded-md border border-border text-xs">
            {data.byProvider.map((row) => (
              <div key={row.kind} className="flex items-center justify-between px-3 py-2">
                <span className="font-medium">{row.kind}</span>
                <span className="text-muted-foreground">
                  {row.runs}× · {row.hours} h · {formatUsd(row.costUsd)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {data.byBot.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">
            <Trans>By bot (approximate)</Trans>
          </p>
          <div className="divide-y divide-border rounded-md border border-border text-xs">
            {data.byBot.map((row) => (
              <div key={row.botId} className="flex items-center justify-between px-3 py-2">
                <span>~ {row.botName}</span>
                <span className="text-muted-foreground">
                  {row.hours} h · {formatUsd(row.costUsd)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {data.recentRuns.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">
            <Trans>Recent sessions</Trans>
          </p>
          <div className="divide-y divide-border rounded-md border border-border text-xs">
            {data.recentRuns.slice(0, 5).map((run) => (
              <div key={run.id} className="flex items-center justify-between px-3 py-1.5">
                <span>
                  {run.kind} · {run.endReason ?? t`open`}
                </span>
                <span className="text-muted-foreground">
                  {run.hours} h · {formatUsd(run.costUsd)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </Card>
  );
}
