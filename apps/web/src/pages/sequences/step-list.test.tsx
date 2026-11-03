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
});
