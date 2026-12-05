// Copiado do OpenBot: packages/ui/src/features/conversation/threads/ThreadTabs.tsx (Solid -> React)
// e ThreadHeader.tsx (NewThreadButton). Mantidos: abas com ícone de estado, fechar com o X sobre
// o ícone, clique do meio, Delete/Backspace, F2 e duplo clique para renomear, Alt+Shift+setas para
// mover, e o menu de contexto (Renomear, Fechar aba, Fechar outras, Fechar à direita, Arquivar).
// Não portados: arrastar para reordenar, painel lateral ("Abrir ao lado do chat"), a pílula
// deslizante e o ajuste do seletor de modelo. Diferença: a conversa principal aparece como a
// primeira aba (no OpenBot ela é uma aba escondida), para quem usa pela primeira vez achar o caminho
// de volta.
import { TOPIC_LIMITS } from "@althius/contracts";
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  Input,
} from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import {
  Archive,
  ArrowRightToLine,
  CircleX,
  MessageCircle,
  PanelRight,
  PencilLine,
  Plus,
  X,
} from "lucide-react";
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { useRef, useState } from "react";
import { IconTooltip } from "../IconTooltip";
import { ThreadStatusText, ThreadTabIcon, threadAttention } from "./ThreadStatusMark";
import { ThreadTitle } from "./ThreadTitle";
import {
  MAIN_THREAD_ID,
  type ThreadHeaderProps,
  type ThreadItem,
  threadBusy,
} from "./thread-types";

function renamable(props: ThreadHeaderProps, thread: ThreadItem | undefined): boolean {
  return thread?.kind === "side" && props.onRename !== undefined;
}

const TAB_CLASS =
  "group/tab relative inline-flex h-7 max-w-[180px] shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] text-muted-foreground transition-colors duration-[120ms] hover:bg-foreground/[0.05] hover:text-foreground aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-sm data-[attention=failed]:text-destructive";

