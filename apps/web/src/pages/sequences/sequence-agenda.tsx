import type { Sequence, SequenceStep } from "@althius/contracts";
import { Trans, useLingui } from "@lingui/react/macro";
import { Link } from "react-router-dom";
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

function Row({ entry }: { entry: Entry }) {
  const channels = useChannelLabels();
  const when = useWhen(entry.sequence.schedule.timezone);
  const reasonOf = useWaitReason();
  const reason = reasonOf(entry.step);
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-1.5 text-sm">
      <span className="w-40 shrink-0 font-medium">
        {entry.step.scheduledAt ? when(entry.step.scheduledAt) : "—"}
      </span>
      <Link
        to={`/app/sequencias/${entry.sequence.id}`}
        className="min-w-0 truncate underline-offset-3 hover:underline"
      >
        {entry.sequence.name}
      </Link>
      <span className="text-muted-foreground">
        {entry.step.order}. {entry.step.title} · {channels[entry.step.channel]}
      </span>
      {reason ? <span className="text-xs text-warning">{reason}</span> : null}
    </li>
  );
}

/**
 * Every step still to go out from the running sequences in one list, with the time the sender planned for it. It is
 * how overlapping sequences are seen side by side, each one spaced from the others.
 */
export function SequenceAgenda({ sequences }: { sequences: Sequence[] }) {
  const { t } = useLingui();
  const entries = pendingEntries(sequences);
  if (entries.length === 0) return null;
  const more = entries.length - SHOWN;
  return (
    <details className="rounded-xl border border-border bg-card px-4 py-2">
      <summary className="cursor-pointer text-sm font-medium">
        {entries.length === 1
          ? t`Agenda · ${entries.length} send`
          : t`Agenda · ${entries.length} sends`}
      </summary>
      <ul className="mt-1 divide-y divide-border">
        {entries.slice(0, SHOWN).map((entry) => (
          <Row key={entry.step.id} entry={entry} />
        ))}
      </ul>
      {more > 0 ? (
        <p className="py-1.5 text-xs text-muted-foreground">
          <Trans>and {more} more</Trans>
        </p>
      ) : null}
    </details>
  );
}
