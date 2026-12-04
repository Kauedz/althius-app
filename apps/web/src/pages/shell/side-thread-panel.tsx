// Copiado do OpenBot: packages/ui/src/features/conversation/SidePanel.tsx -> apps/web/src/pages/shell/side-thread-panel.tsx
import type { Bot, ThreadSnapshot } from "@althius/contracts";
import type { ComposerMention } from "@althius/core";
import {
  foldPeerReplies,
  newClientId,
  resolveComposerSendPlan,
  runThreadSubscription,
} from "@althius/core";
import { Button } from "@althius/ui-web";
import { t } from "@lingui/core/macro";
import { useEffect, useMemo, useRef, useState } from "react";
import { ThreadTabs } from "../../components/threads/ThreadTabs";
import type { ThreadHeaderProps, ThreadItem } from "../../components/threads/thread-types";
import { isThreadSnapshotEvent, reduceThreadSnapshot } from "../../lib/thread-events";
import type { createSpaceRpc } from "../../lib/rpc";
import { ResizableSidePanel } from "../ResizableSidePanel";
import { Composer } from "./composer";
import { Transcript } from "./transcript";

function useSideThreadSnapshot(
  rpc: ReturnType<typeof createSpaceRpc>,
  botId: string | undefined,
  topicId: string | undefined,
  open: boolean,
) {
  const [snapshot, setSnapshot] = useState<ThreadSnapshot | null>(null);
  const current = useRef<ThreadSnapshot | null>(null);
  useEffect(() => {
    current.current = null;
    setSnapshot(null);
    if (!open || !botId || !topicId) return;
    const controller = new AbortController();
    const target = { botId, topicId };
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

export function SideThreadPanel({
  rpc,
  bot,
  threads,
  open,
  onToChat,
  onClose,
}: {
  rpc: ReturnType<typeof createSpaceRpc>;
  bot: Bot | undefined;
  threads: readonly ThreadItem[];
  open: boolean;
  onToChat: (id: string) => void;
  onClose: (id: string) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [sending, setSending] = useState(false);
  const [selectedId, setSelectedId] = useState<string | undefined>(threads.at(-1)?.id);
  const selected = threads.find((thread) => thread.id === selectedId) ?? threads.at(-1);
  const snapshot = useSideThreadSnapshot(rpc, bot?.id, selected?.id, open);
  useEffect(() => {
    if (!selected || !threads.some((thread) => thread.id === selected.id))
      setSelectedId(threads.at(-1)?.id);
  }, [selected, threads]);

  const tabs = useMemo<ThreadHeaderProps & { mainTitle: string; hideMain: boolean }>(
    () => ({
      tabs: threads,
      activeId: selected?.id ?? "",
      canStartNew: false,
      mainTitle: "",
      hideMain: true,
      onOpen: setSelectedId,
      onNew: () => undefined,
      onClose,
      onCloseOthers: (id) => threads.forEach((thread) => thread.id !== id && onClose(thread.id)),
      onCloseToTheRight: (id) => {
        const index = threads.findIndex((thread) => thread.id === id);
        threads.slice(index + 1).forEach((thread) => onClose(thread.id));
      },
      onMove: () => undefined,
      onToChat,
    }),
    [onClose, onToChat, selected?.id, threads],
  );
  const send = async (text: string, mentions: ComposerMention[], clientNonce: string) => {
    if (!bot || !selected || !text.trim() || sending) return false;
    const plan = resolveComposerSendPlan({ text, mentions, hasAttachments: false });
    if (plan.isNoOp) return false;
    setSending(true);
    try {
      await rpc.threads.send({
        botId: bot.id,
        topicId: selected.id,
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
    <ResizableSidePanel open={open} panel="side-thread">
      <aside aria-label={t`Side topics`} data-testid="side-thread-panel" className="flex min-h-0 min-w-0 flex-1 flex-col bg-background shadow-2xl">
        <header className="flex h-[38px] shrink-0 items-center border-b border-edge px-2">
          <ThreadTabs {...tabs} />
          <Button variant="ghost" size="icon-sm" aria-label={t`Close side topics`} onClick={() => selected && onClose(selected.id)}>
            <span aria-hidden="true">×</span>
          </Button>
        </header>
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
            onStop={async () => undefined}
            onOpenModels={() => undefined}
            onOpenConnections={() => undefined}
            artifactTarget={{ botId: bot?.id ?? "" }}
            draftKey={`side:${bot?.id ?? ""}:${selected?.id ?? ""}`}
            enterToSend
            agentSkills={[]}
            dictationTranscribe={false}
          />
        </div>
      </aside>
    </ResizableSidePanel>
  );
}
