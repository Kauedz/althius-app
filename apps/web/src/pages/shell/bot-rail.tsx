import type { Bot, BotSection, Me, Space, ThreadSnapshot } from "@althius/contracts";
import {
  BotAvatar,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  GroupAvatar,
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@althius/ui-web";
import { i18n } from "@lingui/core";
import { Trans, useLingui } from "@lingui/react/macro";
import { PanelLeftOpen, Pencil, Plug, Plus, Trash2 } from "lucide-react";
import type { Dispatch, KeyboardEvent, ReactNode, RefObject, SetStateAction } from "react";
import { Suspense, useRef, useState } from "react";
import { IconTooltip } from "../../components/IconTooltip";
import { desktopBridge } from "../../lib/desktop";
import type { Panel } from "../../lib/right-panel-state";
import {
  compactRosterStatusLabel,
  rosterHasUndismissedRunError,
  rosterWorkStatusLabel,
} from "../../lib/roster-status";
import { WindowChrome } from "../WindowChrome";
import { BotCreatePicker } from "./bot-picker";
import type { RosterDropAction, RosterDropTarget } from "./roster-drop";
import type { sidebarGroupsForSpaces } from "./space-sidebar";

function formatRailTime(isoDate?: string | null): string {
  if (!isoDate) return "";
  try {
    const d = new Date(isoDate);
    if (Number.isNaN(d.getTime())) return "";
    const locale = i18n.locale || "en";
    const now = new Date();
    const sameDay =
      d.getDate() === now.getDate() &&
      d.getMonth() === now.getMonth() &&
      d.getFullYear() === now.getFullYear();
    if (sameDay) return d.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
    const diffDays = Math.floor((now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays < 7) return d.toLocaleDateString(locale, { weekday: "short" });
    return d.toLocaleDateString(locale, { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}

export type BotRailProps = {
  mini: boolean;
  sidebarGroups: ReturnType<
    typeof sidebarGroupsForSpaces<Space["bots"][number], Space["groups"][number]>
  >;
  collapsedSidebarSections: ReadonlySet<string>;
  bootstrapMe: Pick<Me, "spaceId"> | null | undefined;
  botSections: BotSection[];
  spaces: Space[];
  bots: Bot[];
  rosterDropKey: string | null;
  setRosterDropKey: (key: string | null) => void;
  rosterDropAction: (target: RosterDropTarget, sameList: boolean) => RosterDropAction | null;
  applyRosterDrop: (target: RosterDropTarget, sameList: boolean, botIds: string[]) => void;
  openSpaceChat: (spaceId: string, path: string) => void;
  spaceMenuAnchor: RefObject<HTMLElement | null>;
  setSpaceMenu: (menu: { id: string; position: { x: number; y: number } }) => void;
  setRenameSectionTarget: (target: { section: BotSection; spaceId: string }) => void;
  setDeleteSectionTarget: (target: { section: BotSection; spaceId: string }) => void;
  toggleSidebarSection: (key: string) => void;
  inGroup: boolean;
  active: Pick<Bot, "id"> | undefined;
  activeGroup: Pick<Bot, "id"> | { id: string } | undefined;
  dismissedRunErrorIds: ReadonlySet<string>;
  displayedRunError: string | null;
  draggedBotId: string | null;
  setDraggedBotId: (id: string | null) => void;
  botMenu: { kind: "bot" | "group"; id: string } | null;
  setBotMenu: Dispatch<SetStateAction<{ kind: "bot" | "group"; id: string } | null>>;
  reorderRosterBot: (sourceId: string, targetId: string, groupBotIds: string[]) => void;
  activeSnapshot: ThreadSnapshot | null;
  botMenuContent: ReactNode;
  createMenuOpen: boolean;
  setCreateMenuOpen: (open: boolean) => void;
  setMobileSidebarOpen: (open: boolean) => void;
  setPanel: (panel: Panel) => void;
  navigate: (path: string) => void;
  setNewSpaceOpen: (open: boolean) => void;
  setCreateBotOpen: (open: boolean) => void;
  onIntegrations: () => void;
  onRestorePanel: () => void;
  accountMenu: ReactNode;
  /** Module icons shown above the bots while the nav panel is closed. */
  modules?: ReactNode;
  /** Bell/notices launcher shown in the rail footer while the nav panel is closed. */
  notices?: ReactNode;
};

type RailItemCardProps = {
  kind: "bot" | "group";
  id: string;
  name: string;
  preview: string;
  updatedAt?: string | null;
  selected: boolean;
  unread: boolean;
  needsAnswer: boolean;
  rowError: boolean;
  statusText: string | null;
  statusTone: "working" | "error" | "muted";
  mini: boolean;
  tabIndex: number;
  isDropTarget: boolean;
  isDragged: boolean;
  avatar: ReactNode;
  hoverAvatar: ReactNode;
  onSelect: () => void;
  onFocusItem: () => void;
  onKeyMove: (direction: -1 | 1) => void;
  onReorder?: (direction: -1 | 1) => void;
  onContextFocus: (element: HTMLElement) => void;
  onDragStart?: (dataTransfer: DataTransfer) => void;
  onDragOver?: (dataTransfer: DataTransfer) => boolean;
  onDragLeave?: () => void;
  onDrop?: () => void;
  onDragEnd?: () => void;
  menuDisabled: boolean;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  menuContent: ReactNode;
};

function RailItem({
  kind,
  id,
  name,
  preview,
  updatedAt,
  selected,
  unread,
  needsAnswer,
  rowError,
  statusText,
  statusTone,
  mini,
  tabIndex,
  isDropTarget,
  isDragged,
  avatar,
  hoverAvatar,
  onSelect,
  onFocusItem,
  onKeyMove,
  onReorder,
  onContextFocus,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
  menuDisabled,
  menuOpen,
  onMenuOpenChange,
  menuContent,
}: RailItemCardProps) {
  const [hoverOpen, setHoverOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const descId = `rail-desc-${kind}-${id}`;
  const unreadDescId = `roster-unread-${kind}-${id}`;
  const statusDescId = `roster-status-${kind}-${id}`;
  const timeLabel = formatRailTime(updatedAt);
  const describedBy =
    [unread ? unreadDescId : null, statusText ? statusDescId : null, preview ? descId : null]
      .filter(Boolean)
      .join(" ") || undefined;

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      setHoverOpen(false);
      setFocusOpen(false);
      return;
    }
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown") && onReorder) {
      event.preventDefault();
      onReorder(event.key === "ArrowUp" ? -1 : 1);
      return;
    }
    if (!event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      onKeyMove(event.key === "ArrowUp" ? -1 : 1);
    }
  }

  const triggerButton = (
    <ContextMenuTrigger
      render={<HoverCardTrigger delay={300} closeDelay={100} render={<button type="button" />} />}
      data-rail-item="true"
      data-rail-bot-id={kind === "bot" ? id : undefined}
      data-roster-bot-id={mini && kind === "bot" ? id : undefined}
      data-roster-unread={mini && unread ? "true" : undefined}
      data-roster-error={mini && rowError ? "true" : undefined}
      data-roster-drop={isDropTarget ? "true" : undefined}
      draggable={kind === "bot"}
      tabIndex={tabIndex}
      aria-label={name}
      aria-current={selected ? "page" : undefined}
      aria-describedby={describedBy}
      aria-keyshortcuts={kind === "bot" ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
      onFocus={(event) => {
        onFocusItem();
        if (event.currentTarget.matches(":focus-visible")) {
          setFocusOpen(true);
        }
      }}
      onBlur={() => setFocusOpen(false)}
      onKeyDown={handleKeyDown}
      onClick={onSelect}
      onContextMenu={(event) => onContextFocus(event.currentTarget)}
      onDragStart={(event) => onDragStart?.(event.dataTransfer)}
      onDragOver={(event) => {
        if (onDragOver?.(event.dataTransfer)) {
          event.preventDefault();
        }
      }}
      onDragLeave={() => onDragLeave?.()}
      onDrop={(event) => {
        event.preventDefault();
        onDrop?.();
      }}
      onDragEnd={() => onDragEnd?.()}
      className={`focus-brand relative mx-auto flex size-12 shrink-0 items-center justify-center rounded-xl transition-colors duration-150 ${
        selected || isDropTarget ? "bg-foreground/[0.08]" : "hover:bg-foreground/[0.05]"
      } ${kind === "bot" ? "cursor-grab active:cursor-grabbing" : ""}`}
      style={{ opacity: isDragged ? 0.55 : 1 }}
    >
      {selected ? (
        <span
          aria-hidden="true"
          className="absolute start-0 top-2.5 bottom-2.5 w-[3px] rounded-e-full bg-primary"
        />
      ) : null}
      <span className="relative shrink-0">
        {avatar}
        {rowError ? (
          <span
            aria-hidden="true"
            className="absolute -end-0.5 bottom-0 size-2 rounded-full bg-destructive ring-2 ring-sidebar"
          />
        ) : null}
        {unread || needsAnswer ? (
          <span
            aria-hidden="true"
            data-roster-unread-dot={mini ? "" : undefined}
            className="absolute -end-0.5 top-0 size-2 rounded-full bg-unread ring-2 ring-sidebar"
          />
        ) : null}
      </span>
    </ContextMenuTrigger>
  );

  return (
    <div className="relative flex w-full justify-center">
      {unread ? (
        <span id={unreadDescId} className="sr-only">
          <Trans> (unread)</Trans>
        </span>
      ) : null}
      {statusText ? (
        <span id={statusDescId} className="sr-only">
          {statusText}
        </span>
      ) : null}
      {preview ? (
        <span id={descId} className="sr-only">
          {preview}
        </span>
      ) : null}

      <ContextMenu disabled={menuDisabled} open={menuOpen} onOpenChange={onMenuOpenChange}>
        <HoverCard
          open={hoverOpen || focusOpen}
          onOpenChange={(next) => {
            setHoverOpen(next);
            if (!next) setFocusOpen(false);
          }}
        >
          {triggerButton}
          <HoverCardContent side="right" sideOffset={12} className="w-[280px] p-3">
            <div className="flex items-start gap-2.5">
              <span className="shrink-0 pt-0.5">{hoverAvatar}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[14px] font-medium text-foreground" dir="auto">
                    {name}
                  </span>
                  {timeLabel ? (
                    <span className="shrink-0 text-[12px] text-muted-foreground tabular-nums">
                      {timeLabel}
                    </span>
                  ) : null}
                </div>
                {statusText ? (
                  <p
                    className={`mt-0.5 text-[12px] font-medium ${
                      statusTone === "working"
                        ? "text-status-working"
                        : statusTone === "error"
                          ? "text-destructive"
                          : "text-muted-foreground"
                    }`}
                  >
                    {statusText}
                  </p>
                ) : null}
                {preview ? (
                  <p
                    className="mt-1.5 line-clamp-2 text-[13px] leading-snug text-muted-foreground"
                    dir="auto"
                  >
                    {preview}
                  </p>
                ) : null}
              </div>
            </div>
          </HoverCardContent>
        </HoverCard>
        {menuOpen ? <Suspense fallback={null}>{menuContent}</Suspense> : null}
      </ContextMenu>
    </div>
  );
}

/** Grok-Bot-inspired left 64px vertical icon rail holding workspace bots, sections, and global launchers. */
export function BotRail({
  mini,
  sidebarGroups,
  collapsedSidebarSections,
  bootstrapMe,
  botSections,
  spaces,
  bots,
  rosterDropKey,
  setRosterDropKey,
  rosterDropAction,
  applyRosterDrop,
  openSpaceChat,
  spaceMenuAnchor,
  setSpaceMenu,
  setRenameSectionTarget,
  setDeleteSectionTarget,
  toggleSidebarSection,
  inGroup,
  active,
  activeGroup,
  dismissedRunErrorIds,
  displayedRunError,
  draggedBotId,
  setDraggedBotId,
  botMenu,
  setBotMenu,
  reorderRosterBot,
  activeSnapshot,
  botMenuContent,
  createMenuOpen,
  setCreateMenuOpen,
  setMobileSidebarOpen,
  setPanel,
  navigate,
  setNewSpaceOpen,
  setCreateBotOpen,
  onIntegrations,
  onRestorePanel,
  accountMenu,
  modules,
  notices,
}: BotRailProps) {
  const { t } = useLingui();
  const hasWindowChrome = Boolean(desktopBridge());
  const railRef = useRef<HTMLDivElement>(null);

  const activeItemKey = inGroup
    ? activeGroup
      ? `group:${activeGroup.id}`
      : null
    : active
      ? `bot:${active.id}`
      : null;

  const flatItemKeys = sidebarGroups.flatMap((group) => {
    const isCollapsed = Boolean(group.title) && collapsedSidebarSections.has(group.key);
    if (!mini && isCollapsed) return [];
    return group.bots.map((item) => `${item.kind}:${item.chat.id}`);
  });
  const [rovingKey, setRovingKey] = useState<string | null>(null);
  const currentTabKey =
    rovingKey && flatItemKeys.includes(rovingKey)
      ? rovingKey
      : activeItemKey && flatItemKeys.includes(activeItemKey)
        ? activeItemKey
        : (flatItemKeys[0] ?? null);

  function moveRailFocus(fromKey: string, delta: -1 | 1) {
    const index = flatItemKeys.indexOf(fromKey);
    if (index === -1 || flatItemKeys.length === 0) return;
    const nextIndex = (index + delta + flatItemKeys.length) % flatItemKeys.length;
    const nextKey = flatItemKeys[nextIndex];
    if (!nextKey) return;
    setRovingKey(nextKey);
    const buttons = railRef.current?.querySelectorAll<HTMLButtonElement>('[data-rail-item="true"]');
    buttons?.[nextIndex]?.focus();
  }

  return (
    <div
      data-testid="bot-rail"
      className="flex h-full w-16 shrink-0 flex-col items-center border-e border-edge bg-sidebar select-none"
    >
      {/* No logo here (Grok Bot / OpenMausBot rails start with the work): the mark lives in the nav panel header, the account menu and the empty chat. */}
      <div
        className={`app-drag flex w-full shrink-0 flex-col items-center ${
          hasWindowChrome ? "gap-2 pt-3 pb-1" : "h-3"
        }`}
      >
        {hasWindowChrome ? <WindowChrome /> : null}
      </div>

      {modules ? (
        <div className="flex w-full shrink-0 flex-col items-center">
          {modules}
          <hr aria-hidden="true" className="m-0 mt-1 h-px w-8 border-0 bg-edge/70" />
        </div>
      ) : null}

      <div
        ref={railRef}
        className="rk-scroll scroll-fade-y scroll-fade-12 flex min-h-0 w-full flex-1 flex-col items-center gap-2 overflow-y-auto px-1.5 py-2"
      >
        {sidebarGroups.map((group, groupIndex) => {
          const collapsed = Boolean(group.title) && collapsedSidebarSections.has(group.key);
          const groupBotIds = group.bots.flatMap((item) =>
            item.kind === "bot" ? [item.chat.id] : [],
          );
          const hasSpaceActions = group.canOpenSpaceSettings;
          const headerDropTarget: RosterDropTarget | null =
            group.spaceId === bootstrapMe?.spaceId &&
            !group.emptySpaceId &&
            (group.sectionId || group.key.endsWith("unassigned"))
              ? { kind: "section", sectionId: group.sectionId }
              : null;
          const headerDropKey = `rail-header:${group.key}`;
          const section = group.sectionId
            ? (group.spaceId === bootstrapMe?.spaceId
                ? botSections
                : (spaces.find((space) => space.id === group.spaceId)?.botSections ?? [])
              ).find((item) => item.id === group.sectionId)
            : undefined;
          const sectionLabel = group.subtitle
            ? `${group.title}, ${group.subtitle}`
            : (group.title ?? "");

          const dividerTrigger = (
            <ContextMenuTrigger
              render={group.emptySpaceId ? <button type="button" /> : <CollapsibleTrigger />}
              aria-label={
                group.emptySpaceId
                  ? t`Open ${sectionLabel}`
                  : sectionLabel
                    ? collapsed
                      ? t`Expand ${sectionLabel}`
                      : t`Collapse ${sectionLabel}`
                    : undefined
              }
              onClick={() => {
                if (group.emptySpaceId) {
                  openSpaceChat(group.emptySpaceId, "/onboarding");
                }
              }}
              onContextMenu={
                section
                  ? (event) => event.currentTarget.focus()
                  : hasSpaceActions
                    ? (event) => {
                        event.preventDefault();
                        spaceMenuAnchor.current = event.currentTarget;
                        setSpaceMenu({
                          id: group.spaceId,
                          position: { x: event.clientX, y: event.clientY },
                        });
                      }
                    : undefined
              }
              onDragOver={(event) => {
                if (!headerDropTarget || !rosterDropAction(headerDropTarget, false)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                if (rosterDropKey !== headerDropKey) setRosterDropKey(headerDropKey);
              }}
              onDragLeave={() => {
                if (rosterDropKey === headerDropKey) setRosterDropKey(null);
              }}
              onDrop={(event) => {
                if (!headerDropTarget) return;
                event.preventDefault();
                applyRosterDrop(headerDropTarget, false, groupBotIds);
              }}
              className={`focus-brand flex w-10 items-center justify-center rounded-md py-1.5 ${
                rosterDropKey === headerDropKey
                  ? "bg-foreground/[0.08]"
                  : "hover:bg-foreground/[0.04]"
              }`}
            >
              <span aria-hidden="true" className="block h-px w-8 bg-border/60" />
            </ContextMenuTrigger>
          );

          return (
            <Collapsible
              key={group.key}
              open={mini || !collapsed}
              onOpenChange={() => {
                if (!mini) toggleSidebarSection(group.key);
              }}
              data-sidebar-group={mini ? group.key : undefined}
              className="flex w-full flex-col items-center gap-2"
            >
              {(groupIndex > 0 || group.title) && sectionLabel ? (
                <ContextMenu disabled={!section}>
                  <IconTooltip side="inline-end" label={sectionLabel}>
                    {dividerTrigger}
                  </IconTooltip>
                  {section ? (
                    <ContextMenuContent
                      aria-label={t`Actions for ${section.name}`}
                      className="w-[220px]"
                    >
                      <ContextMenuItem
                        onClick={() => setRenameSectionTarget({ section, spaceId: group.spaceId })}
                      >
                        <Pencil />
                        {t`Rename section`}
                      </ContextMenuItem>
                      <ContextMenuItem
                        variant="destructive"
                        onClick={() => setDeleteSectionTarget({ section, spaceId: group.spaceId })}
                      >
                        <Trash2 />
                        {t`Delete section`}
                      </ContextMenuItem>
                    </ContextMenuContent>
                  ) : null}
                </ContextMenu>
              ) : groupIndex > 0 ? (
                <div aria-hidden="true" className="my-1 mx-auto h-px w-8 bg-border/60" />
              ) : null}

              <CollapsibleContent className="flex w-full flex-col items-center gap-2">
                {group.bots.map((item) => {
                  const selected =
                    (item.kind === "bot" && !inGroup && active?.id === item.chat.id) ||
                    (item.kind === "group" && inGroup && activeGroup?.id === item.chat.id);
                  const rowError =
                    item.kind === "bot" &&
                    (rosterHasUndismissedRunError(item.chat.runErrorId, dismissedRunErrorIds) ||
                      (active?.id === item.chat.id && Boolean(displayedRunError)));
                  const workStatusLabel =
                    item.kind === "bot" ? rosterWorkStatusLabel(item.chat.status) : null;
                  const statusText =
                    item.kind === "bot"
                      ? rowError
                        ? t`Error`
                        : (workStatusLabel ?? compactRosterStatusLabel(item.chat.status))
                      : null;
                  const statusTone: "working" | "error" | "muted" = rowError
                    ? "error"
                    : workStatusLabel
                      ? "working"
                      : "muted";
                  const needsAnswer = item.kind === "bot" && item.chat.status === "waiting_input";
                  const rowDropTarget: RosterDropTarget | null =
                    item.chat.spaceId !== bootstrapMe?.spaceId
                      ? null
                      : item.kind === "bot"
                        ? { kind: "bot", chat: item.chat }
                        : {
                            kind: "group",
                            chat: {
                              id: item.chat.id,
                              memberIds: item.chat.members.map((member) => member.botId),
                            },
                          };
                  const rowSameList =
                    Boolean(draggedBotId) && groupBotIds.includes(draggedBotId ?? "");
                  const rowDropKey = `rail-row:${item.kind}:${item.chat.id}`;
                  const itemKey = `${item.kind}:${item.chat.id}`;

                  const renderAvatar = (size: number) =>
                    item.kind === "bot" ? (
                      <BotAvatar
                        avatarSet={item.chat.avatarSet}
                        color={item.chat.color}
                        identity={item.chat.id}
                        size={size}
                        status={item.chat.status}
                      />
                    ) : (
                      <GroupAvatar
                        members={
                          item.chat.id === activeSnapshot?.groupId
                            ? (activeSnapshot.members ?? item.chat.members)
                            : item.chat.members
                        }
                        size={size}
                      />
                    );

                  const previewText =
                    item.kind === "bot"
                      ? item.chat.preview || ""
                      : item.chat.preview ||
                        item.chat.members.map((member) => member.name).join(", ");

                  return (
                    <RailItem
                      key={itemKey}
                      kind={item.kind}
                      id={item.chat.id}
                      name={item.chat.name}
                      preview={previewText}
                      updatedAt={item.chat.updatedAt}
                      selected={selected}
                      unread={item.chat.unread}
                      needsAnswer={needsAnswer}
                      rowError={rowError}
                      statusText={statusText}
                      statusTone={statusTone}
                      mini={mini}
                      tabIndex={currentTabKey === itemKey ? 0 : -1}
                      isDropTarget={rosterDropKey === rowDropKey}
                      isDragged={item.kind === "bot" && draggedBotId === item.chat.id}
                      avatar={renderAvatar(36)}
                      hoverAvatar={renderAvatar(32)}
                      onSelect={() => {
                        setRovingKey(itemKey);
                        openSpaceChat(
                          item.chat.spaceId,
                          item.kind === "bot" ? `/app/${item.chat.id}` : `/app/g/${item.chat.id}`,
                        );
                      }}
                      onFocusItem={() => setRovingKey(itemKey)}
                      onKeyMove={(dir) => moveRailFocus(itemKey, dir)}
                      onReorder={
                        item.kind === "bot"
                          ? (dir) => {
                              const idx = groupBotIds.indexOf(item.chat.id);
                              const target = groupBotIds[idx + dir];
                              if (target) reorderRosterBot(item.chat.id, target, groupBotIds);
                            }
                          : undefined
                      }
                      onContextFocus={(el) => el.focus()}
                      onDragStart={(dt) => {
                        if (item.kind !== "bot") return;
                        setDraggedBotId(item.chat.id);
                        dt.effectAllowed = "move";
                        dt.setData("text/plain", item.chat.id);
                      }}
                      onDragOver={(dt) => {
                        if (!rowDropTarget || !rosterDropAction(rowDropTarget, rowSameList)) {
                          return false;
                        }
                        dt.dropEffect = "move";
                        if (rosterDropKey !== rowDropKey) setRosterDropKey(rowDropKey);
                        return true;
                      }}
                      onDragLeave={() => {
                        if (rosterDropKey === rowDropKey) setRosterDropKey(null);
                      }}
                      onDrop={() => {
                        if (rowDropTarget) applyRosterDrop(rowDropTarget, rowSameList, groupBotIds);
                      }}
                      onDragEnd={() => {
                        setDraggedBotId(null);
                        setRosterDropKey(null);
                      }}
                      menuDisabled={item.chat.spaceId !== bootstrapMe?.spaceId}
                      menuOpen={botMenu?.kind === item.kind && botMenu.id === item.chat.id}
                      onMenuOpenChange={(open) =>
                        setBotMenu((current) =>
                          open
                            ? { kind: item.kind, id: item.chat.id }
                            : current?.kind === item.kind && current.id === item.chat.id
                              ? null
                              : current,
                        )
                      }
                      menuContent={botMenuContent}
                    />
                  );
                })}
              </CollapsibleContent>
            </Collapsible>
          );
        })}
      </div>

      <div className="flex w-full shrink-0 flex-col items-center gap-2 border-t border-edge/50 py-2.5">
        <Popover open={createMenuOpen} onOpenChange={setCreateMenuOpen}>
          <IconTooltip side="inline-end" label={t`Create`}>
            <PopoverTrigger
              className="focus-brand app-no-drag flex size-9 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
              aria-label={t`Create`}
              data-testid="create-menu-trigger"
            >
              <Plus size={18} strokeWidth={1.7} aria-hidden="true" />
            </PopoverTrigger>
          </IconTooltip>
          {createMenuOpen ? (
            <PopoverContent
              side="right"
              align="end"
              sideOffset={10}
              className="app-no-drag w-auto gap-0 overflow-hidden p-0 data-closed:animate-none"
            >
              <BotCreatePicker
                bots={bots}
                onCreateBot={() => {
                  setCreateMenuOpen(false);
                  setMobileSidebarOpen(false);
                  setCreateBotOpen(true);
                }}
                onOpenBot={(id) => {
                  setCreateMenuOpen(false);
                  setMobileSidebarOpen(false);
                  navigate(`/app/${id}`);
                }}
                onCreateGroup={() => {
                  setCreateMenuOpen(false);
                  setMobileSidebarOpen(false);
                  setPanel("create-group");
                }}
                onCreateSpace={() => {
                  setCreateMenuOpen(false);
                  setMobileSidebarOpen(false);
                  setNewSpaceOpen(true);
                }}
              />
            </PopoverContent>
          ) : null}
        </Popover>

        {notices}

        <IconTooltip side="inline-end" label={t`Connect apps`}>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t`Connect apps`}
            data-testid="rail-apps-trigger"
            onClick={onIntegrations}
            className="app-no-drag size-9 rounded-xl text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground"
          >
            <Plug size={18} strokeWidth={1.7} aria-hidden="true" />
          </Button>
        </IconTooltip>

        {mini ? (
          <IconTooltip side="inline-end" label={t`Show bots`}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t`Show bots`}
              data-testid="restore-bots-sidebar"
              onClick={onRestorePanel}
              className="app-no-drag hidden size-9 rounded-xl text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground md:inline-flex"
            >
              <PanelLeftOpen size={18} strokeWidth={1.7} aria-hidden="true" />
            </Button>
          </IconTooltip>
        ) : null}

        {accountMenu}
      </div>
    </div>
  );
}
