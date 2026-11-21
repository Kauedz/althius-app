// @vitest-environment jsdom
import type { ReplyNotice } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) => String.raw(strings, ...values),
  }),
}));
vi.mock("@lingui/core/macro", () => ({
  t: (strings: TemplateStringsArray, ...values: unknown[]) => String.raw(strings, ...values),
}));

import type { ReplyGroup } from "./reply-notices";
import { groupReplyNotices, ReplyNoticeList } from "./reply-notices";

const notice = (over: Partial<ReplyNotice> = {}): ReplyNotice => ({
  id: "n-1",
  accountId: "acc-1",
  accountName: "Lavivi Engenharia",
  contactId: "c-1",
  contactName: "Larissa Santos",
  channel: "whatsapp",
  call: false,
  audio: false,
  preview: "Eu tô agoniada",
  createdAt: new Date().toISOString(),
  read: false,
  ...over,
});

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const render = (
  notices: ReplyNotice[],
  handlers: Partial<{
    onOpen: (group: ReplyGroup) => void;
    onDismiss: (group: ReplyGroup) => void;
    onClearAll: () => void;
  }> = {},
) =>
  act(() =>
    root.render(
      <ReplyNoticeList
        notices={notices}
        onOpen={handlers.onOpen ?? vi.fn()}
        onDismiss={handlers.onDismiss ?? vi.fn()}
        onClearAll={handlers.onClearAll ?? vi.fn()}
      />,
    ),
  );

it("shows one line per person, with how many came and the latest, a call or a voice message", () => {
  render([
    notice({ id: "n-3", preview: "Me liga" }),
    notice({ id: "n-2" }),
    notice({ id: "n-1", contactId: "c-2", contactName: "Bruno", call: true, preview: null }),
    notice({ id: "n-0", contactId: "c-3", contactName: "Rita", audio: true, preview: null }),
  ]);
  const items = [...container.querySelectorAll("li")].map((li) => li.textContent);
  expect(items).toHaveLength(3);
  expect(items[0]).toContain("Larissa Santos · Lavivi Engenharia");
  expect(items[0]).toContain("Me liga");
  expect(items[0]).toContain("2");
  expect(items[1]).toContain("Incoming call");
  expect(items[2]).toContain("Voice message");
});

it("opens or dismisses a person's replies all together, and clears them all", () => {
  const onOpen = vi.fn();
  const onDismiss = vi.fn();
  const onClearAll = vi.fn();
  render([notice({ id: "n-2" }), notice({ id: "n-1" })], { onOpen, onDismiss, onClearAll });
  act(() => container.querySelector<HTMLButtonElement>("li button")?.click());
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ ids: ["n-2", "n-1"] }));
  act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Dismiss"]')?.click());
  expect(onDismiss).toHaveBeenCalledWith(expect.objectContaining({ ids: ["n-2", "n-1"] }));
  const clear = [...container.querySelectorAll("button")].find(
    (b) => b.textContent === "Clear all",
  );
  act(() => clear?.click());
  expect(onClearAll).toHaveBeenCalled();
});

it("shows nothing once every reply is read", () => {
  render([]);
  expect(container.textContent).toBe("");
  expect(groupReplyNotices([])).toEqual([]);
});
