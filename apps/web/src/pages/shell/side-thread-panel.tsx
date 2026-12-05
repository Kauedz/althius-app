// Copiado do OpenBot: packages/ui/src/features/conversation/SidePanel.tsx -> apps/web/src/pages/shell/side-thread-panel.tsx
import type { Bot } from "@althius/contracts";
import { t } from "@lingui/core/macro";
import { useEffect, useMemo, useState } from "react";
import { ThreadTabs } from "../../components/threads/ThreadTabs";
import type { ThreadHeaderProps, ThreadItem } from "../../components/threads/thread-types";
import type { createSpaceRpc } from "../../lib/rpc";
import { ResizableSidePanel } from "../ResizableSidePanel";
import { CompactThread } from "./compact-thread";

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
  const [selectedId, setSelectedId] = useState<string | undefined>(threads.at(-1)?.id);
  const selected = threads.find((thread) => thread.id === selectedId) ?? threads.at(-1);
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
      onCloseOthers: (id) => {
        for (const thread of threads) if (thread.id !== id) onClose(thread.id);
      },
      onCloseToTheRight: (id) => {
        const index = threads.findIndex((thread) => thread.id === id);
        for (const thread of threads.slice(index + 1)) onClose(thread.id);
      },
      onMove: () => undefined,
      onToChat,
    }),
    [onClose, onToChat, selected?.id, threads],
  );
  return (
    <ResizableSidePanel open={open} panel="side-thread">
      <aside
        aria-label={t`Side topics`}
        data-testid="side-thread-panel"
        className="flex min-h-0 min-w-0 flex-1 flex-col bg-background shadow-2xl"
      >
        <header className="flex h-[38px] shrink-0 items-center border-b border-edge px-2">
          <ThreadTabs {...tabs} />
        </header>
        <CompactThread
          rpc={rpc}
          bot={bot}
          topicId={selected?.id}
          open={open && Boolean(selected)}
          draftKey={`side:${bot?.id ?? ""}:${selected?.id ?? ""}`}
        />
      </aside>
    </ResizableSidePanel>
  );
}
