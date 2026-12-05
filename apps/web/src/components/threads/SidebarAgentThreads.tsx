// Copiado do OpenBot: packages/ui/src/features/sidebar/SidebarAgentThreads.tsx (Solid -> React)
// Mantidos: botão de mostrar/ocultar tópicos sob o bot, a lista inline (tópicos que pedem atenção
// primeiro, depois os 3 mais recentes, "Mostrar mais/menos"), o menu de contexto com Arquivar e o
// carregamento ao passar o mouse ou focar a linha, e o cartão flutuante (ThreadCard: "Novo tópico" +
// lista), que no Althius aparece no cartão de hover do bot na barra de ícones (a barra fica
// recolhida). Não portado: Excluir (o Althius só arquiva tópicos).
import type { Topic } from "@althius/contracts";
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Archive, ChevronDown, MessageCirclePlus, PanelRight } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { ThreadStatusText, ThreadTabIcon } from "./ThreadStatusMark";
import { ThreadTitle } from "./ThreadTitle";
import { openTopicItems } from "./thread-items";
import { type ThreadItem, threadBusy } from "./thread-types";

const EARLIER_LIMIT = 3;

export interface SidebarAgentThreadsModel {
  /** The bot's topics, or undefined until they load. */
  useTopics: (agentId: string, enabled: boolean) => readonly Topic[] | undefined;
  openId: (agentId: string) => string | undefined;
  expanded: (agentId: string) => boolean;
  toggle: (agentId: string) => void;
  onOpen: (agentId: string, threadId: string) => void;
  /** Starts a new topic with the bot (OpenBot sidebar.agentMenu.newThread). */
  onNew?: ((agentId: string) => void) | undefined;
  onArchive?: ((agentId: string, threadId: string) => void) | undefined;
  onToSide?: ((agentId: string, threadId: string) => void) | undefined;
  formatTime: (iso: string) => string;
}

export function needsLook(thread: ThreadItem): boolean {
  return thread.status.kind !== "idle" || (thread.unread ?? 0) > 0;
}

export function shownThreads(
  threads: readonly ThreadItem[],
  openId: string | undefined,
  limit: number,
): ThreadItem[] {
  const latest = threads.slice(0, limit);
  const open = threads.find((thread) => thread.id === openId);
  if (!open || latest.includes(open)) return latest;
  return [...latest.slice(0, limit - 1), open];
}

function ThreadRowItem({
  model,
  agentId,
  thread,
  children,
}: {
  model: SidebarAgentThreadsModel;
  agentId: string;
  thread: ThreadItem;
  children: ReactNode;
}) {
  const { t } = useLingui();
  const busy = threadBusy(thread.status);
  if (!model.onArchive && !model.onToSide) return <li>{children}</li>;
  const archive = model.onArchive;
  return (
    <ContextMenu>
      <ContextMenuTrigger render={<li />}>{children}</ContextMenuTrigger>
      <ContextMenuContent aria-label={t`Topic actions`}>
        {archive ? (
          <ContextMenuItem disabled={busy} onClick={() => archive(agentId, thread.id)}>
            <Archive aria-hidden="true" />
            <span>{t`Archive`}</span>
          </ContextMenuItem>
        ) : null}
        {model.onToSide ? (
          <ContextMenuItem onClick={() => model.onToSide?.(agentId, thread.id)}>
            <PanelRight aria-hidden="true" />
            <span>{t`Open beside the chat`}</span>
          </ContextMenuItem>
        ) : null}
      </ContextMenuContent>
    </ContextMenu>
  );
}

