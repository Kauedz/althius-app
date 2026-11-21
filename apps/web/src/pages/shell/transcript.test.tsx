// @vitest-environment jsdom
import type { ThreadMessage } from "@althius/contracts";
import { foldPeerReplies } from "@althius/core";
import type { ComponentProps, ReactNode } from "react";
import { act, createRef } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Transcript } from "./transcript";

vi.mock("@lingui/core/macro", () => ({
  plural: (count: number, forms: { one: string; other: string }) =>
    (count === 1 ? forms.one : forms.other).replace("#", String(count)),
  t: (strings: TemplateStringsArray, ...values: unknown[]) => String.raw(strings, ...values),
}));

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) => String.raw(strings, ...values),
  }),
}));

const noop = () => undefined;
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // jsdom has no scrolling: the chat scrolls on its first render too.
  HTMLElement.prototype.scrollTo = noop as HTMLElement["scrollTo"];
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
});

const message = (seq: number, role: ThreadMessage["role"]): ThreadMessage => ({
  id: `message-${seq}`,
  threadId: "thread",
  seq,
  role,
  createdAt: new Date(2026, 10, 21, 10, seq).toISOString(),
  blocks: [{ kind: "text", text: `Line ${seq}` }],
});

const scrollRef = createRef<HTMLDivElement>();

function render(messages: ThreadMessage[]) {
  const props: ComponentProps<typeof Transcript> = {
    scrollRef,
    scrollRequest: null,
    onScrollRequestHandled: noop,
    artifactTarget: { botId: "bot" },
    transcript: foldPeerReplies(messages),
    showToolActivity: false,
    olderCursor: null,
    unreadAfterSeq: null,
    loadingOlder: false,
    answerableAskIds: new Set(),
    dismissableAskIds: new Set(),
    running: false,
    workingBots: [],
    onLoadOlder: noop,
    onOpenBot: noop,
    onAnswer: async () => undefined,
    onReply: noop,
    onMarkUnread: noop,
    onQuote: noop,
    onReact: async () => undefined,
    onJumpToMessage: noop,
    onOpenPeerMessages: noop,
    peerBot: () => undefined,
    onRefresh: async () => undefined,
    onBotChanged: async () => undefined,
    onAddRoutine: noop,
    voiceReady: false,
    speakingMessageId: null,
    onSpeak: noop,
    onOpenComputer: noop,
  };
  act(() => root.render(<Transcript {...props} />));
  return scrollRef.current!;
}

/** jsdom has no layout: give the chat a size and a scroll position, and record where it is sent. */
function measure(element: HTMLDivElement, scrollTop: number) {
  Object.defineProperty(element, "scrollHeight", { configurable: true, value: 2000 });
  Object.defineProperty(element, "clientHeight", { configurable: true, value: 500 });
  element.scrollTop = scrollTop;
  const scrollTo = vi.fn();
  element.scrollTo = scrollTo as unknown as HTMLElement["scrollTo"];
  return scrollTo;
}

const first = [message(1, "user"), message(2, "bot")];
const followed = (scrollTo: ReturnType<typeof vi.fn>) =>
  scrollTo.mock.calls.some(([options]) => (options as ScrollToOptions).top === 2000);

it("keeps following new messages after a click at the end, such as on a card's button", () => {
  const element = render(first);
  const scrollTo = measure(element, 1500);
  act(() => {
    element.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    element.dispatchEvent(new Event("pointerup", { bubbles: true }));
  });
  render([...first, message(3, "bot")]);
  expect(followed(scrollTo)).toBe(true);
});

it("stays where the person scrolled up to when a new message arrives", () => {
  const element = render(first);
  const scrollTo = measure(element, 1500);
  act(() => {
    element.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    element.scrollTop = 200;
    element.dispatchEvent(new Event("scroll", { bubbles: true }));
    element.dispatchEvent(new Event("pointerup", { bubbles: true }));
  });
  render([...first, message(3, "bot")]);
  expect(followed(scrollTo)).toBe(false);
});
