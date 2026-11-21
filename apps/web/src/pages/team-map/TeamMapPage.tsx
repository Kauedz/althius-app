import type { BotSection, TeamMapBot, TeamMapWorkStatus } from "@althius/contracts";
import { isTeamMapStopCommand, mapDelivery, mapMessageTargets, sentToSummary } from "@althius/core";
import { Badge, BotAvatar, BrandPulse, Button, Card, Spinner, Textarea } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowLeft, Minus, Monitor, Plus, RotateCcw, Send, Shield, Users } from "lucide-react";
import type { KeyboardEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useNavigate } from "react-router-dom";
import {
  getScreensGridEnabled,
  getTeamMapBroadcastEnabled,
  subscribeScreensGridEnabled,
  subscribeTeamMapEnabled,
} from "../../lib/bootstrap";
import { rpc } from "../../lib/rpc";
import { useLiveScreens } from "../../lib/use-live-screens";
import { errorText } from "../../lib/user-error";
import { ScreenThumbnail } from "../screens/ScreensPage";
import { FALLBACK_BOT_COLOR } from "../shell/chat-shared";

interface MentionCandidate {
  key: string;
  label: string;
  insertText: string;
  kind: "everyone" | "team" | "bot";
}

function statusDotClass(status: TeamMapWorkStatus): string {
  switch (status) {
    case "working":
      return "bg-primary animate-pulse motion-reduce:animate-none";
    case "stopped":
      return "bg-destructive";
    default:
      return "bg-muted-foreground/40";
  }
}

