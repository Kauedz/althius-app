// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ThreadTabs } from "./ThreadTabs";
import type { ThreadHeaderProps, ThreadItem } from "./thread-types";

const tag = vi.hoisted(
  () =>
    (strings: TemplateStringsArray, ...values: unknown[]) =>
      String.raw(strings, ...values),
);
vi.mock("@lingui/core/macro", () => ({ t: tag }));
vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({ t: tag }),
}));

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

const tab = (id: string, patch: Partial<ThreadItem> = {}): ThreadItem => ({
  id,
  kind: "side",
  title: `Pesquisa ${id}`,
  updatedAt: "2026-12-01T10:00:00.000Z",
  status: { kind: "idle" },
  ...patch,
});

function render(patch: Partial<ThreadHeaderProps> = {}) {
  const props: ThreadHeaderProps & { mainTitle: string } = {
    tabs: [tab("a"), tab("b", { status: { kind: "working" } })],
    activeId: "a",
    canStartNew: true,
    mainTitle: "Conversa principal",
    onOpen: vi.fn(),
    onNew: vi.fn(),
    onClose: vi.fn(),
    onCloseOthers: vi.fn(),
    onCloseToTheRight: vi.fn(),
    onMove: vi.fn(),
    onArchive: vi.fn(),
    onRename: vi.fn(),
    ...patch,
  };
  act(() => root.render(<ThreadTabs {...props} />));
  return props;
}

const tabEl = (id: string) =>
  container.querySelector<HTMLElement>(`[role="tab"][data-thread-id="${id}"]`);

it("shows the main chat first, then the topic tabs with the active one selected", () => {
  render();
  const tabs = [...container.querySelectorAll<HTMLElement>('[role="tab"]')];
  expect(tabs.map((element) => element.dataset.threadId)).toEqual(["main", "a", "b"]);
  expect(tabEl("a")?.getAttribute("aria-selected")).toBe("true");
  expect(tabEl("b")?.textContent).toContain("Thinking");
});

it("opens a tab on click and the main chat from its tab", () => {
  const props = render();
  act(() => tabEl("b")?.click());
  expect(props.onOpen).toHaveBeenCalledWith("b");
  act(() => tabEl("main")?.click());
  expect(props.onOpen).toHaveBeenCalledWith("main");
});

it("closes with Delete and moves with Alt+Shift+arrows", () => {
  const props = render();
  const a = tabEl("a");
  act(() => {
    a?.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
  });
  expect(props.onClose).toHaveBeenCalledWith("a");
  act(() => {
    a?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowRight",
        altKey: true,
        shiftKey: true,
        bubbles: true,
      }),
    );
  });
  expect(props.onMove).toHaveBeenCalledWith("a", 1);
});

it("renames with F2 and Enter", () => {
  const props = render();
  act(() => {
    tabEl("a")?.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true }));
  });
  const input = container.querySelector<HTMLInputElement>('input[aria-label="Topic name"]');
  expect(input?.value).toBe("Pesquisa a");
  act(() => {
    if (!input) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, "Concorrentes");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  expect(props.onRename).toHaveBeenCalledWith("a", "Concorrentes");
});

it("does not rename a draft tab", () => {
  render({ tabs: [tab("draft", { kind: "draft", title: "New topic" })], activeId: "draft" });
  act(() => {
    tabEl("draft")?.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true }));
  });
  expect(container.querySelector("input")).toBeNull();
});

it("leaves out the main chat tab in the side panel", () => {
  act(() =>
    root.render(
      <ThreadTabs
        tabs={[tab("a")]}
        activeId="a"
        canStartNew={false}
        mainTitle=""
        hideMain
        onOpen={vi.fn()}
        onNew={vi.fn()}
        onClose={vi.fn()}
        onCloseOthers={vi.fn()}
        onCloseToTheRight={vi.fn()}
        onMove={vi.fn()}
      />,
    ),
  );
  const tabs = [...container.querySelectorAll<HTMLElement>('[role="tab"]')];
  expect(tabs.map((element) => element.dataset.threadId)).toEqual(["a"]);
});
