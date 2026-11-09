// @vitest-environment jsdom

import { DEFAULT_SCHEDULE } from "@althius/contracts";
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

import { selectedValue } from "../../lib/select-test-utils";
import { SequenceScheduleCard } from "./sequence-schedule-card";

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

function show(props: { editable?: boolean; onSave?: (schedule: unknown) => Promise<void> } = {}) {
  const onSave = props.onSave ?? vi.fn(async () => {});
  act(() =>
    root.render(
      <SequenceScheduleCard
        schedule={DEFAULT_SCHEDULE}
        editable={props.editable ?? true}
        onSave={onSave as never}
      />,
    ),
  );
  return onSave;
}

const field = <T extends HTMLElement>(label: string) =>
  container.querySelector<T>(`[aria-label="${label}"]`);
const save = () =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === "Save schedule");
const days = () => [...container.querySelectorAll<HTMLElement>("[aria-pressed]")].slice(0, 7);
const holidays = () =>
  [...container.querySelectorAll<HTMLElement>("[aria-pressed]")].find(
    (button) => button.textContent === "Send on holidays",
  );

async function type(label: string, value: string) {
  const input = field<HTMLInputElement>(label);
  if (!input) throw new Error(`${label} missing`);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("SequenceScheduleCard", () => {
  it("shows the days, the hours, the cap and the pause of the schedule", () => {
    show();
    expect(days().map((day) => day.getAttribute("aria-pressed"))).toEqual([
      "true",
      "true",
      "true",
      "true",
      "true",
      "false",
      "false",
    ]);
    expect(field<HTMLInputElement>("From")?.value).toBe("09:00");
    expect(field<HTMLInputElement>("Until")?.value).toBe("17:00");
    expect(field<HTMLInputElement>("Daily limit")?.value).toBe("3");
    // The two numbers say what they are in words, not only to a screen reader.
    expect(container.textContent).toContain("per day");
    expect(container.textContent).toContain("min between sends");
    expect(field<HTMLInputElement>("Minutes between sends")?.value).toBe("30");
    expect(selectedValue("Time zone")).toBe("America/Sao_Paulo");
  });

  it("keeps Save off until something changes", async () => {
    show();
    expect(save()?.hasAttribute("disabled")).toBe(true);
    await type("Daily limit", "5");
    expect(save()?.hasAttribute("disabled")).toBe(false);
  });

  it("saves the schedule with the change", async () => {
    const onSave = show();
    await act(async () => days()[5]?.click()); // Saturday
    await type("Until", "18:00");
    await type("Daily limit", "10");
    await act(async () => save()?.click());
    expect(onSave).toHaveBeenCalledWith({
      timezone: "America/Sao_Paulo",
      days: [1, 2, 3, 4, 5, 6],
      windowStart: "09:00",
      windowEnd: "18:00",
      dailyLimit: 10,
      intervalMinutes: 30,
      sendOnHolidays: false,
    });
  });

  it("lets the sequence send on holidays when asked, and saves it", async () => {
    const onSave = show();
    expect(holidays()?.getAttribute("aria-pressed")).toBe("false");
    await act(async () => holidays()?.click());
    expect(holidays()?.getAttribute("aria-pressed")).toBe("true");
    await act(async () => save()?.click());
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ sendOnHolidays: true }));
  });

  it("keeps the hours between 07:00 and 22:00, where sending is allowed", async () => {
    show();
    expect(field<HTMLInputElement>("From")?.min).toBe("07:00");
    expect(field<HTMLInputElement>("Until")?.max).toBe("22:00");
    await type("Until", "23:00");
    expect(save()?.hasAttribute("disabled")).toBe(true);
    await type("Until", "17:00");
    await type("From", "06:00");
    expect(save()?.hasAttribute("disabled")).toBe(true);
  });

  it("does not let the window end before it starts, nor every day be turned off", async () => {
    show();
    await type("Until", "08:00");
    expect(save()?.hasAttribute("disabled")).toBe(true);
    await type("Until", "17:00");
    for (const day of days().slice(0, 5)) await act(async () => day.click());
    expect(save()?.hasAttribute("disabled")).toBe(true);
  });

  it("says it failed and keeps the change", async () => {
    const onSave = vi.fn(async () => {
      throw new Error("no");
    });
    show({ onSave });
    await type("Daily limit", "4");
    await act(async () => save()?.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn't save. Try again.",
    );
    expect(field<HTMLInputElement>("Daily limit")?.value).toBe("4");
  });

  it("only shows the schedule once the sequence cannot change it any more", () => {
    show({ editable: false });
    expect(container.querySelector("input, select, [role=combobox]")).toBeNull();
    expect(save()).toBeUndefined();
    expect(container.textContent).toContain("09:00");
    expect(container.textContent).toContain("17:00");
  });
});
