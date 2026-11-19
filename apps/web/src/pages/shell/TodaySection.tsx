/**
 * Adapted from transitions.dev (21-accordion) at commit 738de6d (grid-rows 0fr/1fr reveal and chevron flip)
 * using @althius/ui-tokens and prefers-reduced-motion guards.
 */
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { getTodayViewEnabled, subscribeTodayViewEnabled } from "../../lib/bootstrap";
import { useSpaceQueries } from "../../lib/query";

export function TodaySection({ botId }: { botId: string }) {
  const enabled = useSyncExternalStore(
    subscribeTodayViewEnabled,
    getTodayViewEnabled,
    getTodayViewEnabled,
  );
  if (!enabled) return null;
  return <TodaySectionContent botId={botId} />;
}

function TodaySectionContent({ botId }: { botId: string }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const [expanded, setExpanded] = useState(true);
  const query = useQuery(queries.today.summary.queryOptions({ input: { botId } }));

  const data = query.data;
  if (!data) return null;
  const totalCount = data.scratchpad.length + data.accounts.length + data.routines.length;
  if (totalCount === 0) return null;

  const todayDay = new Date().toISOString().slice(0, 10);

  return (
    <section aria-label={t`Today`} className="mb-4 rounded-xl border border-border/60 bg-card">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="flex min-h-10 w-full items-center justify-between gap-2 px-3.5 py-2 text-start text-muted-foreground hover:text-foreground"
      >
        <span className="inline-flex items-center gap-2">
          <span className="label-brand">
            <Trans>Today</Trans>
          </span>
          <span className="text-[12px] font-normal text-muted-foreground tabular-nums">
            {totalCount}
          </span>
        </span>
        <ChevronDown
          className={`size-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${
            expanded ? "rotate-180" : "rotate-0"
          }`}
          aria-hidden="true"
        />
      </button>

      <div
        className={`grid transition-[grid-template-rows] duration-250 ease-out motion-reduce:transition-none ${
          expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        }`}
      >
        <div className="overflow-hidden">
          <div className="space-y-2.5 border-t border-border/50 px-3.5 py-2.5 text-[13px]">
            {data.scratchpad.map((item) => {
              const dueDay = item.dueAt?.slice(0, 10);
              const overdue = Boolean(dueDay && dueDay < todayDay);
              const dueToday = dueDay === todayDay;
              return (
                <div key={`sp-${item.id}`} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-foreground">{item.title}</span>
                  {dueDay ? (
                    <span
                      className={`shrink-0 text-[11.5px] ${
                        overdue
                          ? "font-medium text-destructive"
                          : dueToday
                            ? "font-medium text-warning"
                            : "text-muted-foreground"
                      }`}
                    >
                      {dueDay}
                    </span>
                  ) : item.priority === "high" ? (
                    <span className="shrink-0 text-[11.5px] font-medium text-destructive">
                      <Trans>High</Trans>
                    </span>
                  ) : null}
                </div>
              );
            })}

            {data.accounts.map((acc) => {
              const day = acc.nextStepAt.slice(0, 10);
              const overdue = day < todayDay;
              const dueToday = day === todayDay;
              return (
                <div key={`acc-${acc.id}`} className="flex items-center justify-between gap-2">
                  <Link
                    to={`/app/accounts/${acc.id}`}
                    className="min-w-0 truncate font-medium text-foreground hover:underline"
                  >
                    {acc.name}
                    {acc.nextStepNote ? ` · ${acc.nextStepNote}` : ""}
                  </Link>
                  <span
                    className={`shrink-0 text-[11.5px] ${
                      overdue
                        ? "font-medium text-destructive"
                        : dueToday
                          ? "font-medium text-warning"
                          : "text-muted-foreground"
                    }`}
                  >
                    {day}
                  </span>
                </div>
              );
            })}

            {data.routines.map((routine) => (
              <div key={`rt-${routine.id}`} className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-foreground">{routine.name}</span>
                <span className="shrink-0 text-[11.5px] text-muted-foreground">
                  {routine.nextRunAt.slice(0, 10)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
