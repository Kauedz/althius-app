// @vitest-environment jsdom

import type { Account } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import {
  chooseOption,
  closeMenu,
  openOption,
  selectedValue,
  selectTrigger,
} from "../../lib/select-test-utils";
import { AccountsBoard } from "./accounts-board";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const account = (
  id: string,
  stage: Account["stage"],
  overrides: Partial<Account> = {},
): Account => ({
  id,
  spaceId: "s",
  name: `Company ${id}`,
  domain: `${id}.example`,
  segment: null,
  fit: "fit",
  stage,
  hotSignals: 2,
  lastSignal: { phrase: "Opened 3 jobs", firedAt: "2026-10-30T00:00:00.000Z", source: null },
  lastContactAt: null,
  contactCount: 2,
  committee: ["Ana Lima", "Bruno Reis"],
  createdByBotId: null,
  createdByUserId: null,
  archivedAt: null,
  createdAt: "",
  updatedAt: "",
  ...overrides,
});

async function show(accounts: Account[], onMove = vi.fn()) {
  await act(async () =>
    root.render(
      <MemoryRouter>
        <AccountsBoard accounts={accounts} onMove={onMove} />
      </MemoryRouter>,
    ),
  );
  return onMove;
}

/** A drag event jsdom accepts, carrying a minimal dataTransfer. */
function dragEvent(type: string, store: Map<string, string>) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", {
    value: {
      setData: (key: string, value: string) => store.set(key, value),
      getData: (key: string) => store.get(key) ?? "",
      effectAllowed: "",
    },
  });
  return event;
}

const column = (label: string) =>
  container.querySelector<HTMLElement>(`section[aria-label^="${label},"]`);

describe("AccountsBoard", () => {
  it("renders one column per stage in funnel order, each named with its count", async () => {
    await show([account("a", "hot"), account("b", "hot"), account("c", "meeting")]);
    const names = [...container.querySelectorAll("section")].map((s) =>
      s.getAttribute("aria-label"),
    );
    expect(names).toEqual([
      "Discovery, 0",
      "Hot, 2",
      "Fit, 0",
      "Reaching out, 0",
      "Replied, 0",
      "Meeting, 1",
      "In CRM, 0",
      "Discarded, 0",
    ]);
  });

  it("links the company name on a card to its page", async () => {
    await show([account("a", "hot")]);
    expect(container.querySelector('article a[href="/app/contas/a"]')?.textContent).toBe(
      "Company a",
    );
  });

  it("makes cards draggable", async () => {
    await show([account("a", "hot")]);
    expect(container.querySelector("article")?.getAttribute("draggable")).toBe("true");
  });

  it("shows the signal badge, fit, committee and last signal on a card", async () => {
    await show([account("a", "hot")]);
    const card = container.querySelector("article");
    expect(card?.querySelector('[aria-label^="Heat 2 of 3."]')).not.toBeNull();
    expect(card?.textContent).toContain("2/3");
    expect(card?.textContent).toContain("Fit");
    expect(card?.querySelector('[aria-label="Ana Lima"]')).not.toBeNull();
    expect(card?.textContent).toContain("Opened 3 jobs");
  });

  it("moves a card from its stage menu", async () => {
    const onMove = await show([account("a", "hot")]);
    expect(selectedValue("Move to")).toBe("hot");
    await chooseOption("Move to", "fit");
    expect(onMove).toHaveBeenCalledWith("a", "fit");
  });

  it("moves a card dropped on another column", async () => {
    const onMove = await show([account("a", "hot")]);
    const store = new Map<string, string>();
    await act(async () => {
      container.querySelector("article")!.dispatchEvent(dragEvent("dragstart", store));
    });
    await act(async () => {
      column("Meeting")!.dispatchEvent(dragEvent("drop", store));
    });
    expect(onMove).toHaveBeenCalledWith("a", "meeting");
  });

  it("ignores a drop on the card's own column", async () => {
    const onMove = await show([account("a", "hot")]);
    const store = new Map<string, string>();
    await act(async () => {
      container.querySelector("article")!.dispatchEvent(dragEvent("dragstart", store));
    });
    await act(async () => {
      column("Hot")!.dispatchEvent(dragEvent("drop", store));
    });
    expect(onMove).not.toHaveBeenCalled();
  });

  it("keeps In CRM out of reach", async () => {
    const onMove = await show([account("a", "hot"), account("b", "in_crm")]);
    // The card in Hot cannot be sent to In CRM; the card already there keeps its own value.
    const disabled: (boolean | undefined)[] = [];
    for (const index of [0, 1]) {
      await act(async () => selectTrigger("Move to", container, index)?.click());
      disabled.push(openOption("in_crm")?.disabled);
      await closeMenu();
    }
    expect(disabled).toEqual([true, false]);
    const store = new Map<string, string>();
    await act(async () => {
      container.querySelector("article")!.dispatchEvent(dragEvent("dragstart", store));
    });
    await act(async () => {
      column("In CRM")!.dispatchEvent(dragEvent("drop", store));
    });
    expect(onMove).not.toHaveBeenCalled();
  });
});
