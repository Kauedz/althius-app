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

import { ReplyNoticeList } from "./reply-notices";

const notice = (over: Partial<ReplyNotice> = {}): ReplyNotice => ({
  id: "n-1",
  accountId: "acc-1",
  accountName: "Lavivi Engenharia",
  contactId: "c-1",
  contactName: "Larissa Santos",
  channel: "whatsapp",
  call: false,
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

it("names who replied and what they said, and a call as a call", () => {
  act(() =>
    root.render(
      <ReplyNoticeList
        notices={[notice(), notice({ id: "n-2", call: true, preview: null, read: true })]}
        unread={1}
        onOpen={() => undefined}
        onReadAll={() => undefined}
      />,
    ),
  );
  const items = [...container.querySelectorAll("li")].map((li) => li.textContent);
  expect(items[0]).toContain("Larissa Santos · Lavivi Engenharia");
  expect(items[0]).toContain("Eu tô agoniada");
  expect(items[1]).toContain("Incoming call");
  expect(container.querySelectorAll("[data-unread]")).toHaveLength(1);
});

it("opens the one clicked, and offers to mark all read only while some are unread", () => {
  const onOpen = vi.fn();
  const onReadAll = vi.fn();
  act(() =>
    root.render(
      <ReplyNoticeList notices={[notice()]} unread={1} onOpen={onOpen} onReadAll={onReadAll} />,
    ),
  );
  act(() => container.querySelector<HTMLButtonElement>("li button")?.click());
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "n-1" }));
  const readAll = [...container.querySelectorAll("button")].find(
    (b) => b.textContent === "Mark all as read",
  );
  act(() => readAll?.click());
  expect(onReadAll).toHaveBeenCalled();

  act(() =>
    root.render(
      <ReplyNoticeList
        notices={[notice({ read: true })]}
        unread={0}
        onOpen={onOpen}
        onReadAll={onReadAll}
      />,
    ),
  );
  expect(container.textContent).not.toContain("Mark all as read");
});
