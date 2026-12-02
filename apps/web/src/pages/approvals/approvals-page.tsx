import type {
  ApprovalQueueItem,
  ApproveProspectDraftInput,
  AutomationPendingApproval,
  ContentPost,
  FunnelEventType,
  PendingApproval,
  PostProposalItem,
  ProspectReplyDraft,
  RejectProspectDraftInput,
} from "@althius/contracts";
import { Badge, Button, cn, Input, Reveal, RevealTableRow, Textarea, toast } from "@althius/ui-web";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@althius/ui-web/components/ui/table";
import { Trans, useLingui } from "@lingui/react/macro";
import {
  AlertTriangle,
  ArrowRight,
  CheckCheck,
  ListOrdered,
  Megaphone,
  MessageSquare,
  Network,
  PenLine,
  Send,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import type { ReactNode } from "react";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AskCard } from "../../components/AskCard";
import { EmptyState, type FilterChipOption, FilterChips } from "../../components/list-toolbar";
import {
  approvalChatPath,
  buildApprovalQueue,
  usePendingApprovals,
  usePendingProspectDrafts,
} from "../../lib/approvals/use-pending-approvals";
import { rpc } from "../../lib/rpc";
import { useSequences } from "../../lib/sequences/use-sequences";
import { errorText } from "../../lib/user-error";
import { CompanyMark } from "../accounts/account-parts";
import { ACTIONS_CELL, ACTIONS_HEAD, FIRST_CELL, FIRST_HEAD, HEAD } from "../accounts/table-style";
import { DeletePostDialog } from "../marketing/delete-post-dialog";
import { ChannelMark } from "../sequences/channel-mark";
import { SequenceActions } from "../sequences/sequence-actions";
import { useChannelLabels } from "../sequences/sequence-labels";

const APPROVAL_FILTERS = ["all", "prospect_draft", "chat", "sequence", "post"] as const;
type ApprovalFilter = (typeof APPROVAL_FILTERS)[number];

/** How many columns a row has, so an opened row's details span all of them. */
const COLUMNS = 6;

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

function itemKey(item: ApprovalQueueItem): string {
  switch (item.kind) {
    case "prospect_draft":
      return `draft-${item.draft.id}`;
    case "chat":
      return `chat-${item.approval.messageId}`;
    case "sequence":
      return `sequence-${item.sequence.id}`;
    case "post":
      return `post-${item.post.id}`;
  }
}

function itemDate(item: ApprovalQueueItem): string | null {
  switch (item.kind) {
    case "prospect_draft":
      return item.draft.createdAt;
    case "chat":
      return item.approval.createdAt;
    case "sequence":
      return item.sequence.createdAt;
    case "post":
      return item.post.scheduledAt ?? item.post.createdAt;
  }
}

