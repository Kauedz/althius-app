// @vitest-environment jsdom

import { LinkFaviconsContext } from "@althius/chat-ui/web";
import type { Sequence } from "@althius/contracts";
import { DEFAULT_SCHEDULE } from "@althius/contracts";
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

import { SequenceCard } from "./sequence-card";

const sequence = (overrides: Partial<Sequence> = {}): Sequence => ({
  id: "seq-1",
  accountId: "acc-1",
  accountName: "Acme Cargas",
  accountDomain: "acme.example",
  schedule: DEFAULT_SCHEDULE,
  name: "Acme outreach",
  status: "proposed",
  pauseReason: null,
  endedBy: null,
  approvedAt: null,
  nextStep: null,
  createdByName: "Chief",
  createdAt: "2026-10-31T00:00:00.000Z",
  steps: [
    {
      id: "st-1",
      order: 1,
      channel: "email",
      linkedinKind: "message",
      contactId: null,
      delayDays: 0,
      title: "Intro",
      subject: "Hello",
      body: "Hi there",
      status: "pending",
      sentAt: null,
    },
    {
      id: "st-2",
      order: 2,
      channel: "linkedin",
      linkedinKind: "message",
      contactId: null,
      delayDays: 3,
      title: "Nudge",
      subject: null,
      body: "Saw your post",
      status: "pending",
      sentAt: null,
    },
  ],
  ...overrides,
});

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

function render(value: Sequence, showAccount = false) {
  const onAction = vi.fn(async () => {});
  act(() =>
    root.render(
      <MemoryRouter>
        <SequenceCard sequence={value} onAction={onAction} showAccount={showAccount} />
      </MemoryRouter>,
    ),
  );
  return onAction;
}

const labels = () => [...container.querySelectorAll("button")].map((b) => b.textContent);

describe("SequenceCard", () => {
  it("draws the account's logo from its own site beside the account link", async () => {
    const load = vi.fn(async () => ({ icon: "data:image/png;base64,AAAA" }));
    await act(async () =>
      root.render(
        <LinkFaviconsContext.Provider value={{ endpoint: "card-logo", load }}>
          <MemoryRouter>
            <SequenceCard sequence={sequence()} onAction={vi.fn(async () => {})} showAccount />
          </MemoryRouter>
        </LinkFaviconsContext.Provider>,
      ),
    );
    expect(load).toHaveBeenCalledWith("https://acme.example");
    expect(container.querySelector("header img")?.getAttribute("src")).toBe(
      "data:image/png;base64,AAAA",
    );
  });

  it("shows the steps in order with their channel and wait", () => {
    render(sequence());
    const steps = [...container.querySelectorAll("ol > li")].map((li) => li.textContent ?? "");
    expect(steps).toHaveLength(2);
    expect(steps[0]).toContain("Email");
    expect(steps[0]).toContain("Intro");
    expect(steps[0]).toContain("Hello");
    expect(steps[0]).toContain("Hi there");
    expect(steps[1]).toContain("LinkedIn");
    expect(steps[1]).toContain("D+3");
    const summaries = [...container.querySelectorAll("summary")].map((s) => s.textContent);
    expect(summaries).toEqual(["Hello", "Saw your post"]);
  });

  it("shows when the next step is due", () => {
    render(
      sequence({ status: "active", nextStep: { order: 2, dueAt: "2026-11-04T12:00:00.000Z" } }),
    );
    const text = container.textContent ?? "";
    expect(text).toContain("Nudge");
    expect(text).toContain(new Date("2026-11-04T12:00:00.000Z").toLocaleDateString());
  });

  it("shows the time the sender planned for each step and why one is held back", () => {
    const base = sequence({ status: "active" });
    render(
      sequence({
        status: "active",
        nextStep: { order: 1, dueAt: "2026-11-09T12:00:00.000Z" },
        steps: [
          {
            ...(base.steps[0] as Sequence["steps"][number]),
            scheduledAt: "2026-11-09T12:00:00.000Z",
          },
          {
            ...(base.steps[1] as Sequence["steps"][number]),
            waitReason: "weekly_limit",
          },
        ],
      }),
    );
    const text = container.textContent ?? "";
    expect(text).toMatch(/09:00/);
    expect(text).toContain("Moved: the account's weekly sending limit was reached");
  });

  it("asks again before it deletes an ended sequence, and Cancel leaves it", async () => {
    const onAction = render(sequence({ status: "ended", endedBy: "manual" }));
    const press = async (label: string) =>
      act(async () =>
        [...container.querySelectorAll("button")].find((b) => b.textContent === label)?.click(),
      );
    await press("Delete");
    expect(onAction).not.toHaveBeenCalled();
    expect(labels()).toEqual(["Delete for good", "Cancel"]);
    await press("Cancel");
    expect(labels()).toEqual(["Delete"]);
    await press("Delete");
    await press("Delete for good");
    expect(onAction).toHaveBeenCalledWith("delete", "seq-1");
  });

  it("links to the account when asked", () => {
    render(sequence(), true);
    expect(container.querySelector('a[href="/app/contas/acc-1"]')?.textContent).toBe("Acme Cargas");
  });

  it("offers Approve and Reject on a proposed sequence", async () => {
    const onAction = render(sequence());
    expect(labels()).toEqual(["Approve", "Reject"]);
    const approve = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "Approve",
    );
    await act(async () => approve?.click());
    expect(onAction).toHaveBeenCalledWith("approve", "seq-1");
  });

  it("offers Pause and End when active, Resume and End when paused, nothing when ended", () => {
    render(sequence({ status: "active" }));
    expect(labels()).toEqual(["Pause", "End"]);
    act(() => root.unmount());
    root = createRoot(container);
    render(sequence({ status: "paused", pauseReason: "manual" }));
    expect(labels()).toEqual(["Resume", "End"]);
    act(() => root.unmount());
    root = createRoot(container);
    render(sequence({ status: "ended", endedBy: "manual" }));
    expect(labels()).toEqual(["Delete"]);
  });

  it("says a reply paused it, with Resume still allowed, and a meeting ended it", () => {
    render(sequence({ status: "paused", pauseReason: "replied" }));
    expect(container.textContent).toContain("The contact replied");
    const resume = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "Resume",
    );
    expect(resume?.hasAttribute("disabled")).toBe(false);
    act(() => root.unmount());
    root = createRoot(container);
    render(sequence({ status: "ended", endedBy: "meeting" }));
    expect(container.textContent).toContain("Meeting booked");
  });

  it("says the sender account needs attention when losing it paused the sequence, and keeps Resume", () => {
    render(sequence({ status: "paused", pauseReason: "sender_lost" }));
    expect(container.textContent).toContain("The sender account needs attention");
    const resume = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "Resume",
    );
    expect(resume?.hasAttribute("disabled")).toBe(false);
  });

  it("says why it is paused or ended and keeps Resume off while the account is archived", () => {
    render(sequence({ status: "paused", pauseReason: "account_archived" }));
    expect(container.textContent).toContain("The account is archived");
    const resume = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "Resume",
    );
    expect(resume?.hasAttribute("disabled")).toBe(true);
    act(() => root.unmount());
    root = createRoot(container);
    render(sequence({ status: "ended", endedBy: "rejected" }));
    expect(container.textContent).toContain("Rejected");
  });
});
