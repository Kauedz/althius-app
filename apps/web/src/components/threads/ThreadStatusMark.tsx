// Copiado do OpenBot: packages/ui/src/features/conversation/threads/ThreadStatusMark.tsx (Solid -> React)
// TypingDots e SidebarWaitIcon do OpenBot viram pontos e ícones lucide com os tokens do Althius.
import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { CircleHelp, Clock3, Hand, Hourglass, ShieldCheck, Split, X } from "lucide-react";
import type { ReactNode } from "react";
import type { ThreadStatus, ThreadWaitReason } from "./thread-types";

function waitText(reason: ThreadWaitReason): string {
  switch (reason) {
    case "question":
      return t`Waiting for your answer`;
    case "approval":
      return t`Waiting for approval`;
    default:
      return t`Waiting for you to take over`;
  }
}

export function threadStatusLabel(status: ThreadStatus): string {
  switch (status.kind) {
    case "working":
      return t`Thinking`;
    case "queued":
      return t`Queued`;
    case "waiting":
      return waitText(status.reason);
    case "failed":
      return t`Failed`;
    case "awaiting":
      return t`Waiting for replies`;
    default:
      return "";
  }
}

type ThreadMark = ThreadStatus | { kind: "unread" };

function threadMark(status: ThreadStatus, unread: number | undefined): ThreadMark {
  return (status.kind === "idle" || status.kind === "awaiting") && (unread ?? 0) > 0
    ? { kind: "unread" }
    : status;
}

export function threadAttention(status: ThreadStatus): "waiting" | "failed" | undefined {
  if (status.kind === "waiting" || status.kind === "failed") return status.kind;
  return undefined;
}

function WaitIcon({ reason }: { reason: ThreadWaitReason }) {
  if (reason === "question") return <CircleHelp aria-hidden="true" />;
  if (reason === "approval") return <ShieldCheck aria-hidden="true" />;
  return <Hand aria-hidden="true" />;
}

function StatusBadge({ status }: { status: ThreadMark }) {
  return (
    <span
      data-thread-mark={status.kind}
      className="inline-flex size-4 items-center justify-center [&_svg]:size-3.5"
    >
      {status.kind === "working" ? (
        <span className="inline-flex items-center gap-[2px] text-status-working">
          <span className="size-[3px] animate-pulse rounded-full bg-current" />
          <span className="size-[3px] animate-pulse rounded-full bg-current [animation-delay:150ms]" />
          <span className="size-[3px] animate-pulse rounded-full bg-current [animation-delay:300ms]" />
        </span>
      ) : null}
      {status.kind === "waiting" ? (
        <span className="text-status-working">
          <WaitIcon reason={status.reason} />
        </span>
      ) : null}
      {status.kind === "queued" ? <Clock3 aria-hidden="true" /> : null}
      {status.kind === "awaiting" ? <Hourglass aria-hidden="true" /> : null}
      {status.kind === "failed" ? <X aria-hidden="true" className="text-destructive" /> : null}
      {status.kind === "unread" ? <span className="size-1.5 rounded-full bg-unread" /> : null}
    </span>
  );
}

export function ThreadTabIcon({
  status,
  unread,
  idle,
}: {
  status: ThreadStatus;
  unread?: number | undefined;
  idle?: (() => ReactNode) | undefined;
}) {
  const mark = threadMark(status, unread);
  if (mark.kind === "idle") return <>{idle?.() ?? <Split aria-hidden="true" />}</>;
  return <StatusBadge status={mark} />;
}

export function ThreadStatusText({
  status,
  unread,
}: {
  status: ThreadStatus;
  unread?: number | undefined;
}) {
  const { t } = useLingui();
  const label = threadStatusLabel(status);
  const count = unread ?? 0;
  return (
    <>
      {label ? <span className="sr-only">{label}</span> : null}
      {count > 0 ? (
        <span className="sr-only">
          {count === 1 ? t`${count} new reply` : t`${count} new replies`}
        </span>
      ) : null}
    </>
  );
}
