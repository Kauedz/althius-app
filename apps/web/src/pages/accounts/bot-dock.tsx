import { ChatMarkdown } from "@althius/chat-ui/web";
import type { ThreadMessage, ThreadSnapshot } from "@althius/contracts";
import {
  answerableAskMessageIds,
  isRunWorking,
  isSecretAskBlock,
  isToolActivityBlock,
  newClientId,
  sanitizeAssistantBlocks,
} from "@althius/core";
import { BotAvatar, Button, cn, Input } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { ArrowUp, Maximize2, Minus, X } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { AskCard } from "../../components/AskCard";
import { Shimmer } from "../../components/ai/primitives";
import { IconTooltip } from "../../components/IconTooltip";
import { useBotThread } from "../../lib/discovery/use-bot-thread";
import type { RunnerBot } from "../../lib/discovery/use-discovery";
import { rpc } from "../../lib/rpc";

const RUN_ACTIVE = ["queued", "leased", "running", "waiting_input", "waiting_takeover"];

/** The words of a message, for the person's own lines. */
const textOf = (message: ThreadMessage) =>
  message.blocks
    .flatMap((block) => (block.kind === "text" ? [block.text] : []))
    .join("\n")
    .trim();

/** The message, not yet answered, the run waits on; a secret is asked for only in the chat. */
function waitingAsk(snapshot: ThreadSnapshot | null, answerable: Set<string>) {
  if (!snapshot) return undefined;
  return [...snapshot.messages]
    .reverse()
    .find(
      (message) =>
        answerable.has(message.id) && !message.blocks.some((block) => isSecretAskBlock(block)),
    );
}

/** One line of the conversation: the person's own on the right, the bot's words and questions on the left. */
function DockMessage({
  message,
  canAnswer,
  onAnswer,
}: {
  message: ThreadMessage;
  canAnswer: boolean;
  onAnswer: (message: ThreadMessage, text: string) => Promise<void>;
}) {
  if (message.role === "user") {
    const text = textOf(message);
    if (!text) return null;
    return (
      <p className="max-w-[85%] self-end rounded-2xl bg-muted px-3 py-1.5 text-sm whitespace-pre-wrap">
        {text}
      </p>
    );
  }
  const blocks = sanitizeAssistantBlocks(message.blocks).filter(
    (block) => !isToolActivityBlock(block),
  );
  return (
    <>
      {blocks.map((block, index) => {
        if (block.kind === "text" || block.kind === "progress") {
          return (
            <div key={index} className="text-sm">
              <ChatMarkdown streaming={block.kind === "progress"}>{block.text}</ChatMarkdown>
            </div>
          );
        }
        if (block.kind === "ask" && !isSecretAskBlock(block)) {
          return (
            <AskCard
              key={index}
              block={block}
              canAnswer={canAnswer}
              canDismiss={false}
              onAnswer={(text) => onAnswer(message, text)}
              onDismiss={async () => undefined}
            />
          );
        }
        return null;
      })}
    </>
  );
}

/**
 * The bot a search was handed to, at work beside the map: what it says from that search on, and a line to answer it,
 * so the person never leaves the companies. Folded, it is the bot's own avatar, which moves while the bot works.
 */
