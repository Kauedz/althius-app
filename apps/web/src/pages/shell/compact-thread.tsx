// Copiado do OpenBot: packages/ui/src/features/conversation/SidePanel.tsx -> apps/web/src/pages/shell/compact-thread.tsx
import type { Bot, ThreadSnapshot } from "@althius/contracts";
import type { ComposerMention } from "@althius/core";
import {
  foldPeerReplies,
  newClientId,
  resolveComposerSendPlan,
  runThreadSubscription,
} from "@althius/core";
import { useEffect, useMemo, useRef, useState } from "react";
import type { createSpaceRpc } from "../../lib/rpc";
import { isThreadSnapshotEvent, reduceThreadSnapshot } from "../../lib/thread-events";
import { Composer } from "./composer";
import { Transcript } from "./transcript";

type SpaceRpc = ReturnType<typeof createSpaceRpc>;

/** A bot's main thread when topicId is absent, otherwise one of its topics; live while open. */
function useCompactThreadSnapshot(
  rpc: SpaceRpc,
  botId: string | undefined,
  topicId: string | undefined,
  open: boolean,
) {
  const [snapshot, setSnapshot] = useState<ThreadSnapshot | null>(null);
  const current = useRef<ThreadSnapshot | null>(null);
  useEffect(() => {
    current.current = null;
    setSnapshot(null);
    if (!open || !botId) return;
    const controller = new AbortController();
    const target = topicId ? { botId, topicId } : { botId };
    const commit = (next: ThreadSnapshot | null) => {
      if (!next || controller.signal.aborted) return;
      current.current = next;
      setSnapshot(next);
    };
    const load = async () => {
      const next = await rpc.threads.get(target, { signal: controller.signal });
      if (!current.current || current.current.cursor <= next.cursor) commit(next);
      return current.current ?? next;
    };
    void runThreadSubscription({
      signal: controller.signal,
      loadInitial: load,
      loadHead: () => rpc.threads.head(target, { signal: controller.signal }),
      refresh: load,
      currentSnapshot: () => current.current,
      subscribe: (cursor, signal) => rpc.threads.subscribe({ ...target, cursor }, { signal }),
      applyEvent: (event) => {
        const previous = current.current;
        if (previous && event.threadId === previous.threadId && isThreadSnapshotEvent(event))
          commit(reduceThreadSnapshot(previous, event));
      },
      onEvent: () => undefined,
    });
    return () => controller.abort();
  }, [botId, open, rpc, topicId]);
  return snapshot;
}

/** One thread with its composer, small enough for a side panel or the desktop dock. */
export function CompactThread({
  rpc,
  bot,
  topicId,
  open,
  draftKey,
}: {
  rpc: SpaceRpc;
  bot: Bot | undefined;
  /** Absent for the bot's main thread. */
  topicId?: string;
  open: boolean;
  draftKey: string;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [sending, setSending] = useState(false);
  const snapshot = useCompactThreadSnapshot(rpc, bot?.id, topicId, open);
  const target = bot ? (topicId ? { botId: bot.id, topicId } : { botId: bot.id }) : null;
  const send = async (text: string, mentions: ComposerMention[], clientNonce: string) => {
    if (!target || !text.trim() || sending) return false;
    const plan = resolveComposerSendPlan({ text, mentions, hasAttachments: false });
    if (plan.isNoOp) return false;
    setSending(true);
    try {
      await rpc.threads.send({
        ...target,
        text: plan.trimmed,
        mentions: plan.mentionPayload.length ? plan.mentionPayload : undefined,
        clientNonce: clientNonce || newClientId(),
      });
      return true;
    } finally {
      setSending(false);
    }
  };
  const transcript = useMemo(
    () => foldPeerReplies(snapshot?.messages ?? [], { includePeerReceipts: true }),
    [snapshot?.messages],
  );

  return (
    <>
      <div className="min-h-0 flex-1 overflow-hidden">
        <Transcript
          scrollRef={scrollRef}
          scrollRequest={null}
          onScrollRequestHandled={() => undefined}
          artifactTarget={{ botId: bot?.id ?? "" }}
          transcript={transcript}
          showToolActivity
          olderCursor={snapshot?.olderCursor ?? null}
          unreadAfterSeq={null}
          loadingOlder={false}
          answerableAskIds={new Set()}
          dismissableAskIds={new Set()}
          running={Boolean(snapshot?.run)}
          workingBots={[]}
          onLoadOlder={() => undefined}
          onOpenBot={() => undefined}
          onAnswer={async () => undefined}
          onReply={() => undefined}
          onMarkUnread={() => undefined}
          onQuote={() => undefined}
          onReact={async () => undefined}
          onJumpToMessage={() => undefined}
          onOpenPeerMessages={() => undefined}
          memberName={(botId) => (botId === bot?.id ? bot?.name : undefined)}
          peerBot={(botId) => (botId === bot?.id ? bot : undefined)}
          onRefresh={async () => undefined}
          onBotChanged={async () => undefined}
          onAddRoutine={() => undefined}
          voiceReady={false}
          speakingMessageId={null}
          onSpeak={() => undefined}
          onOpenComputer={() => undefined}
        />
      </div>
      <div className="shrink-0 border-t border-edge bg-background px-3 pt-2">
        <Composer
          activeName={bot?.name}
          running={Boolean(snapshot?.run)}
          pendingAttachments={[]}
          attachmentNotice={null}
          sendError={null}
          runError={null}
          runErrorId={null}
          onRunErrorPresented={() => undefined}
          onDismissError={() => undefined}
          sending={sending}
          fileInputRef={fileInputRef}
          onAttachmentPick={() => false}
          onRemoveAttachment={() => undefined}
          onSend={send}
          onStop={async () => {
            if (target) await rpc.threads.stop(target);
          }}
          onOpenModels={() => undefined}
          onOpenConnections={() => undefined}
          artifactTarget={{ botId: bot?.id ?? "" }}
          draftKey={draftKey}
          enterToSend
          agentSkills={[]}
          dictationTranscribe={false}
        />
      </div>
    </>
  );
}
