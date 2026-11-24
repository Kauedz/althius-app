import type {
  ApproveProspectDraftInput,
  ContentPost,
  FunnelEventType,
  PendingApproval,
  PostProposalItem,
  ProspectReplyDraft,
  RejectProspectDraftInput,
  Sequence,
} from "@althius/contracts";
import { Badge, Button, Input, Textarea, toast, usePointerSpotlight } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { AlertTriangle, ArrowRight, CheckCheck, Send, ShieldAlert, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { AskCard } from "../../components/AskCard";
import {
  EmptyState,
  type FilterChipOption,
  FilterChips,
  ListSectionHeader,
} from "../../components/list-toolbar";
import {
  approvalChatPath,
  buildApprovalQueue,
  usePendingApprovals,
  usePendingProspectDrafts,
} from "../../lib/approvals/use-pending-approvals";
import { useSequences } from "../../lib/sequences/use-sequences";
import { errorText } from "../../lib/user-error";
import { CompanyMark } from "../accounts/account-parts";
import { DeletePostDialog } from "../marketing/delete-post-dialog";
import { ChannelMark } from "../sequences/channel-mark";
import { SequenceActions } from "../sequences/sequence-actions";
import { useChannelLabels } from "../sequences/sequence-labels";

const APPROVAL_FILTERS = ["all", "prospect_draft", "chat", "sequence", "post"] as const;
type ApprovalFilter = (typeof APPROVAL_FILTERS)[number];

/** The card surface every approval shares (OpenMausBot ApprovalCard / SIMPLE_CARD: 12px, hairline edge). */
const CARD = "ui-card relative flex h-full flex-col gap-3 overflow-hidden p-4";

function useDraftEventLabel() {
  const { t } = useLingui();
  return (eventType: FunnelEventType): string => {
    switch (eventType) {
      case "inbound_reply":
        return t`Reply received`;
      case "signal_added":
        return t`Signal added`;
      case "sequence_no_reply":
        return t`Sequence without reply`;
      case "form_submitted":
        return t`Form submitted`;
      case "meeting_cancelled":
        return t`Meeting cancelled`;
      case "meeting_no_show":
        return t`Meeting no-show`;
      case "meeting_logged":
        return t`Meeting logged`;
      case "meeting_booked":
        return t`Meeting booked`;
      case "account_stage_changed":
        return t`Stage changed`;
    }
  };
}

/** Editable bot-drafted message to a prospect waiting for human review before sending. */
function ProspectDraftCard({
  draft,
  onApprove,
  onReject,
}: {
  draft: ProspectReplyDraft;
  onApprove: (input: ApproveProspectDraftInput) => Promise<unknown>;
  onReject: (input: RejectProspectDraftInput) => Promise<unknown>;
}) {
  const { t } = useLingui();
  const channelLabels = useChannelLabels();
  const eventLabel = useDraftEventLabel();
  const [subject, setSubject] = useState(draft.subject ?? "");
  const [body, setBody] = useState(draft.body);
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isLinkedinConnection =
    draft.channel === "linkedin" &&
    (draft.linkedinKind === "connection" || draft.linkedinKind === "connection_note");
  const hasEditedBody = body.trim() !== draft.originalBody.trim();
  const canSend =
    Boolean(draft.channel) &&
    draft.hasSenderAccount &&
    Boolean(draft.recipientAddress) &&
    !isLinkedinConnection &&
    body.trim().length > 0 &&
    hasEditedBody;

  const recipientDisplay = draft.contactName ?? draft.recipientName ?? draft.accountName;

  async function handleApprove() {
    if (!canSend || busy) return;
    setBusy("approve");
    setError(null);
    try {
      await onApprove({
        id: draft.id,
        ...(draft.channel === "email" ? { subject: subject.trim() || null } : {}),
        body: body.trim(),
      });
      toast.success(t`Message sent to prospect`);
    } catch (cause) {
      const msg = errorText(cause, t`Could not send message`);
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(null);
    }
  }

  async function handleReject() {
    if (busy) return;
    setBusy("reject");
    setError(null);
    try {
      await onReject({ id: draft.id });
      toast.success(t`Draft discarded`);
    } catch (cause) {
      const msg = errorText(cause, t`Could not reject draft`);
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className="min-w-0" data-testid={`prospect-draft-${draft.id}`}>
      <article
        aria-label={t`Draft for ${recipientDisplay} at ${draft.accountName}`}
        className={CARD}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            to={`/app/contas/${encodeURIComponent(draft.accountId)}`}
            className="flex min-w-0 items-center gap-2 hover:underline"
          >
            <CompanyMark
              name={draft.accountName}
              domain={draft.accountDomain}
              className="size-6 text-[11px]"
            />
            <span className="truncate text-sm font-medium text-foreground">
              {draft.accountName}
            </span>
          </Link>
          <time
            dateTime={draft.createdAt}
            className="shrink-0 text-xs text-muted-foreground tabular-nums"
          >
            {new Date(draft.createdAt).toLocaleDateString()}
          </time>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {draft.channel ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-foreground">
              <ChannelMark channel={draft.channel} size={13} />
              <span>{channelLabels[draft.channel]}</span>
            </span>
          ) : (
            <Badge variant="outline" className="border-warning/40 bg-warning/10 text-warning">
              <Trans>No sender channel</Trans>
            </Badge>
          )}
          <Badge variant="secondary" className="text-xs">
            {eventLabel(draft.eventType)}
          </Badge>
          {draft.contactName ? <span>· {draft.contactName}</span> : null}
          {draft.recipientAddress ? (
            <span className="truncate opacity-80">· {draft.recipientAddress}</span>
          ) : null}
          {draft.botName ? <span>· {t`Drafted by ${draft.botName}`}</span> : null}
        </div>

        {draft.contextSummary ? (
          <p className="text-xs text-muted-foreground">{draft.contextSummary}</p>
        ) : null}

        {draft.missingDataNote ? (
          <div
            role="note"
            className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground"
          >
            <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
            <span>{draft.missingDataNote}</span>
          </div>
        ) : null}

        {draft.autoReviewDecision === "ask" && draft.autoReviewReason ? (
          <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <ShieldAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{draft.autoReviewReason}</span>
          </div>
        ) : null}

        {!draft.channel || !draft.hasSenderAccount ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <span>
              <Trans>Connect a sender account to send directly from Approvals.</Trans>
            </span>
            <Link
              to="/app/sequencias"
              className="inline-flex items-center gap-1 font-medium text-foreground hover:underline"
            >
              <Trans>Connect sender</Trans>
              <ArrowRight size={12} aria-hidden="true" />
            </Link>
          </div>
        ) : null}

        {draft.channel === "email" ? (
          <div className="flex flex-col gap-1">
            <label
              htmlFor={`draft-subject-${draft.id}`}
              className="text-xs font-medium text-muted-foreground"
            >
              <Trans>Subject</Trans>
            </label>
            <Input
              id={`draft-subject-${draft.id}`}
              value={subject}
              disabled={busy !== null}
              onChange={(event) => setSubject(event.target.value)}
              placeholder={t`Email subject`}
              className="h-8 text-sm"
            />
          </div>
        ) : null}

        <div className="flex flex-col gap-1">
          <label
            htmlFor={`draft-body-${draft.id}`}
            className="text-xs font-medium text-muted-foreground"
          >
            <Trans>Message</Trans>
          </label>
          <Textarea
            id={`draft-body-${draft.id}`}
            rows={4}
            value={body}
            disabled={busy !== null}
            onChange={(event) => setBody(event.target.value)}
            className="min-h-24 resize-y text-sm"
          />
        </div>

        {error || draft.errorMessage ? (
          <p role="alert" className="text-xs text-destructive">
            {error ?? draft.errorMessage}
          </p>
        ) : null}

        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          <Button
            type="button"
            size="sm"
            disabled={!canSend || busy !== null}
            data-testid={`approve-draft-${draft.id}`}
            onClick={() => void handleApprove()}
          >
            <Send size={13} className="mr-1" aria-hidden="true" />
            {busy === "approve" ? t`Sending…` : t`Approve and send`}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy !== null}
            data-testid={`reject-draft-${draft.id}`}
            onClick={() => void handleReject()}
          >
            {busy === "reject" ? t`Rejecting…` : t`Reject`}
          </Button>
        </div>
      </article>
    </li>
  );
}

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
        className={`group/card ui-spotlight-card ${CARD} transition-colors duration-150 ease-out-soft has-[a:hover]:after:shadow-[inset_0_0_0_1px_var(--primary)] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring`}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2">
            <CompanyMark
              name={sequence.accountName}
              domain={sequence.accountDomain}
              className="size-6 text-[11px]"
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