function ThreadRow({
  model,
  agentId,
  thread,
  current,
  onOpen,
}: {
  model: SidebarAgentThreadsModel;
  agentId: string;
  thread: ThreadItem;
  current: boolean;
  onOpen: () => void;
}) {
  return (
    <ThreadRowItem model={model} agentId={agentId} thread={thread}>
      <Button
        variant="ghost"
        data-sidebar-topic={thread.id}
        aria-current={current ? "page" : undefined}
        onClick={onOpen}
        className="h-[30px] w-full justify-start gap-2 rounded-[8px] px-2 text-start text-[13px] font-normal text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground aria-[current=page]:bg-foreground/[0.07] aria-[current=page]:text-foreground"
      >
        <span
          aria-hidden="true"
          className="inline-flex w-4 shrink-0 justify-center text-faint-foreground [&_svg]:size-3.5"
        >
          <ThreadTabIcon status={thread.status} unread={thread.unread} />
        </span>
        <ThreadTitle className="min-w-0 flex-1 truncate" title={thread.title} />
        <ThreadStatusText status={thread.status} unread={thread.unread} />
        <span className="shrink-0 text-[12px] text-faint-foreground tabular-nums">
          {model.formatTime(thread.updatedAt)}
        </span>
      </Button>
    </ThreadRowItem>
  );
}

function InlineThreads({
  model,
  agentId,
  agentName,
  threads,
}: {
  model: SidebarAgentThreadsModel;
  agentId: string;
  agentName: string;
  threads: readonly ThreadItem[];
}) {
  const { t } = useLingui();
  const [all, setAll] = useState(false);
  const openId = model.openId(agentId);
  const active = threads.filter(needsLook);
  const earlier = threads.filter((thread) => !needsLook(thread));
  const shownEarlier = all ? earlier : shownThreads(earlier, openId, EARLIER_LIMIT);
  const shown = [...active, ...shownEarlier];
  const more = earlier.length - shownEarlier.length;
  return (
    <ul
      aria-label={t`Topics of ${agentName}`}
      data-testid="sidebar-topics"
      className="m-0 flex list-none flex-col gap-px ps-9 pe-1 pb-1.5"
    >
      {shown.map((thread) => (
        <ThreadRow
          key={thread.id}
          model={model}
          agentId={agentId}
          thread={thread}
          current={openId === thread.id}
          onOpen={() => model.onOpen(agentId, thread.id)}
        />
      ))}
      {earlier.length > EARLIER_LIMIT ? (
        <li>
          <Button
            variant="ghost"
            aria-expanded={all}
            onClick={() => setAll(!all)}
            className="h-[30px] w-full justify-start gap-2 rounded-[8px] px-2 text-[13px] font-normal text-muted-foreground hover:bg-foreground/[0.04]"
          >
            <span aria-hidden="true" className="inline-flex w-4 shrink-0 justify-center">
              <ChevronDown className={`size-3.5 ${all ? "rotate-180" : ""}`} />
            </span>
            <span className="min-w-0 flex-1 truncate text-start">
              {all ? t`Show less` : t`Show ${more} more`}
            </span>
          </Button>
        </li>
      ) : null}
    </ul>
  );
}

/**
 * OpenBot ThreadCard (SidebarAgentThreads.tsx): "Novo tópico" on top, then every open topic. Rendered
 * inside the rail bot's hover card, which already keeps itself open while the pointer is on it.
 */
