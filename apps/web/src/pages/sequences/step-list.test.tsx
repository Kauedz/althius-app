// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import type { StepDraft } from "./sequence-draft";
import { StepList } from "./step-list";

const step = (overrides: Partial<StepDraft> = {}): StepDraft => ({
  channel: "email",
  linkedinKind: "message",
  contactId: null,
  delayDays: 0,
  title: "Intro",
  subject: "Hello",
  body: "Hi",
  ...overrides,
});

const steps = [
  step({ title: "Intro" }),
  step({ channel: "linkedin", title: "Nudge", delayDays: 2 }),
  step({ channel: "whatsapp", title: "Ping", delayDays: 2 }),
];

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

function show(
  props: { selected?: number; onAdd?: (() => void) | undefined; sent?: boolean[] } = {},
) {
  const onSelect = vi.fn();
  act(() =>
    root.render(
      <StepList
        steps={steps}
        sent={props.sent ?? [false, false, false]}
        selected={props.selected ?? 0}
        onSelect={onSelect}
        onAdd={props.onAdd}
      />,
    ),
  );
  return onSelect;
}

const items = () => [...container.querySelectorAll("li button")];

describe("StepList", () => {
  it("counts the steps and the business days they span", () => {
    show();
    expect(container.textContent).toContain("3 steps");
    expect(container.textContent).toContain("4 business days");
  });

  it("lists each step with its position, title and channel", () => {
    show();
    const text = items().map((item) => item.textContent ?? "");
    expect(text[0]).toContain("1");
    expect(text[0]).toContain("Intro");
    expect(text[1]).toContain("Nudge");
    expect(text[1]).toContain("LinkedIn");
    expect(text[2]).toContain("WhatsApp");
  });

  it("marks the selected step and selects another on a click", async () => {
    const onSelect = show({ selected: 1 });
    expect(items()[1]?.getAttribute("aria-current")).toBe("step");
    expect(items()[0]?.getAttribute("aria-current")).toBeNull();
    await act(async () => (items()[2] as HTMLElement).click());
    expect(onSelect).toHaveBeenCalledWith(2);
  });

  it("shows the wait between two steps", () => {
    show();
    const waits = [...container.querySelectorAll("li")]
      .map((li) => li.textContent ?? "")
      .filter((text) => text.includes("Wait"));
    expect(waits).toEqual(["Wait 2 business days", "Wait 2 business days"]);
  });

  it("marks the steps that already went out", () => {
    show({ sent: [true, false, false] });
    expect(container.querySelectorAll('[aria-label="Sent"]')).toHaveLength(1);
  });

  it("offers to add a step only when it can", async () => {
    show();
    expect(
      [...container.querySelectorAll("button")].some((b) => b.textContent === "Add step"),
    ).toBe(false);
    act(() => root.unmount());
    root = createRoot(container);
    const onAdd = vi.fn();
    show({ onAdd });
    const add = [...container.querySelectorAll("button")].find((b) => b.textContent === "Add step");
    await act(async () => add?.click());
    expect(onAdd).toHaveBeenCalledOnce();
  });

  it("shows the time each pending step will go out and what holds one back", () => {
    const now = new Date();
    const at = new Date(now.getTime() + 3 * 86_400_000).toISOString();
    act(() =>
      root.render(
        <StepList
          steps={steps}
          sent={[true, false, false]}
          selected={0}
          onSelect={vi.fn()}
          timezone="America/Sao_Paulo"
          agenda={[
            { scheduledAt: null, sentAt: now.toISOString(), waitReason: null, waitDetail: null },
            { scheduledAt: at, sentAt: null, waitReason: "daily_limit", waitDetail: null },
            {
              scheduledAt: null,
              sentAt: null,
              waitReason: "missing_variable",
              waitDetail: "empresa",
            },
          ]}
        />,
      ),
    );
    const text = container.textContent ?? "";
    expect(text).toContain("Sent today at");
    expect(text).toContain("Moved: the account's daily sending limit was reached");
    expect(text).toContain("Missing a value for empresa");
    expect(text).toMatch(/\d{2}:\d{2}/);
  });
});

