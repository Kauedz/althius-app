import { Badge, Button, cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Building2, Play, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { SubtleNumber } from "../../components/SubtleNumber";
import { useMarketingEngagement } from "../../lib/marketing/use-marketing-engagement";

/**
 * Shows B2B companies that interacted with workspace Instagram posts and recorded an
 * `engajou-instagram` signal, plus an unmatched review queue with LGPD Forget. Never shows PF lead lists.
 */
export function MarketingEngagementTab() {
  const { t } = useLingui();
  const engagement = useMarketingEngagement(true);
  const summary = engagement.summary;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
          <span>
            <SubtleNumber
              value={summary?.matchedCompaniesCount ?? 0}
              className="font-semibold text-foreground"
            />{" "}
            {t`matched companies`}
          </span>
          <span>
            <SubtleNumber
              value={summary?.totalEngagements ?? 0}
              className="font-semibold text-foreground"
            />{" "}
            {t`company interactions`}
          </span>
          <span>
            <SubtleNumber
              value={summary?.unmatchedCount ?? 0}
              className="font-semibold text-foreground"
            />{" "}
            {t`unmatched`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={engagement.running}
            onClick={() => void engagement.runCollect({ dryRun: true })}
          >
            <Play aria-hidden="true" className="size-3.5" />
            <span>{t`Dry-run preview`}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={engagement.running}
            onClick={() => void engagement.runCollect({ dryRun: false })}
          >
            <span>{t`Run collection`}</span>
          </Button>
        </div>
      </div>

      {engagement.lastRun ? (
        <div className="rounded-lg border border-border bg-muted/40 px-3.5 py-2 text-xs text-foreground">
          <span>
            {engagement.lastRun.dryRun ? t`Dry run:` : t`Collection complete:`}{" "}
            {engagement.lastRun.matchedCompanies} {t`companies`},{" "}
            {engagement.lastRun.signalsRecorded} {t`signals`},{" "}
            {engagement.lastRun.profileLookupsUsed} {t`profile lookups`}.
          </span>
          {engagement.lastRun.costCapReached ? (
            <Badge variant="outline" className="ms-2 border-warning/40 bg-warning/10 text-warning">
              {t`Cost cap reached`}
            </Badge>
          ) : null}
        </div>
      ) : null}

      {engagement.error ? (
        <p className="text-xs text-destructive">{t`Could not load Instagram engagement.`}</p>
      ) : null}

      <section aria-label={t`Matched companies`} className="flex flex-col gap-2">
        <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {t`Companies that engaged on Instagram`}
        </h2>
        {summary && summary.matched.length > 0 ? (
          <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {summary.matched.map((item) => (
              <li key={item.id}>
                <Link
                  to={`/app/contas/${encodeURIComponent(item.accountId)}`}
                  className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-3 transition-colors hover:border-primary/50 hover:bg-muted/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-foreground">
                      <Building2 aria-hidden="true" className="size-4 text-muted-foreground" />
                      <span className="truncate">{item.accountName}</span>
                    </span>
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[10px] font-normal",
                        item.confidence === "high"
                          ? "border-success/40 bg-success/10 text-success"
                          : "border-border bg-muted text-muted-foreground",
                      )}
                    >
                      {item.confidence}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    @{item.handle} · {item.matchReason ?? t`company match`}
                  </p>
                  {item.commentText ? (
                    <p className="line-clamp-2 text-xs text-foreground/80">{item.commentText}</p>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        ) : !engagement.loading ? (
          <p className="text-sm text-muted-foreground">
            {t`No company engagement signals recorded yet.`}
          </p>
        ) : null}
      </section>

      {engagement.unmatched.length > 0 ? (
        <section aria-label={t`Unmatched profiles`} className="flex flex-col gap-2">
          <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {t`Unmatched handles (not added as leads)`}
          </h2>
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">{t`Handle`}</th>
                  <th className="px-3 py-2 font-medium">{t`Account type`}</th>
                  <th className="px-3 py-2 font-medium">{t`Website`}</th>
                  <th className="px-3 py-2 text-right font-medium">{t`Interactions`}</th>
                  <th className="px-3 py-2 text-right font-medium">{t`Forget (LGPD)`}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {engagement.unmatched.map((item) => (
                  <tr key={item.handle}>
                    <td className="px-3 py-2 font-mono">@{item.handle}</td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {item.isBusinessAccount
                        ? item.businessCategory || t`Business account`
                        : t`Unclassified`}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">{item.externalUrl ?? "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{item.interactions}</td>
                    <td className="px-3 py-2 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-xs text-destructive"
                        onClick={() => void engagement.forgetHandle(item.handle)}
                      >
                        <Trash2 aria-hidden="true" className="size-3" />
                        <span>{t`Forget`}</span>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