export function BotDock({
  bot,
  sinceSeq,
  minimized,
  onMinimizedChange,
  onClose,
  onOpenChat,
  onWorkingChange,
  className,
}: {
  bot: RunnerBot;
  /** The search's own message: what came before it is another conversation. */
  sinceSeq: number;
  minimized: boolean;
  onMinimizedChange: (minimized: boolean) => void;
  onClose: () => void;
  onOpenChat: () => void;
  /** Tells the page when the bot stops, so it reads in what the search found. */
  onWorkingChange?: (working: boolean) => void;
  className?: string;
}) {
  const { t } = useLingui();
  const { snapshot, reload } = useBotThread(bot.id);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const runStatus = snapshot?.run?.status;
  const working = isRunWorking(runStatus);
  const active = Boolean(runStatus && RUN_ACTIVE.includes(runStatus));
  const answerable = answerableAskMessageIds(snapshot);
  const messages = (snapshot?.messages ?? []).filter((message) => message.seq >= sinceSeq);
  const lastSeq = messages.at(-1)?.seq;
  const activeName = bot.name;

  useEffect(() => {
    onWorkingChange?.(active);
  }, [active, onWorkingChange]);
  // A new line shows at the bottom, as in the chat.
  useEffect(() => {
    if (lastSeq === undefined || minimized) return;
    const scroller = scrollRef.current;
    scroller?.scrollTo?.({ top: scroller.scrollHeight });
  }, [lastSeq, minimized]);

  async function answer(message: ThreadMessage, reply: string) {
    await rpc.threads.answer({
      botId: bot.id,
      runId: message.runId ?? "",
      messageId: message.id,
      answer: reply,
    });
    await reload();
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const reply = text.trim();
    if (!reply || sending) return;
    setSending(true);
    setFailed(false);
    try {
      const asked = waitingAsk(snapshot, answerable);
      const clientNonce = newClientId();
      if (asked) await answer(asked, reply);
      else if (active) await rpc.threads.followUp({ botId: bot.id, text: reply, clientNonce });
      else await rpc.threads.send({ botId: bot.id, text: reply, clientNonce });
      setText("");
      await reload();
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
    }
  }

  if (minimized) {
    return (
      <IconTooltip label={bot.name} side="left">
        <button
          type="button"
          aria-label={t`Open ${bot.name}`}
          data-working={working}
          onClick={() => onMinimizedChange(false)}
          className={cn(
            "relative flex size-14 cursor-pointer items-center justify-center rounded-full border border-border bg-card shadow-lg outline-none transition-transform hover:scale-105 focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none",
            className,
          )}
        >
          {working ? (
            // A soft glow that breathes while the bot works, and is gone when it stops.
            <span
              aria-hidden="true"
              className="absolute -inset-1 rounded-full bg-primary/15 animate-pulse motion-reduce:animate-none"
            />
          ) : null}
          <span className="relative">
            <BotAvatar
              color={bot.color}
              avatarSet={bot.avatarSet}
              identity={bot.id}
              status={runStatus}
              size={40}
            />
          </span>
        </button>
      </IconTooltip>
    );
  }

  return (
    <section
      aria-label={bot.name}
      className={cn(
        "flex max-h-[min(32rem,calc(100%-1.5rem))] w-[22rem] max-w-[calc(100%-1.5rem)] flex-col rounded-xl border border-border bg-background shadow-lg",
        className,
      )}
    >
      <header className="flex items-center gap-2 border-b border-border px-3 py-2">
        <BotAvatar
          color={bot.color}
          avatarSet={bot.avatarSet}
          identity={bot.id}
          status={runStatus}
          size={22}
        />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{bot.name}</span>
        <IconTooltip label={t`Open chat with ${bot.name}`}>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={t`Open chat with ${bot.name}`}
            onClick={onOpenChat}
          >
            <Maximize2 aria-hidden="true" />
          </Button>
        </IconTooltip>
        <IconTooltip label={t`Minimize`}>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={t`Minimize`}
            onClick={() => onMinimizedChange(true)}
          >
            <Minus aria-hidden="true" />
          </Button>
        </IconTooltip>
        <Button size="icon-xs" variant="ghost" aria-label={t`Close`} onClick={onClose}>
          <X aria-hidden="true" />
        </Button>
      </header>
      <div
        ref={scrollRef}
        aria-live="polite"
        className="flex min-h-24 flex-1 flex-col gap-2.5 overflow-y-auto px-3 py-3"
      >
        {messages.map((message) => (
          <DockMessage
            key={message.id}
            message={message}
            canAnswer={answerable.has(message.id)}
            onAnswer={answer}
          />
        ))}
        {working ? (
          <span className="text-[13px]">
            <Shimmer>{t`Working…`}</Shimmer>
          </span>
        ) : null}
      </div>
      <form onSubmit={(event) => void send(event)} className="flex flex-col gap-1 p-2 pt-0">
        <div className="flex items-center gap-1.5">
          <Input
            aria-label={t`Message ${activeName}`}
            placeholder={t`Message ${activeName}`}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <Button
            type="submit"
            size="icon-sm"
            aria-label={t`Send`}
            disabled={!text.trim() || sending}
          >
            <ArrowUp aria-hidden="true" />
          </Button>
        </div>
        {failed ? (
          <p role="alert" className="px-1 text-[13px] text-destructive">
            {t`Couldn't do it. Try again.`}
          </p>
        ) : null}
      </form>
    </section>
  );
}
