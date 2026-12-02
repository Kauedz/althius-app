import { ChatMarkdown } from "@althius/chat-ui/web";
import type { Bot, ThreadMessage, ThreadSnapshot, ThreadUiContext } from "@althius/contracts";
import { isToolActivityBlock, sanitizeAssistantBlocks } from "@althius/core";
import {
  Badge,
  BotAvatar,
  Button,
  cn,
  NativeSelect,
  NativeSelectOption,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  Textarea,
  toast,
} from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { ArrowUpRight, Send, Sparkles, Square } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { LoadingState } from "../../components/ai/primitives";
import { subscribeCopilotOpen, useCopilotScreenContextSnapshot } from "../../lib/copilot-context";
import type { ShellPageModuleId } from "../../lib/shell-modules";
import { useSpaceRpc } from "../../lib/space-rpc";
import {
  activeThreadRuns,
  isThreadSnapshotEvent,
  reduceThreadSnapshot,
} from "../../lib/thread-events";
import { errorText } from "../../lib/user-error";
import { findPrimaryBotId } from "../company-graph";

type QuickAction = {
  id: string;
  label: string;
  prompt: string;
};

function messageText(message: ThreadMessage): string {
  const blocks =
    message.role === "user"
      ? message.blocks
      : sanitizeAssistantBlocks(message.blocks).filter((block) => !isToolActivityBlock(block));
  const parts: string[] = [];
  for (const block of blocks) {
    if ((block.kind === "text" || block.kind === "progress") && block.text.trim()) {
      parts.push(block.text.trim());
    } else if (block.kind === "card" && block.lines.length > 0) {
      parts.push(block.lines.map((line) => `${line.k}: ${line.v}`).join("\n"));
    } else if (block.kind === "ask" && block.text.trim()) {
      parts.push(block.text.trim());
    }
  }
  return parts.join("\n\n").trim();
}

function messageAppLinks(
  message: ThreadMessage,
): Array<{ label: string; path: string; summary?: string }> {
  const links: Array<{ label: string; path: string; summary?: string }> = [];
  for (const block of message.blocks) {
    if (block.kind === "app_link") {
      links.push({ label: block.label, path: block.path, summary: block.summary });
    }
  }
  return links;
}

const MAX_DRAWER_MESSAGES = 24;

/**
 * Floating contextual Bot Copilot drawer available across operational modules.
 * Keeps the user on the current screen while forwarding module/entity context to the bot.
 */