function ThreadTab({
  thread,
  selected,
  renaming,
  onSelect,
  onClose,
  onMove,
  onRename,
  onFinishRename,
}: {
  thread: ThreadItem;
  selected: boolean;
  renaming: boolean;
  onSelect: () => void;
  onClose: () => void;
  onMove: (step: -1 | 1) => void;
  onRename: () => void;
  onFinishRename: (value: string | null) => void;
}) {
  const { t } = useLingui();
  const closePressed = useRef(false);
  const stop = (event: { preventDefault: () => void; stopPropagation: () => void }) => {
    event.preventDefault();
    event.stopPropagation();
  };
  if (renaming) {
    return (
      <Input
        autoFocus
        onFocus={(event) => event.currentTarget.select()}
        className="h-7 w-[180px] rounded-full px-2.5 text-[13px]"
        dir="auto"
        aria-label={t`Topic name`}
        maxLength={TOPIC_LIMITS.title}
        defaultValue={thread.title}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onFinishRename(event.currentTarget.value);
          } else if (event.key === "Escape") {
            stop(event);
            onFinishRename(null);
          }
        }}
        onBlur={(event) => onFinishRename(event.currentTarget.value)}
      />
    );
  }
  return (
    <ContextMenuTrigger
      render={<button type="button" />}
      role="tab"
      aria-selected={selected}
      tabIndex={selected ? 0 : -1}
      data-thread-id={thread.id}
      data-attention={threadAttention(thread.status)}
      title={thread.title}
      className={TAB_CLASS}
      onClick={onSelect}
      onDoubleClick={(event) => {
        if (event.target instanceof Element && event.target.closest("[data-tab-close]")) return;
        onRename();
      }}
      onAuxClick={(event) => {
        if (event.button === 1) onClose();
      }}
      onKeyDown={(event: KeyboardEvent<HTMLElement>) => {
        if (event.key === "Delete" || event.key === "Backspace") {
          event.preventDefault();
          onClose();
        } else if (event.key === "F2") {
          event.preventDefault();
          onRename();
        } else if (
          event.altKey &&
          event.shiftKey &&
          (event.key === "ArrowLeft" || event.key === "ArrowRight")
        ) {
          stop(event);
          onMove(event.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      <span
        data-tab-close=""
        aria-hidden="true"
        title={t`Close tab`}
        className="relative inline-flex size-4 shrink-0 items-center justify-center [&_svg]:size-3.5"
        onPointerDown={(event: ReactPointerEvent) => {
          stop(event);
          closePressed.current = true;
        }}
        onMouseDown={stop}
        onClick={(event) => {
          stop(event);
          if (closePressed.current) onClose();
          closePressed.current = false;
        }}
      >
        <span className="inline-flex group-hover/tab:invisible">
          <ThreadTabIcon status={thread.status} unread={thread.unread} />
        </span>
        <X className="invisible absolute group-hover/tab:visible" />
      </span>
      <ThreadTitle className="min-w-0 truncate" title={thread.title} />
      <ThreadStatusText status={thread.status} unread={thread.unread} />
    </ContextMenuTrigger>
  );
}

export function NewThreadButton({ disabled, onNew }: { disabled: boolean; onNew: () => void }) {
  const { t } = useLingui();
  return (
    <IconTooltip label={t`New topic`}>
      <Button
        variant="floating"
        size="icon-lg"
        aria-label={t`New topic`}
        data-testid="new-topic-button"
        disabled={disabled}
        onClick={onNew}
        className="app-no-drag"
      >
        <Plus strokeWidth={1.7} className="size-[17px]" />
      </Button>
    </IconTooltip>
  );
}

export function ThreadTabs(props: ThreadHeaderProps & { mainTitle: string; hideMain?: boolean }) {
  const { t } = useLingui();
  const list = useRef<HTMLDivElement>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menuTarget, setMenuTarget] = useState<string | null>(null);

  const threadOf = (id: string | null) => props.tabs.find((thread) => thread.id === id);
  const startRename = (id: string) => {
    if (renamable(props, threadOf(id))) setRenaming(id);
  };
  const finishRename = (id: string, value: string | null) => {
    const thread = threadOf(id);
    setRenaming(null);
    const title = value?.trim();
    if (thread && title && title !== thread.title) props.onRename?.(id, title);
    requestAnimationFrame(() =>
      list.current?.querySelector<HTMLElement>(`[data-thread-id="${CSS.escape(id)}"]`)?.focus(),
    );
  };
  const move = (id: string, step: -1 | 1) => {
    const ids = props.tabs.map((thread) => thread.id);
    const index = ids.indexOf(id) + step;
    if (index >= 0 && index < ids.length) props.onMove(id, index);
  };

  const target = threadOf(menuTarget) ?? threadOf(props.activeId);
  const targetId = target?.id ?? props.activeId;
  const targetIndex = props.tabs.findIndex((thread) => thread.id === targetId);
  const hasOthers = props.tabs.some((thread) => thread.id !== targetId);
  const hasTabsToTheRight = targetIndex < props.tabs.length - 1;
  const isSide = target?.kind === "side";
  const targetBusy = target ? threadBusy(target.status) : false;
  const canRename = renamable(props, target);

  return (
    <div
      ref={list}
      role="tablist"
      aria-label={t`Open topics`}
      data-testid="topic-tabs"
      className="app-no-drag flex max-w-[min(720px,calc(100vw-140px))] items-center gap-0.5 overflow-x-auto rounded-full bg-foreground/[0.04] p-0.5 [scrollbar-width:none]"
    >
      {!props.hideMain ? (
        <button
          type="button"
          role="tab"
          aria-selected={props.activeId === MAIN_THREAD_ID}
          tabIndex={props.activeId === MAIN_THREAD_ID ? 0 : -1}
          data-thread-id={MAIN_THREAD_ID}
          className={TAB_CLASS}
          onClick={() => props.onOpen(MAIN_THREAD_ID)}
        >
          <MessageCircle aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">{props.mainTitle}</span>
        </button>
      ) : null}
      {props.tabs.map((thread) => (
        <ContextMenu
          key={thread.id}
          onOpenChange={(open) => setMenuTarget(open ? thread.id : null)}
        >
          <ThreadTab
            thread={thread}
            selected={props.activeId === thread.id}
            renaming={renaming === thread.id}
            onSelect={() => props.onOpen(thread.id)}
            onClose={() => props.onClose(thread.id)}
            onMove={(step) => move(thread.id, step)}
            onRename={() => startRename(thread.id)}
            onFinishRename={(value) => finishRename(thread.id, value)}
          />
          <ContextMenuContent aria-label={t`Topic actions`}>
            {canRename ? (
              <>
                <ContextMenuItem onClick={() => startRename(targetId)}>
                  <PencilLine aria-hidden="true" />
                  <span>{t`Rename`}</span>
                </ContextMenuItem>
                <ContextMenuSeparator />
              </>
            ) : null}
            {isSide && props.onToSide ? (
              <>
                <ContextMenuItem onClick={() => props.onToSide?.(targetId)}>
                  <PanelRight aria-hidden="true" />
                  <span>{t`Open beside the chat`}</span>
                </ContextMenuItem>
                <ContextMenuSeparator />
              </>
            ) : null}
            {props.onToChat ? (
              <ContextMenuItem onClick={() => props.onToChat?.(targetId)}>
                <ArrowRightToLine aria-hidden="true" />
                <span>{t`Move to the chat`}</span>
              </ContextMenuItem>
            ) : null}
            <ContextMenuItem onClick={() => props.onClose(targetId)}>
              <X aria-hidden="true" />
              <span>{t`Close tab`}</span>
            </ContextMenuItem>
            <ContextMenuItem disabled={!hasOthers} onClick={() => props.onCloseOthers(targetId)}>
              <CircleX aria-hidden="true" />
              <span>{t`Close other tabs`}</span>
            </ContextMenuItem>
            <ContextMenuItem
              disabled={!hasTabsToTheRight}
              onClick={() => props.onCloseToTheRight(targetId)}
            >
              <ArrowRightToLine aria-hidden="true" />
              <span>{t`Close tabs to the right`}</span>
            </ContextMenuItem>
            {isSide && props.onArchive ? (
              <>
                <ContextMenuSeparator />
                <ContextMenuItem disabled={targetBusy} onClick={() => props.onArchive?.(targetId)}>
                  <Archive aria-hidden="true" />
                  <span>{t`Archive`}</span>
                </ContextMenuItem>
              </>
            ) : null}
          </ContextMenuContent>
        </ContextMenu>
      ))}
    </div>
  );
}