/** Proposed social post waiting for human approval before scheduling/publishing. */
function PostProposalCard({
  item,
  onApprovePost,
  onRejectPost,
  onDeletePost,
}: {
  item: PostProposalItem;
  onApprovePost?: (id: string) => Promise<void> | void;
  onRejectPost?: (id: string) => Promise<void> | void;
  onDeletePost?: (id: string) => Promise<void> | void;
}) {
  const { t } = useLingui();
  const { post } = item;
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const title = post.title ?? post.caption.slice(0, 80);
  const act = (kind: "approve" | "reject", handler: (id: string) => Promise<void> | void) => {
    setBusy(kind);
    void Promise.resolve(handler(post.id)).finally(() => setBusy(null));
  };
  return (
    <li className="min-w-0">
      <article aria-label={post.title ?? post.caption.slice(0, 60)} className={CARD}>
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="rounded-full bg-foreground/[0.05] px-2 py-0.5 capitalize">
            {post.platform}
          </span>
          {post.scheduledAt ? (
            <time dateTime={post.scheduledAt} className="tabular-nums">
              {new Date(post.scheduledAt).toLocaleDateString()}
            </time>
          ) : null}
        </div>
        <h3 className="text-base leading-snug font-medium">
          <Link to="/app/marketing" className="hover:underline">
            {post.title ?? post.caption.slice(0, 80)}
          </Link>
        </h3>
        <p className="line-clamp-3 text-[13px] text-muted-foreground">{post.caption}</p>
        {onApprovePost || onRejectPost || onDeletePost ? (
          <div className="mt-auto flex items-center gap-2 pt-1">
            {onApprovePost ? (
              <Button
                type="button"
                size="sm"
                disabled={busy !== null}
                data-testid={`approve-post-${post.id}`}
                onClick={() => act("approve", onApprovePost)}
              >
                {busy === "approve" ? t`Approving…` : t`Approve`}
              </Button>
            ) : null}
            {onRejectPost ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy !== null}
                data-testid={`reject-post-${post.id}`}
                onClick={() => act("reject", onRejectPost)}
              >
                {busy === "reject" ? t`Rejecting…` : t`Reject`}
              </Button>
            ) : null}
            {onDeletePost ? (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={t`Delete post`}
                disabled={busy !== null}
                className="ms-auto rounded-lg text-muted-foreground hover:text-destructive"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 strokeWidth={1.7} className="size-4" aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        ) : null}
        {onDeletePost ? (
          <DeletePostDialog
            open={confirmDelete}
            title={title}
            onOpenChange={setConfirmDelete}
            onConfirm={async () => {
              await onDeletePost(post.id);
            }}
          />
        ) : null}
      </article>
    </li>
  );
}

