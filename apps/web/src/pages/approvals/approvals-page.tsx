import type { PendingApproval, Sequence } from "@althius/contracts";
import { usePointerSpotlight } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { AskCard } from "../../components/AskCard";
import { approvalChatPath, usePendingApprovals } from "../../lib/approvals/use-pending-approvals";
import { useSequences } from "../../lib/sequences/use-sequences";
import { CompanyMark } from "../accounts/account-parts";
import { ChannelMark } from "../sequences/channel-mark";
import { SequenceActions } from "../sequences/sequence-actions";
import { useChannelLabels } from "../sequences/sequence-labels";

/**
 * One proposal waiting for a person: whose it is, what it is called, which channels it goes out on and how many steps,
 * with the decision at hand. The whole card opens the sequence, where its messages can be read before deciding.
 */
function ApprovalCard({
  sequence,
  onAction,
}: {
  sequence: Sequence;
  onAction: Parameters<typeof SequenceActions>[0]["onAction"];
}) {
  const { t } = useLingui();
  const channelLabels = useChannelLabels();
  const spotlight = usePointerSpotlight<HTMLElement>();
  const steps = [...sequence.steps].sort((a, b) => a.order - b.order);
  const channels = [...new Set(steps.map((step) => step.channel))];
  const first = steps[0];
  return (
    <li className="min-w-0">
      <article
        aria-label={sequence.name}
        {...spotlight}
        className="group/card ui-spotlight-card relative flex h-full flex-col gap-3 overflow-hidden rounded-xl border border-border bg-card p-4 transition-colors duration-150 ease-out-soft has-[a:hover]:border-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
      >
        <div className="flex items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2">
            <CompanyMark
              name={sequence.accountName}
              domain={sequence.accountDomain}
              className="size-6 text-[10px]"
            />
            <span className="truncate text-sm text-muted-foreground">{sequence.accountName}</span>
          </span>
          <time
            dateTime={sequence.createdAt}
            className="shrink-0 text-xs text-muted-foreground tabular-nums"
          >
            {new Date(sequence.createdAt).toLocaleDateString()}
          </time>
        </div>
        <h3 className="text-base leading-snug font-medium">
          <Link
            to={`/app/sequencias/${sequence.id}`}
            className="after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none"
          >
            {sequence.name}
          </Link>
        </h3>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            {channels.map((channel) => (
              <span key={channel} title={channelLabels[channel]}>
                <ChannelMark channel={channel} size={18} />
              </span>
            ))}
          </span>
          <span>{steps.length === 1 ? t`1 step` : t`${steps.length} steps`}</span>
          {sequence.createdByName ? <span>{t`Proposed by ${sequence.createdByName}`}</span> : null}
        </div>
        {first ? (
          <p className="line-clamp-2 text-[13px] text-muted-foreground">
            {first.subject ?? first.title}
          </p>
        ) : null}
        <div className="relative z-1 mt-auto flex items-center justify-between gap-2 pt-1">
          <SequenceActions sequence={sequence} onAction={onAction} />
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-full border border-primary/60 text-primary transition-transform duration-150 ease-out-soft group-hover/card:translate-x-0.5 motion-reduce:transition-none"
          >
            <ArrowRight strokeWidth={1.8} className="size-4" />
          </span>
        </div>
      </article>
    </li>
  );
}

/** A bot waiting in a chat: the card as the chat shows it, answerable here, with the chat one click away. */
function ChatApproval({
  approval,
  onAnswer,
}: {
  approval: PendingApproval;
  onAnswer: (approval: PendingApproval, answer: string) => Promise<void>;
}) {
  const { t } = useLingui();
  if (approval.block.kind !== "ask") return null;
  return (
    <li className="flex min-w-0 flex-col gap-2">
      <Link
        to={approvalChatPath(approval)}
        aria-label={t`Open chat with ${approval.botName}`}
        className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {approval.botName}
        <ArrowRight strokeWidth={1.8} className="size-3.5" />
      </Link>
      <AskCard
        block={approval.block}
        canAnswer
        canDismiss={false}
        onAnswer={(text) => onAnswer(approval, text)}
        onDismiss={async () => undefined}
      />
    </li>
  );
}

/** Everything the bots wait on a person to allow: what a chat asks, and the sequences they proposed. */
export function ApprovalsPage() {
  const { sequences, loading, error, act } = useSequences({ status: "proposed" });
  const pending = usePendingApprovals();
  const waiting = pending.approvals.length + sequences.length;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-auto px-6 pb-6">
      {error || pending.error ? (
        <p className="text-sm text-muted-foreground">
          <Trans>Couldn't load the approvals</Trans>
        </p>
      ) : !loading && !pending.loading && waiting === 0 ? (
        <p className="font-hand text-lg text-muted-foreground">
          <Trans>Nothing waiting for you</Trans>
        </p>
      ) : (
        <>
          {pending.approvals.length > 0 ? (
            <ul className="flex flex-col gap-5">
              {pending.approvals.map((approval) => (
                <ChatApproval
                  key={approval.messageId}
                  approval={approval}
                  onAnswer={pending.answer}
                />
              ))}
            </ul>
          ) : null}
          {sequences.length > 0 ? (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {sequences.map((sequence) => (
                <ApprovalCard key={sequence.id} sequence={sequence} onAction={act} />
              ))}
            </ul>
          ) : null}
        </>
      )}
    </div>
  );
}