describe("StepList as a tree", () => {
  const tree = [
    step({ channel: "linkedin", linkedinKind: "connection", title: "Invite", delayDays: 0 }),
    step({
      channel: "linkedin",
      title: "Thanks",
      delayDays: 1,
      condition: "connection_accepted",
      branch: "yes",
    }),
    step({
      title: "By e-mail",
      delayDays: 5,
      condition: "connection_accepted",
      branch: "no",
    }),
  ];

  function showTree(
    props: {
      outcomes?: { connection_accepted?: "yes" | "no" };
      onAnswer?: (condition: string, outcome: string) => void;
    } = {},
  ) {
    act(() =>
      root.render(
        <StepList
          steps={tree}
          sent={[true, false, false]}
          selected={0}
          onSelect={vi.fn()}
          outcomes={props.outcomes}
          onAnswer={props.onAnswer as never}
        />,
      ),
    );
  }

  it("draws no tree for a sequence with no question: it stays one list", () => {
    show();
    expect(container.querySelector("fieldset")).toBeNull();
    expect(container.textContent).not.toContain("Yes");
  });

  it("puts the steps of each answer in their own column, from the steps themselves", () => {
    showTree();
    const text = container.textContent ?? "";
    expect(text).toContain("Accepted the invitation?");
    const buttons = [...container.querySelectorAll("li button")].map((b) => b.textContent ?? "");
    expect(buttons[0]).toContain("Invite");
    expect(buttons.some((label) => label.includes("Thanks"))).toBe(true);
    expect(buttons.some((label) => label.includes("By e-mail"))).toBe(true);
    // The real wait, not a number made up for the picture.
    expect(text).toContain("Wait 5 business days");
  });

  it("lets the person say how the question turned out, and only while it is open", async () => {
    const onAnswer = vi.fn();
    showTree({ onAnswer });
    const yes = [...container.querySelectorAll("fieldset button")].find(
      (b) => b.textContent === "Yes",
    );
    await act(async () => (yes as HTMLElement).click());
    expect(onAnswer).toHaveBeenCalledWith("connection_accepted", "yes");
    expect(container.textContent).toContain("The steps below wait for your answer.");
  });

  it("shows the answer given, takes the buttons away and marks the other answer's steps as left out", () => {
    showTree({ outcomes: { connection_accepted: "yes" }, onAnswer: vi.fn() });
    expect(container.querySelectorAll("fieldset button")).toHaveLength(0);
    expect(container.querySelector("fieldset")?.textContent).toContain("Yes");
    const text = container.textContent ?? "";
    expect(text).toContain("Left out: the other answer was chosen");
    expect(text.match(/Left out/g)).toHaveLength(1);
  });

  it("keeps rendering trailing unconditional steps added after a conditional branch", () => {
    act(() =>
      root.render(
        <StepList
          steps={[...tree, step({ title: "Extra trailing step", delayDays: 2 })]}
          sent={[true, false, false, false]}
          selected={0}
          onSelect={vi.fn()}
        />,
      ),
    );
    const buttons = [...container.querySelectorAll("li button")].map((b) => b.textContent ?? "");
    expect(buttons.some((label) => label.includes("Extra trailing step"))).toBe(true);
  });

  it("highlights the upstream/downstream path and dims the opposite branch when hovering a branch step", () => {
    showTree();
    const shells = () => [...container.querySelectorAll<HTMLElement>(".sp-node-shell")];
    const noStepBtn = [...container.querySelectorAll("li button")].find((b) =>
      b.textContent?.includes("By e-mail"),
    );
    expect(noStepBtn).toBeDefined();
    act(() => {
      noStepBtn?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });
    expect(shells()[0]?.dataset.flow).toBe("lit");
    expect(shells()[1]?.dataset.flow).toBe("dim");
    expect(shells()[2]?.dataset.flow).toBe("lit");
    act(() => {
      noStepBtn?.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    });
    expect(shells().every((shell) => shell.dataset.flow === "idle")).toBe(true);
  });
});
