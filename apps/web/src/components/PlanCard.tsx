import type { MessageBlock } from "@althius/contracts";
import { cn } from "@althius/ui-web";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@althius/ui-web/components/ui/collapsible";
import { useLingui } from "@lingui/react/macro";
import { Check, ChevronDown } from "lucide-react";
import { Shimmer } from "./ai/primitives";

type Plan = Extract<MessageBlock, { kind: "plan" }>;

/**
 * What a bot is doing on a job of several steps, as a timeline: done, under way, left. The header folds it and shows
 * the step in progress. It is the bot's own short wording of the work, never a tool, a model or how it runs.
 */
export function PlanCard({ items }: { items: Plan["items"] }) {
  const { t } = useLingui();
  if (items.length === 0) return null;
  const labels = { todo: t`To do`, doing: t`In progress`, done: t`Done` };
  const done = items.filter((item) => item.status === "done").length;
  const current =
    items.find((item) => item.status === "doing") ?? items.find((item) => item.status === "todo");
  const finished = done === items.length;
  return (
    <Collapsible
      defaultOpen
      data-testid="plan-card"
      className="w-fit min-w-0 max-w-full rounded-2xl border border-border/60 bg-card px-4 py-3 text-[14px]"
    >
      <CollapsibleTrigger className="group flex w-full cursor-pointer items-center gap-2 rounded-md text-start outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="min-w-0 flex-1 truncate">
          {finished || !current ? (
            <span className="text-muted-foreground">{items[items.length - 1]?.text}</span>
          ) : current.status === "doing" ? (
            <Shimmer>{current.text}</Shimmer>
          ) : (
            <span className="text-muted-foreground">{current.text}</span>
          )}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {done}/{items.length}
        </span>
        <ChevronDown
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground transition-transform group-data-panel-open:rotate-180"
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ol className="mt-3">
          {items.map((item, index) => (
            <li
              // The text can repeat, the place cannot.
              key={`${index}:${item.text}`}
              data-status={item.status}
              className={cn(
                "relative flex items-start gap-2.5 pb-3 last:pb-0",
                item.status === "todo" && "text-muted-foreground",
              )}
            >
              {index < items.length - 1 ? (
                <span
                  aria-hidden="true"
                  className="absolute start-[7.5px] top-5 bottom-0 w-px bg-border"
                />
              ) : null}
              <span
                role="img"
                aria-label={labels[item.status]}
                className={cn(
                  "relative mt-[3px] flex size-4 shrink-0 items-center justify-center rounded-full border bg-card",
                  item.status === "done" && "border-success/60 bg-success/15 text-success",
                  item.status === "doing" &&
                    "border-primary text-primary motion-safe:animate-pulse",
                  item.status === "todo" && "border-border",
                )}
              >
                {item.status === "done" ? <Check aria-hidden="true" className="size-3" /> : null}
                {item.status === "doing" ? (
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                ) : null}
              </span>
              <span className={cn(item.status === "done" && "text-muted-foreground")}>
                {item.text}
              </span>
            </li>
          ))}
        </ol>
      </CollapsibleContent>
    </Collapsible>
  );
}