/** The bot's question as one line of plain text: the full card, markdown and all, is in the opened row. */
function plainLine(text: string): string {
  return text
    .replace(/[*_`#>[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The kind of request, as the first column reads it. */
function TypeLabel({ kind }: { kind: ApprovalQueueItem["kind"] }) {
  const { t } = useLingui();
  const [Icon, label] =
    kind === "prospect_draft"
      ? [PenLine, t`Draft`]
      : kind === "chat"
        ? [MessageSquare, t`Chat`]
        : kind === "sequence"
          ? [ListOrdered, t`Sequence`]
          : [Megaphone, t`Post`];
  return (
    <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
      <Icon strokeWidth={1.7} className="size-4 shrink-0" aria-hidden="true" />
      <span className="truncate">{label}</span>
    </span>
  );
}

/** Title over one quiet line, the two lines every row's details are read in. */
function Details({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="truncate font-medium text-foreground">{title}</span>
      {children ? (
        <span className="flex min-w-0 items-center gap-1.5 truncate text-xs text-muted-foreground">
          {children}
        </span>
      ) : null}
    </span>
  );
}

function Company({ name, domain }: { name: string; domain: string | null | undefined }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <CompanyMark name={name} domain={domain} className="size-6 text-xs" />
      <span className="truncate">{name}</span>
    </span>
  );
}

/** Editable bot-drafted message to a prospect waiting for human review before sending. */
function ProspectDraftEditor({
  draft,
  onApprove,
  onReject,
}: {
  draft: ProspectReplyDraft;
  onApprove: (input: ApproveProspectDraftInput) => Promise<unknown>;
  onReject: (input: RejectProspectDraftInput) => Promise<unknown>;
}) {
  const { t } = useLingui();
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
    <article
      aria-label={t`Draft for ${recipientDisplay} at ${draft.accountName}`}
      data-testid={`prospect-draft-${draft.id}`}
      className="flex max-w-3xl flex-col gap-3"
    >
      {draft.recipientAddress ? (
        <p className="text-xs text-muted-foreground">{draft.recipientAddress}</p>
      ) : null}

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

      <div className="flex flex-wrap items-center gap-2">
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
    <div className="flex max-w-3xl flex-col gap-2">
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
    </div>
  );
}

/** Approve, reject or delete a proposed post, from its row. */
function PostActions({
  item,
  onApprovePost,
  onRejectPost,
  onDeletePost,
}: {
  item: PostProposalItem;
  onApprovePost?: ((id: string) => Promise<void> | void) | undefined;
  onRejectPost?: ((id: string) => Promise<void> | void) | undefined;
  onDeletePost?: ((id: string) => Promise<void> | void) | undefined;
}) {
  const { t } = useLingui();
  const { post } = item;
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const act = (kind: "approve" | "reject", handler: (id: string) => Promise<void> | void) => {
    setBusy(kind);
    void Promise.resolve(handler(post.id)).finally(() => setBusy(null));
  };
  return (
    <span className="inline-flex items-center justify-end gap-2">
      {onApprovePost ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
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
          variant="ghost"
          disabled={busy !== null}
          data-testid={`reject-post-${post.id}`}
          onClick={() => act("reject", onRejectPost)}
        >
          {busy === "reject" ? t`Rejecting…` : t`Reject`}
        </Button>
      ) : null}
      {onDeletePost ? (
        <>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={t`Delete post`}
            disabled={busy !== null}
            className="rounded-lg text-muted-foreground hover:text-destructive"
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 strokeWidth={1.7} className="size-4" aria-hidden="true" />
          </Button>
          <DeletePostDialog
            open={confirmDelete}
            title={post.title ?? post.caption.slice(0, 80)}
            onOpenChange={setConfirmDelete}
            onConfirm={async () => {
              await onDeletePost(post.id);
            }}
          />
        </>
      ) : null}
    </span>
  );
}

/** Everything the bots wait on a person to allow, in one table: prospect drafts, chats, sequences, and posts. */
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
  const [automationApprovals, setAutomationApprovals] = useState<AutomationPendingApproval[]>([]);
  const [busyAutomationId, setBusyAutomationId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof rpc.automations?.listPendingApprovals !== "function") return;
    let alive = true;
    void rpc.automations
      .listPendingApprovals()
      .then((rows) => {
        if (alive) setAutomationApprovals(rows);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const queue = buildApprovalQueue({
    approvals: pending.approvals,
    prospectDrafts: prospectDrafts.drafts,
    sequences,
    posts,
  });
  const waiting = queue.length + automationApprovals.length;
  const { t } = useLingui();
  const navigate = useNavigate();

  const resolveAutomation = useCallback(
    async (runId: string, decision: "approved" | "rejected") => {
      if (typeof rpc.automations?.resolveApproval !== "function" || busyAutomationId) return;
      setBusyAutomationId(runId);
      try {
        await rpc.automations.resolveApproval({ runId, decision });
        setAutomationApprovals((prev) => prev.filter((item) => item.runId !== runId));
        toast.success(decision === "approved" ? t`Automation resumed` : t`Automation rejected`);
      } catch (cause) {
        toast.error(errorText(cause, t`Could not update approval`));
      } finally {
        setBusyAutomationId(null);
      }
    },
    [busyAutomationId, t],
  );
  const channelLabels = useChannelLabels();
  const eventLabel = useDraftEventLabel();
  const [filter, setFilter] = useState<ApprovalFilter>("all");
  const [opened, setOpened] = useState<string | null>(null);
  const count = (kind: Exclude<ApprovalFilter, "all">) =>
    queue.filter((item) => item.kind === kind).length;
  const filters: readonly FilterChipOption<ApprovalFilter>[] = [
    { value: "all", label: t`All`, count: waiting },
    { value: "prospect_draft", label: t`Prospect drafts`, count: count("prospect_draft") },
    { value: "chat", label: t`Chats`, count: count("chat") },
    { value: "sequence", label: t`Sequences`, count: count("sequence") },
    { value: "post", label: t`Posts`, count: count("post") },
  ];
  const shown = queue.filter((item) => filter === "all" || item.kind === filter);
  const toggle = (key: string) => setOpened((current) => (current === key ? null : key));

  /** The row's own words: what is asked, over one quiet line of what it is about. */
  const details = (item: ApprovalQueueItem): ReactNode => {
    switch (item.kind) {
      case "prospect_draft": {
        const { draft } = item;
        return (
          <Details title={draft.contactName ?? draft.recipientName ?? draft.accountName}>
            {draft.channel ? (
              <ChannelMark channel={draft.channel} size={13} />
            ) : (
              <Badge variant="outline" className="border-warning/40 bg-warning/10 text-warning">
                <Trans>No sender channel</Trans>
              </Badge>
            )}
            <span>{eventLabel(draft.eventType)}</span>
            <span className="truncate">· {draft.body}</span>
          </Details>
        );
      }
      case "chat":
        return (
          <Details
            title={item.approval.block.kind === "ask" ? plainLine(item.approval.block.text) : ""}
          />
        );
      case "sequence": {
        const { sequence } = item;
        const steps = [...sequence.steps].sort((a, b) => a.order - b.order);
        const channels = [...new Set(steps.map((step) => step.channel))];
        const first = steps[0];
        return (
          <Details
            title={
              <Link to={`/app/sequencias/${sequence.id}`} className="hover:underline">
                {sequence.name}
              </Link>
            }
          >
            {channels.map((channel) => (
              <span key={channel} title={channelLabels[channel]} className="shrink-0">
                <ChannelMark channel={channel} size={14} />
              </span>
            ))}
            <span className="shrink-0">
              {steps.length === 1 ? t`1 step` : t`${steps.length} steps`}
            </span>
            {first ? <span className="truncate">· {first.subject ?? first.title}</span> : null}
          </Details>
        );
      }
      case "post": {
        const { post } = item;
        return (
          <Details
            title={
              <Link to="/app/marketing" className="hover:underline">
                {post.title ?? post.caption.slice(0, 80)}
              </Link>
            }
          >
            <span className="shrink-0 capitalize">{post.platform}</span>
            <span className="truncate">· {post.caption}</span>
          </Details>
        );
      }
    }
  };

  const company = (item: ApprovalQueueItem): ReactNode =>
    item.kind === "prospect_draft" ? (
      <Company name={item.draft.accountName} domain={item.draft.accountDomain} />
    ) : item.kind === "sequence" ? (
      <Company name={item.sequence.accountName} domain={item.sequence.accountDomain} />
    ) : (
      <span className="text-muted-foreground">—</span>
    );

  const from = (item: ApprovalQueueItem): string | null =>
    item.kind === "prospect_draft"
      ? item.draft.botName
      : item.kind === "chat"
        ? item.approval.botName
        : item.kind === "sequence"
          ? item.sequence.createdByName
          : null;

  const actions = (item: ApprovalQueueItem, key: string): ReactNode => {
    if (item.kind === "sequence") {
      return <SequenceActions sequence={item.sequence} onAction={act} quiet nowrap />;
    }
    if (item.kind === "post") {
      return (
        <PostActions
          item={item}
          onApprovePost={onApprovePost}
          onRejectPost={onRejectPost}
          onDeletePost={onDeletePost}
        />
      );
    }
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-expanded={opened === key}
        aria-controls={`${key}-details`}
        onClick={() => toggle(key)}
      >
        <Trans>Review</Trans>
      </Button>
    );
  };

  const openedDetails = (item: ApprovalQueueItem): ReactNode =>
    item.kind === "prospect_draft" ? (
      <ProspectDraftEditor
        draft={item.draft}
        onApprove={prospectDrafts.approve}
        onReject={prospectDrafts.reject}
      />
    ) : item.kind === "chat" ? (
      <ChatApproval approval={item.approval} onAnswer={pending.answer} />
    ) : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-6 pb-6">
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
          {automationApprovals.length > 0 ? (
            <div
              className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3.5"
              data-testid="automation-approvals-section"
            >
              <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <Network className="size-3.5" aria-hidden="true" />
                <Trans>Automations waiting for approval</Trans>
              </div>
              <div className="divide-y divide-border">
                {automationApprovals.map((item) => (
                  <div
                    key={item.runId}
                    className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-0"
                    data-testid={`automation-approval-${item.runId}`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <Link
                        to={`/app/automacoes?workflow=${item.workflowId}`}
                        className="text-sm font-medium text-foreground hover:underline"
                      >
                        {item.workflowName}
                      </Link>
                      <p className="line-clamp-2 text-xs text-muted-foreground">{item.question}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyAutomationId === item.runId}
                        data-testid={`automation-approval-reject-${item.runId}`}
                        onClick={() => void resolveAutomation(item.runId, "rejected")}
                      >
                        <Trans>Reject</Trans>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyAutomationId === item.runId}
                        data-testid={`automation-approval-approve-${item.runId}`}
                        onClick={() => void resolveAutomation(item.runId, "approved")}
                      >
                        <Trans>Approve</Trans>
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          {queue.length > 0 ? (
            <FilterChips
              label={t`Approval type`}
              value={filter}
              options={filters.filter((option) => option.value === "all" || option.count)}
              onChange={setFilter}
              testId="approvals-filter"
            />
          ) : null}
          {shown.length > 0 ? (
            <Table className="w-full table-fixed" data-testid="approvals-table">
              <TableHeader>
                <TableRow>
                  <TableHead className={cn(FIRST_HEAD, "w-[11%] min-w-[7rem]")}>
                    <Trans>Type</Trans>
                  </TableHead>
                  <TableHead className={cn(HEAD, "w-[37%] min-w-[14rem]")}>
                    <Trans>Details</Trans>
                  </TableHead>
                  <TableHead className={cn(HEAD, "w-[17%] min-w-[9rem]")}>
                    <Trans>Company</Trans>
                  </TableHead>
                  <TableHead className={cn(HEAD, "w-[11%] min-w-[6rem]")}>
                    <Trans>From</Trans>
                  </TableHead>
                  <TableHead className={cn(HEAD, "w-[9%] min-w-[5rem]")}>
                    <Trans>Date</Trans>
                  </TableHead>
                  <TableHead className={cn(ACTIONS_HEAD, "w-[15%] min-w-[11rem]")}>
                    <span className="sr-only">
                      <Trans>Actions</Trans>
                    </span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((item, index) => {
                  const key = itemKey(item);
                  const isOpen = opened === key;
                  const date = itemDate(item);
                  const opens = item.kind === "prospect_draft" || item.kind === "chat";
                  return [
                    <RevealTableRow
                      key={key}
                      index={index}
                      data-testid={`approval-row-${key}`}
                      data-state={isOpen ? "selected" : undefined}
                      className="h-14 cursor-pointer"
                      onClick={(event) => {
                        const target = event.target as HTMLElement | null;
                        if (target?.closest("button, input, textarea, a, [role='menuitem']"))
                          return;
                        if (opens) toggle(key);
                        else if (item.kind === "sequence")
                          navigate(`/app/sequencias/${item.sequence.id}`);
                      }}
                    >
                      <TableCell className={FIRST_CELL}>
                        <TypeLabel kind={item.kind} />
                      </TableCell>
                      <TableCell>{details(item)}</TableCell>
                      <TableCell>{company(item)}</TableCell>
                      <TableCell className="truncate text-muted-foreground">
                        {from(item) ?? "—"}
                      </TableCell>
                      <TableCell className="text-muted-foreground tabular-nums">
                        {date ? (
                          <time dateTime={date}>{new Date(date).toLocaleDateString()}</time>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell className={ACTIONS_CELL}>
                        <span className="flex items-center justify-end">{actions(item, key)}</span>
                      </TableCell>
                    </RevealTableRow>,
                    isOpen ? (
                      <TableRow
                        key={`${key}-details`}
                        id={`${key}-details`}
                        className="hover:bg-transparent"
                      >
                        <TableCell
                          colSpan={COLUMNS}
                          className="bg-muted/20 px-4 py-4 whitespace-normal"
                        >
                          <Reveal distance={6} blur={3}>
                            {openedDetails(item)}
                          </Reveal>
                        </TableCell>
                      </TableRow>
                    ) : null,
                  ];
                })}
              </TableBody>
            </Table>
          ) : null}
        </>
      )}
    </div>
  );
}