export function CopilotDrawer({ module, itemId }: { module: ShellPageModuleId; itemId?: string }) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const screenContext = useCopilotScreenContextSnapshot();

  const [bots, setBots] = useState<Bot[]>([]);
  const [selectedBotId, setSelectedBotId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<ThreadSnapshot | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  const snapshotRef = useRef<ThreadSnapshot | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const pendingAutoSendRef = useRef<string | null>(null);

  const supportedModule = module !== "help";

  // Load workspace bots once so we can show the primary bot's identity on the floating trigger.
  useEffect(() => {
    if (!supportedModule) return;
    let cancelled = false;
    rpc.bots
      .list()
      .then((list) => {
        if (cancelled) return;
        const activeBots = list.filter((bot) => !bot.archivedAt);
        setBots(activeBots);
        setSelectedBotId((prev) => {
          if (prev && activeBots.some((bot) => bot.id === prev)) return prev;
          return findPrimaryBotId(activeBots);
        });
      })
      .catch(() => {
        // Ignore when rendered in isolated tests without a live RPC server.
      });
    return () => {
      cancelled = true;
    };
  }, [rpc, supportedModule]);

  const activeBot = useMemo(
    () => bots.find((bot) => bot.id === selectedBotId) ?? bots[0] ?? null,
    [bots, selectedBotId],
  );

  // Load and subscribe to the selected bot's thread only while the drawer is open.
  useEffect(() => {
    if (!open || !activeBot) return;
    let cancelled = false;
    const controller = new AbortController();
    setLoadingThread(true);

    const start = async () => {
      try {
        const snap = await rpc.threads.get({ botId: activeBot.id });
        if (cancelled) return;
        snapshotRef.current = snap;
        setSnapshot(snap);
        setLoadingThread(false);

        const iterator = await rpc.threads.subscribe(
          { botId: activeBot.id, cursor: snap.cursor },
          { signal: controller.signal },
        );
        for await (const event of iterator) {
          if (cancelled) break;
          if (isThreadSnapshotEvent(event)) {
            const next = reduceThreadSnapshot(snapshotRef.current, event);
            snapshotRef.current = next;
            setSnapshot(next);
          }
        }
      } catch {
        if (!cancelled) setLoadingThread(false);
      }
    };

    void start();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [open, activeBot, rpc]);

  const uiContext = useMemo<ThreadUiContext>(() => {
    const accountId =
      module === "accounts" && itemId
        ? decodeURIComponent(itemId)
        : module === "accounts" && screenContext?.entityId
          ? screenContext.entityId
          : undefined;
    return {
      pathname: pathname.slice(0, 300),
      activeModule: module,
      ...(accountId ? { selectedAccountId: accountId } : {}),
      ...(module === "accounts" && screenContext?.entityName
        ? { selectedAccountName: screenContext.entityName.slice(0, 200) }
        : {}),
      ...(screenContext?.descobertaFiltersSummary
        ? { descobertaFiltersSummary: screenContext.descobertaFiltersSummary.slice(0, 500) }
        : {}),
    };
  }, [module, itemId, pathname, screenContext]);

  const agentContext = useMemo(() => {
    const lines: string[] = [];
    if (screenContext?.entityName) {
      lines.push(`Open item in ${module}: ${screenContext.entityName}`);
    }
    if (screenContext?.summary) {
      lines.push(screenContext.summary);
    }
    if (lines.length === 0) return undefined;
    return `The user opened the inline copilot drawer without leaving the current module.\n${lines.join("\n")}`;
  }, [module, screenContext]);

  const sendPrompt = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || !activeBot || sending) return;
      setSending(true);
      setDraft("");
      try {
        await rpc.threads.send({
          botId: activeBot.id,
          text,
          uiContext,
          ...(agentContext ? { agentContext } : {}),
          clientNonce: crypto.randomUUID(),
        });
      } catch (error) {
        setDraft(text);
        toast.error(errorText(error, t`Could not send message to copilot`));
      } finally {
        setSending(false);
      }
    },
    [activeBot, sending, rpc, uiContext, agentContext, t],
  );

  // Listen to programmatic open requests from any module (e.g. "Fill ICP with Copilot").
  useEffect(() => {
    if (!supportedModule) return;
    return subscribeCopilotOpen((request) => {
      setOpen(true);
      if (request.prompt) {
        if (request.autoSend) {
          pendingAutoSendRef.current = request.prompt;
        } else {
          setDraft(request.prompt);
        }
      }
    });
  }, [supportedModule]);

  useEffect(() => {
    if (!open || !activeBot || !pendingAutoSendRef.current) return;
    const queued = pendingAutoSendRef.current;
    pendingAutoSendRef.current = null;
    void sendPrompt(queued);
  }, [open, activeBot, sendPrompt]);

  const visibleMessages = useMemo(() => {
    const all = snapshot?.messages ?? [];
    return all
      .filter((msg) => messageText(msg).length > 0 || messageAppLinks(msg).length > 0)
      .slice(-MAX_DRAWER_MESSAGES);
  }, [snapshot]);

  const running = useMemo(() => activeThreadRuns(snapshot).length > 0, [snapshot]);

  useEffect(() => {
    if (!open) return;
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [open, visibleMessages.length, running]);

  const moduleLabel = useMemo(() => {
    const labels: Record<ShellPageModuleId, string> = {
      accounts: t`Accounts`,
      memory: t`Memory`,
      hub: t`Hub`,
      sequences: t`Sequences`,
      signals: t`Signals`,
      automations: t`Automations`,
      marketing: t`Marketing`,
      approvals: t`Approvals`,
      help: t`Help`,
    };
    return screenContext?.entityName
      ? `${labels[module]} · ${screenContext.entityName}`
      : labels[module];
  }, [module, screenContext?.entityName, t]);

  const quickActions = useMemo<QuickAction[]>(() => {
    switch (module) {
      case "memory":
        return [
          {
            id: "icp-site",
            label: t`Fill ICP from my website`,
            prompt: t`Help me define and update my company's ICP and target personas directly in workspace memory. Ask for my website if it isn't saved yet, then guide me step by step.`,
          },
          {
            id: "icp-review",
            label: t`Review target criteria`,
            prompt: t`Review my current ICP, segments, and exclusions in workspace memory and suggest concrete improvements to sharpen prospecting.`,
          },
        ];
      case "accounts":
        if (itemId) {
          return [
            {
              id: "acct-committee",
              label: t`Research decision-makers`,
              prompt: t`Research the buying committee and key decision-makers for the open account and suggest the best contact to approach first.`,
            },
            {
              id: "acct-approach",
              label: t`Draft next outreach`,
              prompt: t`Based on this account's profile and recent signals, draft a short, personalized outreach message for the main decision-maker.`,
            },
          ];
        }
        return [
          {
            id: "acct-icp",
            label: t`Find accounts matching my ICP`,
            prompt: t`Find new companies matching my saved ICP and list the strongest candidates with why they fit.`,
          },
          {
            id: "acct-prioritize",
            label: t`Prioritize today's accounts`,
            prompt: t`Look at my current accounts and signals and rank the top 5 companies I should act on today.`,
          },
        ];
      case "sequences":
        return [
          {
            id: "seq-draft",
            label: t`Write 3 outreach steps`,
            prompt: t`Draft a 3-step B2B outreach sequence (first touch, value follow-up, breakup) tailored to my ICP and ready to paste into Sequences.`,
          },
          {
            id: "seq-refine",
            label: t`Tighten copy and tone`,
            prompt: t`Review my active sequences and suggest shorter, more natural phrasing that gets higher reply rates.`,
          },
        ];
      case "signals":
        return [
          {
            id: "sig-suggest",
            label: t`Suggest signals for my ICP`,
            prompt: t`Based on my ICP, recommend the 3 highest-intent buying signals I should monitor right now and how to act on each.`,
          },
          {
            id: "sig-hot",
            label: t`Summarize hottest signals`,
            prompt: t`Summarize the strongest recent buying signals across my accounts and tell me which company deserves immediate outreach.`,
          },
        ];
      case "automations":
        return [
          {
            id: "auto-voice",
            label: t`Design WhatsApp voice flow`,
            prompt: t`Help me design a WhatsApp Voice AI automation flow: inbound audio trigger, transcription, bot response, voice synthesis, and reply.`,
          },
          {
            id: "auto-signal",
            label: t`Automate from a buying signal`,
            prompt: t`Suggest a step-by-step visual automation starting from a buying signal, qualifying the account, requesting my approval, and sending outreach.`,
          },
        ];
      case "approvals":
        return [
          {
            id: "appr-summary",
            label: t`Summarize pending approvals`,
            prompt: t`Summarize what is currently waiting for my approval and highlight anything urgent or risky to double-check.`,
          },
        ];
      default:
        return [
          {
            id: "default-priorities",
            label: t`Summarize today's priorities`,
            prompt: t`Summarize my top commercial priorities right now across accounts, signals, and pending approvals.`,
          },
        ];
    }
  }, [module, itemId, t]);

  const handleStop = useCallback(async () => {
    if (!activeBot) return;
    await rpc.threads.stop({ botId: activeBot.id }).catch(() => undefined);
  }, [activeBot, rpc]);

  if (!supportedModule || !activeBot) return null;

  return (
    <>
      {!open ? (
        <Button
          type="button"
          variant="outline"
          data-testid="module-copilot-trigger"
          aria-label={t`Open copilot`}
          onClick={() => setOpen(true)}
          className="fixed right-5 bottom-5 z-30 h-11 gap-2 rounded-full border-border bg-card/95 pr-4 pl-2.5 shadow-md backdrop-blur-sm hover:bg-card"
        >
          <BotAvatar color={activeBot.color} identity={activeBot.id} size={26} />
          <span className="text-xs font-medium text-foreground">{activeBot.name}</span>
          <Sparkles className="size-3.5 text-muted-foreground" aria-hidden="true" />
        </Button>
      ) : null}

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          data-testid="module-copilot-drawer"
          className="flex w-full flex-col gap-0 p-0 sm:max-w-[440px]"
        >
          <SheetHeader className="border-b border-border px-4 py-3.5">
            <div className="flex items-center justify-between gap-2 pr-7">
              <div className="flex min-w-0 items-center gap-2.5">
                <BotAvatar color={activeBot.color} identity={activeBot.id} size={28} />
                <div className="min-w-0">
                  {bots.length > 1 ? (
                    <NativeSelect
                      aria-label={t`Select copilot bot`}
                      value={activeBot.id}
                      onChange={(event) => setSelectedBotId(event.target.value)}
                      className="h-7 border-none bg-transparent px-0 text-sm font-medium shadow-none focus-visible:ring-0"
                    >
                      {bots.map((bot) => (
                        <NativeSelectOption key={bot.id} value={bot.id}>
                          {bot.name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  ) : (
                    <SheetTitle className="truncate text-sm font-medium">
                      {activeBot.name}
                    </SheetTitle>
                  )}
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <Badge
                      variant="secondary"
                      className="max-w-[220px] truncate text-[11px] font-normal"
                    >
                      {moduleLabel}
                    </Badge>
                  </div>
                </div>
              </div>
              <Link
                to={`/app/${activeBot.id}`}
                onClick={() => setOpen(false)}
                className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <span>{t`Full chat`}</span>
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
            {bots.length > 1 ? <SheetTitle className="sr-only">{t`Copilot`}</SheetTitle> : null}
          </SheetHeader>

          {/* Messages */}
          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
            {loadingThread ? (
              <div className="py-6">
                <LoadingState label={t`Loading conversation`} />
              </div>
            ) : visibleMessages.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-muted/20 p-4 text-xs text-muted-foreground">
                {t`Ask anything about this screen or pick a quick action below.`}
              </div>
            ) : (
              visibleMessages.map((msg) => {
                const text = messageText(msg);
                const links = messageAppLinks(msg);
                const isUser = msg.role === "user";
                return (
                  <div
                    key={msg.id}
                    className={cn("flex flex-col gap-1.5", isUser ? "items-end" : "items-start")}
                  >
                    {text ? (
                      <div
                        className={cn(
                          "max-w-[88%] break-words rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed",
                          isUser
                            ? "whitespace-pre-wrap bg-primary text-primary-foreground"
                            : "border border-border/70 bg-card text-foreground",
                        )}
                      >
                        {isUser ? text : <ChatMarkdown>{text}</ChatMarkdown>}
                      </div>
                    ) : null}
                    {links.length > 0 ? (
                      <div className="flex max-w-[88%] flex-wrap gap-1.5">
                        {links.map((link) => (
                          <Button
                            key={`${msg.id}:${link.path}`}
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setOpen(false);
                              navigate(link.path);
                            }}
                            className="h-7 gap-1 rounded-full text-xs"
                          >
                            <span>{link.label}</span>
                            <ArrowUpRight className="size-3" aria-hidden="true" />
                          </Button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}
            {running ? (
              <div className="flex items-center justify-between gap-2 pt-1">
                <LoadingState label={t`Working`} />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleStop}
                  className="h-7 gap-1 text-xs"
                >
                  <Square className="size-3" aria-hidden="true" />
                  <span>{t`Stop`}</span>
                </Button>
              </div>
            ) : null}
            <div ref={scrollEndRef} />
          </div>

          {/* Contextual Quick Actions */}
          {quickActions.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 border-t border-border/60 bg-muted/20 px-4 py-2.5">
              {quickActions.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  disabled={sending}
                  onClick={() => void sendPrompt(action.prompt)}
                  className="rounded-full border border-border bg-card px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                >
                  {action.label}
                </button>
              ))}
            </div>
          ) : null}

          {/* Composer */}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void sendPrompt(draft);
            }}
            className="border-t border-border p-3"
          >
            <div className="flex items-end gap-2">
              <Textarea
                rows={2}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void sendPrompt(draft);
                  }
                }}
                placeholder={t`Ask ${activeBot.name} about this screen…`}
                aria-label={t`Message copilot`}
                className="min-h-[44px] resize-none text-[13px]"
              />
              <Button
                type="submit"
                size="icon"
                disabled={sending || !draft.trim()}
                aria-label={t`Send message`}
                className="shrink-0"
              >
                <Send className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>
    </>
  );
}
