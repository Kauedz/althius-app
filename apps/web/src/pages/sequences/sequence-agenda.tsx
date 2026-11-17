import type { Sequence, SequenceStep } from "@althius/contracts";
import { Trans, useLingui } from "@lingui/react/macro";
import { ChevronDown, Clock } from "lucide-react";
import type { CSSProperties } from "react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { ChannelMark } from "./channel-mark";
import { useChannelLabels } from "./sequence-labels";
import { useWaitReason, useWhen } from "./sequence-times";

const SHOWN = 12;

type Entry = { sequence: Sequence; step: SequenceStep };

/** What the sender will send next across the running sequences, in the order it goes out, then what is held back. */
export function pendingEntries(sequences: Sequence[]): Entry[] {
  const entries = sequences
    .filter((sequence) => sequence.status === "active")
    .flatMap((sequence) =>
      sequence.steps
        .filter((step) => step.status === "pending" && (step.scheduledAt || step.waitReason))
        .map((step) => ({ sequence, step })),
    );
  const timeOf = (entry: Entry) =>
    entry.step.scheduledAt ? new Date(entry.step.scheduledAt).getTime() : Number.POSITIVE_INFINITY;
  return entries.sort((a, b) => timeOf(a) - timeOf(b));
}

function Row({ entry, index }: { entry: Entry; index: number }) {
  const channels = useChannelLabels();
  const when = useWhen(entry.sequence.schedule.timezone);
  const reasonOf = useWaitReason();
  const reason = reasonOf(entry.step);
  return (
    <li
      style={{ "--stagger-index": index } as CSSProperties}
      className="rb-stagger-item flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm"
    >
      <span className="inline-flex w-36 shrink-0 items-center gap-1.5 text-xs font-medium text-foreground tabular-nums">
        <Clock aria-hidden="true" className="size-3.5 text-muted-foreground" />
        {entry.step.scheduledAt ? when(entry.step.scheduledAt) : "—"}
      </span>
      <span className="inline-flex size-5 shrink-0 items-center justify-center rounded border border-border bg-background">
        <ChannelMark channel={entry.step.channel} size={12} />
      </span>
      <Link
        to={`/app/sequencias/${entry.sequence.id}`}
        className="min-w-0 truncate font-medium text-foreground underline-offset-3 hover:underline"
      >
        {entry.sequence.name}
      </Link>
      <span className="text-xs text-muted-foreground">
        {entry.step.order}. {entry.step.title} · {channels[entry.step.channel]}
      </span>
      {reason ? <span className="text-xs text-warning">{reason}</span> : null}
    </li>
  );
}

/**
 * Upcoming scheduled sends across active sequences, revealed smoothly with a transitions.dev accordion.
 */
export function SequenceAgenda({ sequences }: { sequences: Sequence[] }) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const entries = pendingEntries(sequences);
  if (entries.length === 0) return null;
  const more = entries.length - SHOWN;
  return (
    <div
      data-open={open ? "true" : "false"}
      className="t-acc overflow-hidden rounded-xl border border-border bg-card"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-2.5 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <span className="flex items-center gap-2">
          <Clock aria-hidden="true" className="size-4 text-muted-foreground" />
          <span>
            {entries.length === 1
              ? t`Agenda · ${entries.length} send`
              : t`Agenda · ${entries.length} sends`}
          </span>
        </span>
        <span className="t-acc-chevron text-muted-foreground">
          <ChevronDown aria-hidden="true" className="size-4" />
        </span>
      </button>
      <div className="t-acc-panel">
        <div className="t-acc-panel-inner">
          <div className="border-t border-border px-4 py-1.5">
            <ul className="divide-y divide-border">
              {entries.slice(0, SHOWN).map((entry, index) => (
                <Row key={`${entry.sequence.id}:${entry.step.id}`} entry={entry} index={index} />
              ))}
            </ul>
            {more > 0 ? (
              <p className="py-1.5 text-xs text-muted-foreground">
                <Trans>and {more} more</Trans>
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