export function TeamMapPage() {
  const { t } = useLingui();
  const tRef = useRef(t);
  tRef.current = t;
  const navigate = useNavigate();
  const broadcastEnabled = useSyncExternalStore(
    subscribeTeamMapEnabled,
    getTeamMapBroadcastEnabled,
    () => false,
  );
  const screensGridEnabled = useSyncExternalStore(
    subscribeScreensGridEnabled,
    getScreensGridEnabled,
    () => false,
  );
  const [showScreens, setShowScreens] = useState(false);
  const [bots, setBots] = useState<TeamMapBot[]>([]);
  const liveBotIds = useMemo(() => bots.map((b) => b.id), [bots]);
  const { frames: liveFrames } = useLiveScreens(screensGridEnabled && showScreens, liveBotIds);
  const screenByBotId = useMemo(() => new Map(liveFrames.map((f) => [f.botId, f])), [liveFrames]);
  const [sections, setSections] = useState<BotSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Camera transform adapted from company-graph camera model (zoom 50%..200% + pan)
  const [zoom, setZoom] = useState(100);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ x: number; y: number } | null>(null);

  // Broadcast composer state
  const [message, setMessage] = useState("");
  const [cursorIndex, setCursorIndex] = useState(0);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendResult, setSendResult] = useState<string | null>(null);
  const [confirmPendingCount, setConfirmPendingCount] = useState<number | null>(null);
  const [activeMentionIndex, setActiveMentionIndex] = useState(0);

  const loadMap = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await rpc.teamMap.list();
      setBots(data.bots);
      setSections(data.sections);
    } catch (cause) {
      setLoadError(errorText(cause, tRef.current`Could not load team map`));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMap();
  }, [loadMap]);

  const sectionGroups = useMemo(() => {
    const grouped = sections.map((section) => ({
      key: section.id,
      title: section.name,
      bots: bots.filter((bot) => bot.sectionId === section.id),
    }));
    const unassigned = bots.filter(
      (bot) => !bot.sectionId || !sections.some((s) => s.id === bot.sectionId),
    );
    if (unassigned.length > 0 || grouped.length === 0) {
      grouped.unshift({
        key: "unassigned",
        title: t`General`,
        bots: unassigned,
      });
    }
    return grouped.filter((group) => group.bots.length > 0 || grouped.length === 1);
  }, [bots, sections, t]);

  const composerBots = useMemo(
    () =>
      bots.map((bot) => ({
        id: bot.id,
        name: bot.name,
        section: bot.sectionId ?? undefined,
        chiefOfStaff: bot.chiefOfStaff,
      })),
    [bots],
  );
  const composerTeams = useMemo(
    () => sections.map((section) => ({ key: section.id, name: section.name })),
    [sections],
  );

  const resolvedPreview = useMemo(() => {
    if (!message.trim()) return null;
    const targets = mapMessageTargets(message, composerBots, composerTeams);
    const stop = isTeamMapStopCommand(targets.words);
    const delivery = mapDelivery(targets, composerBots, stop);
    const nameById = new Map(bots.map((bot) => [bot.id, bot.name]));
    const recipientNames = delivery.botIds.map((id) => nameById.get(id) ?? id);
    const summary = sentToSummary(recipientNames);
    return {
      targets,
      delivery,
      stop,
      summary,
      recipientNames,
    };
  }, [bots, composerBots, composerTeams, message]);

  const mentionMatch = useMemo(() => {
    const beforeCursor = message.slice(0, cursorIndex);
    const match = /(?:^|\s)@([^\s@]*)$/.exec(beforeCursor);
    if (!match) return null;
    return {
      query: match[1] ?? "",
      start: beforeCursor.length - match[1]!.length - 1,
      end: cursorIndex,
    };
  }, [cursorIndex, message]);

  const mentionCandidates = useMemo((): MentionCandidate[] => {
    if (!mentionMatch) return [];
    const q = mentionMatch.query.toLowerCase();
    const list: MentionCandidate[] = [
      { key: "everyone", label: "@everyone", insertText: "@everyone ", kind: "everyone" },
      ...sections.map((section) => ({
        key: `team:${section.id}`,
        label: `@${section.name}`,
        insertText: `@${section.name} `,
        kind: "team" as const,
      })),
      ...bots.map((bot) => ({
        key: `bot:${bot.id}`,
        label: `@${bot.name}`,
        insertText: `@${bot.name} `,
        kind: "bot" as const,
      })),
    ];
    return list.filter((item) => item.label.slice(1).toLowerCase().includes(q)).slice(0, 8);
  }, [bots, mentionMatch, sections]);

  function applyMention(candidate: MentionCandidate) {
    if (!mentionMatch) return;
    const next =
      message.slice(0, mentionMatch.start) + candidate.insertText + message.slice(mentionMatch.end);
    const nextCursor = mentionMatch.start + candidate.insertText.length;
    setMessage(next);
    setCursorIndex(nextCursor);
    setActiveMentionIndex(0);
    setConfirmPendingCount(null);
  }

  function statusLabel(status: TeamMapWorkStatus): string {
    switch (status) {
      case "working":
        return t`Working`;
      case "stopped":
        return t`Stopped`;
      default:
        return t`Idle`;
    }
  }

  async function submitBroadcast(confirmAll = false) {
    if (!message.trim() || sending) return;
    setSending(true);
    setSendError(null);
    setSendResult(null);
    try {
      const result = await rpc.teamMap.broadcast({
        message: message.trim(),
        confirmAll: confirmAll || undefined,
      });
      if (result.requiresConfirm) {
        setConfirmPendingCount(result.recipientCount ?? 0);
        return;
      }
      setConfirmPendingCount(null);
      setMessage("");
      const deliveredNames = result.deliveredTo.map((item) => item.name);
      const summary = sentToSummary(deliveredNames);
      const listLabel =
        summary.more > 0
          ? `${summary.names.join(", ")} +${summary.more}`
          : summary.names.join(", ");
      setSendResult(result.stopped ? t`Stopped: ${listLabel}` : t`Sent to: ${listLabel}`);
      void loadMap();
    } catch (cause) {
      setSendError(errorText(cause, t`Could not send message`));
    } finally {
      setSending(false);
    }
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (mentionCandidates.length > 0) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveMentionIndex((i) => (i + 1) % mentionCandidates.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveMentionIndex((i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        const chosen = mentionCandidates[activeMentionIndex];
        if (chosen) {
          event.preventDefault();
          applyMention(chosen);
          return;
        }
      }
      if (event.key === "Escape") {
        setCursorIndex(0);
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submitBroadcast(false);
    }
  }

  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      <header className="flex flex-wrap items-center justify-between gap-3 px-6 pt-6 pb-4 md:pt-8">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t`Back`}
            onClick={() => navigate("/app")}
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </Button>
          <Users
            size={22}
            strokeWidth={1.5}
            className="shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <h1 className="text-heading2 font-light tracking-wide uppercase text-brand-gradient">
            <Trans>Team map</Trans>
          </h1>
          <Badge variant="secondary" className="rounded-full tabular-nums">
            {bots.length}
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          {screensGridEnabled ? (
            <>
              <Button
                variant={showScreens ? "default" : "outline"}
                size="sm"
                data-testid="team-map-show-screens"
                aria-pressed={showScreens}
                onClick={() => setShowScreens((v) => !v)}
              >
                <Monitor size={14} className="mr-1.5" aria-hidden="true" />
                <Trans>Show screens</Trans>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                data-testid="team-map-open-screens"
                onClick={() => navigate("/app/screens")}
              >
                <Trans>Grid</Trans>
              </Button>
            </>
          ) : null}
          <fieldset className="flex items-center gap-1 border-0 p-0" aria-label={t`Canvas zoom`}>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={t`Zoom out`}
              onClick={() => setZoom((z) => Math.max(50, z - 10))}
            >
              <Minus size={14} aria-hidden="true" />
            </Button>
            <span className="min-w-[3.2rem] text-center text-xs text-muted-foreground">
              {zoom}%
            </span>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={t`Zoom in`}
              onClick={() => setZoom((z) => Math.min(200, z + 10))}
            >
              <Plus size={14} aria-hidden="true" />
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={t`Reset view`}
              onClick={() => {
                setZoom(100);
                setPan({ x: 0, y: 0 });
              }}
            >
              <RotateCcw size={14} aria-hidden="true" />
            </Button>
          </fieldset>
        </div>
      </header>

      <main
        className="relative flex-1 overflow-auto px-6 pt-2 pb-8 select-none"
        onPointerDown={(event) => {
          if ((event.target as HTMLElement).closest("button, textarea, input")) return;
          dragRef.current = { x: event.clientX - pan.x, y: event.clientY - pan.y };
        }}
        onPointerMove={(event) => {
          if (!dragRef.current) return;
          setPan({
            x: event.clientX - dragRef.current.x,
            y: event.clientY - dragRef.current.y,
          });
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
      >
        {loading ? (
          <div className="flex h-full items-center justify-center">
            <BrandPulse size="md" />
          </div>
        ) : loadError ? (
          <div role="alert" className="mx-auto max-w-md ui-card p-4 text-sm text-destructive">
            {loadError}
          </div>
        ) : bots.length === 0 ? (
          <div className="flex h-full items-center justify-center font-hand text-lg text-muted-foreground">
            <Trans>No assistants in this workspace yet.</Trans>
          </div>
        ) : (
          <div
            className="mx-auto flex max-w-6xl flex-col gap-6 origin-top-left transition-transform duration-150 motion-reduce:transition-none"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom / 100})`,
            }}
          >
            {sectionGroups.map((group) => (
              <section key={group.key} aria-label={group.title} className="space-y-3">
                <h2 className="px-1 font-sans text-[13px] leading-[18px] font-medium text-muted-foreground">
                  {group.title}
                </h2>
                <div className="t-stagger grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {group.bots.map((bot) => {
                    const label = statusLabel(bot.workStatus);
                    return (
                      <Card key={bot.id} className="ui-card gap-0 border-0 p-0 shadow-none ring-0">
                        <button
                          type="button"
                          onClick={() => navigate(`/app/${bot.id}`)}
                          aria-label={`${bot.name}, ${label}`}
                          className="flex w-full items-start gap-3 rounded-xl p-3 text-left transition-colors hover:bg-muted/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none"
                        >
                          <BotAvatar
                            avatarSet={bot.avatarSet}
                            color={bot.color || FALLBACK_BOT_COLOR}
                            identity={bot.id}
                            size={32}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-sm font-medium">{bot.name}</span>
                              {bot.chiefOfStaff ? (
                                <Shield
                                  size={13}
                                  className="shrink-0 text-foreground"
                                  aria-label={t`Chief`}
                                />
                              ) : null}
                            </div>
                            <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                              <span
                                className={`inline-block size-2 rounded-full ${statusDotClass(bot.workStatus)}`}
                                aria-hidden="true"
                              />
                              <span>{label}</span>
                            </div>
                            {bot.description ? (
                              <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                                {bot.description}
                              </p>
                            ) : null}
                            {showScreens && screenByBotId.has(bot.id) ? (
                              <div className="mt-2">
                                <ScreenThumbnail item={screenByBotId.get(bot.id)!} />
                              </div>
                            ) : null}
                          </div>
                        </button>
                      </Card>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </main>

      {broadcastEnabled ? (
        <section
          aria-label={t`Team broadcast`}
          className="mx-auto mb-4 w-[calc(100%-2rem)] max-w-4xl ui-card rounded-[20px] px-4 py-3 shadow-[0_8px_24px_-12px_rgb(0_0_0/0.25)]"
        >
          <div className="mx-auto max-w-4xl space-y-2">
            {mentionCandidates.length > 0 ? (
              <div
                role="listbox"
                aria-label={t`Mention suggestions`}
                className="max-h-48 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-sm"
              >
                {mentionCandidates.map((candidate, index) => (
                  <button
                    key={candidate.key}
                    type="button"
                    role="option"
                    aria-selected={index === activeMentionIndex}
                    onClick={() => applyMention(candidate)}
                    className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs ${
                      index === activeMentionIndex
                        ? "bg-muted font-medium text-foreground"
                        : "text-muted-foreground hover:bg-muted/50"
                    }`}
                  >
                    <span>{candidate.label}</span>
                    <span className="uppercase text-[11px]">{candidate.kind}</span>
                  </button>
                ))}
              </div>
            ) : null}

            <div className="flex items-end gap-2">
              <Textarea
                rows={2}
                value={message}
                disabled={sending}
                aria-label={t`Message assistants with @`}
                placeholder={t`Message with @bot, @team, or @everyone...`}
                onChange={(event) => {
                  setMessage(event.target.value);
                  setCursorIndex(event.target.selectionStart ?? event.target.value.length);
                  setActiveMentionIndex(0);
                  setConfirmPendingCount(null);
                }}
                onKeyDown={handleComposerKeyDown}
              />
              <Button
                type="button"
                disabled={sending || !message.trim() || !resolvedPreview?.delivery.botIds.length}
                aria-label={t`Send`}
                onClick={() => void submitBroadcast(false)}
              >
                {sending ? <Spinner aria-hidden /> : <Send size={15} aria-hidden="true" />}
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <div data-testid="team-map-preview">
                {resolvedPreview ? (
                  resolvedPreview.delivery.botIds.length > 0 ? (
                    <span>
                      {resolvedPreview.summary.more > 0
                        ? `${resolvedPreview.summary.names.join(", ")} +${resolvedPreview.summary.more}`
                        : resolvedPreview.summary.names.join(", ")}
                      {resolvedPreview.delivery.chief ? ` (${t`via Chief`})` : ""}
                      {resolvedPreview.stop ? ` (${t`stop`})` : ""}
                    </span>
                  ) : (
                    <span>
                      <Trans>Tag @bot, @team, or @everyone to choose recipients</Trans>
                    </span>
                  )
                ) : (
                  <span>
                    <Trans>Use @ to direct assistants or teams</Trans>
                  </span>
                )}
                {resolvedPreview && resolvedPreview.targets.unknown.length > 0 ? (
                  <span className="ml-2 text-destructive">
                    {t`Unknown: ${resolvedPreview.targets.unknown.map((u) => `@${u}`).join(", ")}`}
                  </span>
                ) : null}
              </div>

              {confirmPendingCount !== null ? (
                <div className="flex items-center gap-2" data-testid="team-map-confirm">
                  <span>
                    <Trans>Send to all {confirmPendingCount} assistants?</Trans>
                  </span>
                  <Button size="sm" onClick={() => void submitBroadcast(true)}>
                    <Trans>Confirm</Trans>
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmPendingCount(null)}>
                    <Trans>Cancel</Trans>
                  </Button>
                </div>
              ) : null}
            </div>

            {sendError ? (
              <p role="alert" className="text-xs text-destructive">
                {sendError}
              </p>
            ) : null}
            {sendResult ? (
              <p role="status" className="text-xs text-muted-foreground">
                {sendResult}
              </p>
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}
