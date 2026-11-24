// @vitest-environment jsdom

import type { Account } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/celebrate", () => ({ celebrate: vi.fn() }));

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { celebrate } from "../../lib/celebrate";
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
let onWin = vi.fn();

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  onWin = vi.fn();
  vi.mocked(celebrate).mockClear();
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
        <AccountsBoard accounts={accounts} onMove={onMove} onWin={onWin} />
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
      setDragImage: vi.fn(),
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
      "New, 0",
      "Hot, 2",
      "Fit, 0",
      "Reaching out, 0",
      "Replied, 0",
      "Meeting, 1",
      "NoShow, 0",
      "In CRM, 0",
      "Won, 0",
      "Discarded, 0",
    ]);
  });

  it("renders a StageMark highlighter in every column header", async () => {
    await show([account("a", "hot")]);
    const stages = [...container.querySelectorAll("section h3 [data-stage]")].map((el) => ({
      stage: el.getAttribute("data-stage"),
      hasSvg: el.querySelector("svg") !== null,
      text: el.textContent,
    }));
    expect(stages).toEqual([
      { stage: "discovery", hasSvg: true, text: "New" },
      { stage: "hot", hasSvg: true, text: "Hot" },
      { stage: "fit", hasSvg: true, text: "Fit" },
      { stage: "reaching_out", hasSvg: true, text: "Reaching out" },
      { stage: "replied", hasSvg: true, text: "Replied" },
      { stage: "meeting", hasSvg: true, text: "Meeting" },
      { stage: "no_show", hasSvg: true, text: "NoShow" },
      { stage: "in_crm", hasSvg: true, text: "In CRM" },
      { stage: "won", hasSvg: true, text: "Won" },
      { stage: "discarded", hasSvg: true, text: "Discarded" },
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

  it("hands the drag a clean copy of the card alone, and leaves its place empty while it moves", async () => {
    vi.useFakeTimers();
    try {
      await show([account("a", "hot")]);
      const store = new Map<string, string>();
      const start = dragEvent("dragstart", store);
      await act(async () => {
        container.querySelector("article")!.dispatchEvent(start);
      });
      const setDragImage = (
        start as unknown as { dataTransfer: { setDragImage: ReturnType<typeof vi.fn> } }
      ).dataTransfer.setDragImage;
      expect(setDragImage).toHaveBeenCalledTimes(1);
      const [picture] = setDragImage.mock.calls[0] as [HTMLElement];
      // Only the card is in the picture, copied apart from the page.
      expect(picture.querySelectorAll("article")).toHaveLength(1);
      expect(picture.textContent).toContain("Company a");
      expect(picture.contains(container)).toBe(false);
      await act(async () => {
        vi.runAllTimers();
      });
      expect(document.body.contains(picture)).toBe(false);
      expect(container.querySelector("article")?.className).toContain("border-dashed");
      await act(async () => {
        container.querySelector("article")!.dispatchEvent(dragEvent("dragend", store));
      });
      expect(container.querySelector("article")?.className).not.toContain("border-dashed");
    } finally {
      vi.useRealTimers();
    }
  });

  describe("Won", () => {
    const won = "2026-11-01T00:00:00.000Z";

    it("shows a won account in Won and in its own stage, as one account", async () => {
      await show([account("a", "in_crm", { wonAt: won }), account("b", "hot")]);
      expect(column("Won")?.querySelectorAll("article")).toHaveLength(1);
      expect(column("In CRM")?.querySelectorAll("article")).toHaveLength(1);
      expect(column("Won")?.textContent).toContain("Company a");
      expect(column("Won")?.textContent).not.toContain("Company b");
    });

    it("wins a card dropped on Won, celebrates once and does not change its stage", async () => {
      const onMove = await show([account("a", "hot")]);
      const store = new Map<string, string>();
      await act(async () => {
        container.querySelector("article")!.dispatchEvent(dragEvent("dragstart", store));
      });
      await act(async () => {
        column("Won")!.dispatchEvent(dragEvent("drop", store));
      });
      expect(onWin).toHaveBeenCalledWith("a", true);
      expect(onMove).not.toHaveBeenCalled();
      expect(celebrate).toHaveBeenCalledTimes(1);
    });

    it("does not win or celebrate an account that is already won", async () => {
      await show([account("a", "hot", { wonAt: won })]);
      const store = new Map<string, string>();
      await act(async () => {
        container.querySelector("article")!.dispatchEvent(dragEvent("dragstart", store));
      });
      await act(async () => {
        column("Won")!.dispatchEvent(dragEvent("drop", store));
      });
      expect(onWin).not.toHaveBeenCalled();
      expect(celebrate).not.toHaveBeenCalled();
    });

    it("only takes the win back when a card leaves Won, with no celebration and no change of stage", async () => {
      const onMove = await show([account("a", "hot", { wonAt: won })]);
      const store = new Map<string, string>();
      await act(async () => {
        column("Won")!.querySelector("article")!.dispatchEvent(dragEvent("dragstart", store));
      });
      await act(async () => {
        column("Meeting")!.dispatchEvent(dragEvent("drop", store));
      });
      expect(onWin).toHaveBeenCalledWith("a", false);
      expect(onMove).not.toHaveBeenCalled();
      expect(celebrate).not.toHaveBeenCalled();
    });

    it("lets a card in a stage column be won from its menu, once", async () => {
      await show([account("a", "hot")]);
      await chooseOption("Move to", "won");
      expect(onWin).toHaveBeenCalledWith("a", true);
      expect(celebrate).toHaveBeenCalledTimes(1);
    });

    it("lets a card in Won leave it from its menu, even when its stage is In CRM", async () => {
      await show([account("a", "in_crm", { wonAt: won })]);
      const inWon = column("Won")!;
      expect(selectedValue("Move to", inWon)).toBe("won");
      await chooseOption("Move to", "in_crm", inWon);
      expect(onWin).toHaveBeenCalledWith("a", false);
      expect(celebrate).not.toHaveBeenCalled();
    });
  });
});