/** Everything the bots wait on a person to allow: prospect drafts, chats, sequences, and marketing posts. */
export function ApprovalsPage({
  posts = [],
  onApprovePost,
  onRejectPost,
  onDeletePost,
}: {
  posts?: readonly ContentPost[];
  onApprovePost?: (id: string) => Promise<void> | void;
  onRejectPost?: (id: string) => Promise<void> | void;
  onDeletePost?: (id: string) => Promise<void> | void;
} = {}) {
  const { sequences, loading, error, act } = useSequences({ status: "proposed" });
  const pending = usePendingApprovals();
  const prospectDrafts = usePendingProspectDrafts();
  const queue = buildApprovalQueue({
    approvals: pending.approvals,
    prospectDrafts: prospectDrafts.drafts,
    sequences,
    posts,
  });
  const prospectDraftItems = queue.filter((item) => item.kind === "prospect_draft");
  const chatItems = queue.filter((item) => item.kind === "chat");
  const sequenceItems = queue.filter((item) => item.kind === "sequence");
  const postItems = queue.filter((item) => item.kind === "post");
  const waiting = queue.length;
  const { t } = useLingui();
  const [filter, setFilter] = useState<ApprovalFilter>("all");
  const shows = (kind: Exclude<ApprovalFilter, "all">) => filter === "all" || filter === kind;
  const filters: readonly FilterChipOption<ApprovalFilter>[] = [
    { value: "all", label: t`All`, count: waiting },
    { value: "prospect_draft", label: t`Prospect drafts`, count: prospectDraftItems.length },
    { value: "chat", label: t`Chats`, count: chatItems.length },
    { value: "sequence", label: t`Sequences`, count: sequenceItems.length },
    { value: "post", label: t`Posts`, count: postItems.length },
  ];
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-auto px-6 pb-6">
      {error || pending.error || prospectDrafts.error ? (
        <p className="text-sm text-muted-foreground">
          <Trans>Couldn't load the approvals</Trans>
        </p>
      ) : !loading && !pending.loading && !prospectDrafts.loading && waiting === 0 ? (
        <EmptyState
          hand
          icon={<CheckCheck aria-hidden="true" />}
          title={<Trans>Nothing waiting for you</Trans>}
        />
      ) : (
        <>
          {waiting > 0 ? (
            <FilterChips
              label={t`Approval type`}
              value={filter}
              options={filters.filter((option) => option.value === "all" || option.count)}
              onChange={setFilter}
              testId="approvals-filter"
            />
          ) : null}
          {shows("prospect_draft") && prospectDraftItems.length > 0 ? (
            <section className="flex flex-col gap-2">
              <ListSectionHeader count={prospectDraftItems.length}>
                <Trans>Prospect message drafts</Trans>
              </ListSectionHeader>
              <ul
                className="t-stagger grid gap-3 lg:grid-cols-2"
                data-testid="prospect-drafts-list"
              >
                {prospectDraftItems.map((item) => (
                  <ProspectDraftCard
                    key={item.draft.id}
                    draft={item.draft}
                    onApprove={prospectDrafts.approve}
                    onReject={prospectDrafts.reject}
                  />
                ))}
              </ul>
            </section>
          ) : null}
          {shows("chat") && chatItems.length > 0 ? (
            <section className="flex flex-col gap-2">
              <ListSectionHeader count={chatItems.length}>
                <Trans>Waiting in chats</Trans>
              </ListSectionHeader>
              <ul className="t-stagger flex flex-col gap-5">
                {chatItems.map((item) => (
                  <ChatApproval
                    key={item.approval.messageId}
                    approval={item.approval}
                    onAnswer={pending.answer}
                  />
                ))}
              </ul>
            </section>
          ) : null}
          {shows("sequence") && sequenceItems.length > 0 ? (
            <section className="flex flex-col gap-2">
              <ListSectionHeader count={sequenceItems.length}>
                <Trans>Proposed sequences</Trans>
              </ListSectionHeader>
              <ul className="t-stagger grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {sequenceItems.map((item) => (
                  <ApprovalCard key={item.sequence.id} sequence={item.sequence} onAction={act} />
                ))}
              </ul>
            </section>
          ) : null}
          {shows("post") && postItems.length > 0 ? (
            <section className="flex flex-col gap-2">
              <ListSectionHeader count={postItems.length}>
                <Trans>Proposed posts</Trans>
              </ListSectionHeader>
              <ul className="t-stagger grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {postItems.map((item) => (
                  <PostProposalCard
                    key={item.post.id}
                    item={item}
                    onApprovePost={onApprovePost}
                    onRejectPost={onRejectPost}
                    onDeletePost={onDeletePost}
                  />
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