export function SidebarThreadCard({
  model,
  agentId,
  agentName,
  open,
  onPick,
}: {
  model: SidebarAgentThreadsModel;
  agentId: string;
  agentName: string;
  open: boolean;
  onPick: () => void;
}) {
  const { t } = useLingui();
  const topics = model.useTopics(agentId, open);
  const threads = useMemo(() => openTopicItems(topics ?? []), [topics]);
  const openId = model.openId(agentId);
  const pick = (action: () => void) => {
    onPick();
    action();
  };
  const onNew = model.onNew;
  const rowClass =
    "h-[30px] w-full justify-start gap-2 rounded-[8px] px-2 text-start text-[13px] font-normal text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground aria-[current=page]:bg-foreground/[0.07] aria-[current=page]:text-foreground";
  return (
    <div
      data-testid="sidebar-threads-card"
      className="mt-2.5 flex flex-col gap-px border-t border-edge pt-2"
    >
      {onNew ? (
        <Button
          variant="ghost"
          data-testid="sidebar-threads-card-new"
          onClick={() => pick(() => onNew(agentId))}
          className={rowClass}
        >
          <span
            aria-hidden="true"
            className="inline-flex w-4 shrink-0 justify-center text-faint-foreground [&_svg]:size-3.5"
          >
            <MessageCirclePlus />
          </span>
          <span className="min-w-0 flex-1 truncate">{t`New topic`}</span>
        </Button>
      ) : null}
      {threads.length > 0 ? (
        <ul
          aria-label={t`Topics of ${agentName}`}
          data-testid="sidebar-topics"
          className="m-0 flex max-h-[240px] list-none flex-col gap-px overflow-y-auto p-0"
        >
          {threads.map((thread) => (
            <ThreadRowItem key={thread.id} model={model} agentId={agentId} thread={thread}>
              <Button
                variant="ghost"
                data-sidebar-topic={thread.id}
                aria-current={openId === thread.id ? "page" : undefined}
                onClick={() => pick(() => model.onOpen(agentId, thread.id))}
                className={rowClass}
              >
                <span
                  aria-hidden="true"
                  className="inline-flex w-4 shrink-0 justify-center text-faint-foreground [&_svg]:size-3.5"
                >
                  <ThreadTabIcon status={thread.status} unread={thread.unread} />
                </span>
                <ThreadTitle className="min-w-0 flex-1 truncate" title={thread.title} />
                <ThreadStatusText status={thread.status} unread={thread.unread} />
                <span className="shrink-0 text-[12px] text-faint-foreground tabular-nums">
                  {model.formatTime(thread.updatedAt)}
                </span>
              </Button>
            </ThreadRowItem>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function SidebarAgentThreads({
  model,
  agentId,
  agentName,
  loadNow = false,
}: {
  model: SidebarAgentThreadsModel;
  agentId: string;
  agentName: string;
  /** Load without waiting for a hover, e.g. for the open bot. */
  loadNow?: boolean;
}) {
  const { t } = useLingui();
  const expanded = model.expanded(agentId);
  const [armed, setArmed] = useState(false);
  const topics = model.useTopics(agentId, loadNow || armed || expanded);
  const threads = useMemo(() => openTopicItems(topics ?? []), [topics]);

  const anchor = useRef<HTMLSpanElement>(null);

  // Hovering or focusing the bot's row loads its topics (OpenBot: model.load on pointerenter).
  useEffect(() => {
    const row = anchor.current?.parentElement;
    if (!row) return;
    const load = () => setArmed(true);
    row.addEventListener("pointerenter", load);
    row.addEventListener("focusin", load);
    return () => {
      row.removeEventListener("pointerenter", load);
      row.removeEventListener("focusin", load);
    };
  }, []);

  const mark = <span ref={anchor} hidden />;
  if (threads.length === 0) return mark;
  return (
    <>
      {mark}
      <Button
        variant="ghost"
        size="icon-xs"
        data-threads-toggle=""
        data-open={expanded ? "" : undefined}
        aria-expanded={expanded}
        aria-label={t`Topics of ${agentName}`}
        title={expanded ? t`Hide topics` : t`Show topics`}
        onClick={() => model.toggle(agentId)}
        className="absolute end-1.5 top-[9px] z-[1] size-[22px] rounded-md bg-sidebar text-muted-foreground opacity-0 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100 data-[open]:opacity-100 hover:bg-foreground/[0.06] hover:text-foreground"
      >
        <ChevronDown
          aria-hidden="true"
          className={`size-4 transition-transform ${expanded ? "rotate-180" : ""}`}
        />
      </Button>
      {expanded ? (
        <InlineThreads model={model} agentId={agentId} agentName={agentName} threads={threads} />
      ) : null}
    </>
  );
}
